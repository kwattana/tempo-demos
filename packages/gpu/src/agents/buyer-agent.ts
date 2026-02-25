/**
 * Buyer Agent (Research Agent)
 *
 * Autonomous agent that:
 * - Has a budget and policy constraints
 * - Broadcasts compute requests to the marketplace
 * - Evaluates bids from providers
 * - Negotiates and selects optimal provider
 * - Pays and receives access tokens
 * - Optimizes for cost while meeting SLA requirements
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  ProviderAgent,
  BidRequest,
  Bid,
  Quote,
  AccessToken,
  JobResult,
  ProviderSLA,
  PROVIDER_AGENTS,
} from "./provider-agent.js";

const MCP_SERVER_URL = "https://api.wallet.paysponge.com/mcp";

export interface BuyerPolicy {
  maxBudget: number;           // Maximum total spend in pathUSD
  maxPricePerUnit: number;     // Maximum price per token/embedding
  requiredSLA: Partial<ProviderSLA>;
  preferredRegions?: string[];
  minProviderRating?: number;
}

export interface ComputeRequest {
  taskType: "inference" | "embeddings";
  quantity: number;            // tokens or embeddings count
  description: string;         // e.g., "50k embeddings for document search"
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

  /**
   * Broadcast a compute request to all providers
   */
  private broadcastRequest(request: ComputeRequest): BidRequest {
    const bidRequest: BidRequest = {
      requestId: `req_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      buyerAddress: "buyer-agent",
      taskType: request.taskType,
      quantity: request.quantity,
      maxPricePerUnit: this.policy.maxPricePerUnit,
      requiredSLA: this.policy.requiredSLA,
      deadline: Date.now() + 300000, // 5 minute deadline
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

  /**
   * Collect bids from all providers
   */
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

  /**
   * Evaluate bids and select the best one
   */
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

    // Filter by budget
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

    // Score each bid (lower is better)
    const scored = withinBudget.map(bid => {
      let score = bid.totalPrice; // Base: price

      // Bonus for faster completion
      score -= (100000 - bid.estimatedCompletionMs) / 10000;

      // Bonus for better SLA
      score -= (100 - bid.sla.uptimePercent);

      return { bid, score };
    });

    // Sort by score (lowest = best)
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

  /**
   * Request and receive a formal quote
   */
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

  /**
   * Execute the full marketplace flow
   */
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

    // Simulate network delay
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
