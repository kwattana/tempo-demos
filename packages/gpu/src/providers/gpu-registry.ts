import type { GPUProvider, ServiceOffer } from "../types/index.js";

// Simulated GPU provider registry
// In production, this would query actual GPU marketplace APIs

const GPU_PROVIDERS: GPUProvider[] = [
  {
    id: "gpu-vast-001",
    name: "Vast.ai Node #4821",
    gpu: "NVIDIA RTX 4090",
    vram: "24GB",
    pricePerHour: 0.45,
    currency: "USDC",
    availability: true,
    region: "us-east",
    walletAddress: "0x1111111111111111111111111111111111111111",
    rating: 4.8,
    specs: {
      cores: 16384,
      memory: "24GB GDDR6X",
      bandwidth: "1TB/s",
    },
  },
  {
    id: "gpu-render-002",
    name: "Render Network Pool A",
    gpu: "NVIDIA A100",
    vram: "80GB",
    pricePerHour: 2.10,
    currency: "USDC",
    availability: true,
    region: "us-west",
    walletAddress: "0x2222222222222222222222222222222222222222",
    rating: 4.9,
    specs: {
      cores: 6912,
      memory: "80GB HBM2e",
      bandwidth: "2TB/s",
    },
  },
  {
    id: "gpu-lambda-003",
    name: "Lambda Labs Instance",
    gpu: "NVIDIA H100",
    vram: "80GB",
    pricePerHour: 3.50,
    currency: "USDC",
    availability: true,
    region: "eu-west",
    walletAddress: "0x3333333333333333333333333333333333333333",
    rating: 4.7,
    specs: {
      cores: 16896,
      memory: "80GB HBM3",
      bandwidth: "3.35TB/s",
    },
  },
  {
    id: "gpu-runpod-004",
    name: "RunPod Community GPU",
    gpu: "NVIDIA RTX 3090",
    vram: "24GB",
    pricePerHour: 0.29,
    currency: "USDC",
    availability: true,
    region: "us-central",
    walletAddress: "0x4444444444444444444444444444444444444444",
    rating: 4.5,
    specs: {
      cores: 10496,
      memory: "24GB GDDR6X",
      bandwidth: "936GB/s",
    },
  },
  {
    id: "gpu-akash-005",
    name: "Akash Decentralized Node",
    gpu: "NVIDIA RTX 4080",
    vram: "16GB",
    pricePerHour: 0.38,
    currency: "USDC",
    availability: false, // Not available
    region: "asia-east",
    walletAddress: "0x5555555555555555555555555555555555555555",
    rating: 4.3,
    specs: {
      cores: 9728,
      memory: "16GB GDDR6X",
      bandwidth: "717GB/s",
    },
  },
  {
    id: "gpu-io-006",
    name: "IO.net Cluster Beta",
    gpu: "NVIDIA RTX 4090",
    vram: "24GB",
    pricePerHour: 0.52,
    currency: "USDT",
    availability: true,
    region: "us-east",
    walletAddress: "0x6666666666666666666666666666666666666666",
    rating: 4.6,
    specs: {
      cores: 16384,
      memory: "24GB GDDR6X",
      bandwidth: "1TB/s",
    },
  },
];

export class GPUProviderRegistry {
  private providers: GPUProvider[];

  constructor() {
    this.providers = GPU_PROVIDERS;
  }

  // Query all providers
  async queryProviders(): Promise<GPUProvider[]> {
    // Simulate API delay
    await this.delay(800);
    return this.providers;
  }

  // Filter available providers
  async getAvailableProviders(): Promise<GPUProvider[]> {
    const providers = await this.queryProviders();
    return providers.filter((p) => p.availability);
  }

  // Filter by max price
  async getProvidersUnderPrice(maxPrice: number): Promise<GPUProvider[]> {
    const available = await this.getAvailableProviders();
    return available.filter((p) => p.pricePerHour <= maxPrice);
  }

  // Filter by currency
  async getProvidersByCurrency(currency: string): Promise<GPUProvider[]> {
    const available = await this.getAvailableProviders();
    return available.filter((p) => p.currency === currency);
  }

  // Filter by minimum rating
  async getProvidersByMinRating(minRating: number): Promise<GPUProvider[]> {
    const available = await this.getAvailableProviders();
    return available.filter((p) => p.rating >= minRating);
  }

  // Get cheapest provider
  async getCheapestProvider(): Promise<GPUProvider | null> {
    const available = await this.getAvailableProviders();
    if (available.length === 0) return null;
    return available.sort((a, b) => a.pricePerHour - b.pricePerHour)[0];
  }

  // Get best value (price/rating ratio)
  async getBestValueProvider(): Promise<GPUProvider | null> {
    const available = await this.getAvailableProviders();
    if (available.length === 0) return null;
    return available.sort(
      (a, b) => a.pricePerHour / a.rating - b.pricePerHour / b.rating
    )[0];
  }

  // Generate service offer
  generateOffer(provider: GPUProvider, hours: number): ServiceOffer {
    return {
      provider,
      totalCost: provider.pricePerHour * hours,
      hours,
      currency: provider.currency,
      timestamp: Date.now(),
    };
  }

  // Compare multiple offers
  compareOffers(offers: ServiceOffer[]): ServiceOffer[] {
    return offers.sort((a, b) => a.totalCost - b.totalCost);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// Export singleton instance
export const gpuRegistry = new GPUProviderRegistry();
