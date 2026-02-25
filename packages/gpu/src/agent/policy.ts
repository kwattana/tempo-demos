import type { BudgetPolicy, ServiceOffer, AgentDecision } from "../types/index.js";
import { createHash } from "crypto";

// Default budget policy for autonomous agents
export const DEFAULT_POLICY: BudgetPolicy = {
  maxPricePerHour: 50, // $50/hr max
  maxTotalSpend: 500, // $500 total max
  allowedCurrencies: ["USDC", "USDT"],
  minProviderRating: 4.0,
  requiredRegions: undefined, // any region allowed
};

export class PolicyVerifier {
  private policy: BudgetPolicy;

  constructor(policy: BudgetPolicy = DEFAULT_POLICY) {
    this.policy = policy;
  }

  // Update policy
  setPolicy(policy: Partial<BudgetPolicy>): void {
    this.policy = { ...this.policy, ...policy };
  }

  // Get current policy
  getPolicy(): BudgetPolicy {
    return this.policy;
  }

  // Generate deterministic hash of policy for on-chain reference
  getPolicyHash(): string {
    const policyString = JSON.stringify(this.policy);
    return createHash("sha256").update(policyString).digest("hex").slice(0, 16);
  }

  // Verify an offer against policy constraints
  verifyOffer(offer: ServiceOffer): AgentDecision {
    const violations: string[] = [];

    // Check price per hour
    if (offer.provider.pricePerHour > this.policy.maxPricePerHour) {
      violations.push(
        `Price $${offer.provider.pricePerHour}/hr exceeds max $${this.policy.maxPricePerHour}/hr`
      );
    }

    // Check total spend
    if (offer.totalCost > this.policy.maxTotalSpend) {
      violations.push(
        `Total cost $${offer.totalCost} exceeds max $${this.policy.maxTotalSpend}`
      );
    }

    // Check currency
    if (!this.policy.allowedCurrencies.includes(offer.currency)) {
      violations.push(
        `Currency ${offer.currency} not in allowed list: ${this.policy.allowedCurrencies.join(", ")}`
      );
    }

    // Check provider rating
    if (offer.provider.rating < this.policy.minProviderRating) {
      violations.push(
        `Provider rating ${offer.provider.rating} below minimum ${this.policy.minProviderRating}`
      );
    }

    // Check region if required
    if (
      this.policy.requiredRegions &&
      !this.policy.requiredRegions.includes(offer.provider.region)
    ) {
      violations.push(
        `Region ${offer.provider.region} not in allowed regions: ${this.policy.requiredRegions.join(", ")}`
      );
    }

    // Generate decision
    if (violations.length === 0) {
      return {
        action: "approve",
        reason: "All policy constraints satisfied",
        selectedOffer: offer,
      };
    }

    // Check if we can negotiate (only minor violations)
    const canNegotiate =
      violations.length === 1 &&
      violations[0].includes("Price") &&
      offer.provider.pricePerHour <= this.policy.maxPricePerHour * 1.2; // Within 20%

    if (canNegotiate) {
      return {
        action: "negotiate",
        reason: `Minor violation: ${violations[0]}. Attempting negotiation.`,
        counterOffer: {
          totalCost: this.policy.maxPricePerHour * offer.hours,
        },
      };
    }

    return {
      action: "reject",
      reason: `Policy violations: ${violations.join("; ")}`,
    };
  }

  // Verify multiple offers and return best valid option
  findBestValidOffer(offers: ServiceOffer[]): {
    decision: AgentDecision;
    allDecisions: AgentDecision[];
  } {
    const allDecisions = offers.map((offer) => this.verifyOffer(offer));

    // Find approved offers
    const approved = allDecisions.filter((d) => d.action === "approve");
    if (approved.length > 0) {
      // Return cheapest approved offer
      const best = approved.sort(
        (a, b) => a.selectedOffer!.totalCost - b.selectedOffer!.totalCost
      )[0];
      return { decision: best, allDecisions };
    }

    // Try negotiation if available
    const negotiable = allDecisions.filter((d) => d.action === "negotiate");
    if (negotiable.length > 0) {
      return { decision: negotiable[0], allDecisions };
    }

    // All rejected
    return {
      decision: {
        action: "reject",
        reason: "No offers satisfy policy constraints",
      },
      allDecisions,
    };
  }

  // Format policy as human-readable string
  formatPolicy(): string {
    return `
Budget Policy:
  - Max price/hour: $${this.policy.maxPricePerHour}
  - Max total spend: $${this.policy.maxTotalSpend}
  - Allowed currencies: ${this.policy.allowedCurrencies.join(", ")}
  - Min provider rating: ${this.policy.minProviderRating}
  - Required regions: ${this.policy.requiredRegions?.join(", ") || "Any"}
  - Policy hash: ${this.getPolicyHash()}
`.trim();
  }
}

// Export default verifier
export const policyVerifier = new PolicyVerifier();
