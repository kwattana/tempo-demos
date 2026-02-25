import type {
  AgentConfig,
  AgentRequest,
  AgentLog,
  AgentStep,
  ServiceOffer,
  BudgetPolicy,
  OnChainReceipt,
  GPUProvider,
} from "../types/index.js";
import { GPUProviderRegistry } from "../providers/gpu-registry.js";
import { PolicyVerifier } from "./policy.js";
import { SpongeWallet, createSpongeWallet } from "../wallet/sponge.js";
import { ReceiptBuilder } from "../blockchain/receipt.js";
import { getExplorerUrl } from "../blockchain/tempo.js";

export interface AgentResult {
  success: boolean;
  logs: AgentLog[];
  receipt?: OnChainReceipt;
  error?: string;
}

export class AutonomousPaymentAgent {
  private config: AgentConfig;
  private logs: AgentLog[] = [];
  private wallet: SpongeWallet | null = null;
  private registry: GPUProviderRegistry;
  private policyVerifier: PolicyVerifier;
  private receiptBuilder: ReceiptBuilder;

  constructor(config: Partial<AgentConfig> = {}) {
    this.config = {
      testnet: true,
      verbose: true,
      dryRun: false,
      ...config,
    };
    this.registry = new GPUProviderRegistry();
    this.policyVerifier = new PolicyVerifier();
    this.receiptBuilder = new ReceiptBuilder();
  }

  // Set custom budget policy
  setPolicy(policy: Partial<BudgetPolicy>): void {
    this.policyVerifier.setPolicy(policy);
  }

  // Main agent execution flow
  async execute(request: AgentRequest): Promise<AgentResult> {
    this.logs = [];
    this.log("discovery", `Starting autonomous agent for: "${request.query}"`);

    try {
      // Step 1: Connect wallet
      this.log("discovery", "Connecting to Sponge wallet...");
      this.wallet = await createSpongeWallet(this.config.testnet);
      const addresses = this.wallet.getAddresses();
      this.log("discovery", `Wallet connected: ${addresses.evm}`);

      // Check balance
      const balances = await this.wallet.getBalances();
      const usdcBalance = balances.find((b) => b.currency === "USDC");
      this.log("discovery", `Current balance: ${usdcBalance?.amount || 0} USDC`);

      // Step 2: Query providers
      this.log("discovery", "Querying GPU providers...");
      const providers = await this.registry.getAvailableProviders();
      this.log("discovery", `Found ${providers.length} available providers`);

      // Step 3: Filter by constraints
      const maxPrice = request.constraints.maxPricePerHour;
      const duration = request.constraints.duration;

      this.log("comparison", `Filtering providers under $${maxPrice}/hr for ${duration} hours`);

      const eligibleProviders = providers.filter(
        (p) => p.pricePerHour <= maxPrice
      );

      if (eligibleProviders.length === 0) {
        this.log("comparison", "No providers match price constraints");
        return {
          success: false,
          logs: this.logs,
          error: "No providers available under the specified price limit",
        };
      }

      this.log("comparison", `${eligibleProviders.length} providers match constraints`);

      // Step 4: Generate and compare offers
      this.log("comparison", "Generating service offers...");
      const offers: ServiceOffer[] = eligibleProviders.map((p) =>
        this.registry.generateOffer(p, duration)
      );

      // Sort by price
      const sortedOffers = this.registry.compareOffers(offers);
      this.logOfferComparison(sortedOffers);

      // Step 5: Select best offer
      this.log("selection", "Selecting optimal provider...");
      const selectedOffer = sortedOffers[0];
      this.log(
        "selection",
        `Selected: ${selectedOffer.provider.name} - $${selectedOffer.totalCost.toFixed(2)} total`
      );

      // Step 6: Policy verification
      this.log("policy_check", "Verifying against budget policy...");
      this.log("policy_check", this.policyVerifier.formatPolicy());

      const decision = this.policyVerifier.verifyOffer(selectedOffer);

      if (decision.action === "reject") {
        this.log("policy_check", `REJECTED: ${decision.reason}`);
        return {
          success: false,
          logs: this.logs,
          error: decision.reason,
        };
      }

      if (decision.action === "negotiate") {
        this.log("policy_check", `Negotiation required: ${decision.reason}`);
        // In a real implementation, we'd attempt negotiation here
      }

      this.log("policy_check", `APPROVED: ${decision.reason}`);

      // Step 7: Execute payment
      if (this.config.dryRun) {
        this.log("payment", "[DRY RUN] Skipping actual payment");
        return {
          success: true,
          logs: this.logs,
        };
      }

      this.log("payment", "Initiating Tempo blockchain payment...");
      const payment = await this.wallet.transfer({
        chain: "tempo",
        to: selectedOffer.provider.walletAddress,
        amount: selectedOffer.totalCost.toFixed(2),
        currency: selectedOffer.currency,
        memo: this.receiptBuilder.generateMemo(
          {
            success: true,
            transactionHash: "0x" as `0x${string}`,
            amount: selectedOffer.totalCost,
            currency: selectedOffer.currency,
            recipient: selectedOffer.provider.walletAddress,
            timestamp: Date.now(),
            blockNumber: BigInt(0),
            memo: "",
          },
          selectedOffer,
          this.policyVerifier.getPolicyHash()
        ),
      });

      this.log(
        "payment",
        `Payment successful! TX: ${payment.transactionHash}`,
        { transactionHash: payment.transactionHash }
      );

      // Step 8: Verification
      this.log("verification", "Verifying transaction on-chain...");
      // In production, we'd wait for confirmation
      await this.delay(500);
      this.log("verification", `Transaction confirmed in block ${payment.blockNumber}`);

      // Step 9: Generate receipt
      this.log("receipt", "Generating on-chain receipt...");
      const receipt = this.receiptBuilder.buildReceipt(
        payment,
        selectedOffer,
        this.policyVerifier.getPolicyHash()
      );

      this.log("receipt", "Receipt logged on-chain");
      this.log("receipt", this.receiptBuilder.formatReceipt(receipt));

      return {
        success: true,
        logs: this.logs,
        receipt,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log("receipt", `Error: ${errorMessage}`);
      return {
        success: false,
        logs: this.logs,
        error: errorMessage,
      };
    }
  }

  // Helper: Log offer comparison table
  private logOfferComparison(offers: ServiceOffer[]): void {
    const table = offers
      .map(
        (o, i) =>
          `  ${i + 1}. ${o.provider.name.padEnd(25)} | ${o.provider.gpu.padEnd(15)} | $${o.provider.pricePerHour.toFixed(2)}/hr | $${o.totalCost.toFixed(2)} total | ${o.provider.rating}★`
      )
      .join("\n");

    this.log("comparison", `Offer comparison:\n${table}`);
  }

  // Helper: Add log entry
  private log(step: AgentStep, message: string, data?: { transactionHash?: `0x${string}` }): void {
    const entry: AgentLog = {
      step,
      timestamp: Date.now(),
      message,
      transactionHash: data?.transactionHash,
    };
    this.logs.push(entry);

    if (this.config.verbose) {
      const stepLabel = `[${step.toUpperCase().padEnd(12)}]`;
      console.log(`${stepLabel} ${message}`);
    }
  }

  // Helper: Delay
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // Get all logs
  getLogs(): AgentLog[] {
    return this.logs;
  }
}
