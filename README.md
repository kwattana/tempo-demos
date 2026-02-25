# Tempo Agentic Payment Demos

AI agents making autonomous payments on the [Tempo](https://tempo.xyz) network using [Sponge Wallet](https://sponge.xyz).

## Live Demos

| Demo | Description | URL |
|------|-------------|-----|
| **Landing Page** | Demo hub | [tempo-demos.vercel.app](https://tempo-demos.vercel.app) |
| **DoorDash** | Delivery payouts with escrow | [doordash-agent.vercel.app](https://doordash-agent.vercel.app) |
| **Contractor** | Batch contractor payments | [contractor-payouts.vercel.app](https://contractor-payouts.vercel.app) |
| **Shopify** | AI shopping assistant checkout | [shopify-agent-nu.vercel.app](https://shopify-agent-nu.vercel.app) |
| **GPU Marketplace** | Compute procurement | [tempo-sponge-agent.vercel.app](https://tempo-sponge-agent.vercel.app) |

## How It Works

Each demo features an AI agent (powered by Claude) that autonomously decides when payments need to happen. The agent calls the **Sponge Wallet API** to execute payments in **pathUSD** (a stablecoin) on the **Tempo blockchain** — settling in under a second with zero gas fees.

### Payment Flow

1. AI agent decides a payment is needed
2. Agent calls the Sponge API to execute the payment
3. Sponge sends `pathUSD` on the Tempo blockchain
4. Transaction settles in <1 second, $0 gas
5. On-chain receipt with transaction hash is returned

## Project Structure

```
tempo-demos/
├── public/              # Landing page (deployed to tempo-demos.vercel.app)
│   └── index.html
├── packages/
│   ├── doordash/        # DoorDash delivery payout demo
│   ├── contractor/      # Contractor batch payment demo
│   ├── shopify/         # Shopify shopping assistant demo
│   └── gpu/             # GPU marketplace demo
├── package.json
└── vercel.json
```

## Tech Stack

- **AI Agent**: Claude (Anthropic)
- **Blockchain**: Tempo (instant settlement, zero gas)
- **Wallet**: Sponge Wallet API
- **Currency**: pathUSD (stablecoin)
- **Frontend**: Vanilla HTML/CSS/JS
- **Backend**: Vercel Serverless Functions (TypeScript)
- **Analytics**: Vercel Analytics

## Development

Each demo can be run locally:

```bash
# DoorDash demo
cd packages/doordash
npm install
npm run dev
# Open http://localhost:3003

# Contractor demo
cd packages/contractor
npm install
npm run dev

# etc.
```

## Environment Variables

Each demo requires:

```
ANTHROPIC_API_KEY=your_anthropic_api_key
```

The Sponge Wallet API key is configured in each demo's server file.

## License

MIT
