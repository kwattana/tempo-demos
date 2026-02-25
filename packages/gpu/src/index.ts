#!/usr/bin/env bun

// Tempo x Sponge Autonomous Payment Agent
// Main entry point

export { AutonomousPaymentAgent } from "./agent/autonomous-agent.js";
export { PolicyVerifier, DEFAULT_POLICY } from "./agent/policy.js";
export { SpongeWallet, createSpongeWallet } from "./wallet/sponge.js";
export { GPUProviderRegistry, gpuRegistry } from "./providers/gpu-registry.js";
export { ReceiptBuilder, receiptBuilder } from "./blockchain/receipt.js";
export {
  tempoTestnet,
  tempoPublicClient,
  TEMPO_USDC,
  getExplorerUrl,
  waitForTransaction,
} from "./blockchain/tempo.js";
export * from "./types/index.js";

// CLI entry point
import { AutonomousPaymentAgent } from "./agent/autonomous-agent.js";
import type { AgentRequest } from "./types/index.js";

async function main() {
  const args = process.argv.slice(2);

  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  if (args.includes("--demo")) {
    // Run the visual demo
    const { default: runDemo } = await import("./demo.js");
    return;
  }

  // Parse CLI arguments
  const maxPrice = parseFloat(getArg(args, "--max-price") || "50");
  const duration = parseInt(getArg(args, "--duration") || "6", 10);
  const dryRun = args.includes("--dry-run");
  const verbose = !args.includes("--quiet");

  console.log("\nTempo x Sponge Autonomous Payment Agent\n");
  console.log("Configuration:");
  console.log(`  Max price: $${maxPrice}/hr`);
  console.log(`  Duration: ${duration} hours`);
  console.log(`  Dry run: ${dryRun}`);
  console.log(`  Network: Tempo Testnet\n`);

  const agent = new AutonomousPaymentAgent({
    testnet: true,
    verbose,
    dryRun,
  });

  agent.setPolicy({
    maxPricePerHour: maxPrice,
    maxTotalSpend: maxPrice * duration * 2, // Allow up to 2x expected cost
  });

  const request: AgentRequest = {
    query: `Book the cheapest GPU instance under $${maxPrice}/hr for ${duration} hours`,
    serviceType: "gpu",
    constraints: {
      maxPricePerHour: maxPrice,
      duration,
    },
  };

  const result = await agent.execute(request);

  if (result.success) {
    console.log("\n✓ Agent completed successfully!");
    if (result.receipt) {
      console.log(`  Transaction: ${result.receipt.transactionHash}`);
      console.log(`  Amount: ${result.receipt.amount} ${result.receipt.currency}`);
    }
  } else {
    console.log(`\n✗ Agent failed: ${result.error}`);
  }
}

function getArg(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index !== -1 && index + 1 < args.length) {
    return args[index + 1];
  }
  return undefined;
}

function printHelp(): void {
  console.log(`
Tempo x Sponge Autonomous Payment Agent

Usage:
  bun run src/index.ts [options]

Options:
  --demo              Run the visual demo
  --max-price <n>     Maximum price per hour in USD (default: 50)
  --duration <n>      Rental duration in hours (default: 6)
  --dry-run           Simulate without executing payment
  --quiet             Suppress verbose output
  --help, -h          Show this help message

Examples:
  bun run src/index.ts --demo
  bun run src/index.ts --max-price 25 --duration 4
  bun run src/index.ts --dry-run --max-price 100 --duration 12
`);
}

main().catch(console.error);
