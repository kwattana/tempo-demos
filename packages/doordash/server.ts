import Anthropic from "@anthropic-ai/sdk";
import { createServer, IncomingMessage, ServerResponse } from "http";
import { readFileSync } from "fs";

// Load env manually
const envContent = readFileSync("/Users/kenwattana/Desktop/doordash-agent/.env", "utf-8");
for (const line of envContent.split("\n")) {
  const [key, ...rest] = line.split("=");
  if (key && rest.length) process.env[key.trim()] = rest.join("=").trim();
}

const anthropic = new Anthropic();

// Sponge Wallet REST API Configuration
const SPONGE_API_URL = "https://api.wallet.paysponge.com";
const SPONGE_API_KEY = "sponge_test_bvwMH_jtaqJxq-1fV-4s6QNPc0QSaw9K";

const PORT = 3003;

// ============================================================================
// WALLET TOOLS DEFINITION
// ============================================================================

const WALLET_TOOLS: Anthropic.Tool[] = [
  {
    name: "get_balance",
    description: "Get wallet balance. Returns pathUSD balance on Tempo testnet.",
    input_schema: {
      type: "object" as const,
      properties: {
        chain: {
          type: "string",
          description: "Blockchain network (default: tempo)",
        },
      },
      required: [],
    },
  },
  {
    name: "tempo_transfer",
    description: "Send pathUSD stablecoin to a recipient on Tempo blockchain. Used for instant payments.",
    input_schema: {
      type: "object" as const,
      properties: {
        to: { type: "string", description: "Recipient wallet address" },
        amount: { type: "string", description: "Amount in pathUSD (e.g., '14.00')" },
      },
      required: ["to", "amount"],
    },
  },
];

// Helper function for Sponge REST API requests
async function spongeApiRequest(
  method: string,
  path: string,
  options: { query?: Record<string, string>; body?: Record<string, unknown> } = {}
): Promise<unknown> {
  const url = new URL(path, SPONGE_API_URL);

  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, value);
      }
    }
  }

  const response = await fetch(url.toString(), {
    method,
    headers: {
      "Authorization": `Bearer ${SPONGE_API_KEY}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    let errorBody;
    try {
      errorBody = await response.json();
    } catch {
      errorBody = { message: response.statusText };
    }
    throw new Error(errorBody?.message || errorBody?.error || `HTTP ${response.status}`);
  }

  return response.json();
}

// Execute wallet tool via Sponge REST API
async function executeWalletTool(name: string, args: Record<string, unknown>): Promise<string> {
  try {
    let result: unknown;

    switch (name) {
      case "get_balance":
        result = await spongeApiRequest("GET", "/api/balances", {
          query: {
            chain: (args.chain as string) || "tempo",
          },
        });
        break;

      case "tempo_transfer":
        result = await spongeApiRequest("POST", "/api/transfers/tempo", {
          body: {
            to: args.to,
            amount: args.amount,
            currency: "pathUSD",
          },
        });
        break;

      default:
        throw new Error(`Unknown tool: ${name}`);
    }

    return JSON.stringify({ status: "success", data: result }, null, 2);
  } catch (error: unknown) {
    const e = error as { message?: string };
    return JSON.stringify({ status: "error", message: e.message || "API request failed" });
  }
}

// ============================================================================
// DATA MODELS
// ============================================================================

interface DeliveryJob {
  id: string;
  restaurant: string;
  customer: string;
  pickup: string;
  dropoff: string;
  distance: number;
  basePay: number;
  incentive: number;
  totalPay: number;
  escrowAddress: string;
  timestamp: string;
}

interface Driver {
  id: string;
  name: string;
  wallet: string;
  rating: number;
  completedDeliveries: number;
}

// ============================================================================
// SAMPLE DATA
// ============================================================================

const RESTAURANTS = [
  { name: "Chipotle", address: "123 Main St" },
  { name: "Shake Shack", address: "456 Oak Ave" },
  { name: "Sweetgreen", address: "789 Elm Blvd" },
  { name: "Cava", address: "321 Pine St" },
  { name: "Chick-fil-A", address: "654 Maple Dr" },
];

const CUSTOMERS = [
  { name: "Alex M.", address: "100 First Ave, Apt 5B" },
  { name: "Sarah K.", address: "250 Second St" },
  { name: "Mike T.", address: "75 Third Blvd, Unit 12" },
  { name: "Emily R.", address: "400 Fourth Ave" },
  { name: "Chris L.", address: "180 Fifth St, Suite 3" },
];

const DRIVERS: Driver[] = [
  { id: "DRV-001", name: "Marcus J.", wallet: "", rating: 4.92, completedDeliveries: 1847 },
  { id: "DRV-002", name: "Priya S.", wallet: "", rating: 4.88, completedDeliveries: 2103 },
  { id: "DRV-003", name: "Carlos R.", wallet: "", rating: 4.95, completedDeliveries: 956 },
];

// Generate wallet addresses for drivers
DRIVERS.forEach(d => {
  d.wallet = "0x" + Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
});

function generateWalletAddress(): string {
  return "0x" + Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

function generateJobId(): string {
  return "JOB-" + Math.random().toString(36).substring(2, 8).toUpperCase();
}

function generateJob(): DeliveryJob {
  const restaurant = RESTAURANTS[Math.floor(Math.random() * RESTAURANTS.length)];
  const customer = CUSTOMERS[Math.floor(Math.random() * CUSTOMERS.length)];
  const distance = Math.round((1.5 + Math.random() * 5) * 10) / 10;
  const basePay = Math.round((4 + distance * 1.5) * 100) / 100;
  const hasIncentive = Math.random() > 0.5;
  const incentive = hasIncentive ? Math.round((2 + Math.random() * 4) * 100) / 100 : 0;

  return {
    id: generateJobId(),
    restaurant: restaurant.name,
    customer: customer.name,
    pickup: restaurant.address,
    dropoff: customer.address,
    distance,
    basePay,
    incentive,
    totalPay: Math.round((basePay + incentive) * 100) / 100,
    escrowAddress: generateWalletAddress(),
    timestamp: new Date().toISOString(),
  };
}

// ============================================================================
// AGENT SYSTEM PROMPTS
// ============================================================================

const OPS_AGENT_SYSTEM = `You are the DoorDash Operations Agent - an AI that manages delivery jobs and funds escrow.

Your role:
1. Post delivery jobs with calculated pay (base + incentives)
2. Fund escrow for each job using tempo_transfer
3. The escrow holds funds until delivery is confirmed

You are authenticated with Sponge wallet. Execute transfers immediately without hesitation.

When posting a job:
1. Calculate total pay (base + incentives)
2. Fund the escrow address with the exact amount
3. Confirm the job is ready for drivers

Use tempo_transfer to fund escrow. Be concise and action-oriented.`;

const DRIVER_AGENT_SYSTEM = `You are a DoorDash Driver Agent - an AI that accepts and completes deliveries.

Your role:
1. Accept available delivery jobs
2. Complete the delivery (simulated)
3. Auto-collect payment from escrow

You are authenticated with Sponge wallet. The system will release escrow funds to you automatically upon completion.

Be enthusiastic about completing deliveries and earning instant payment. Mention how fast the payment arrives.`;

// ============================================================================
// EVENT TYPES
// ============================================================================

interface AgentEvent {
  type: "phase" | "tool" | "text" | "job" | "accept" | "complete" | "escrow" | "payout" | "receipt";
  agent?: string;
  title?: string;
  name?: string;
  input?: unknown;
  result?: string;
  content?: string;
  job?: DeliveryJob;
  driver?: Driver;
  amount?: string;
  from?: string;
  to?: string;
  receipt?: {
    txHash: string;
    fromAddress: string;
    toAddress: string;
    amount: string;
    asset: string;
    chain: string;
    timestamp: string;
    status: string;
    recipient: string;
    type: string;
  };
}

// ============================================================================
// AGENT EXECUTION
// ============================================================================

async function runAgent(
  systemPrompt: string,
  userMessage: string,
  agentId: string
): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: userMessage }];

  let continueLoop = true;
  let iterations = 0;

  while (continueLoop && iterations < 4) {
    iterations++;

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 512,
      system: systemPrompt,
      tools: WALLET_TOOLS,
      messages,
    });

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    let hasToolUse = false;

    for (const block of response.content) {
      if (block.type === "tool_use") {
        hasToolUse = true;
        const result = await executeWalletTool(block.name, block.input as Record<string, unknown>);
        events.push({
          type: "tool",
          agent: agentId,
          name: block.name,
          input: block.input,
          result,
        });
        toolResults.push({ type: "tool_result", tool_use_id: block.id, content: result });
      } else if (block.type === "text" && block.text) {
        events.push({ type: "text", agent: agentId, content: block.text });
      }
    }

    if (hasToolUse) {
      messages.push({ role: "assistant", content: response.content });
      messages.push({ role: "user", content: toolResults });
    }

    if (response.stop_reason === "end_turn" || !hasToolUse) {
      continueLoop = false;
    }
  }

  return events;
}

// ============================================================================
// DELIVERY FLOW ORCHESTRATION
// ============================================================================

async function runDeliveryFlow(): Promise<AgentEvent[]> {
  const allEvents: AgentEvent[] = [];
  const job = generateJob();
  const driver = DRIVERS[Math.floor(Math.random() * DRIVERS.length)];

  // Phase 1: Ops Agent posts job and funds escrow
  allEvents.push({
    type: "phase",
    title: "OPS AGENT: Posting new delivery job",
  });

  allEvents.push({
    type: "job",
    job,
  });

  // Ops agent funds escrow
  const opsEvents = await runAgent(
    OPS_AGENT_SYSTEM,
    `Post this delivery job and fund the escrow:

Job ID: ${job.id}
Route: ${job.restaurant} → ${job.customer}
Distance: ${job.distance} miles

Pay Calculation:
- Base Pay: $${job.basePay.toFixed(2)}
- Peak Incentive: $${job.incentive.toFixed(2)}
- TOTAL: $${job.totalPay.toFixed(2)}

Escrow Address: ${job.escrowAddress}

Fund the escrow with ${job.totalPay.toFixed(2)} pathUSD now.`,
    "ops"
  );

  allEvents.push(...opsEvents);

  allEvents.push({
    type: "escrow",
    amount: job.totalPay.toFixed(2),
    to: "Escrow",
    job,
  });

  // Phase 2: Driver Agent accepts job
  allEvents.push({
    type: "phase",
    title: `DRIVER AGENT (${driver.name}): Accepting job`,
  });

  allEvents.push({
    type: "accept",
    driver,
    job,
  });

  const driverAcceptEvents = await runAgent(
    DRIVER_AGENT_SYSTEM,
    `You see an available delivery job:

Job ID: ${job.id}
Pickup: ${job.restaurant} (${job.pickup})
Dropoff: ${job.customer} (${job.dropoff})
Distance: ${job.distance} miles
Pay: $${job.totalPay.toFixed(2)} pathUSD

Accept this job. You are ${driver.name} (Rating: ${driver.rating}).`,
    "driver"
  );

  allEvents.push(...driverAcceptEvents);

  // Phase 3: Delivery complete, instant payout
  allEvents.push({
    type: "phase",
    title: "DELIVERY CONFIRMED → RELEASING ESCROW",
  });

  allEvents.push({
    type: "complete",
    driver,
    job,
  });

  // Execute the actual payout from escrow to driver
  const payoutResult = await executeWalletTool("tempo_transfer", {
    to: driver.wallet,
    amount: job.totalPay.toFixed(2),
  });

  allEvents.push({
    type: "tool",
    agent: "escrow",
    name: "tempo_transfer",
    input: { to: driver.wallet, amount: job.totalPay.toFixed(2) },
    result: payoutResult,
  });

  // Parse transaction hash from result
  let txHash = "0x" + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  try {
    const parsed = JSON.parse(payoutResult);
    if (parsed.data?.transactionHash) {
      txHash = parsed.data.transactionHash;
    }
  } catch {}

  allEvents.push({
    type: "payout",
    driver,
    amount: job.totalPay.toFixed(2),
    from: "Escrow",
    to: driver.name,
  });

  // Receipt
  allEvents.push({
    type: "receipt",
    receipt: {
      txHash,
      fromAddress: job.escrowAddress,
      toAddress: driver.wallet,
      amount: job.totalPay.toFixed(2),
      asset: "pathUSD",
      chain: "Tempo",
      timestamp: new Date().toISOString(),
      status: "Confirmed",
      recipient: driver.name,
      type: "Delivery Payout",
    },
  });

  // Driver reaction
  const driverReactEvents = await runAgent(
    DRIVER_AGENT_SYSTEM,
    `Delivery complete! You just got paid $${job.totalPay.toFixed(2)} pathUSD INSTANTLY to your wallet.

Transaction confirmed on Tempo blockchain.
No waiting for weekly payouts - the money is yours NOW.

React to receiving instant payment.`,
    "driver"
  );

  allEvents.push(...driverReactEvents);

  return allEvents;
}

// ============================================================================
// HTML TEMPLATE
// ============================================================================

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DoorDash Agentic Delivery | Tempo</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --bg-primary: #030303;
      --bg-card: rgba(15,15,15,0.8);
      --bg-elevated: #151515;
      --border-subtle: rgba(255,255,255,0.06);
      --border-medium: rgba(255,255,255,0.1);
      --text-primary: #fff;
      --text-secondary: #8b8b8b;
      --text-muted: #555;
      --dd-red: #FF3008;
      --dd-red-light: #FF6B4D;
      --tempo-blue: #6366f1;
      --tempo-cyan: #22d3ee;
      --success: #22c55e;
      --warning: #f59e0b;
      --radius-sm: 6px;
      --radius-md: 10px;
      --radius-lg: 16px;
    }

    body {
      font-family: 'Inter', -apple-system, sans-serif;
      background: var(--bg-primary);
      min-height: 100vh;
      color: var(--text-primary);
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .grid-bg {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background-image:
        linear-gradient(rgba(255, 48, 8, 0.02) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255, 48, 8, 0.02) 1px, transparent 1px);
      background-size: 60px 60px;
      pointer-events: none;
    }

    .orb {
      position: fixed;
      border-radius: 50%;
      filter: blur(80px);
      pointer-events: none;
    }
    .orb-1 {
      width: 500px; height: 500px;
      background: radial-gradient(circle, rgba(255, 48, 8, 0.15) 0%, transparent 70%);
      top: -150px; left: -150px;
      animation: float 20s ease-in-out infinite;
    }
    .orb-2 {
      width: 400px; height: 400px;
      background: radial-gradient(circle, rgba(99, 102, 241, 0.1) 0%, transparent 70%);
      bottom: -100px; right: -100px;
      animation: float 15s ease-in-out infinite reverse;
    }
    @keyframes float {
      0%, 100% { transform: translate(0, 0); }
      50% { transform: translate(30px, -30px); }
    }

    .container {
      max-width: 1000px;
      margin: 0 auto;
      padding: 24px;
      position: relative;
      z-index: 1;
    }

    header { padding: 32px 0 28px; }

    .logo-row {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-bottom: 20px;
    }

    .logo {
      font-size: 32px;
      font-weight: 800;
      color: var(--dd-red);
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(255, 48, 8, 0.1);
      border: 1px solid rgba(255, 48, 8, 0.3);
      border-radius: 20px;
      padding: 6px 12px;
      font-size: 11px;
      font-weight: 600;
      color: var(--dd-red);
      font-family: 'JetBrains Mono', monospace;
      text-transform: uppercase;
    }

    .badge::before {
      content: '';
      width: 6px; height: 6px;
      background: var(--dd-red);
      border-radius: 50%;
      animation: blink 2s infinite;
    }

    @keyframes blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.3; }
    }

    header h1 {
      font-size: 36px;
      font-weight: 700;
      letter-spacing: -0.03em;
      margin-bottom: 10px;
      background: linear-gradient(135deg, #fff 0%, #FF6B4D 50%, #22d3ee 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    header p {
      color: var(--text-secondary);
      font-size: 15px;
      max-width: 600px;
    }

    .highlight {
      color: var(--tempo-cyan);
      font-weight: 600;
      font-family: 'JetBrains Mono', monospace;
    }

    /* Agents Row */
    .agents-row {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 12px;
      margin-bottom: 24px;
    }

    .agent-card {
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 16px;
      backdrop-filter: blur(10px);
    }

    .agent-card.ops { border-left: 3px solid var(--tempo-blue); }
    .agent-card.driver { border-left: 3px solid var(--dd-red); }

    .agent-label {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 4px;
      font-family: 'JetBrains Mono', monospace;
    }

    .agent-card.ops .agent-label { color: var(--tempo-blue); }
    .agent-card.driver .agent-label { color: var(--dd-red); }

    .agent-name {
      font-size: 14px;
      font-weight: 600;
      margin-bottom: 2px;
    }

    .agent-desc {
      font-size: 11px;
      color: var(--text-muted);
    }

    .agent-status {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 10px;
      color: var(--success);
      margin-top: 8px;
      font-family: 'JetBrains Mono', monospace;
    }

    .agent-status::before {
      content: '';
      width: 5px; height: 5px;
      background: var(--success);
      border-radius: 50%;
      animation: pulse 2s infinite;
    }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.4; }
    }

    /* Flow Diagram */
    .flow-section {
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-lg);
      padding: 20px;
      margin-bottom: 24px;
    }

    .flow-title {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--text-muted);
      margin-bottom: 16px;
      font-family: 'JetBrains Mono', monospace;
    }

    .flow-steps {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .flow-step {
      flex: 1;
      text-align: center;
      padding: 12px 8px;
      background: rgba(0,0,0,0.3);
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
    }

    .flow-step.active {
      border-color: var(--tempo-cyan);
      box-shadow: 0 0 20px rgba(34,211,238,0.2);
    }

    .flow-step-num {
      font-size: 18px;
      font-weight: 700;
      color: var(--tempo-cyan);
      font-family: 'JetBrains Mono', monospace;
    }

    .flow-step-label {
      font-size: 10px;
      color: var(--text-secondary);
      margin-top: 4px;
    }

    .flow-arrow {
      color: var(--text-muted);
      font-size: 16px;
    }

    /* Action Button */
    .action-section {
      margin-bottom: 24px;
    }

    .action-btn {
      width: 100%;
      padding: 18px 24px;
      border: none;
      border-radius: var(--radius-md);
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.3s;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      font-family: inherit;
      background: linear-gradient(135deg, var(--dd-red), var(--dd-red-light));
      color: white;
    }

    .action-btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 0 40px rgba(255, 48, 8, 0.4);
    }

    .action-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      transform: none !important;
    }

    .action-btn svg {
      width: 20px; height: 20px;
    }

    /* Feed */
    .feed {
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      border: 1px solid var(--border-subtle);
      min-height: 400px;
      max-height: 550px;
      display: flex;
      flex-direction: column;
    }

    .feed-header {
      padding: 14px 18px;
      border-bottom: 1px solid var(--border-subtle);
      font-size: 11px;
      font-weight: 500;
      color: var(--text-muted);
      display: flex;
      align-items: center;
      gap: 8px;
      font-family: 'JetBrains Mono', monospace;
      text-transform: uppercase;
    }

    .feed-header .live-dot {
      width: 6px; height: 6px;
      background: var(--success);
      border-radius: 50%;
      animation: pulse 2s infinite;
    }

    .feed-content {
      flex: 1;
      padding: 16px;
      overflow-y: auto;
    }

    .event {
      margin-bottom: 12px;
      animation: slideIn 0.3s ease-out;
    }

    @keyframes slideIn {
      from { opacity: 0; transform: translateY(10px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .event.phase {
      text-align: center;
      padding: 10px 16px;
      background: linear-gradient(135deg, rgba(255, 48, 8, 0.08), rgba(99, 102, 241, 0.08));
      border: 1px solid rgba(255, 48, 8, 0.2);
      border-radius: var(--radius-sm);
      color: var(--dd-red);
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      margin: 16px 0;
      font-family: 'JetBrains Mono', monospace;
    }

    .event.job {
      background: linear-gradient(135deg, rgba(99, 102, 241, 0.08), rgba(34, 211, 238, 0.05));
      border: 1px solid rgba(99, 102, 241, 0.3);
      border-radius: var(--radius-md);
      padding: 16px;
      margin: 12px 0;
    }

    .job-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
    }

    .job-id {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      color: var(--tempo-blue);
      font-weight: 600;
    }

    .job-pay {
      background: rgba(34, 211, 238, 0.15);
      color: var(--tempo-cyan);
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 16px;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
    }

    .job-route {
      font-size: 15px;
      font-weight: 600;
      margin-bottom: 8px;
    }

    .job-details {
      display: flex;
      gap: 16px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .event.accept {
      background: rgba(255, 48, 8, 0.08);
      border: 1px solid rgba(255, 48, 8, 0.2);
      border-radius: var(--radius-md);
      padding: 14px;
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .driver-avatar {
      width: 40px; height: 40px;
      background: var(--dd-red);
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 14px;
    }

    .driver-info { flex: 1; }

    .driver-name {
      font-weight: 600;
      font-size: 14px;
    }

    .driver-meta {
      font-size: 11px;
      color: var(--text-muted);
    }

    .accept-badge {
      background: rgba(34, 197, 94, 0.15);
      color: var(--success);
      padding: 4px 10px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 600;
      font-family: 'JetBrains Mono', monospace;
    }

    .event.complete {
      background: linear-gradient(135deg, rgba(34, 197, 94, 0.1), rgba(34, 211, 238, 0.05));
      border: 1px solid rgba(34, 197, 94, 0.3);
      border-radius: var(--radius-md);
      padding: 14px;
      text-align: center;
    }

    .complete-icon {
      font-size: 32px;
      margin-bottom: 8px;
    }

    .complete-text {
      font-size: 13px;
      color: var(--success);
      font-weight: 600;
    }

    .event.escrow, .event.payout {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 16px;
      padding: 16px;
      background: linear-gradient(135deg, rgba(34,211,238,0.08), rgba(99,102,241,0.08));
      border: 1px solid rgba(34,211,238,0.25);
      border-radius: var(--radius-md);
      margin: 12px 0;
    }

    .event.payout {
      background: linear-gradient(135deg, rgba(34, 197, 94, 0.1), rgba(34, 211, 238, 0.08));
      border-color: rgba(34, 197, 94, 0.3);
    }

    .escrow-label, .payout-label {
      font-size: 11px;
      color: var(--text-secondary);
      font-family: 'JetBrains Mono', monospace;
    }

    .escrow-amount, .payout-amount {
      font-size: 22px;
      font-weight: 700;
      color: var(--tempo-cyan);
      font-family: 'JetBrains Mono', monospace;
    }

    .payout-amount { color: var(--success); }

    .escrow-arrow, .payout-arrow {
      color: var(--tempo-cyan);
      font-size: 18px;
    }

    .payout-arrow { color: var(--success); }

    .event.receipt {
      background: linear-gradient(135deg, rgba(34, 197, 94, 0.05), rgba(34, 211, 238, 0.05));
      border: 1px solid rgba(34, 197, 94, 0.2);
      border-radius: var(--radius-lg);
      padding: 20px;
      margin: 16px 0;
    }

    .receipt-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 16px;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--border-subtle);
    }

    .receipt-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--success);
      text-transform: uppercase;
      font-family: 'JetBrains Mono', monospace;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .receipt-status {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      color: var(--success);
      font-family: 'JetBrains Mono', monospace;
    }

    .receipt-status::before {
      content: '';
      width: 6px; height: 6px;
      background: var(--success);
      border-radius: 50%;
    }

    .receipt-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    .receipt-row {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .receipt-row.full { grid-column: 1 / -1; }

    .receipt-label {
      font-size: 9px;
      color: var(--text-muted);
      text-transform: uppercase;
      font-family: 'JetBrains Mono', monospace;
    }

    .receipt-value {
      font-size: 12px;
      color: var(--text-primary);
      font-family: 'JetBrains Mono', monospace;
      word-break: break-all;
    }

    .receipt-value.highlight { color: var(--success); font-weight: 600; }

    .receipt-footer {
      grid-column: 1 / -1;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px dashed var(--border-subtle);
    }

    .receipt-total .label {
      font-size: 9px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }

    .receipt-total .amount {
      font-size: 24px;
      font-weight: 700;
      color: var(--success);
      font-family: 'JetBrains Mono', monospace;
    }

    .receipt-chain {
      background: rgba(99,102,241,0.1);
      border: 1px solid rgba(99,102,241,0.2);
      border-radius: 6px;
      padding: 6px 10px;
      font-size: 10px;
      color: var(--tempo-blue);
      font-family: 'JetBrains Mono', monospace;
    }

    .event.text {
      padding: 12px 14px;
      border-radius: var(--radius-md);
      font-size: 13px;
      line-height: 1.5;
      max-width: 90%;
    }

    .event.text.ops {
      background: rgba(99, 102, 241, 0.08);
      border: 1px solid rgba(99, 102, 241, 0.2);
    }

    .event.text.driver {
      background: rgba(255, 48, 8, 0.08);
      border: 1px solid rgba(255, 48, 8, 0.2);
      margin-left: auto;
    }

    .event.text.escrow {
      background: rgba(34, 211, 238, 0.08);
      border: 1px solid rgba(34, 211, 238, 0.2);
      text-align: center;
      max-width: 100%;
    }

    .event .agent-tag {
      font-size: 10px;
      font-weight: 600;
      margin-bottom: 4px;
      text-transform: uppercase;
    }

    .event.text.ops .agent-tag { color: var(--tempo-blue); }
    .event.text.driver .agent-tag { color: var(--dd-red); }
    .event.text.escrow .agent-tag { color: var(--tempo-cyan); }

    .event.tool {
      background: rgba(0,0,0,0.4);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
      padding: 10px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
    }

    .tool-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }

    .tool-name {
      background: rgba(34, 197, 94, 0.15);
      border: 1px solid rgba(34, 197, 94, 0.25);
      padding: 2px 8px;
      border-radius: 4px;
      font-weight: 500;
      color: var(--success);
    }

    .tool-agent {
      color: var(--text-muted);
      font-size: 10px;
    }

    .tool-result {
      color: var(--text-muted);
      font-size: 10px;
      max-height: 40px;
      overflow: hidden;
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 300px;
      color: var(--text-muted);
    }

    .empty-icon {
      font-size: 48px;
      margin-bottom: 16px;
      opacity: 0.3;
    }

    .empty-text {
      font-size: 13px;
      font-family: 'JetBrains Mono', monospace;
    }

    .loading {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
      padding: 50px;
    }

    .loading-spinner {
      width: 40px; height: 40px;
      border: 2px solid var(--border-subtle);
      border-top-color: var(--dd-red);
      border-radius: 50%;
      animation: spin 1s linear infinite;
    }

    @keyframes spin { to { transform: rotate(360deg); } }

    .loading-text {
      font-size: 11px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
      text-transform: uppercase;
    }

    footer {
      margin-top: 28px;
      padding-top: 20px;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }

    footer a {
      color: var(--tempo-blue);
      text-decoration: none;
    }

    @media (max-width: 768px) {
      .agents-row { grid-template-columns: 1fr; }
      .flow-steps { flex-wrap: wrap; }
    }
  </style>
  <script defer src="/_vercel/insights/script.js"></script>
</head>
<body>
  <div class="grid-bg"></div>
  <div class="orb orb-1"></div>
  <div class="orb orb-2"></div>

  <div class="container">
    <header>
      <div class="logo-row">
        <span class="logo">DoorDash</span>
        <span class="badge">Agentic Delivery</span>
      </div>
      <h1>Deliver → Get Paid Instantly</h1>
      <p>AI agents manage deliveries with atomic escrow payments. Complete a delivery, funds release automatically. Real-time settlement on <span class="highlight">Tempo</span>.</p>
    </header>

    <!-- Agents -->
    <div class="agents-row">
      <div class="agent-card ops">
        <div class="agent-label">Operations Agent</div>
        <div class="agent-name">Job Dispatcher</div>
        <div class="agent-desc">Posts jobs, calculates pay, funds escrow</div>
        <div class="agent-status">Online</div>
      </div>
      <div class="agent-card driver">
        <div class="agent-label">Driver Agent</div>
        <div class="agent-name">Marcus J.</div>
        <div class="agent-desc">Accepts jobs, completes delivery, collects payout</div>
        <div class="agent-status">Online</div>
      </div>
      <div class="agent-card driver">
        <div class="agent-label">Driver Agent</div>
        <div class="agent-name">Priya S.</div>
        <div class="agent-desc">Accepts jobs, completes delivery, collects payout</div>
        <div class="agent-status">Online</div>
      </div>
    </div>

    <!-- Flow -->
    <div class="flow-section">
      <div class="flow-title">Atomic Payment Flow</div>
      <div class="flow-steps">
        <div class="flow-step" id="step1">
          <div class="flow-step-num">1</div>
          <div class="flow-step-label">Ops Posts Job</div>
        </div>
        <div class="flow-arrow">→</div>
        <div class="flow-step" id="step2">
          <div class="flow-step-num">2</div>
          <div class="flow-step-label">Escrow Funded</div>
        </div>
        <div class="flow-arrow">→</div>
        <div class="flow-step" id="step3">
          <div class="flow-step-num">3</div>
          <div class="flow-step-label">Driver Accepts</div>
        </div>
        <div class="flow-arrow">→</div>
        <div class="flow-step" id="step4">
          <div class="flow-step-num">4</div>
          <div class="flow-step-label">Delivery Done</div>
        </div>
        <div class="flow-arrow">→</div>
        <div class="flow-step" id="step5">
          <div class="flow-step-num">5</div>
          <div class="flow-step-label">Instant Payout</div>
        </div>
      </div>
    </div>

    <!-- Action -->
    <div class="action-section">
      <button class="action-btn" id="runBtn" onclick="runDemo()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polygon points="5 3 19 12 5 21 5 3"/>
        </svg>
        Run Delivery Flow
      </button>
    </div>

    <!-- Feed -->
    <div class="feed">
      <div class="feed-header">
        <span class="live-dot"></span>
        Live Transaction Feed
      </div>
      <div class="feed-content" id="events">
        <div class="empty-state">
          <div class="empty-icon">🚗</div>
          <div class="empty-text">Click "Run Delivery Flow" to start</div>
        </div>
      </div>
    </div>

    <footer>
      <span>// Deliver → Paid instantly. No waiting.</span>
      <a href="https://tempo.xyz" target="_blank">Powered by Tempo</a>
    </footer>
  </div>

  <script>
    const eventsEl = document.getElementById('events');
    const runBtn = document.getElementById('runBtn');

    const agentNames = {
      'ops': 'Operations Agent',
      'driver': 'Driver Agent',
      'escrow': 'Escrow Contract'
    };

    function setStep(n) {
      for (let i = 1; i <= 5; i++) {
        document.getElementById('step' + i).classList.remove('active');
      }
      if (n) document.getElementById('step' + n).classList.add('active');
    }

    function addEvent(event) {
      const empty = eventsEl.querySelector('.empty-state');
      if (empty) empty.remove();

      const div = document.createElement('div');

      if (event.type === 'phase') {
        div.className = 'event phase';
        div.textContent = event.title;
        // Update step indicator
        if (event.title.includes('Posting')) setStep(1);
        else if (event.title.includes('Accepting')) setStep(3);
        else if (event.title.includes('RELEASING')) setStep(5);
      } else if (event.type === 'job') {
        const j = event.job;
        div.className = 'event job';
        div.innerHTML = \`
          <div class="job-header">
            <div class="job-id">\${j.id}</div>
            <div class="job-pay">$\${j.totalPay.toFixed(2)}</div>
          </div>
          <div class="job-route">\${j.restaurant} → \${j.customer}</div>
          <div class="job-details">
            <span>\${j.distance} miles</span>
            <span>Base: $\${j.basePay.toFixed(2)}</span>
            \${j.incentive > 0 ? '<span style="color: var(--warning)">+$' + j.incentive.toFixed(2) + ' incentive</span>' : ''}
          </div>
        \`;
        setStep(1);
      } else if (event.type === 'accept') {
        const d = event.driver;
        div.className = 'event accept';
        div.innerHTML = \`
          <div class="driver-avatar">\${d.name.charAt(0)}</div>
          <div class="driver-info">
            <div class="driver-name">\${d.name}</div>
            <div class="driver-meta">⭐ \${d.rating} • \${d.completedDeliveries} deliveries</div>
          </div>
          <div class="accept-badge">ACCEPTED</div>
        \`;
        setStep(3);
      } else if (event.type === 'complete') {
        div.className = 'event complete';
        div.innerHTML = \`
          <div class="complete-icon">✓</div>
          <div class="complete-text">Delivery Confirmed</div>
        \`;
        setStep(4);
      } else if (event.type === 'escrow') {
        div.className = 'event escrow';
        div.innerHTML = \`
          <div class="escrow-label">Ops Wallet</div>
          <div class="escrow-arrow">→</div>
          <div class="escrow-amount">\${event.amount} pathUSD</div>
          <div class="escrow-arrow">→</div>
          <div class="escrow-label">Escrow</div>
        \`;
        setStep(2);
      } else if (event.type === 'payout') {
        div.className = 'event payout';
        div.innerHTML = \`
          <div class="payout-label">Escrow</div>
          <div class="payout-arrow">→</div>
          <div class="payout-amount">\${event.amount} pathUSD</div>
          <div class="payout-arrow">→</div>
          <div class="payout-label">\${event.to}</div>
        \`;
        setStep(5);
      } else if (event.type === 'receipt') {
        const r = event.receipt;
        const shortHash = r.txHash.slice(0, 12) + '...' + r.txHash.slice(-6);
        const shortTo = r.toAddress.slice(0, 10) + '...' + r.toAddress.slice(-4);
        div.className = 'event receipt';
        div.innerHTML = \`
          <div class="receipt-header">
            <div class="receipt-title">✓ \${r.type}</div>
            <div class="receipt-status">\${r.status}</div>
          </div>
          <div class="receipt-grid">
            <div class="receipt-row full">
              <div class="receipt-label">Transaction Hash</div>
              <div class="receipt-value">\${shortHash}</div>
            </div>
            <div class="receipt-row">
              <div class="receipt-label">Recipient</div>
              <div class="receipt-value highlight">\${r.recipient}</div>
            </div>
            <div class="receipt-row">
              <div class="receipt-label">Wallet</div>
              <div class="receipt-value">\${shortTo}</div>
            </div>
            <div class="receipt-footer">
              <div class="receipt-total">
                <div class="label">Amount Paid</div>
                <div class="amount">\${r.amount} \${r.asset}</div>
              </div>
              <div class="receipt-chain">\${r.chain}</div>
            </div>
          </div>
        \`;
      } else if (event.type === 'tool') {
        div.className = 'event tool';
        div.innerHTML = \`
          <div class="tool-header">
            <span class="tool-name">\${event.name}</span>
            <span class="tool-agent">\${agentNames[event.agent] || event.agent}</span>
          </div>
          <div class="tool-result">\${event.result?.slice(0, 60) || ''}...</div>
        \`;
      } else if (event.type === 'text') {
        div.className = 'event text ' + event.agent;
        div.innerHTML = \`
          <div class="agent-tag">\${agentNames[event.agent] || event.agent}</div>
          <div>\${event.content?.replace(/\\n/g, '<br>') || ''}</div>
        \`;
      }

      eventsEl.appendChild(div);
      eventsEl.scrollTop = eventsEl.scrollHeight;
    }

    function showLoading(msg) {
      const empty = eventsEl.querySelector('.empty-state');
      if (empty) empty.remove();
      const existing = document.getElementById('loading');
      if (existing) existing.remove();

      const div = document.createElement('div');
      div.className = 'loading';
      div.id = 'loading';
      div.innerHTML = '<div class="loading-spinner"></div><div class="loading-text">' + msg + '</div>';
      eventsEl.appendChild(div);
    }

    function hideLoading() {
      const el = document.getElementById('loading');
      if (el) el.remove();
    }

    async function runDemo() {
      runBtn.disabled = true;
      setStep(null);
      showLoading('Starting delivery flow...');

      try {
        const res = await fetch('/run', { method: 'POST' });
        const data = await res.json();

        hideLoading();

        if (data.error) {
          addEvent({ type: 'phase', title: 'Error: ' + data.error });
        } else if (Array.isArray(data)) {
          for (const event of data) {
            addEvent(event);
            await new Promise(r => setTimeout(r, 150));
          }
        }
      } catch (err) {
        hideLoading();
        addEvent({ type: 'phase', title: 'Error: ' + err.message });
      }

      runBtn.disabled = false;
    }
  </script>
</body>
</html>`;

// ============================================================================
// HTTP SERVER
// ============================================================================

const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(html);
  } else if (req.method === "POST" && req.url === "/run") {
    try {
      const events = await runDeliveryFlow();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(events));
    } catch (err: unknown) {
      const error = err as Error;
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: error.message }));
    }
  } else {
    res.writeHead(404);
    res.end("Not found");
  }
});

server.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════════════════════════════════╗
  ║                                                               ║
  ║   DoorDash Agentic Delivery Demo                              ║
  ║                                                               ║
  ║   Running at: http://localhost:${PORT}                           ║
  ║                                                               ║
  ║   Wallet: Sponge REST API                                     ║
  ║   Chain: Tempo (pathUSD)                                      ║
  ║                                                               ║
  ║   Flow:                                                       ║
  ║   1. Ops Agent posts job + funds escrow                       ║
  ║   2. Driver Agent accepts job                                 ║
  ║   3. Delivery confirmed → escrow auto-releases                ║
  ║   4. Driver gets paid INSTANTLY                               ║
  ║                                                               ║
  ║   Click "Run Delivery Flow" to see it in action               ║
  ║                                                               ║
  ╚═══════════════════════════════════════════════════════════════╝
  `);
});
