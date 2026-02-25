import { defineChain } from "viem";
import { createPublicClient, createWalletClient, http } from "viem";
import type { OnChainReceipt } from "../types/index.js";

// Tempo Testnet (Moderato) chain definition
export const tempoTestnet = defineChain({
  id: 42431,
  name: "Tempo Testnet",
  nativeCurrency: {
    decimals: 18,
    name: "Tempo",
    symbol: "TEMPO",
  },
  rpcUrls: {
    default: {
      http: ["https://rpc.moderato.tempo.xyz"],
    },
  },
  blockExplorers: {
    default: {
      name: "Tempo Explorer",
      url: "https://explorer.moderato.tempo.xyz",
    },
  },
  testnet: true,
});

// USDC contract on Tempo testnet
export const TEMPO_USDC = {
  address: "0x1234567890abcdef1234567890abcdef12345678" as `0x${string}`, // Placeholder - use actual address
  decimals: 6,
  symbol: "USDC",
} as const;

// Create public client for reading chain state
export const tempoPublicClient = createPublicClient({
  chain: tempoTestnet,
  transport: http(),
});

// ERC20 ABI for token transfers
export const ERC20_ABI = [
  {
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    name: "transfer",
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "account", type: "address" }],
    name: "balanceOf",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [],
    name: "decimals",
    outputs: [{ name: "", type: "uint8" }],
    stateMutability: "view",
    type: "function",
  },
] as const;

// Receipt memo encoder - encodes receipt data as hex for on-chain storage
export function encodeReceiptMemo(receipt: Omit<OnChainReceipt, "transactionHash">): string {
  const memoData = {
    type: "AGENT_PAYMENT_RECEIPT",
    version: "1.0",
    service: receipt.serviceType,
    provider: receipt.provider,
    amount: receipt.amount,
    currency: receipt.currency,
    duration: receipt.duration,
    timestamp: receipt.timestamp,
    policy: receipt.policyHash,
  };

  return JSON.stringify(memoData);
}

// Decode receipt memo from on-chain data
export function decodeReceiptMemo(memo: string): Omit<OnChainReceipt, "transactionHash"> | null {
  try {
    const data = JSON.parse(memo);
    if (data.type !== "AGENT_PAYMENT_RECEIPT") return null;

    return {
      serviceType: data.service,
      provider: data.provider,
      amount: data.amount,
      currency: data.currency,
      duration: data.duration,
      timestamp: data.timestamp,
      memo: memo,
      policyHash: data.policy,
    };
  } catch {
    return null;
  }
}

// Get transaction receipt with memo
export async function getTransactionWithMemo(txHash: `0x${string}`) {
  const receipt = await tempoPublicClient.getTransactionReceipt({ hash: txHash });
  const tx = await tempoPublicClient.getTransaction({ hash: txHash });

  return {
    receipt,
    transaction: tx,
    // Decode input data if it contains a memo
    memo: tx.input && tx.input.length > 2 ? tx.input : null,
  };
}

// Format explorer URL for transaction
export function getExplorerUrl(txHash: `0x${string}`): string {
  return `${tempoTestnet.blockExplorers.default.url}/tx/${txHash}`;
}

// Wait for transaction confirmation
export async function waitForTransaction(txHash: `0x${string}`) {
  return await tempoPublicClient.waitForTransactionReceipt({
    hash: txHash,
    confirmations: 1,
  });
}
