import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { PaymentResult } from "../types/index.js";

const MCP_SERVER_URL = "https://api.wallet.paysponge.com/mcp";

export interface SpongeMCPConfig {
  accessToken: string;
  testnet?: boolean;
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

export class SpongeMCPWallet {
  private client: Client;
  private transport: StreamableHTTPClientTransport;
  private connected: boolean = false;
  private testnet: boolean;
  private address: `0x${string}` | null = null;
  private accessToken: string;

  constructor(config: SpongeMCPConfig) {
    this.accessToken = config.accessToken;
    this.testnet = config.testnet ?? true;

    // Create MCP client
    this.client = new Client(
      { name: "tempo-sponge-agent", version: "1.0.0" },
      { capabilities: { tools: {} } }
    );

    // Create Streamable HTTP transport with OAuth Bearer token
    this.transport = new StreamableHTTPClientTransport(new URL(MCP_SERVER_URL), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      },
    });
  }

  // Connect to Sponge MCP server
  async connect(): Promise<void> {
    console.log("  Connecting to Sponge MCP server...");
    console.log(`  ${this.testnet ? "Testnet" : "Mainnet"} mode`);

    await this.client.connect(this.transport);
    this.connected = true;

    // List available tools
    const tools = await this.client.listTools();
    console.log(`  Available MCP tools: ${tools.tools.map(t => t.name).join(", ")}`);

    // Get wallet address by calling get_balance
    const result = await this.callTool("get_balance", {});
    const data = result as { tempo?: { address?: string } };

    if (data?.tempo?.address) {
      this.address = data.tempo.address as `0x${string}`;
      console.log(`  Connected via MCP: ${this.address}`);
    } else {
      throw new Error("Could not retrieve wallet address from MCP");
    }
  }

  // Call an MCP tool
  private async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (!this.connected) {
      throw new Error("MCP client not connected");
    }

    const result = await this.client.callTool({ name, arguments: args });

    // Parse the result content
    if (result.content && Array.isArray(result.content)) {
      const textContent = result.content.find((c) => c.type === "text");
      if (textContent && "text" in textContent) {
        try {
          return JSON.parse(textContent.text);
        } catch {
          return textContent.text;
        }
      }
    }

    return result;
  }

  // Get wallet addresses
  getAddresses(): { evm: `0x${string}` } {
    if (!this.connected || !this.address) {
      throw new Error("Wallet not connected");
    }
    return { evm: this.address };
  }

  // Get Tempo balances via MCP
  async getBalances(): Promise<WalletBalance[]> {
    if (!this.connected) {
      throw new Error("Wallet not connected");
    }

    const result = await this.callTool("get_balance", {});
    const data = result as { tempo?: { balances?: Array<{ token: string; amount: string }> } };

    const balances: WalletBalance[] = [];

    if (data?.tempo?.balances) {
      for (const bal of data.tempo.balances) {
        balances.push({
          chain: "tempo",
          currency: bal.token,
          amount: bal.amount,
          usdValue: parseFloat(bal.amount),
        });
      }
    }

    return balances;
  }

  // Check sufficient balance
  async hasSufficientBalance(amount: number, currency: string): Promise<boolean> {
    const balances = await this.getBalances();
    const balance = balances.find(
      (b) => b.chain === "tempo" && b.currency.toLowerCase() === currency.toLowerCase()
    );
    return balance ? parseFloat(balance.amount) >= amount : false;
  }

  // Execute payment transfer via MCP
  async transfer(params: TransferParams): Promise<PaymentResult> {
    if (!this.connected) {
      throw new Error("Wallet not connected");
    }

    console.log(`  Initiating MCP transfer: ${params.amount} ${params.currency} to ${params.to}`);

    const result = await this.callTool("evm_transfer", {
      chain: "tempo",
      to: params.to,
      amount: params.amount,
      currency: params.currency,
    });

    const data = result as {
      transactionHash?: string;
      hash?: string;
      blockNumber?: number;
    };

    const txHash = (data?.transactionHash || data?.hash || "") as `0x${string}`;
    const timestamp = Date.now();

    console.log(`  MCP transaction submitted: ${txHash}`);

    return {
      success: true,
      transactionHash: txHash,
      amount: parseFloat(params.amount),
      currency: params.currency,
      recipient: params.to,
      timestamp,
      blockNumber: BigInt(data?.blockNumber || 0),
      memo: params.memo || "",
    };
  }

  // Request testnet funds via MCP
  async requestFaucet(): Promise<{ success: boolean; amount: string; balance?: string }> {
    console.log("  Requesting testnet funds via MCP...");

    const result = await this.callTool("request_tempo_faucet", {});
    const data = result as { amount?: string; balance?: string; success?: boolean };

    return {
      success: data?.success ?? true,
      amount: data?.amount || "1000000 pathUSD",
      balance: data?.balance,
    };
  }

  // Get available MCP tools
  async listTools(): Promise<string[]> {
    const result = await this.client.listTools();
    return result.tools.map((t) => t.name);
  }

  // Disconnect
  async disconnect(): Promise<void> {
    await this.client.close();
    this.connected = false;
    this.address = null;
  }
}

// Factory function
export async function createSpongeMCPWallet(accessToken: string, testnet: boolean = true): Promise<SpongeMCPWallet> {
  const wallet = new SpongeMCPWallet({ accessToken, testnet });
  await wallet.connect();
  return wallet;
}
