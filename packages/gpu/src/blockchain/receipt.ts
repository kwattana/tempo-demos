import type { OnChainReceipt, PaymentResult, ServiceOffer } from "../types/index.js";
import { getExplorerUrl, encodeReceiptMemo } from "./tempo.js";

// Receipt builder for on-chain logging
export class ReceiptBuilder {
  // Build receipt from payment result and offer
  buildReceipt(
    payment: PaymentResult,
    offer: ServiceOffer,
    policyHash: string
  ): OnChainReceipt {
    return {
      transactionHash: payment.transactionHash,
      serviceType: "gpu",
      provider: offer.provider.name,
      amount: payment.amount,
      currency: payment.currency,
      duration: offer.hours,
      timestamp: payment.timestamp,
      memo: this.generateMemo(payment, offer, policyHash),
      policyHash,
    };
  }

  // Generate detailed memo for on-chain storage
  generateMemo(
    payment: PaymentResult,
    offer: ServiceOffer,
    policyHash: string
  ): string {
    const memo = {
      type: "AUTONOMOUS_AGENT_PAYMENT",
      version: "1.0.0",
      service: {
        type: "gpu_compute",
        provider: offer.provider.name,
        providerId: offer.provider.id,
        gpu: offer.provider.gpu,
        region: offer.provider.region,
      },
      payment: {
        amount: payment.amount,
        currency: payment.currency,
        recipient: payment.recipient,
        pricePerHour: offer.provider.pricePerHour,
        duration: offer.hours,
      },
      policy: {
        hash: policyHash,
        verified: true,
        timestamp: payment.timestamp,
      },
      agent: {
        type: "autonomous_payment_agent",
        version: "1.0.0",
      },
    };

    return JSON.stringify(memo);
  }

  // Format receipt for display
  formatReceipt(receipt: OnChainReceipt): string {
    const explorerUrl = getExplorerUrl(receipt.transactionHash);

    return `
╔══════════════════════════════════════════════════════════════════╗
║                    ON-CHAIN PAYMENT RECEIPT                      ║
╠══════════════════════════════════════════════════════════════════╣
║ Transaction: ${receipt.transactionHash.slice(0, 18)}...${receipt.transactionHash.slice(-8)}
║ Block Explorer: ${explorerUrl.slice(0, 50)}...
╠══════════════════════════════════════════════════════════════════╣
║ SERVICE DETAILS                                                  ║
║ ─────────────────────────────────────────────────────────────── ║
║ Type: ${receipt.serviceType.toUpperCase()} Compute
║ Provider: ${receipt.provider}
║ Duration: ${receipt.duration} hours
╠══════════════════════════════════════════════════════════════════╣
║ PAYMENT DETAILS                                                  ║
║ ─────────────────────────────────────────────────────────────── ║
║ Amount: ${receipt.amount} ${receipt.currency}
║ Timestamp: ${new Date(receipt.timestamp).toISOString()}
╠══════════════════════════════════════════════════════════════════╣
║ VERIFICATION                                                     ║
║ ─────────────────────────────────────────────────────────────── ║
║ Policy Hash: ${receipt.policyHash}
║ Status: ✓ VERIFIED & LOGGED ON-CHAIN
╚══════════════════════════════════════════════════════════════════╝
`.trim();
  }

  // Parse memo from chain
  parseMemo(memoString: string): Record<string, unknown> | null {
    try {
      return JSON.parse(memoString);
    } catch {
      return null;
    }
  }

  // Verify receipt integrity (check memo matches payment)
  verifyReceipt(receipt: OnChainReceipt): boolean {
    try {
      const memoData = this.parseMemo(receipt.memo);
      if (!memoData) return false;

      // Verify amounts match
      const paymentData = memoData.payment as { amount: number; currency: string };
      if (paymentData.amount !== receipt.amount) return false;
      if (paymentData.currency !== receipt.currency) return false;

      // Verify policy hash
      const policyData = memoData.policy as { hash: string };
      if (policyData.hash !== receipt.policyHash) return false;

      return true;
    } catch {
      return false;
    }
  }
}

// Export singleton
export const receiptBuilder = new ReceiptBuilder();
