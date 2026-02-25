/**
 * Compute Marketplace - Shared Module for Vercel Deployment
 *
 * Contains ALL business logic, provider/buyer agent classes,
 * marketplace runner, and HTML template.
 *
 * No http.createServer, no dotenv, no hardcoded API keys.
 * API keys come from process.env.SPONGE_API_KEY.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const MCP_SERVER_URL = "https://api.wallet.paysponge.com/mcp";

// ─────────────────────────────────────────────────────────────
// Provider Agent types and class (from src/agents/provider-agent.ts)
// ─────────────────────────────────────────────────────────────

export interface ProviderSLA {
  maxLatencyMs: number;
  uptimePercent: number;
  throughputTokensPerSec: number;
  maxConcurrentJobs: number;
}

export interface ProviderCapabilities {
  id: string;
  name: string;
  model: string;
  gpu: string;
  vram: string;
  region: string;
  pricePerMillionTokens: number;
  pricePerEmbedding: number;
  minJobSize: number;
  sla: ProviderSLA;
  walletAddress: string;
  available: boolean;
  currentLoad: number;
  rating: number;
}

export interface BidRequest {
  requestId: string;
  buyerAddress: string;
  taskType: "inference" | "embeddings";
  quantity: number;
  maxPricePerUnit: number;
  requiredSLA: Partial<ProviderSLA>;
  deadline: number;
}

export interface Bid {
  bidId: string;
  requestId: string;
  providerId: string;
  providerName: string;
  pricePerUnit: number;
  totalPrice: number;
  currency: "pathUSD";
  sla: ProviderSLA;
  estimatedCompletionMs: number;
  validUntil: number;
  walletAddress: string;
}

export interface Quote {
  quoteId: string;
  bidId: string;
  providerId: string;
  totalPrice: number;
  currency: "pathUSD";
  taskType: "inference" | "embeddings";
  quantity: number;
  slaCommitment: ProviderSLA;
  refundPolicy: string;
  paymentAddress: string;
  validUntil: number;
}

export interface AccessToken {
  token: string;
  endpoint: string;
  expiresAt: number;
  quotaRemaining: number;
}

export interface JobResult {
  jobId: string;
  status: "completed" | "failed" | "refunded";
  tokensProcessed: number;
  latencyMs: number;
  accessToken?: AccessToken;
  refundAmount?: number;
}

export class ProviderAgent {
  private capabilities: ProviderCapabilities;
  private activeBids: Map<string, Bid> = new Map();
  private activeQuotes: Map<string, Quote> = new Map();
  private jobsInProgress: Map<string, { startTime: number; quantity: number }> = new Map();

  constructor(capabilities: ProviderCapabilities) {
    this.capabilities = capabilities;
  }

  get id(): string {
    return this.capabilities.id;
  }

  get name(): string {
    return this.capabilities.name;
  }

  get walletAddress(): string {
    return this.capabilities.walletAddress;
  }

  getCapabilities(): ProviderCapabilities {
    return { ...this.capabilities };
  }

  canFulfill(request: BidRequest): boolean {
    if (!this.capabilities.available) return false;
    if (this.capabilities.currentLoad > 90) return false;

    if (request.requiredSLA.maxLatencyMs &&
        this.capabilities.sla.maxLatencyMs > request.requiredSLA.maxLatencyMs) {
      return false;
    }
    if (request.requiredSLA.throughputTokensPerSec &&
        this.capabilities.sla.throughputTokensPerSec < request.requiredSLA.throughputTokensPerSec) {
      return false;
    }

    if (request.quantity < this.capabilities.minJobSize) {
      return false;
    }

    return true;
  }

  generateBid(request: BidRequest): Bid | null {
    if (!this.canFulfill(request)) return null;

    let pricePerUnit: number;
    if (request.taskType === "embeddings") {
      pricePerUnit = this.capabilities.pricePerEmbedding;
    } else {
      pricePerUnit = this.capabilities.pricePerMillionTokens / 1_000_000;
    }

    const loadMultiplier = 1 + (this.capabilities.currentLoad / 100) * 0.2;
    pricePerUnit *= loadMultiplier;

    if (pricePerUnit > request.maxPricePerUnit) return null;

    const totalPrice = pricePerUnit * request.quantity;
    const estimatedCompletionMs = (request.quantity / this.capabilities.sla.throughputTokensPerSec) * 1000;

    const bid: Bid = {
      bidId: `bid_${this.id}_${Date.now()}`,
      requestId: request.requestId,
      providerId: this.id,
      providerName: this.name,
      pricePerUnit,
      totalPrice: Math.round(totalPrice * 100) / 100,
      currency: "pathUSD",
      sla: this.capabilities.sla,
      estimatedCompletionMs,
      validUntil: Date.now() + 60000,
      walletAddress: this.capabilities.walletAddress,
    };

    this.activeBids.set(bid.bidId, bid);
    return bid;
  }

  issueQuote(bidId: string): Quote | null {
    const bid = this.activeBids.get(bidId);
    if (!bid || Date.now() > bid.validUntil) return null;

    const quote: Quote = {
      quoteId: `quote_${this.id}_${Date.now()}`,
      bidId,
      providerId: this.id,
      totalPrice: bid.totalPrice,
      currency: "pathUSD",
      taskType: "embeddings",
      quantity: bid.totalPrice / bid.pricePerUnit,
      slaCommitment: bid.sla,
      refundPolicy: "Full refund if SLA not met",
      paymentAddress: this.capabilities.walletAddress,
      validUntil: Date.now() + 120000,
    };

    this.activeQuotes.set(quote.quoteId, quote);
    return quote;
  }

  confirmPayment(quoteId: string, txHash: string): AccessToken | null {
    const quote = this.activeQuotes.get(quoteId);
    if (!quote) return null;

    const token = `tok_${this.id}_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    const accessToken: AccessToken = {
      token,
      endpoint: `https://api.${this.id}.compute/v1/inference`,
      expiresAt: Date.now() + 3600000,
      quotaRemaining: quote.quantity,
    };

    this.jobsInProgress.set(quoteId, {
      startTime: Date.now(),
      quantity: quote.quantity,
    });

    this.activeQuotes.delete(quoteId);
    this.activeBids.delete(quote.bidId);

    return accessToken;
  }

  async runJob(quoteId: string): Promise<JobResult> {
    const job = this.jobsInProgress.get(quoteId);
    if (!job) {
      return {
        jobId: quoteId,
        status: "failed",
        tokensProcessed: 0,
        latencyMs: 0,
      };
    }

    const latencyMs = job.quantity / this.capabilities.sla.throughputTokensPerSec * 1000;
    await new Promise(r => setTimeout(r, Math.min(latencyMs / 10, 500)));

    const actualLatency = Date.now() - job.startTime;
    const slaViolation = actualLatency > this.capabilities.sla.maxLatencyMs;

    this.jobsInProgress.delete(quoteId);

    if (slaViolation) {
      return {
        jobId: quoteId,
        status: "refunded",
        tokensProcessed: job.quantity,
        latencyMs: actualLatency,
        refundAmount: 0.5,
      };
    }

    return {
      jobId: quoteId,
      status: "completed",
      tokensProcessed: job.quantity,
      latencyMs: actualLatency,
    };
  }
}

// Pre-configured Provider Agents
export const PROVIDER_AGENTS: ProviderAgent[] = [
  new ProviderAgent({
    id: "provider-anthropic-cluster",
    name: "Anthropic GPU Cluster",
    model: "claude-3.5-sonnet",
    gpu: "H100 x8",
    vram: "640GB",
    region: "us-west",
    pricePerMillionTokens: 3.00,
    pricePerEmbedding: 0.0001,
    minJobSize: 1000,
    sla: {
      maxLatencyMs: 5000,
      uptimePercent: 99.9,
      throughputTokensPerSec: 100000,
      maxConcurrentJobs: 1000,
    },
    walletAddress: "0xaa00000000000000000000000000000000000001",
    available: true,
    currentLoad: 45,
    rating: 4.9,
  }),

  new ProviderAgent({
    id: "provider-lambda-fleet",
    name: "Lambda Labs Fleet",
    model: "llama-3.1-70b",
    gpu: "A100 x4",
    vram: "320GB",
    region: "us-east",
    pricePerMillionTokens: 0.80,
    pricePerEmbedding: 0.00003,
    minJobSize: 500,
    sla: {
      maxLatencyMs: 8000,
      uptimePercent: 99.5,
      throughputTokensPerSec: 50000,
      maxConcurrentJobs: 500,
    },
    walletAddress: "0xbb00000000000000000000000000000000000002",
    available: true,
    currentLoad: 62,
    rating: 4.7,
  }),

  new ProviderAgent({
    id: "provider-vast-network",
    name: "Vast.ai Network",
    model: "mistral-7b",
    gpu: "RTX 4090 x2",
    vram: "48GB",
    region: "eu-west",
    pricePerMillionTokens: 0.25,
    pricePerEmbedding: 0.00001,
    minJobSize: 100,
    sla: {
      maxLatencyMs: 15000,
      uptimePercent: 98.0,
      throughputTokensPerSec: 20000,
      maxConcurrentJobs: 100,
    },
    walletAddress: "0xcc00000000000000000000000000000000000003",
    available: true,
    currentLoad: 23,
    rating: 4.3,
  }),

  new ProviderAgent({
    id: "provider-runpod-community",
    name: "RunPod Community",
    model: "llama-3.1-8b",
    gpu: "RTX 3090",
    vram: "24GB",
    region: "global",
    pricePerMillionTokens: 0.10,
    pricePerEmbedding: 0.000005,
    minJobSize: 100,
    sla: {
      maxLatencyMs: 30000,
      uptimePercent: 95.0,
      throughputTokensPerSec: 8000,
      maxConcurrentJobs: 50,
    },
    walletAddress: "0xdd00000000000000000000000000000000000004",
    available: true,
    currentLoad: 78,
    rating: 4.1,
  }),

  new ProviderAgent({
    id: "provider-together-ai",
    name: "Together AI",
    model: "mixtral-8x7b",
    gpu: "A100 x8",
    vram: "640GB",
    region: "us-central",
    pricePerMillionTokens: 0.60,
    pricePerEmbedding: 0.00002,
    minJobSize: 1000,
    sla: {
      maxLatencyMs: 6000,
      uptimePercent: 99.8,
      throughputTokensPerSec: 80000,
      maxConcurrentJobs: 800,
    },
    walletAddress: "0xee00000000000000000000000000000000000005",
    available: true,
    currentLoad: 55,
    rating: 4.8,
  }),
];

// ─────────────────────────────────────────────────────────────
// Buyer Agent types and class (from src/agents/buyer-agent.ts)
// ─────────────────────────────────────────────────────────────

export interface BuyerPolicy {
  maxBudget: number;
  maxPricePerUnit: number;
  requiredSLA: Partial<ProviderSLA>;
  preferredRegions?: string[];
  minProviderRating?: number;
}

export interface ComputeRequest {
  taskType: "inference" | "embeddings";
  quantity: number;
  description: string;
}

export interface MarketplaceEvent {
  type: "phase" | "broadcast" | "bid" | "evaluation" | "selection" | "quote" | "payment" | "access" | "job" | "complete" | "error" | "info";
  timestamp: number;
  agent: "buyer" | "provider" | "system";
  agentName?: string;
  title?: string;
  message?: string;
  data?: unknown;
}

export class BuyerAgent {
  private policy: BuyerPolicy;
  private mcpClient: Client | null = null;
  private mcpConnected = false;
  private apiKey: string;
  private events: MarketplaceEvent[] = [];

  constructor(policy: BuyerPolicy, apiKey: string) {
    this.policy = policy;
    this.apiKey = apiKey;
  }

  private emit(event: Omit<MarketplaceEvent, "timestamp">): void {
    this.events.push({ ...event, timestamp: Date.now() });
  }

  private async connectWallet(): Promise<{ address: string; balance: string }> {
    if (this.mcpClient && this.mcpConnected) {
      const result = await this.callMCPTool("get_balance", {});
      const data = result as { tempo?: { address?: string; balances?: Array<{ token: string; amount: string }> } };
      return {
        address: data?.tempo?.address || "Unknown",
        balance: data?.tempo?.balances?.find(b => b.token === "pathUSD")?.amount || "0",
      };
    }

    this.mcpClient = new Client(
      { name: "buyer-agent", version: "1.0.0" },
      { capabilities: { tools: {} } }
    );

    const transport = new StreamableHTTPClientTransport(new URL(MCP_SERVER_URL), {
      requestInit: {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      },
    });

    await this.mcpClient.connect(transport);
    this.mcpConnected = true;

    const result = await this.callMCPTool("get_balance", {});
    const data = result as { tempo?: { address?: string; balances?: Array<{ token: string; amount: string }> } };

    return {
      address: data?.tempo?.address || "Unknown",
      balance: data?.tempo?.balances?.find(b => b.token === "pathUSD")?.amount || "0",
    };
  }

  private async callMCPTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (!this.mcpClient) throw new Error("MCP client not connected");

    const result = await this.mcpClient.callTool({ name, arguments: args });

    if (result.content && Array.isArray(result.content)) {
      const textContent = result.content.find((c) => c.type === "text");
      if (textContent && "text" in textContent) {
        try {
          return JSON.parse(textContent.text as string);
        } catch {
          return textContent.text;
        }
      }
    }
    return result;
  }

  private async executePayment(to: string, amount: number): Promise<string> {
    const result = await this.callMCPTool("tempo_transfer", {
      to,
      amount: amount.toString(),
      currency: "pathUSD",
    }) as { transactionHash?: string; hash?: string; tx_hash?: string };

    const txHash = result?.transactionHash || result?.hash || result?.tx_hash;
    if (!txHash) {
      throw new Error("No transaction hash returned: " + JSON.stringify(result));
    }
    return txHash;
  }

  private broadcastRequest(request: ComputeRequest): BidRequest {
    const bidRequest: BidRequest = {
      requestId: `req_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      buyerAddress: "buyer-agent",
      taskType: request.taskType,
      quantity: request.quantity,
      maxPricePerUnit: this.policy.maxPricePerUnit,
      requiredSLA: this.policy.requiredSLA,
      deadline: Date.now() + 300000,
    };

    this.emit({
      type: "broadcast",
      agent: "buyer",
      agentName: "Research Agent",
      title: "Broadcasting Request",
      message: `Seeking ${request.quantity.toLocaleString()} ${request.taskType}`,
      data: {
        requestId: bidRequest.requestId,
        quantity: request.quantity,
        taskType: request.taskType,
        maxPrice: this.policy.maxPricePerUnit,
        description: request.description,
      },
    });

    return bidRequest;
  }

  private collectBids(request: BidRequest, providers: ProviderAgent[]): Bid[] {
    const bids: Bid[] = [];

    for (const provider of providers) {
      const bid = provider.generateBid(request);
      if (bid) {
        bids.push(bid);
        this.emit({
          type: "bid",
          agent: "provider",
          agentName: provider.name,
          title: "Bid Received",
          message: `$${bid.totalPrice.toFixed(2)} for ${request.quantity.toLocaleString()} ${request.taskType}`,
          data: {
            providerId: provider.id,
            providerName: provider.name,
            capabilities: provider.getCapabilities(),
            bid,
          },
        });
      }
    }

    return bids;
  }

  private evaluateBids(bids: Bid[]): Bid | null {
    if (bids.length === 0) return null;

    this.emit({
      type: "evaluation",
      agent: "buyer",
      agentName: "Research Agent",
      title: "Evaluating Bids",
      message: `Analyzing ${bids.length} bids against policy constraints`,
      data: { bidCount: bids.length },
    });

    const withinBudget = bids.filter(b => b.totalPrice <= this.policy.maxBudget);

    if (withinBudget.length === 0) {
      this.emit({
        type: "error",
        agent: "buyer",
        message: "No bids within budget",
        data: { maxBudget: this.policy.maxBudget },
      });
      return null;
    }

    const scored = withinBudget.map(bid => {
      let score = bid.totalPrice;
      score -= (100000 - bid.estimatedCompletionMs) / 10000;
      score -= (100 - bid.sla.uptimePercent);
      return { bid, score };
    });

    scored.sort((a, b) => a.score - b.score);

    const winner = scored[0].bid;

    this.emit({
      type: "selection",
      agent: "buyer",
      agentName: "Research Agent",
      title: "Provider Selected",
      message: `${winner.providerName} offers best value at $${winner.totalPrice.toFixed(2)}`,
      data: {
        selected: winner,
        reason: "Optimal price-to-SLA ratio",
        allScores: scored.map(s => ({
          provider: s.bid.providerName,
          price: s.bid.totalPrice,
          score: s.score.toFixed(2),
        })),
      },
    });

    return winner;
  }

  private requestQuote(bid: Bid, providers: ProviderAgent[]): Quote | null {
    const provider = providers.find(p => p.id === bid.providerId);
    if (!provider) return null;

    const quote = provider.issueQuote(bid.bidId);
    if (!quote) {
      this.emit({
        type: "error",
        agent: "provider",
        agentName: provider.name,
        message: "Quote expired or unavailable",
      });
      return null;
    }

    this.emit({
      type: "quote",
      agent: "provider",
      agentName: provider.name,
      title: "Quote Issued",
      message: `Formal quote for $${quote.totalPrice.toFixed(2)} pathUSD`,
      data: {
        quote,
        terms: {
          price: quote.totalPrice,
          sla: quote.slaCommitment,
          refundPolicy: quote.refundPolicy,
          validFor: Math.round((quote.validUntil - Date.now()) / 1000) + "s",
        },
      },
    });

    return quote;
  }

  async executeRequest(request: ComputeRequest): Promise<MarketplaceEvent[]> {
    this.events = [];

    // Phase 1: Connect wallet
    this.emit({
      type: "phase",
      agent: "system",
      title: "INITIALIZING",
    });

    let wallet: { address: string; balance: string };
    try {
      wallet = await this.connectWallet();
      this.emit({
        type: "info",
        agent: "buyer",
        agentName: "Research Agent",
        message: `Wallet connected: ${wallet.address.slice(0, 10)}...`,
        data: { address: wallet.address, balance: wallet.balance },
      });
    } catch (err) {
      this.emit({
        type: "error",
        agent: "buyer",
        message: `Failed to connect wallet: ${(err as Error).message}`,
      });
      return this.events;
    }

    // Phase 2: Broadcast request
    this.emit({
      type: "phase",
      agent: "system",
      title: "DISCOVERY",
    });

    const bidRequest = this.broadcastRequest(request);

    await new Promise(r => setTimeout(r, 300));

    // Phase 3: Collect bids
    this.emit({
      type: "phase",
      agent: "system",
      title: "BIDDING",
    });

    const bids = this.collectBids(bidRequest, PROVIDER_AGENTS);

    if (bids.length === 0) {
      this.emit({
        type: "error",
        agent: "system",
        message: "No providers responded to request",
      });
      return this.events;
    }

    await new Promise(r => setTimeout(r, 200));

    // Phase 4: Evaluate and select
    this.emit({
      type: "phase",
      agent: "system",
      title: "NEGOTIATION",
    });

    const selectedBid = this.evaluateBids(bids);
    if (!selectedBid) {
      return this.events;
    }

    // Phase 5: Request quote
    const quote = this.requestQuote(selectedBid, PROVIDER_AGENTS);
    if (!quote) {
      return this.events;
    }

    await new Promise(r => setTimeout(r, 200));

    // Phase 6: Execute payment
    this.emit({
      type: "phase",
      agent: "system",
      title: "PAYMENT",
    });

    this.emit({
      type: "info",
      agent: "buyer",
      agentName: "Research Agent",
      message: `Sending ${quote.totalPrice.toFixed(2)} pathUSD to ${quote.paymentAddress.slice(0, 10)}...`,
    });

    let txHash: string;
    try {
      txHash = await this.executePayment(quote.paymentAddress, quote.totalPrice);

      this.emit({
        type: "payment",
        agent: "buyer",
        agentName: "Research Agent",
        title: "Payment Confirmed",
        message: `${quote.totalPrice.toFixed(2)} pathUSD sent`,
        data: {
          amount: quote.totalPrice,
          currency: "pathUSD",
          to: quote.paymentAddress,
          txHash,
          status: "confirmed",
        },
      });
    } catch (err) {
      // Demo mode - simulate payment
      txHash = "0x" + Array.from({ length: 64 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

      this.emit({
        type: "payment",
        agent: "buyer",
        agentName: "Research Agent",
        title: "Payment Sent (Demo)",
        message: `${quote.totalPrice.toFixed(2)} pathUSD sent`,
        data: {
          amount: quote.totalPrice,
          currency: "pathUSD",
          to: quote.paymentAddress,
          txHash,
          status: "simulated",
          error: (err as Error).message,
        },
      });
    }

    // Phase 7: Receive access token
    this.emit({
      type: "phase",
      agent: "system",
      title: "ACCESS",
    });

    const provider = PROVIDER_AGENTS.find(p => p.id === selectedBid.providerId)!;
    const accessToken = provider.confirmPayment(quote.quoteId, txHash);

    if (accessToken) {
      this.emit({
        type: "access",
        agent: "provider",
        agentName: provider.name,
        title: "Access Token Issued",
        message: `Token valid for ${quote.quantity.toLocaleString()} ${request.taskType}`,
        data: {
          token: accessToken.token.slice(0, 20) + "...",
          endpoint: accessToken.endpoint,
          quota: accessToken.quotaRemaining,
          expiresIn: Math.round((accessToken.expiresAt - Date.now()) / 60000) + " minutes",
        },
      });
    }

    // Phase 8: Run job
    this.emit({
      type: "phase",
      agent: "system",
      title: "EXECUTION",
    });

    const jobResult = await provider.runJob(quote.quoteId);

    this.emit({
      type: "job",
      agent: "provider",
      agentName: provider.name,
      title: jobResult.status === "completed" ? "Job Completed" : "Job Issue",
      message: `Processed ${jobResult.tokensProcessed.toLocaleString()} ${request.taskType} in ${jobResult.latencyMs}ms`,
      data: {
        ...jobResult,
        slaStatus: jobResult.status === "completed" ? "Met" : "Violated",
      },
    });

    // Complete
    this.emit({
      type: "phase",
      agent: "system",
      title: "COMPLETE",
    });

    this.emit({
      type: "complete",
      agent: "system",
      title: "Transaction Complete",
      message: "Autonomous compute trading executed successfully",
      data: {
        request: request.description,
        provider: provider.name,
        totalCost: quote.totalPrice,
        tokensProcessed: jobResult.tokensProcessed,
        txHash,
      },
    });

    return this.events;
  }
}

// ─────────────────────────────────────────────────────────────
// Marketplace runner (from src/server.ts)
// ─────────────────────────────────────────────────────────────

const SPONGE_API_KEY = process.env.SPONGE_API_KEY || "";

export async function runMarketplace(
  taskType: "inference" | "embeddings",
  quantity: number,
  maxBudget: number,
  maxLatencyMs: number
): Promise<MarketplaceEvent[]> {
  const buyer = new BuyerAgent(
    {
      maxBudget,
      maxPricePerUnit: taskType === "embeddings" ? 0.001 : 0.00001,
      requiredSLA: {
        maxLatencyMs,
        uptimePercent: 95,
      },
      minProviderRating: 4.0,
    },
    SPONGE_API_KEY
  );

  const description =
    taskType === "embeddings"
      ? `${quantity.toLocaleString()} embeddings for document search`
      : `${quantity.toLocaleString()} tokens for inference`;

  return buyer.executeRequest({
    taskType,
    quantity,
    description,
  });
}

// ─────────────────────────────────────────────────────────────
// HTML Template (from src/server.ts)
// ─────────────────────────────────────────────────────────────

export const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Compute Marketplace | Agent-to-Agent Trading</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --bg-primary: #030303;
      --bg-card: rgba(12,12,12,0.9);
      --bg-elevated: #151515;
      --border-subtle: rgba(255,255,255,0.06);
      --border-medium: rgba(255,255,255,0.1);
      --text-primary: #fff;
      --text-secondary: #8b8b8b;
      --text-muted: #555;
      --accent-buyer: #22d3ee;
      --accent-provider: #a78bfa;
      --accent-system: #10b981;
      --accent-payment: #f59e0b;
      --radius-sm: 6px;
      --radius-md: 10px;
      --radius-lg: 16px;
    }

    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      background: var(--bg-primary);
      min-height: 100vh;
      color: var(--text-primary);
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .grid-bg {
      position: fixed;
      inset: 0;
      background-image:
        linear-gradient(rgba(34,211,238,0.015) 1px, transparent 1px),
        linear-gradient(90deg, rgba(34,211,238,0.015) 1px, transparent 1px);
      background-size: 50px 50px;
      pointer-events: none;
    }

    .orbs {
      position: fixed;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .orb {
      position: absolute;
      border-radius: 50%;
      filter: blur(120px);
    }
    .orb-1 {
      width: 600px; height: 600px;
      background: radial-gradient(circle, rgba(34,211,238,0.1) 0%, transparent 70%);
      top: -200px; left: -100px;
      animation: orbit 30s ease-in-out infinite;
    }
    .orb-2 {
      width: 400px; height: 400px;
      background: radial-gradient(circle, rgba(167,139,250,0.08) 0%, transparent 70%);
      bottom: -100px; right: -50px;
      animation: orbit 25s ease-in-out infinite reverse;
    }
    .orb-3 {
      width: 300px; height: 300px;
      background: radial-gradient(circle, rgba(16,185,129,0.06) 0%, transparent 70%);
      top: 50%; left: 50%;
      transform: translate(-50%, -50%);
      animation: pulse 10s ease-in-out infinite;
    }
    @keyframes orbit {
      0%, 100% { transform: translate(0, 0); }
      33% { transform: translate(30px, -20px); }
      66% { transform: translate(-20px, 30px); }
    }
    @keyframes pulse {
      0%, 100% { opacity: 0.5; transform: translate(-50%, -50%) scale(1); }
      50% { opacity: 0.8; transform: translate(-50%, -50%) scale(1.1); }
    }

    .container {
      max-width: 1300px;
      margin: 0 auto;
      padding: 20px;
      position: relative;
      z-index: 1;
    }

    header {
      text-align: center;
      padding: 24px 0 20px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: linear-gradient(135deg, rgba(34,211,238,0.1), rgba(167,139,250,0.1));
      border: 1px solid rgba(34,211,238,0.3);
      border-radius: 24px;
      padding: 8px 16px;
      font-size: 11px;
      font-weight: 600;
      color: var(--accent-buyer);
      margin-bottom: 16px;
      font-family: 'JetBrains Mono', monospace;
      letter-spacing: 0.05em;
    }
    .badge-dot {
      width: 8px; height: 8px;
      background: var(--accent-buyer);
      border-radius: 50%;
      animation: blink 2s ease-in-out infinite;
    }
    @keyframes blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.3; }
    }

    header h1 {
      font-size: 32px;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-bottom: 8px;
      background: linear-gradient(135deg, #fff 0%, #22d3ee 40%, #a78bfa 70%, #10b981 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    header p {
      color: var(--text-secondary);
      font-size: 14px;
      max-width: 700px;
      margin: 0 auto;
    }
    .highlight-buyer { color: var(--accent-buyer); font-weight: 600; }
    .highlight-provider { color: var(--accent-provider); font-weight: 600; }
    .highlight-payment { color: var(--accent-payment); font-weight: 600; }

    .main-layout {
      display: grid;
      grid-template-columns: 280px 1fr 320px;
      gap: 16px;
      margin-top: 16px;
    }

    @media (max-width: 1100px) {
      .main-layout { grid-template-columns: 1fr; }
    }

    .panel {
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      border: 1px solid var(--border-subtle);
      backdrop-filter: blur(20px);
      overflow: hidden;
    }

    .panel-header {
      padding: 12px 16px;
      border-bottom: 1px solid var(--border-subtle);
      font-size: 10px;
      font-weight: 600;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.1em;
      font-family: 'JetBrains Mono', monospace;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .panel-header .icon { font-size: 14px; }
    .panel-header.buyer { border-left: 3px solid var(--accent-buyer); }
    .panel-header.provider { border-left: 3px solid var(--accent-provider); }
    .panel-header.system { border-left: 3px solid var(--accent-system); }

    /* Provider Cards */
    .providers-list {
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-height: 500px;
      overflow-y: auto;
    }

    .provider-card {
      background: rgba(0,0,0,0.3);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 12px;
      transition: all 0.3s;
      position: relative;
    }
    .provider-card::before {
      content: '';
      position: absolute;
      left: 0; top: 0; bottom: 0;
      width: 3px;
      background: var(--accent-provider);
      opacity: 0.3;
      border-radius: 3px 0 0 3px;
    }
    .provider-card.bidding {
      border-color: var(--accent-provider);
      background: rgba(167,139,250,0.1);
      animation: bidPulse 1s ease-out;
    }
    .provider-card.selected {
      border-color: var(--accent-system);
      background: rgba(16,185,129,0.15);
      box-shadow: 0 0 30px rgba(16,185,129,0.2);
    }
    .provider-card.selected::before {
      background: var(--accent-system);
      opacity: 1;
    }
    @keyframes bidPulse {
      0% { transform: scale(1.02); }
      100% { transform: scale(1); }
    }

    .provider-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 8px;
    }
    .provider-name {
      font-size: 12px;
      font-weight: 600;
      color: var(--accent-provider);
    }
    .provider-model {
      font-size: 10px;
      color: var(--text-muted);
      margin-top: 2px;
    }
    .provider-status {
      font-size: 9px;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(255,255,255,0.05);
      color: var(--text-muted);
    }
    .provider-status.bidding {
      background: rgba(167,139,250,0.2);
      color: var(--accent-provider);
    }
    .provider-status.selected {
      background: rgba(16,185,129,0.2);
      color: var(--accent-system);
    }

    .provider-specs {
      display: flex;
      gap: 12px;
      font-size: 10px;
      color: var(--text-secondary);
      margin-top: 6px;
    }
    .provider-specs span {
      display: flex;
      align-items: center;
      gap: 3px;
    }

    .provider-pricing {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .provider-price {
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .provider-sla {
      font-size: 9px;
      color: var(--text-muted);
    }

    /* Request Config */
    .config-content {
      padding: 16px;
    }

    .request-display {
      background: rgba(34,211,238,0.05);
      border: 1px solid rgba(34,211,238,0.2);
      border-radius: var(--radius-md);
      padding: 16px;
      margin-bottom: 16px;
      text-align: center;
    }
    .request-icon {
      font-size: 32px;
      margin-bottom: 8px;
    }
    .request-text {
      font-size: 14px;
      font-weight: 600;
      color: var(--accent-buyer);
      margin-bottom: 4px;
    }
    .request-desc {
      font-size: 11px;
      color: var(--text-secondary);
    }

    .config-group {
      margin-bottom: 14px;
    }
    .config-group label {
      display: block;
      font-size: 10px;
      font-weight: 500;
      color: var(--text-muted);
      margin-bottom: 6px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .config-row {
      display: flex;
      gap: 8px;
    }

    .config-group select,
    .config-group input {
      flex: 1;
      background: rgba(0,0,0,0.4);
      border: 1px solid var(--border-medium);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      color: var(--text-primary);
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      outline: none;
      transition: all 0.2s;
    }
    .config-group select:focus,
    .config-group input:focus {
      border-color: var(--accent-buyer);
      box-shadow: 0 0 0 2px rgba(34,211,238,0.1);
    }
    .config-group select {
      cursor: pointer;
    }
    .config-group select option {
      background: #111;
    }

    .run-btn {
      width: 100%;
      background: linear-gradient(135deg, var(--accent-buyer), #0891b2);
      border: none;
      border-radius: var(--radius-md);
      padding: 14px;
      color: #000;
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.2s;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .run-btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 0 40px rgba(34,211,238,0.4);
    }
    .run-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      transform: none;
    }

    /* Activity Feed */
    .feed-content {
      padding: 12px;
      min-height: 500px;
      max-height: 500px;
      overflow-y: auto;
    }

    .event {
      margin-bottom: 8px;
      animation: eventSlide 0.3s ease-out;
    }
    @keyframes eventSlide {
      from { opacity: 0; transform: translateX(-10px); }
      to { opacity: 1; transform: translateX(0); }
    }

    .event-phase {
      text-align: center;
      padding: 10px 16px;
      margin: 16px 0;
      background: linear-gradient(135deg, rgba(16,185,129,0.1), rgba(34,211,238,0.05));
      border: 1px solid rgba(16,185,129,0.3);
      border-radius: var(--radius-sm);
      font-family: 'JetBrains Mono', monospace;
      font-size: 10px;
      font-weight: 700;
      color: var(--accent-system);
      letter-spacing: 0.15em;
    }

    .event-card {
      background: rgba(0,0,0,0.3);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 10px 12px;
      position: relative;
    }
    .event-card::before {
      content: '';
      position: absolute;
      left: 0; top: 0; bottom: 0;
      width: 2px;
      border-radius: 2px 0 0 2px;
    }
    .event-card.buyer::before { background: var(--accent-buyer); }
    .event-card.provider::before { background: var(--accent-provider); }
    .event-card.system::before { background: var(--accent-system); }

    .event-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 4px;
    }
    .event-agent {
      font-size: 9px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    .event-agent.buyer { color: var(--accent-buyer); }
    .event-agent.provider { color: var(--accent-provider); }
    .event-agent.system { color: var(--accent-system); }

    .event-time {
      font-size: 9px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }

    .event-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
      margin-bottom: 2px;
    }
    .event-message {
      font-size: 11px;
      color: var(--text-secondary);
    }

    .event-payment {
      background: linear-gradient(135deg, rgba(245,158,11,0.15), rgba(245,158,11,0.05));
      border: 1px solid rgba(245,158,11,0.3);
      border-radius: var(--radius-md);
      padding: 16px;
      text-align: center;
      margin: 12px 0;
    }
    .payment-amount {
      font-size: 28px;
      font-weight: 700;
      color: var(--accent-payment);
      font-family: 'JetBrains Mono', monospace;
    }
    .payment-label {
      font-size: 10px;
      color: var(--text-secondary);
      margin-top: 4px;
      text-transform: uppercase;
      letter-spacing: 0.1em;
    }
    .payment-status {
      display: inline-block;
      margin-top: 8px;
      padding: 4px 10px;
      background: rgba(16,185,129,0.2);
      color: var(--accent-system);
      font-size: 10px;
      font-weight: 600;
      border-radius: 12px;
    }
    .payment-explorer {
      margin-top: 10px;
    }
    .payment-explorer a {
      color: var(--accent-system, #10b981);
      font-size: 11px;
      font-weight: 500;
      text-decoration: none;
      transition: opacity 0.15s;
    }
    .payment-explorer a:hover { opacity: 0.8; text-decoration: underline; }

    .event-complete {
      background: linear-gradient(135deg, rgba(16,185,129,0.2), rgba(34,211,238,0.1));
      border: 1px solid rgba(16,185,129,0.4);
      border-radius: var(--radius-md);
      padding: 16px;
      text-align: center;
      margin: 16px 0;
    }
    .complete-icon {
      font-size: 32px;
      margin-bottom: 8px;
    }
    .complete-title {
      font-size: 14px;
      font-weight: 700;
      color: var(--accent-system);
      margin-bottom: 4px;
    }
    .complete-message {
      font-size: 11px;
      color: var(--text-secondary);
    }

    .event-error {
      background: rgba(239,68,68,0.1);
      border: 1px solid rgba(239,68,68,0.3);
      border-left: 3px solid #ef4444;
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      font-size: 11px;
      color: #ef4444;
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 400px;
      color: var(--text-muted);
      text-align: center;
    }
    .empty-icon {
      font-size: 48px;
      margin-bottom: 16px;
      opacity: 0.5;
    }
    .empty-text {
      font-size: 12px;
      font-family: 'JetBrains Mono', monospace;
    }
    .empty-sub {
      font-size: 10px;
      margin-top: 4px;
      opacity: 0.7;
    }

    .loading-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 60px 20px;
    }
    .loading-spinner {
      width: 40px; height: 40px;
      border: 3px solid var(--border-subtle);
      border-top-color: var(--accent-buyer);
      border-radius: 50%;
      animation: spin 1s linear infinite;
      margin-bottom: 16px;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .loading-text {
      font-size: 11px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }

    footer {
      margin-top: 20px;
      padding: 16px 0;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }
    footer a {
      color: var(--accent-buyer);
      text-decoration: none;
      transition: color 0.2s;
    }
    footer a:hover { color: var(--accent-system); }

    .flow-diagram {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 12px;
      background: rgba(0,0,0,0.3);
      border-radius: var(--radius-sm);
      margin-bottom: 12px;
      font-size: 10px;
      color: var(--text-muted);
    }
    .flow-step {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .flow-step.active { color: var(--accent-system); }
    .flow-arrow { opacity: 0.3; }
  </style>
</head>
<body>
  <div class="grid-bg"></div>
  <div class="orbs">
    <div class="orb orb-1"></div>
    <div class="orb orb-2"></div>
    <div class="orb orb-3"></div>
  </div>

  <div class="container">
    <header>
      <div class="badge">
        <span class="badge-dot"></span>
        AGENT-TO-AGENT MARKETPLACE
      </div>
      <h1>Autonomous Compute Trading</h1>
      <p>
        <span class="highlight-buyer">Research Agent</span> broadcasts compute requests.
        <span class="highlight-provider">Provider Agents</span> bid and negotiate.
        <span class="highlight-payment">Payment flows automatically</span> via Tempo + Sponge.
        <br>No humans. No invoices. No contracts.
      </p>
    </header>

    <div class="main-layout">
      <!-- Left: Provider Agents -->
      <div class="panel">
        <div class="panel-header provider">
          <span class="icon">\ud83e\udd16</span>
          Provider Agents
        </div>
        <div class="providers-list" id="providersList">
          <!-- Populated by JS -->
        </div>
      </div>

      <!-- Center: Activity Feed -->
      <div class="panel">
        <div class="panel-header system">
          <span class="icon">\ud83d\udce1</span>
          Marketplace Activity
        </div>
        <div class="feed-content" id="feed">
          <div class="empty-state">
            <div class="empty-icon">\ud83d\udd04</div>
            <div class="empty-text">Waiting for compute request...</div>
            <div class="empty-sub">Configure and broadcast to start trading</div>
          </div>
        </div>
      </div>

      <!-- Right: Buyer Agent Config -->
      <div class="panel">
        <div class="panel-header buyer">
          <span class="icon">\ud83d\udd2c</span>
          Research Agent (Buyer)
        </div>
        <div class="config-content">
          <div class="request-display">
            <div class="request-icon">\ud83e\udde0</div>
            <div class="request-text" id="requestText">50,000 Embeddings</div>
            <div class="request-desc">for document search index</div>
          </div>

          <div class="flow-diagram">
            <span class="flow-step">Broadcast</span>
            <span class="flow-arrow">\u2192</span>
            <span class="flow-step">Bids</span>
            <span class="flow-arrow">\u2192</span>
            <span class="flow-step">Select</span>
            <span class="flow-arrow">\u2192</span>
            <span class="flow-step">Pay</span>
            <span class="flow-arrow">\u2192</span>
            <span class="flow-step">Execute</span>
          </div>

          <div class="config-group">
            <label>Task Type</label>
            <select id="taskType">
              <option value="embeddings">Embeddings</option>
              <option value="inference">Inference (Tokens)</option>
            </select>
          </div>

          <div class="config-group">
            <label>Quantity</label>
            <input type="number" id="quantity" value="50000" placeholder="50000">
          </div>

          <div class="config-group">
            <label>Budget Constraints</label>
            <div class="config-row">
              <input type="number" id="maxBudget" value="100" placeholder="Max Budget ($)">
              <input type="number" id="maxLatency" value="10000" placeholder="Max Latency (ms)">
            </div>
          </div>

          <button class="run-btn" id="runBtn" onclick="broadcast()">
            <span>\ud83d\udce1</span> Broadcast Request
          </button>
        </div>
      </div>
    </div>

    <footer>
      <span>// Agents participating in an economy</span>
      <a href="https://tempo-demos.vercel.app/">All Demos &larr;</a>
    </footer>
  </div>

  <script>
    const providersList = document.getElementById('providersList');
    const feed = document.getElementById('feed');
    const runBtn = document.getElementById('runBtn');

    // Provider data from server
    const providers = ${JSON.stringify(
      PROVIDER_AGENTS.map((p) => ({
        id: p.id,
        ...p.getCapabilities(),
      }))
    )};

    let providerStates = {};

    function renderProviders() {
      providersList.innerHTML = providers.map(p => {
        const state = providerStates[p.id] || 'idle';
        return \`
          <div class="provider-card \${state}" data-id="\${p.id}">
            <div class="provider-header">
              <div>
                <div class="provider-name">\${p.name}</div>
                <div class="provider-model">\${p.model}</div>
              </div>
              <div class="provider-status \${state}">
                \${state === 'idle' ? 'Ready' : state === 'bidding' ? 'Bidding...' : 'Selected'}
              </div>
            </div>
            <div class="provider-specs">
              <span>\ud83c\udfae \${p.gpu}</span>
              <span>\ud83d\udccd \${p.region}</span>
              <span>\u2b50 \${p.rating}</span>
            </div>
            <div class="provider-pricing">
              <div class="provider-price">$\${p.pricePerEmbedding.toFixed(5)}/embed</div>
              <div class="provider-sla">\${p.sla.maxLatencyMs}ms max</div>
            </div>
          </div>
        \`;
      }).join('');
    }

    function updateProviderState(id, state) {
      providerStates[id] = state;
      renderProviders();
    }

    function resetProviderStates() {
      providerStates = {};
      renderProviders();
    }

    function addEvent(event) {
      const empty = feed.querySelector('.empty-state');
      if (empty) empty.remove();
      const loading = feed.querySelector('.loading-state');
      if (loading) loading.remove();

      const div = document.createElement('div');
      div.className = 'event';

      if (event.type === 'phase') {
        div.innerHTML = \`<div class="event-phase">\${event.title}</div>\`;
      } else if (event.type === 'broadcast') {
        div.innerHTML = \`
          <div class="event-card buyer">
            <div class="event-header">
              <span class="event-agent buyer">\${event.agentName || 'Buyer'}</span>
            </div>
            <div class="event-title">\${event.title}</div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'bid') {
        updateProviderState(event.data?.providerId, 'bidding');
        div.innerHTML = \`
          <div class="event-card provider">
            <div class="event-header">
              <span class="event-agent provider">\${event.agentName}</span>
            </div>
            <div class="event-title">\${event.title}</div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'selection') {
        resetProviderStates();
        updateProviderState(event.data?.selected?.providerId, 'selected');
        div.innerHTML = \`
          <div class="event-card buyer">
            <div class="event-header">
              <span class="event-agent buyer">\${event.agentName}</span>
            </div>
            <div class="event-title">\${event.title}</div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'quote' || event.type === 'access' || event.type === 'job') {
        div.innerHTML = \`
          <div class="event-card provider">
            <div class="event-header">
              <span class="event-agent provider">\${event.agentName}</span>
            </div>
            <div class="event-title">\${event.title}</div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'payment') {
        const status = event.data?.status === 'confirmed' ? 'CONFIRMED' : 'DEMO';
        const payTxHash = event.data?.txHash || '';
        div.innerHTML = \`
          <div class="event-payment">
            <div class="payment-amount">\${parseFloat(event.data?.amount || 0).toFixed(2)} pathUSD</div>
            <div class="payment-label">Payment Sent via Tempo</div>
            <div class="payment-status">\${status}</div>
            \${payTxHash ? '<div class="payment-explorer"><a href="https://explore.tempo.xyz/tx/' + payTxHash + '" target="_blank">View on Tempo Explorer \\u2192</a></div>' : ''}
          </div>
        \`;
      } else if (event.type === 'complete') {
        div.innerHTML = \`
          <div class="event-complete">
            <div class="complete-icon">\u2705</div>
            <div class="complete-title">\${event.title}</div>
            <div class="complete-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'error') {
        div.innerHTML = \`<div class="event-error">\u2717 \${event.message}</div>\`;
      } else if (event.type === 'info' || event.type === 'evaluation') {
        const agentClass = event.agent || 'system';
        div.innerHTML = \`
          <div class="event-card \${agentClass}">
            <div class="event-header">
              <span class="event-agent \${agentClass}">\${event.agentName || event.agent || 'System'}</span>
            </div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      }

      feed.appendChild(div);
      feed.scrollTop = feed.scrollHeight;
    }

    function showLoading() {
      const empty = feed.querySelector('.empty-state');
      if (empty) empty.remove();

      const div = document.createElement('div');
      div.className = 'loading-state';
      div.innerHTML = \`
        <div class="loading-spinner"></div>
        <div class="loading-text">Broadcasting to marketplace...</div>
      \`;
      feed.appendChild(div);
    }

    async function broadcast() {
      const taskType = document.getElementById('taskType').value;
      const quantity = parseInt(document.getElementById('quantity').value) || 50000;
      const maxBudget = parseFloat(document.getElementById('maxBudget').value) || 100;
      const maxLatency = parseInt(document.getElementById('maxLatency').value) || 10000;

      runBtn.disabled = true;
      feed.innerHTML = '';
      resetProviderStates();
      showLoading();

      try {
        const res = await fetch('/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ taskType, quantity, maxBudget, maxLatency })
        });
        const events = await res.json();

        feed.innerHTML = '';

        for (const event of events) {
          addEvent(event);
          await new Promise(r => setTimeout(r, 120));
        }
      } catch (err) {
        feed.innerHTML = '';
        addEvent({ type: 'error', message: 'Failed to run: ' + err.message });
      }

      runBtn.disabled = false;
    }

    // Update request display
    function updateRequestDisplay() {
      const taskType = document.getElementById('taskType').value;
      const quantity = parseInt(document.getElementById('quantity').value) || 50000;
      const text = taskType === 'embeddings'
        ? \`\${quantity.toLocaleString()} Embeddings\`
        : \`\${quantity.toLocaleString()} Tokens\`;
      document.getElementById('requestText').textContent = text;
    }

    document.getElementById('taskType').addEventListener('change', updateRequestDisplay);
    document.getElementById('quantity').addEventListener('input', updateRequestDisplay);

    // Initial render
    renderProviders();
  </script>
</body>
</html>`;
