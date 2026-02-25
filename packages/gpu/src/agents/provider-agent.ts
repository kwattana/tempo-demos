/**
 * Provider Agent
 *
 * Autonomous agent that:
 * - Advertises compute capacity and pricing
 * - Responds to bid requests with quotes
 * - Accepts payments and issues access tokens
 * - Runs inference jobs
 */

export interface ProviderSLA {
  maxLatencyMs: number;        // Max response latency
  uptimePercent: number;       // Guaranteed uptime
  throughputTokensPerSec: number; // Tokens per second
  maxConcurrentJobs: number;
}

export interface ProviderCapabilities {
  id: string;
  name: string;
  model: string;              // e.g., "llama-3.1-70b", "mistral-7b"
  gpu: string;
  vram: string;
  region: string;

  // Pricing
  pricePerMillionTokens: number;  // in pathUSD
  pricePerEmbedding: number;      // per 1k embeddings
  minJobSize: number;             // Minimum tokens

  // SLA
  sla: ProviderSLA;

  // Wallet
  walletAddress: string;

  // Status
  available: boolean;
  currentLoad: number;  // 0-100%
  rating: number;       // 1-5
}

export interface BidRequest {
  requestId: string;
  buyerAddress: string;
  taskType: "inference" | "embeddings";
  quantity: number;  // tokens or embeddings count
  maxPricePerUnit: number;
  requiredSLA: Partial<ProviderSLA>;
  deadline: number;  // timestamp
}

export interface Bid {
  bidId: string;
  requestId: string;
  providerId: string;
  providerName: string;

  // Pricing
  pricePerUnit: number;
  totalPrice: number;
  currency: "pathUSD";

  // Commitment
  sla: ProviderSLA;
  estimatedCompletionMs: number;

  // Validity
  validUntil: number;
  walletAddress: string;
}

export interface Quote {
  quoteId: string;
  bidId: string;
  providerId: string;

  // Terms
  totalPrice: number;
  currency: "pathUSD";
  taskType: "inference" | "embeddings";
  quantity: number;

  // Contract
  slaCommitment: ProviderSLA;
  refundPolicy: string;

  // Payment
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

  /**
   * Check if this provider can fulfill a bid request
   */
  canFulfill(request: BidRequest): boolean {
    if (!this.capabilities.available) return false;
    if (this.capabilities.currentLoad > 90) return false;

    // Check SLA requirements
    if (request.requiredSLA.maxLatencyMs &&
        this.capabilities.sla.maxLatencyMs > request.requiredSLA.maxLatencyMs) {
      return false;
    }
    if (request.requiredSLA.throughputTokensPerSec &&
        this.capabilities.sla.throughputTokensPerSec < request.requiredSLA.throughputTokensPerSec) {
      return false;
    }

    // Check minimum job size
    if (request.quantity < this.capabilities.minJobSize) {
      return false;
    }

    return true;
  }

  /**
   * Generate a bid for a request
   */
  generateBid(request: BidRequest): Bid | null {
    if (!this.canFulfill(request)) return null;

    // Calculate price based on task type
    let pricePerUnit: number;
    if (request.taskType === "embeddings") {
      pricePerUnit = this.capabilities.pricePerEmbedding;
    } else {
      pricePerUnit = this.capabilities.pricePerMillionTokens / 1_000_000;
    }

    // Apply dynamic pricing based on load
    const loadMultiplier = 1 + (this.capabilities.currentLoad / 100) * 0.2;
    pricePerUnit *= loadMultiplier;

    // Check if within buyer's budget
    if (pricePerUnit > request.maxPricePerUnit) return null;

    const totalPrice = pricePerUnit * request.quantity;
    const estimatedCompletionMs = (request.quantity / this.capabilities.sla.throughputTokensPerSec) * 1000;

    const bid: Bid = {
      bidId: `bid_${this.id}_${Date.now()}`,
      requestId: request.requestId,
      providerId: this.id,
      providerName: this.name,
      pricePerUnit,
      totalPrice: Math.round(totalPrice * 100) / 100, // Round to 2 decimals
      currency: "pathUSD",
      sla: this.capabilities.sla,
      estimatedCompletionMs,
      validUntil: Date.now() + 60000, // Valid for 60 seconds
      walletAddress: this.capabilities.walletAddress,
    };

    this.activeBids.set(bid.bidId, bid);
    return bid;
  }

  /**
   * Issue a formal quote when selected
   */
  issueQuote(bidId: string): Quote | null {
    const bid = this.activeBids.get(bidId);
    if (!bid || Date.now() > bid.validUntil) return null;

    const quote: Quote = {
      quoteId: `quote_${this.id}_${Date.now()}`,
      bidId,
      providerId: this.id,
      totalPrice: bid.totalPrice,
      currency: "pathUSD",
      taskType: "embeddings", // From original request
      quantity: bid.totalPrice / bid.pricePerUnit,
      slaCommitment: bid.sla,
      refundPolicy: "Full refund if SLA not met",
      paymentAddress: this.capabilities.walletAddress,
      validUntil: Date.now() + 120000, // 2 minutes to pay
    };

    this.activeQuotes.set(quote.quoteId, quote);
    return quote;
  }

  /**
   * Confirm payment received and issue access token
   */
  confirmPayment(quoteId: string, txHash: string): AccessToken | null {
    const quote = this.activeQuotes.get(quoteId);
    if (!quote) return null;

    // Generate access token
    const token = `tok_${this.id}_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    const accessToken: AccessToken = {
      token,
      endpoint: `https://api.${this.id}.compute/v1/inference`,
      expiresAt: Date.now() + 3600000, // 1 hour
      quotaRemaining: quote.quantity,
    };

    // Start tracking job
    this.jobsInProgress.set(quoteId, {
      startTime: Date.now(),
      quantity: quote.quantity,
    });

    // Clean up
    this.activeQuotes.delete(quoteId);
    this.activeBids.delete(quote.bidId);

    return accessToken;
  }

  /**
   * Simulate running the job and return results
   */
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

    // Simulate processing
    const latencyMs = job.quantity / this.capabilities.sla.throughputTokensPerSec * 1000;
    await new Promise(r => setTimeout(r, Math.min(latencyMs / 10, 500))); // Simulated delay

    const actualLatency = Date.now() - job.startTime;
    const slaViolation = actualLatency > this.capabilities.sla.maxLatencyMs;

    this.jobsInProgress.delete(quoteId);

    if (slaViolation) {
      return {
        jobId: quoteId,
        status: "refunded",
        tokensProcessed: job.quantity,
        latencyMs: actualLatency,
        refundAmount: 0.5, // 50% refund for SLA violation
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
    walletAddress: "0xAA00000000000000000000000000000000000001",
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
    walletAddress: "0xBB00000000000000000000000000000000000002",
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
    walletAddress: "0xCC00000000000000000000000000000000000003",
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
    walletAddress: "0xDD00000000000000000000000000000000000004",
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
    walletAddress: "0xEE00000000000000000000000000000000000005",
    available: true,
    currentLoad: 55,
    rating: 4.8,
  }),
];
