import { execSync } from "child_process";
import type { PaymentResult } from "../types/index.js";

// Path to the Sponge wallet CLI script
const WALLET_SCRIPT = "/Users/kenwattana/Desktop/sponge-wallet-1.0.2/scripts/wallet.mjs";

export interface SpongeWalletConfig {
  testnet: boolean;
}

export interface TransferParams {
  chain: string;
  to: `0x${string}`;
  amount: string;
  currency: string;
  memo?: string;
}

export interface WalletBalance {
  chain: string;
  currency: string;
  amount: string;
  usdValue: number;
}

interface WalletToolResult {
  status: "success" | "error";
  data?: unknown;
  error?: string;
}

// Execute a wallet CLI command
function executeWalletTool(name: string, args: Record<string, unknown> = {}): WalletToolResult {
  const cmd = `node ${WALLET_SCRIPT} ${name} '${JSON.stringify(args)}'`;
  try {
    const output = execSync(cmd, { encoding: "utf-8", timeout: 30000 });
    return JSON.parse(output);
  } catch (error: unknown) {
    const err = error as { stdout?: string; message?: string };
    if (err.stdout) {
      try {
        return JSON.parse(err.stdout);
      } catch {
        return { status: "error", error: err.stdout };
      }
    }
    return { status: "error", error: err.message || "Unknown error" };
  }
}

// Real Sponge wallet integration using CLI
export class SpongeWallet {
  private connected: boolean = false;
  private testnet: boolean;
  private address: `0x${string}` | null = null;

  constructor(config: SpongeWalletConfig) {
    this.testnet = config.testnet;
  }

  // Connect to Sponge wallet (verify auth)
  async connect(): Promise<void> {
    console.log("  Connecting to Sponge wallet...");

    // Check wallet status and get address from balance call
    const result = executeWalletTool("get_balance", { chain: "tempo" });

    if (result.status === "error") {
      throw new Error(`Failed to connect: ${result.error}`);
    }

    const data = result.data as { tempo?: { address?: string } };
    if (data?.tempo?.address) {
      this.address = data.tempo.address as `0x${string}`;
      this.connected = true;
      console.log(`  Connected: ${this.address}`);
    } else {
      throw new Error("Could not retrieve wallet address");
    }
  }

  // Get wallet addresses
  getAddresses(): { evm: `0x${string}` } {
    if (!this.connected || !this.address) {
      throw new Error("Wallet not connected");
    }
    return { evm: this.address };
  }

  // Get Tempo balances
  async getBalances(): Promise<WalletBalance[]> {
    if (!this.connected) {
      throw new Error("Wallet not connected");
    }

    const result = executeWalletTool("get_balance", { chain: "tempo" });

    if (result.status === "error") {
      throw new Error(`Failed to get balance: ${result.error}`);
    }

    const data = result.data as { tempo?: { balances?: Array<{ token: string; amount: string }> } };
    const balances: WalletBalance[] = [];

    if (data?.tempo?.balances) {
      for (const bal of data.tempo.balances) {
        balances.push({
          chain: "tempo",
          currency: bal.token,
          amount: bal.amount,
          usdValue: parseFloat(bal.amount), // pathUSD is pegged 1:1
        });
      }
    }

    return balances;
  }

  // Check if we have sufficient balance
  async hasSufficientBalance(amount: number, currency: string): Promise<boolean> {
    const balances = await this.getBalances();
    const balance = balances.find(
      (b) => b.chain === "tempo" && b.currency.toLowerCase() === currency.toLowerCase()
    );
    return balance ? parseFloat(balance.amount) >= amount : false;
  }

  // Execute payment transfer on Tempo using evm_transfer
  async transfer(params: TransferParams): Promise<PaymentResult> {
    if (!this.connected) {
      throw new Error("Wallet not connected");
    }

    console.log(`  Initiating transfer: ${params.amount} pathUSD to ${params.to}`);

    // Use evm_transfer with chain: "tempo" and currency: "pathUSD"
    const result = executeWalletTool("evm_transfer", {
      chain: "tempo",
      to: params.to,
      amount: params.amount,
      currency: "pathUSD",
    });

    if (result.status === "error") {
      throw new Error(`Transfer failed: ${result.error}`);
    }

    const data = result.data as {
      transactionHash?: string;
      hash?: string;
      blockNumber?: number;
    };

    const txHash = (data?.transactionHash || data?.hash || "") as `0x${string}`;
    const timestamp = Date.now();

    console.log(`  Transaction submitted: ${txHash}`);

    return {
      success: true,
      transactionHash: txHash,
      amount: parseFloat(params.amount),
      currency: "pathUSD",
      recipient: params.to,
      timestamp,
      blockNumber: BigInt(data?.blockNumber || 0),
      memo: params.memo || "",
    };
  }

  // Request testnet funds using request_funding
  async requestFaucet(): Promise<{ success: boolean; amount: string; balance?: string }> {
    console.log("  Requesting testnet funds from faucet...");

    // Use request_funding with chain: "tempo"
    const result = executeWalletTool("request_funding", {
      chain: "tempo",
      amount: "10",
      currency: "pathUSD",
      reason: "Autonomous agent demo - GPU compute payment",
    });

    if (result.status === "error") {
      throw new Error(`Faucet request failed: ${result.error}`);
    }

    const data = result.data as { amount?: string; balance?: string };

    return {
      success: true,
      amount: data?.amount || "10 pathUSD",
      balance: data?.balance,
    };
  }

  // Disconnect wallet
  async disconnect(): Promise<void> {
    this.connected = false;
    this.address = null;
  }
}

// Factory function to create and connect wallet
export async function createSpongeWallet(testnet: boolean = true): Promise<SpongeWallet> {
  const wallet = new SpongeWallet({ testnet });
  await wallet.connect();
  return wallet;
}
