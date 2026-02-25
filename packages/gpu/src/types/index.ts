// Core types for the autonomous payment agent

export interface GPUProvider {
  id: string;
  name: string;
  gpu: string;
  vram: string;
  pricePerHour: number; // in USD
  currency: "USDC" | "USDT";
  availability: boolean;
  region: string;
  walletAddress: `0x${string}`;
  rating: number;
  specs: {
    cores: number;
    memory: string;
    bandwidth: string;
  };
}

export interface ServiceOffer {
  provider: GPUProvider;
  totalCost: number;
  hours: number;
  currency: string;
  timestamp: number;
}

export interface BudgetPolicy {
  maxPricePerHour: number;
  maxTotalSpend: number;
  allowedCurrencies: string[];
  minProviderRating: number;
  requiredRegions?: string[];
}

export interface PaymentResult {
  success: boolean;
  transactionHash: `0x${string}`;
  amount: number;
  currency: string;
  recipient: `0x${string}`;
  timestamp: number;
  blockNumber: bigint;
  memo: string;
}

export interface OnChainReceipt {
  transactionHash: `0x${string}`;
  serviceType: string;
  provider: string;
  amount: number;
  currency: string;
  duration: number;
  timestamp: number;
  memo: string;
  policyHash: string;
}

export interface AgentConfig {
  testnet: boolean;
  verbose: boolean;
  dryRun: boolean;
}

export interface AgentRequest {
  query: string;
  serviceType: "gpu" | "compute" | "storage";
  constraints: {
    maxPricePerHour: number;
    duration: number;
    requirements?: string[];
  };
}

export interface AgentDecision {
  action: "approve" | "reject" | "negotiate";
  reason: string;
  selectedOffer?: ServiceOffer;
  counterOffer?: Partial<ServiceOffer>;
}

export type AgentStep =
  | "discovery"
  | "comparison"
  | "selection"
  | "policy_check"
  | "payment"
  | "verification"
  | "receipt";

export interface AgentLog {
  step: AgentStep;
  timestamp: number;
  message: string;
  data?: unknown;
  transactionHash?: `0x${string}`;
}
