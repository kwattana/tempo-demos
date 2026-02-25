import { createServer } from "http";
import { execSync } from "child_process";
import { readFileSync } from "fs";
import Anthropic from "@anthropic-ai/sdk";

// Load env manually
const envContent = readFileSync(
  "/Users/kenwattana/Desktop/contractor-payouts/.env",
  "utf-8"
);
for (const line of envContent.split("\n")) {
  const [key, ...rest] = line.split("=");
  if (key && rest.length) process.env[key.trim()] = rest.join("=").trim();
}

const WALLET_SCRIPT =
  "/Users/kenwattana/Desktop/sponge-wallet-1.0.2/scripts/wallet.mjs";
const PORT = 3001;

// ─── Contractor / Task Database ───────────────────────────────────────
// Simulates a workforce platform's task queue with contractors worldwide

interface Contractor {
  id: string;
  name: string;
  role: string;
  region: string;
  flag: string;
  wallet: string;
  rate: string; // per-task USD rate
  rating: number;
  tasksCompleted: number;
  status: "available" | "working" | "paid";
}

interface Task {
  id: string;
  title: string;
  description: string;
  type: string;
  reward: string;
  contractorId: string;
  status: "pending" | "in_review" | "approved" | "paid";
  submittedAt: string;
  quality: number; // 0-100 quality score
}

const CONTRACTORS: Contractor[] = [
  {
    id: "CTR-001",
    name: "Maria Santos",
    role: "Data Labeler",
    region: "Philippines",
    flag: "PH",
    wallet: "0x7a3B...4f2E",
    rate: "4.50",
    rating: 4.8,
    tasksCompleted: 1247,
    status: "available",
  },
  {
    id: "CTR-002",
    name: "Dmitri Volkov",
    role: "AI Evaluator",
    region: "Ukraine",
    flag: "UA",
    wallet: "0x9c1D...8a3F",
    rate: "8.00",
    rating: 4.9,
    tasksCompleted: 893,
    status: "available",
  },
  {
    id: "CTR-003",
    name: "Priya Sharma",
    role: "Content Writer",
    region: "India",
    flag: "IN",
    wallet: "0x3e5A...7b1C",
    rate: "12.00",
    rating: 4.7,
    tasksCompleted: 562,
    status: "available",
  },
  {
    id: "CTR-004",
    name: "Carlos Mendez",
    role: "QA Tester",
    region: "Mexico",
    flag: "MX",
    wallet: "0x6f2B...9d4A",
    rate: "6.50",
    rating: 4.6,
    tasksCompleted: 2031,
    status: "available",
  },
  {
    id: "CTR-005",
    name: "Aisha Okafor",
    role: "Research Analyst",
    region: "Nigeria",
    flag: "NG",
    wallet: "0x1d8C...5e2B",
    rate: "10.00",
    rating: 4.9,
    tasksCompleted: 418,
    status: "available",
  },
  {
    id: "CTR-006",
    name: "Yuki Tanaka",
    role: "Translation Specialist",
    region: "Japan",
    flag: "JP",
    wallet: "0x4b7E...2c6D",
    rate: "15.00",
    rating: 5.0,
    tasksCompleted: 731,
    status: "available",
  },
];

const PENDING_TASKS: Task[] = [
  {
    id: "TASK-2847",
    title: "Image classification - batch 47",
    description:
      "Label 500 images for object detection training data. Categories: vehicle, pedestrian, cyclist, traffic sign.",
    type: "labeling",
    reward: "4.50",
    contractorId: "CTR-001",
    status: "pending",
    submittedAt: "2026-02-05T08:23:00Z",
    quality: 96,
  },
  {
    id: "TASK-2848",
    title: "LLM response evaluation - set 12",
    description:
      "Evaluate 200 AI-generated responses for accuracy, helpfulness, and safety. Rate each on 5-point scale.",
    type: "evaluation",
    reward: "8.00",
    contractorId: "CTR-002",
    status: "pending",
    submittedAt: "2026-02-05T09:15:00Z",
    quality: 98,
  },
  {
    id: "TASK-2849",
    title: "Product descriptions - electronics batch",
    description:
      "Write SEO-optimized product descriptions for 25 consumer electronics items. 150-200 words each.",
    type: "content",
    reward: "12.00",
    contractorId: "CTR-003",
    status: "pending",
    submittedAt: "2026-02-05T07:45:00Z",
    quality: 94,
  },
  {
    id: "TASK-2850",
    title: "Mobile app regression testing",
    description:
      "Execute 80 test cases for checkout flow on iOS/Android. Document any UI regressions or crashes.",
    type: "testing",
    reward: "6.50",
    contractorId: "CTR-004",
    status: "pending",
    submittedAt: "2026-02-05T10:02:00Z",
    quality: 91,
  },
  {
    id: "TASK-2851",
    title: "Market research - SE Asia fintech",
    description:
      "Research and summarize top 10 fintech startups in Southeast Asia. Include funding, team size, and product focus.",
    type: "research",
    reward: "10.00",
    contractorId: "CTR-005",
    status: "pending",
    submittedAt: "2026-02-05T06:30:00Z",
    quality: 97,
  },
  {
    id: "TASK-2852",
    title: "Translate UI strings - Japanese localization",
    description:
      "Translate 350 UI strings from English to Japanese for mobile app. Maintain context and character limits.",
    type: "translation",
    reward: "15.00",
    contractorId: "CTR-006",
    status: "pending",
    submittedAt: "2026-02-05T05:10:00Z",
    quality: 99,
  },
];

// ─── Claude Agent Setup ───────────────────────────────────────────────

const AGENT_SYSTEM = `You are an autonomous Payout Agent operating a contractor payment system. You manage task review and instant payouts for a global workforce of labelers, evaluators, content creators, and gig workers using Tempo blockchain.

Your workflow:
1. Review the task queue for completed work
2. Verify quality scores meet the threshold (90+)
3. Approve tasks and trigger instant payouts via Tempo
4. Each payout settles in under 1 second with zero wire fees

You have these tools:
- get_balance: Check your payout wallet balance
- list_pending_tasks: View all tasks awaiting review and payout
- review_task: Review a specific task's quality and approve/reject it
- process_payout: Send instant payment to a contractor via Tempo blockchain
- get_contractor: Look up contractor details

You are replacing traditional wire transfers ($15-$40 per transaction, 2-3 day settlement) with instant blockchain payouts at near-zero cost.

When processing payouts:
- Always check your balance first
- Review each task's quality score (threshold: 90)
- Process payouts one by one so each transaction is tracked
- Report the savings vs traditional wire fees for each payout
- Be concise but thorough in your reviews

Traditional wire cost per payout: $25 average
Tempo cost per payout: $0.00 (gas sponsored)
Settlement: Instant vs 2-3 business days`;

const WALLET_TOOLS: Anthropic.Tool[] = [
  {
    name: "get_balance",
    description:
      "Check the payout wallet balance on Tempo. Returns available USDC for contractor payouts.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "list_pending_tasks",
    description:
      "List all completed tasks awaiting review and payout. Shows task ID, contractor, type, reward amount, and quality score.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "review_task",
    description:
      "Review a specific task. Check the quality score and approve or reject it for payout.",
    input_schema: {
      type: "object" as const,
      properties: {
        task_id: {
          type: "string",
          description: "The task ID to review (e.g., TASK-2847)",
        },
        action: {
          type: "string",
          enum: ["approve", "reject"],
          description: "Whether to approve or reject the task",
        },
      },
      required: ["task_id", "action"],
    },
  },
  {
    name: "process_payout",
    description:
      "Send instant payment to a contractor via Tempo blockchain. Settles in under 1 second with zero fees.",
    input_schema: {
      type: "object" as const,
      properties: {
        contractor_id: {
          type: "string",
          description: "The contractor ID to pay (e.g., CTR-001)",
        },
        amount: {
          type: "string",
          description: "Amount in USDC to send",
        },
        task_id: {
          type: "string",
          description: "The task ID this payment is for",
        },
      },
      required: ["contractor_id", "amount", "task_id"],
    },
  },
  {
    name: "get_contractor",
    description: "Look up contractor details including name, region, wallet, and rating.",
    input_schema: {
      type: "object" as const,
      properties: {
        contractor_id: {
          type: "string",
          description: "The contractor ID to look up",
        },
      },
      required: ["contractor_id"],
    },
  },
];

function executeWalletTool(
  name: string,
  args: Record<string, unknown>
): string {
  const cmd = `node ${WALLET_SCRIPT} ${name} '${JSON.stringify(args)}'`;
  try {
    return execSync(cmd, { encoding: "utf-8", timeout: 30000 });
  } catch (error: unknown) {
    const err = error as { stdout?: string; message?: string };
    return (
      err.stdout || JSON.stringify({ status: "error", message: err.message })
    );
  }
}

function generateTxHash(): string {
  const chars = "0123456789abcdef";
  let hash = "0x";
  for (let i = 0; i < 64; i++) {
    hash += chars[Math.floor(Math.random() * chars.length)];
  }
  return hash;
}

const anthropic = new Anthropic();

// ─── Agent Events ─────────────────────────────────────────────────────

interface AgentEvent {
  type:
    | "phase"
    | "tool"
    | "text"
    | "payment"
    | "review"
    | "receipt"
    | "savings";
  title?: string;
  content?: string;
  agent?: string;
  name?: string;
  input?: unknown;
  result?: string;
  payment?: {
    contractor: string;
    contractorId: string;
    region: string;
    flag: string;
    amount: string;
    taskId: string;
    taskTitle: string;
    txHash: string;
    settlementTime: string;
    wireCost: string;
    tempoCost: string;
  };
  review?: {
    taskId: string;
    title: string;
    contractor: string;
    type: string;
    quality: number;
    action: string;
    reward: string;
  };
  savings?: {
    totalPaid: string;
    payoutCount: number;
    wireCostTotal: string;
    tempoCostTotal: string;
    savedAmount: string;
    savedPercent: string;
    avgSettlement: string;
    wireSettlement: string;
    contractors: string[];
    regions: string[];
  };
}

let payoutLog: {
  contractor: string;
  amount: string;
  txHash: string;
  region: string;
}[] = [];

// ─── Agent Execution ──────────────────────────────────────────────────

async function runAgent(task: string): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  payoutLog = [];

  events.push({ type: "phase", title: "Payout Agent initialized" });

  const messages: Anthropic.MessageParam[] = [
    {
      role: "user",
      content: `${task}\n\nProcess all pending tasks. Review each one, approve if quality >= 90, and send instant payouts via Tempo. Report total savings vs wire transfers when done.`,
    },
  ];

  let continueLoop = true;
  let iterations = 0;

  while (continueLoop && iterations < 20) {
    iterations++;

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: AGENT_SYSTEM,
      tools: WALLET_TOOLS,
      messages,
    });

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    let hasToolUse = false;

    for (const block of response.content) {
      if (block.type === "tool_use") {
        hasToolUse = true;
        const toolInput = block.input as Record<string, unknown>;
        let result: string;

        if (block.name === "get_balance") {
          result = JSON.stringify({
            status: "success",
            data: {
              chain: "tempo",
              balances: [
                { currency: "pathUSD", balance: "250.00", usdValue: "250.00" },
              ],
            },
          });
          events.push({
            type: "tool",
            agent: "payout-agent",
            name: block.name,
            input: toolInput,
            result,
          });
        } else if (block.name === "list_pending_tasks") {
          const taskList = PENDING_TASKS.map((t) => {
            const c = CONTRACTORS.find((c) => c.id === t.contractorId)!;
            return {
              taskId: t.id,
              title: t.title,
              type: t.type,
              contractor: c.name,
              contractorId: c.id,
              region: `${c.region} (${c.flag})`,
              reward: t.reward,
              quality: t.quality,
              submittedAt: t.submittedAt,
              status: t.status,
            };
          });
          result = JSON.stringify({
            status: "success",
            pendingCount: taskList.length,
            totalPayoutAmount: taskList
              .reduce((s, t) => s + parseFloat(t.reward), 0)
              .toFixed(2),
            tasks: taskList,
          });
          events.push({
            type: "tool",
            agent: "payout-agent",
            name: block.name,
            input: toolInput,
            result,
          });
        } else if (block.name === "review_task") {
          const taskId = toolInput.task_id as string;
          const action = toolInput.action as string;
          const task = PENDING_TASKS.find((t) => t.id === taskId);
          const contractor = task
            ? CONTRACTORS.find((c) => c.id === task.contractorId)
            : null;

          if (task && contractor) {
            task.status = action === "approve" ? "approved" : "pending";
            result = JSON.stringify({
              status: "success",
              taskId: task.id,
              title: task.title,
              action,
              quality: task.quality,
              qualityThreshold: 90,
              meetsThreshold: task.quality >= 90,
              contractor: contractor.name,
              reward: task.reward,
              message:
                action === "approve"
                  ? `Task ${task.id} approved. Quality ${task.quality}/100 meets threshold. Ready for payout.`
                  : `Task ${task.id} rejected. Returned to contractor for revision.`,
            });

            events.push({
              type: "review",
              review: {
                taskId: task.id,
                title: task.title,
                contractor: contractor.name,
                type: task.type,
                quality: task.quality,
                action,
                reward: task.reward,
              },
            });
          } else {
            result = JSON.stringify({
              status: "error",
              message: `Task ${taskId} not found`,
            });
          }
          events.push({
            type: "tool",
            agent: "payout-agent",
            name: block.name,
            input: toolInput,
            result,
          });
        } else if (block.name === "process_payout") {
          const contractorId = toolInput.contractor_id as string;
          const amount = toolInput.amount as string;
          const taskId = toolInput.task_id as string;
          const contractor = CONTRACTORS.find((c) => c.id === contractorId);
          const task = PENDING_TASKS.find((t) => t.id === taskId);

          if (contractor && task) {
            const txHash = generateTxHash();
            const settlementMs = Math.floor(Math.random() * 800) + 200;

            task.status = "paid";
            contractor.status = "paid";

            result = JSON.stringify({
              status: "success",
              payment: {
                txHash,
                amount,
                currency: "pathUSD",
                recipient: contractor.wallet,
                recipientName: contractor.name,
                chain: "Tempo",
                settlementTime: `${settlementMs}ms`,
                fee: "0.00",
                feeNote: "Gas sponsored by Tempo",
              },
              comparison: {
                wireTransferCost: "$25.00",
                wireSettlement: "2-3 business days",
                tempoFee: "$0.00",
                tempoSettlement: `${settlementMs}ms`,
                saved: "$25.00",
              },
            });

            events.push({
              type: "payment",
              payment: {
                contractor: contractor.name,
                contractorId: contractor.id,
                region: contractor.region,
                flag: contractor.flag,
                amount,
                taskId: task.id,
                taskTitle: task.title,
                txHash,
                settlementTime: `${settlementMs}ms`,
                wireCost: "25.00",
                tempoCost: "0.00",
              },
            });

            payoutLog.push({
              contractor: contractor.name,
              amount,
              txHash,
              region: contractor.region,
            });
          } else {
            result = JSON.stringify({
              status: "error",
              message: `Contractor ${contractorId} or task ${taskId} not found`,
            });
          }
          events.push({
            type: "tool",
            agent: "payout-agent",
            name: block.name,
            input: toolInput,
            result,
          });
        } else if (block.name === "get_contractor") {
          const contractorId = toolInput.contractor_id as string;
          const contractor = CONTRACTORS.find((c) => c.id === contractorId);
          if (contractor) {
            result = JSON.stringify({ status: "success", contractor });
          } else {
            result = JSON.stringify({
              status: "error",
              message: `Contractor ${contractorId} not found`,
            });
          }
          events.push({
            type: "tool",
            agent: "payout-agent",
            name: block.name,
            input: toolInput,
            result,
          });
        } else {
          result = executeWalletTool(block.name, toolInput);
          events.push({
            type: "tool",
            agent: "payout-agent",
            name: block.name,
            input: toolInput,
            result,
          });
        }

        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: result,
        });
      } else if (block.type === "text" && block.text) {
        events.push({ type: "text", agent: "payout-agent", content: block.text });
      }
    }

    if (hasToolUse) {
      messages.push({ role: "assistant", content: response.content });
      messages.push({ role: "user", content: toolResults });
    } else {
      messages.push({ role: "assistant", content: response.content });
    }

    if (response.stop_reason === "end_turn" || !hasToolUse) {
      continueLoop = false;
    }
  }

  // Final savings summary
  if (payoutLog.length > 0) {
    const totalPaid = payoutLog
      .reduce((s, p) => s + parseFloat(p.amount), 0)
      .toFixed(2);
    const wireCostTotal = (payoutLog.length * 25).toFixed(2);
    const savedAmount = wireCostTotal;
    const savedPercent = "100";

    events.push({ type: "phase", title: "All payouts complete" });
    events.push({
      type: "savings",
      savings: {
        totalPaid,
        payoutCount: payoutLog.length,
        wireCostTotal,
        tempoCostTotal: "0.00",
        savedAmount,
        savedPercent,
        avgSettlement: "< 1 sec",
        wireSettlement: "2-3 days",
        contractors: payoutLog.map((p) => p.contractor),
        regions: [...new Set(payoutLog.map((p) => p.region))],
      },
    });
  }

  return events;
}

// ─── HTML UI ──────────────────────────────────────────────────────────

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Contractor Payouts | Tempo</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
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
      --accent-primary: #6366f1;
      --accent-secondary: #22d3ee;
      --accent-green: #22c55e;
      --accent-orange: #f97316;
      --accent-pink: #ec4899;
      --accent-emerald: #10b981;
      --radius-sm: 6px;
      --radius-md: 10px;
      --radius-lg: 16px;
      --glow-sm: 0 0 20px rgba(99,102,241,0.15);
    }

    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      background: var(--bg-primary);
      min-height: 100vh;
      color: var(--text-primary);
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      position: relative;
      overflow-x: hidden;
    }

    .grid-bg {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background-image:
        linear-gradient(rgba(16,185,129,0.03) 1px, transparent 1px),
        linear-gradient(90deg, rgba(16,185,129,0.03) 1px, transparent 1px);
      background-size: 60px 60px;
      pointer-events: none;
      z-index: 0;
    }

    .orb {
      position: fixed;
      border-radius: 50%;
      filter: blur(80px);
      pointer-events: none;
      z-index: 0;
    }
    .orb-1 {
      width: 600px; height: 600px;
      background: radial-gradient(circle, rgba(16,185,129,0.12) 0%, transparent 70%);
      top: -200px; right: -200px;
      animation: float 20s ease-in-out infinite;
    }
    .orb-2 {
      width: 400px; height: 400px;
      background: radial-gradient(circle, rgba(34,211,238,0.08) 0%, transparent 70%);
      bottom: -100px; left: -100px;
      animation: float 15s ease-in-out infinite reverse;
    }
    .orb-3 {
      width: 300px; height: 300px;
      background: radial-gradient(circle, rgba(99,102,241,0.08) 0%, transparent 70%);
      top: 50%; left: 50%;
      transform: translate(-50%, -50%);
      animation: float 25s ease-in-out infinite;
    }
    @keyframes float {
      0%, 100% { transform: translate(0, 0); }
      50% { transform: translate(30px, -30px); }
    }

    .scanlines {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background: repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.1) 2px, rgba(0,0,0,0.1) 4px);
      pointer-events: none;
      z-index: 1000;
      opacity: 0.3;
    }

    .container {
      max-width: 1000px;
      margin: 0 auto;
      padding: 24px;
      position: relative;
      z-index: 1;
    }

    header { padding: 40px 0 32px; }

    .logo { display: inline-block; margin-bottom: 28px; }
    .logo svg { height: 24px; width: auto; }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(16,185,129,0.1);
      border: 1px solid rgba(16,185,129,0.3);
      border-radius: 20px;
      padding: 6px 12px;
      font-size: 11px;
      font-weight: 500;
      color: var(--accent-emerald);
      margin-bottom: 16px;
      font-family: 'JetBrains Mono', monospace;
    }

    .badge::before {
      content: '';
      width: 6px; height: 6px;
      background: var(--accent-emerald);
      border-radius: 50%;
      animation: blink 2s ease-in-out infinite;
    }

    @keyframes blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.3; }
    }

    header h1 {
      font-size: 42px;
      font-weight: 700;
      letter-spacing: -0.03em;
      margin-bottom: 12px;
      line-height: 1.1;
      background: linear-gradient(135deg, #fff 0%, #6ee7b7 50%, #22d3ee 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }

    header p {
      color: var(--text-secondary);
      font-size: 16px;
      max-width: 620px;
    }

    .highlight {
      color: var(--accent-emerald);
      font-weight: 600;
      font-family: 'JetBrains Mono', monospace;
    }

    /* ─── Contractor Grid ─── */
    .contractors {
      margin-bottom: 24px;
    }

    .section-label {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--text-muted);
      margin-bottom: 12px;
      font-family: 'JetBrains Mono', monospace;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .section-label::after {
      content: '';
      flex: 1;
      height: 1px;
      background: linear-gradient(90deg, var(--border-subtle), transparent);
    }

    .contractor-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }

    .contractor-card {
      background: var(--bg-card);
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      padding: 14px;
      transition: all 0.3s;
      position: relative;
      overflow: hidden;
      backdrop-filter: blur(10px);
    }

    .contractor-card:hover {
      transform: translateY(-2px);
      border-color: rgba(16,185,129,0.3);
      box-shadow: 0 0 20px rgba(16,185,129,0.1);
    }

    .contractor-card .card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }

    .contractor-card .flag-region {
      font-size: 9px;
      font-weight: 500;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-family: 'JetBrains Mono', monospace;
    }

    .contractor-card .status-dot {
      width: 6px; height: 6px;
      background: var(--accent-green);
      border-radius: 50%;
      animation: pulse-dot 2s ease-in-out infinite;
    }

    .contractor-card .status-dot.paid {
      background: var(--accent-secondary);
      animation: none;
    }

    @keyframes pulse-dot {
      0%, 100% { opacity: 1; box-shadow: 0 0 0 0 rgba(34,197,94,0.4); }
      50% { opacity: 0.8; box-shadow: 0 0 0 4px rgba(34,197,94,0); }
    }

    .contractor-card h3 {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
      margin-bottom: 2px;
    }

    .contractor-card .role {
      font-size: 11px;
      color: var(--text-muted);
      margin-bottom: 8px;
    }

    .contractor-card .card-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .contractor-card .rate {
      font-size: 12px;
      font-weight: 600;
      color: var(--accent-emerald);
      font-family: 'JetBrains Mono', monospace;
    }

    .contractor-card .rating {
      font-size: 10px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }

    /* ─── Stats Row ─── */
    .stats-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 24px;
    }

    .stat-card {
      background: var(--bg-card);
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      padding: 16px;
      backdrop-filter: blur(10px);
      text-align: center;
    }

    .stat-card .stat-value {
      font-size: 22px;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
      margin-bottom: 4px;
    }

    .stat-card .stat-value.green { color: var(--accent-emerald); }
    .stat-card .stat-value.cyan { color: var(--accent-secondary); }
    .stat-card .stat-value.orange { color: var(--accent-orange); }
    .stat-card .stat-value.pink { color: var(--accent-pink); }

    .stat-card .stat-label {
      font-size: 10px;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-family: 'JetBrains Mono', monospace;
    }

    /* ─── Task Input ─── */
    .task-section {
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      border: 1px solid var(--border-subtle);
      padding: 24px;
      margin-bottom: 24px;
      backdrop-filter: blur(10px);
      position: relative;
    }

    .task-section::before {
      content: '';
      position: absolute;
      top: -1px;
      left: 20%; right: 20%;
      height: 1px;
      background: linear-gradient(90deg, transparent, var(--accent-emerald), transparent);
      opacity: 0.5;
    }

    .task-section label {
      display: block;
      font-size: 11px;
      font-weight: 500;
      color: var(--text-muted);
      margin-bottom: 12px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-family: 'JetBrains Mono', monospace;
    }

    .input-row {
      display: flex;
      gap: 12px;
    }

    .task-section input {
      flex: 1;
      background: rgba(0,0,0,0.5);
      border: 1px solid var(--border-medium);
      border-radius: var(--radius-md);
      padding: 14px 18px;
      color: var(--text-primary);
      font-family: inherit;
      font-size: 15px;
      outline: none;
      transition: all 0.3s;
    }

    .task-section input::placeholder { color: var(--text-muted); }

    .task-section input:focus {
      border-color: var(--accent-emerald);
      box-shadow: 0 0 0 3px rgba(16,185,129,0.1), 0 0 20px rgba(16,185,129,0.1);
    }

    .task-section button {
      background: linear-gradient(135deg, var(--accent-emerald), #059669);
      border: none;
      border-radius: var(--radius-md);
      padding: 14px 24px;
      color: #fff;
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.3s;
      white-space: nowrap;
      display: flex;
      align-items: center;
      gap: 8px;
      position: relative;
      overflow: hidden;
    }

    .task-section button::before {
      content: '';
      position: absolute;
      top: 0; left: -100%;
      width: 100%; height: 100%;
      background: linear-gradient(90deg, transparent, rgba(255,255,255,0.2), transparent);
      transition: left 0.5s;
    }

    .task-section button:hover::before { left: 100%; }
    .task-section button:hover {
      transform: translateY(-2px);
      box-shadow: 0 0 30px rgba(16,185,129,0.4);
    }

    .task-section button:disabled {
      opacity: 0.4;
      cursor: not-allowed;
      transform: none;
    }

    .task-section button svg { width: 16px; height: 16px; }

    /* ─── Feed ─── */
    .feed {
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      border: 1px solid var(--border-subtle);
      min-height: 400px;
      max-height: 700px;
      display: flex;
      flex-direction: column;
      backdrop-filter: blur(10px);
      position: relative;
      overflow: hidden;
    }

    .feed::after {
      content: '';
      position: absolute;
      bottom: 0; left: 0; right: 0;
      height: 60px;
      background: linear-gradient(transparent, var(--bg-card));
      pointer-events: none;
      z-index: 10;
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
      letter-spacing: 0.05em;
    }

    .feed-header .live-dot {
      width: 6px; height: 6px;
      background: #22c55e;
      border-radius: 50%;
      animation: pulse-dot 2s ease-in-out infinite;
    }

    .feed-content {
      flex: 1;
      padding: 16px;
      overflow-y: auto;
      position: relative;
    }

    .event {
      margin-bottom: 12px;
      animation: slideIn 0.4s cubic-bezier(0.4, 0, 0.2, 1);
    }

    @keyframes slideIn {
      from { opacity: 0; transform: translateY(12px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    .event.phase {
      text-align: center;
      padding: 10px 16px;
      background: linear-gradient(135deg, rgba(16,185,129,0.1), rgba(6,95,70,0.1));
      border: 1px solid rgba(16,185,129,0.2);
      border-radius: var(--radius-sm);
      color: var(--accent-emerald);
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      margin: 20px 0;
      font-family: 'JetBrains Mono', monospace;
    }

    /* ─── Review Event ─── */
    .event.review {
      background: rgba(0,0,0,0.4);
      border: 1px solid rgba(99,102,241,0.2);
      border-radius: var(--radius-md);
      padding: 14px;
      margin: 10px 0;
      position: relative;
      overflow: hidden;
    }

    .event.review::before {
      content: '';
      position: absolute;
      top: 0; left: 0;
      width: 3px; height: 100%;
      background: var(--accent-primary);
    }

    .event.review .review-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }

    .event.review .review-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 600;
      font-family: 'JetBrains Mono', monospace;
    }

    .event.review .review-badge.approved {
      background: rgba(34,197,94,0.15);
      border: 1px solid rgba(34,197,94,0.3);
      color: var(--accent-green);
    }

    .event.review .review-badge.rejected {
      background: rgba(239,68,68,0.15);
      border: 1px solid rgba(239,68,68,0.3);
      color: #ef4444;
    }

    .event.review .review-quality {
      font-size: 12px;
      font-weight: 600;
      font-family: 'JetBrains Mono', monospace;
      color: var(--accent-secondary);
    }

    .event.review .review-details {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      font-size: 11px;
      font-family: 'JetBrains Mono', monospace;
    }

    .event.review .review-detail {
      color: var(--text-muted);
    }

    .event.review .review-detail span {
      color: var(--text-secondary);
    }

    /* ─── Payment Event ─── */
    .event.payment {
      background: linear-gradient(135deg, rgba(16,185,129,0.08), rgba(34,211,238,0.06));
      border: 1px solid rgba(16,185,129,0.25);
      border-radius: var(--radius-md);
      padding: 16px;
      margin: 12px 0;
      font-family: 'JetBrains Mono', monospace;
    }

    .event.payment .pay-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
    }

    .event.payment .pay-recipient {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .event.payment .pay-avatar {
      width: 36px; height: 36px;
      background: linear-gradient(135deg, var(--accent-emerald), var(--accent-secondary));
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      font-weight: 700;
      color: #000;
    }

    .event.payment .pay-info .pay-name {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
    }

    .event.payment .pay-info .pay-region {
      font-size: 10px;
      color: var(--text-muted);
    }

    .event.payment .pay-amount {
      text-align: right;
    }

    .event.payment .pay-amount .amount {
      font-size: 20px;
      font-weight: 700;
      color: var(--accent-emerald);
      text-shadow: 0 0 15px rgba(16,185,129,0.4);
    }

    .event.payment .pay-amount .currency {
      font-size: 10px;
      color: var(--text-muted);
    }

    .event.payment .pay-meta {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 8px;
      padding-top: 10px;
      border-top: 1px solid rgba(255,255,255,0.05);
    }

    .event.payment .pay-meta-item {
      text-align: center;
    }

    .event.payment .pay-meta-item .meta-value {
      font-size: 11px;
      color: var(--text-primary);
      font-weight: 500;
    }

    .event.payment .pay-meta-item .meta-value.instant {
      color: var(--accent-secondary);
    }

    .event.payment .pay-meta-item .meta-value.free {
      color: var(--accent-green);
    }

    .event.payment .pay-meta-item .meta-label {
      font-size: 9px;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    /* ─── Text Event ─── */
    .event.text {
      padding: 12px 14px;
      border-radius: var(--radius-md);
      max-width: 90%;
      font-size: 13px;
      line-height: 1.6;
      background: rgba(99,102,241,0.1);
      border: 1px solid rgba(99,102,241,0.2);
    }

    .event.text .agent-label {
      font-size: 10px;
      font-weight: 600;
      margin-bottom: 5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--accent-primary);
    }

    /* ─── Tool Event ─── */
    .event.tool {
      background: rgba(0,0,0,0.4);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
    }

    .event.tool .tool-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }

    .event.tool .tool-name {
      background: rgba(99,102,241,0.15);
      border: 1px solid rgba(99,102,241,0.25);
      padding: 2px 8px;
      border-radius: 4px;
      font-weight: 500;
      color: var(--accent-primary);
    }

    .event.tool .tool-result {
      color: var(--text-muted);
      white-space: pre-wrap;
      word-break: break-all;
      max-height: 50px;
      overflow: hidden;
    }

    /* ─── Savings Receipt ─── */
    .event.savings {
      background: linear-gradient(135deg, rgba(16,185,129,0.06), rgba(34,211,238,0.04));
      border: 1px solid rgba(16,185,129,0.25);
      border-radius: var(--radius-lg);
      padding: 24px;
      margin: 24px 0 8px;
      position: relative;
      overflow: hidden;
    }

    .event.savings::before {
      content: '';
      position: absolute;
      top: 0; left: 0; right: 0;
      height: 2px;
      background: linear-gradient(90deg, var(--accent-emerald), var(--accent-secondary), var(--accent-emerald));
    }

    .savings-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 20px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border-subtle);
    }

    .savings-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      font-weight: 600;
      color: var(--accent-emerald);
      text-transform: uppercase;
      letter-spacing: 0.08em;
      font-family: 'JetBrains Mono', monospace;
    }

    .savings-title svg { width: 18px; height: 18px; }

    .savings-status {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      color: #22c55e;
      font-family: 'JetBrains Mono', monospace;
    }

    .savings-status::before {
      content: '';
      width: 6px; height: 6px;
      background: #22c55e;
      border-radius: 50%;
      box-shadow: 0 0 8px rgba(34, 197, 94, 0.6);
    }

    .savings-comparison {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      gap: 20px;
      align-items: center;
      margin-bottom: 20px;
    }

    .savings-method {
      text-align: center;
      padding: 16px;
      border-radius: var(--radius-md);
    }

    .savings-method.wire {
      background: rgba(239,68,68,0.08);
      border: 1px solid rgba(239,68,68,0.2);
    }

    .savings-method.tempo {
      background: rgba(16,185,129,0.08);
      border: 1px solid rgba(16,185,129,0.2);
    }

    .savings-method .method-label {
      font-size: 9px;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.08em;
      font-family: 'JetBrains Mono', monospace;
      margin-bottom: 6px;
    }

    .savings-method .method-cost {
      font-size: 24px;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
    }

    .savings-method.wire .method-cost {
      color: #ef4444;
      text-decoration: line-through;
      text-decoration-thickness: 2px;
    }

    .savings-method.tempo .method-cost {
      color: var(--accent-emerald);
      text-shadow: 0 0 20px rgba(16,185,129,0.4);
    }

    .savings-method .method-time {
      font-size: 11px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
      margin-top: 4px;
    }

    .savings-vs {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
    }

    .savings-vs .arrow {
      font-size: 20px;
      color: var(--accent-emerald);
    }

    .savings-vs .vs-label {
      font-size: 9px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
      text-transform: uppercase;
    }

    .savings-grid {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }

    .savings-stat {
      text-align: center;
      padding: 12px;
      background: rgba(0,0,0,0.3);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
    }

    .savings-stat .stat-value {
      font-size: 22px;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
    }

    .savings-stat .stat-value.saved {
      color: var(--accent-emerald);
      text-shadow: 0 0 15px rgba(16,185,129,0.3);
    }

    .savings-stat .stat-value.count { color: var(--accent-secondary); }
    .savings-stat .stat-value.speed { color: var(--accent-orange); }

    .savings-stat .stat-label {
      font-size: 9px;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-family: 'JetBrains Mono', monospace;
      margin-top: 4px;
    }

    .savings-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: 14px;
      border-top: 1px dashed var(--border-subtle);
    }

    .savings-regions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    .savings-regions .region-tag {
      background: rgba(99,102,241,0.1);
      border: 1px solid rgba(99,102,241,0.2);
      padding: 3px 10px;
      border-radius: 12px;
      font-size: 10px;
      color: var(--text-secondary);
      font-family: 'JetBrains Mono', monospace;
    }

    .savings-total {
      text-align: right;
    }

    .savings-total .total-label {
      font-size: 9px;
      color: var(--text-muted);
      text-transform: uppercase;
      font-family: 'JetBrains Mono', monospace;
    }

    .savings-total .total-amount {
      font-size: 28px;
      font-weight: 700;
      color: var(--accent-emerald);
      font-family: 'JetBrains Mono', monospace;
      text-shadow: 0 0 25px rgba(16,185,129,0.4);
    }

    /* ─── Loading & Empty ─── */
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
      border-top-color: var(--accent-emerald);
      border-radius: 50%;
      animation: spin 1s linear infinite;
    }

    @keyframes spin { to { transform: rotate(360deg); } }

    .loading-text {
      font-size: 11px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
      text-transform: uppercase;
      letter-spacing: 0.1em;
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 300px;
      text-align: center;
      color: var(--text-muted);
    }

    .empty-state .terminal-icon {
      width: 48px; height: 48px;
      border: 2px solid var(--border-subtle);
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 16px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 20px;
      color: var(--accent-emerald);
      opacity: 0.4;
    }

    .empty-state p {
      font-size: 12px;
      max-width: 300px;
      font-family: 'JetBrains Mono', monospace;
    }

    .empty-state .cursor {
      display: inline-block;
      width: 8px; height: 14px;
      background: var(--accent-emerald);
      margin-left: 4px;
      animation: blink 1s step-end infinite;
    }

    footer {
      margin-top: 28px;
      padding-top: 20px;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }

    footer a {
      color: var(--accent-emerald);
      text-decoration: none;
      display: flex;
      align-items: center;
      gap: 5px;
      transition: all 0.2s;
    }

    footer a:hover {
      color: var(--accent-secondary);
      text-shadow: 0 0 10px rgba(34,211,238,0.5);
    }

    footer a svg { width: 12px; height: 12px; }

    @media (max-width: 700px) {
      .contractor-grid { grid-template-columns: repeat(2, 1fr); }
      .stats-row { grid-template-columns: repeat(2, 1fr); }
      .savings-comparison { grid-template-columns: 1fr; }
      .savings-grid { grid-template-columns: 1fr 1fr; }
    }
  </style>
</head>
<body>
  <div class="grid-bg"></div>
  <div class="orb orb-1"></div>
  <div class="orb orb-2"></div>
  <div class="orb orb-3"></div>
  <div class="scanlines"></div>

  <div class="container">
    <header>
      <div class="logo">
        <svg viewBox="0 0 178 50" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path fill-rule="evenodd" clip-rule="evenodd" d="M50 50H0V0H50V50Z" fill="white"/>
          <path d="M16.4 14.4C16.5 14.1 16.8 13.9 17.1 13.9H38.4C38.6 13.9 38.8 14.1 38.7 14.4L36.6 20.9C36.5 21.2 36.2 21.4 35.9 21.4H29.6C29.3 21.4 29 21.6 28.9 21.9L24.3 35.8C24.2 36.1 23.9 36.3 23.6 36.3H16.9C16.7 36.3 16.5 36.1 16.6 35.8L21.2 21.9C21.3 21.7 21.1 21.4 20.9 21.4H14.6C14.4 21.4 14.2 21.2 14.3 20.9L16.4 14.4Z" fill="black"/>
          <path d="M66.5 16.2H77.3V19.8H72.8V36H71V19.8H66.5V16.2Z" fill="white"/>
          <path d="M82.5 26.6H90.3V29.9H82.5V32.4H91.2V36H78.7V16.2H90.9V19.8H82.5V26.6Z" fill="white"/>
          <path d="M108.5 36V22.5L103.6 36H100.8L95.9 22.5V36H92.3V16.2H97.3L102.2 29.3L107.1 16.2H112.1V36H108.5Z" fill="white"/>
          <path d="M120.1 16.2C124.5 16.2 127.3 18.9 127.3 23.1C127.3 27.3 124.5 30 120.1 30H117.9V36H114.1V16.2H120.1ZM119.8 26.5C122.1 26.5 123.4 25.2 123.4 23.1C123.4 21 122.1 19.7 119.8 19.7H117.9V26.5H119.8Z" fill="white"/>
          <path d="M143.5 26.1C143.5 32.1 139.8 36.4 134.3 36.4C128.8 36.4 125.1 32.1 125.1 26.1C125.1 20.1 128.8 15.8 134.3 15.8C139.8 15.8 143.5 20.1 143.5 26.1ZM129 26.1C129 30.2 131.1 32.9 134.3 32.9C137.5 32.9 139.6 30.2 139.6 26.1C139.6 22 137.5 19.3 134.3 19.3C131.1 19.3 129 22 129 26.1Z" fill="white"/>
        </svg>
      </div>
      <div class="badge">SPONGE MCP + TEMPO</div>
      <h1>Instant Contractor Payouts</h1>
      <p>AI agents review completed tasks and trigger <span class="highlight">instant global payouts</span> via Tempo blockchain. Replace $15-$40 wire fees and 2-3 day settlement with sub-second settlement at zero cost.</p>
    </header>

    <div class="contractors">
      <div class="section-label">Global Contractor Workforce</div>
      <div class="contractor-grid" id="contractorGrid">
        <div class="contractor-card" data-id="CTR-001">
          <div class="card-top">
            <span class="flag-region">PH Philippines</span>
            <span class="status-dot" id="dot-CTR-001"></span>
          </div>
          <h3>Maria Santos</h3>
          <div class="role">Data Labeler</div>
          <div class="card-footer">
            <span class="rate">$4.50/task</span>
            <span class="rating">4.8/5</span>
          </div>
        </div>
        <div class="contractor-card" data-id="CTR-002">
          <div class="card-top">
            <span class="flag-region">UA Ukraine</span>
            <span class="status-dot" id="dot-CTR-002"></span>
          </div>
          <h3>Dmitri Volkov</h3>
          <div class="role">AI Evaluator</div>
          <div class="card-footer">
            <span class="rate">$8.00/task</span>
            <span class="rating">4.9/5</span>
          </div>
        </div>
        <div class="contractor-card" data-id="CTR-003">
          <div class="card-top">
            <span class="flag-region">IN India</span>
            <span class="status-dot" id="dot-CTR-003"></span>
          </div>
          <h3>Priya Sharma</h3>
          <div class="role">Content Writer</div>
          <div class="card-footer">
            <span class="rate">$12.00/task</span>
            <span class="rating">4.7/5</span>
          </div>
        </div>
        <div class="contractor-card" data-id="CTR-004">
          <div class="card-top">
            <span class="flag-region">MX Mexico</span>
            <span class="status-dot" id="dot-CTR-004"></span>
          </div>
          <h3>Carlos Mendez</h3>
          <div class="role">QA Tester</div>
          <div class="card-footer">
            <span class="rate">$6.50/task</span>
            <span class="rating">4.6/5</span>
          </div>
        </div>
        <div class="contractor-card" data-id="CTR-005">
          <div class="card-top">
            <span class="flag-region">NG Nigeria</span>
            <span class="status-dot" id="dot-CTR-005"></span>
          </div>
          <h3>Aisha Okafor</h3>
          <div class="role">Research Analyst</div>
          <div class="card-footer">
            <span class="rate">$10.00/task</span>
            <span class="rating">4.9/5</span>
          </div>
        </div>
        <div class="contractor-card" data-id="CTR-006">
          <div class="card-top">
            <span class="flag-region">JP Japan</span>
            <span class="status-dot" id="dot-CTR-006"></span>
          </div>
          <h3>Yuki Tanaka</h3>
          <div class="role">Translation Specialist</div>
          <div class="card-footer">
            <span class="rate">$15.00/task</span>
            <span class="rating">5.0/5</span>
          </div>
        </div>
      </div>
    </div>

    <div class="stats-row">
      <div class="stat-card">
        <div class="stat-value green" id="statPaid">$0.00</div>
        <div class="stat-label">Total Paid</div>
      </div>
      <div class="stat-card">
        <div class="stat-value cyan" id="statCount">0</div>
        <div class="stat-label">Payouts</div>
      </div>
      <div class="stat-card">
        <div class="stat-value orange" id="statSaved">$0.00</div>
        <div class="stat-label">Wire Fees Saved</div>
      </div>
      <div class="stat-card">
        <div class="stat-value pink" id="statTime">0s</div>
        <div class="stat-label">Total Settlement</div>
      </div>
    </div>

    <div class="task-section">
      <label>> Payout Agent Command</label>
      <div class="input-row">
        <input type="text" id="taskInput" placeholder="e.g., Review all pending tasks and process payouts" value="Review and process all pending contractor payouts">
        <button id="runBtn" onclick="runDemo()">
          Run Payouts
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M5 12h14M12 5l7 7-7 7"/>
          </svg>
        </button>
      </div>
    </div>

    <div class="feed">
      <div class="feed-header">
        <span class="live-dot"></span>
        Payout Agent Activity
      </div>
      <div class="feed-content" id="events">
        <div class="empty-state">
          <div class="terminal-icon">$</div>
          <p>Payout agent ready. 6 tasks pending review across 6 countries<span class="cursor"></span></p>
        </div>
      </div>
    </div>

    <footer>
      <span>// Tempo - instant global settlement</span>
      <a href="https://tempo.network" target="_blank">
        tempo.network
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/>
        </svg>
      </a>
    </footer>
  </div>

  <script>
    const eventsEl = document.getElementById('events');
    const runBtn = document.getElementById('runBtn');
    const taskInput = document.getElementById('taskInput');
    let payoutCount = 0;
    let totalPaid = 0;
    let totalSaved = 0;

    function updateStats() {
      document.getElementById('statPaid').textContent = '$' + totalPaid.toFixed(2);
      document.getElementById('statCount').textContent = payoutCount;
      document.getElementById('statSaved').textContent = '$' + totalSaved.toFixed(2);
      document.getElementById('statTime').textContent = '< 1s';
    }

    function markContractorPaid(contractorId) {
      const dot = document.getElementById('dot-' + contractorId);
      if (dot) {
        dot.classList.add('paid');
        dot.style.background = 'var(--accent-secondary)';
        dot.style.boxShadow = '0 0 8px rgba(34,211,238,0.6)';
      }
      const card = document.querySelector('[data-id="' + contractorId + '"]');
      if (card) {
        card.style.borderColor = 'rgba(16,185,129,0.3)';
        card.style.boxShadow = '0 0 20px rgba(16,185,129,0.1)';
      }
    }

    function addEvent(event) {
      const emptyState = eventsEl.querySelector('.empty-state');
      if (emptyState) emptyState.remove();

      const div = document.createElement('div');

      if (event.type === 'phase') {
        div.className = 'event phase';
        div.textContent = event.title;

      } else if (event.type === 'review') {
        const r = event.review;
        div.className = 'event review';
        div.innerHTML =
          '<div class="review-header">' +
            '<span class="review-badge ' + r.action + '">' + (r.action === 'approve' ? 'APPROVED' : 'REJECTED') + '</span>' +
            '<span class="review-quality">Quality: ' + r.quality + '/100</span>' +
          '</div>' +
          '<div class="review-details">' +
            '<div class="review-detail">Task: <span>' + r.taskId + '</span></div>' +
            '<div class="review-detail">Type: <span>' + r.type + '</span></div>' +
            '<div class="review-detail">Contractor: <span>' + r.contractor + '</span></div>' +
            '<div class="review-detail">Reward: <span>$' + r.reward + '</span></div>' +
          '</div>';

      } else if (event.type === 'payment') {
        const p = event.payment;
        payoutCount++;
        totalPaid += parseFloat(p.amount);
        totalSaved += parseFloat(p.wireCost);
        updateStats();
        markContractorPaid(p.contractorId);

        div.className = 'event payment';
        div.innerHTML =
          '<div class="pay-top">' +
            '<div class="pay-recipient">' +
              '<div class="pay-avatar">' + p.flag + '</div>' +
              '<div class="pay-info">' +
                '<div class="pay-name">' + p.contractor + '</div>' +
                '<div class="pay-region">' + p.region + ' &middot; ' + p.taskId + '</div>' +
              '</div>' +
            '</div>' +
            '<div class="pay-amount">' +
              '<div class="amount">$' + p.amount + '</div>' +
              '<div class="currency">pathUSD</div>' +
            '</div>' +
          '</div>' +
          '<div class="pay-meta">' +
            '<div class="pay-meta-item">' +
              '<div class="meta-value instant">' + p.settlementTime + '</div>' +
              '<div class="meta-label">Settlement</div>' +
            '</div>' +
            '<div class="pay-meta-item">' +
              '<div class="meta-value free">$0.00</div>' +
              '<div class="meta-label">Network Fee</div>' +
            '</div>' +
            '<div class="pay-meta-item">' +
              '<div class="meta-value">' + p.txHash.slice(0, 10) + '...</div>' +
              '<div class="meta-label">Tx Hash</div>' +
            '</div>' +
          '</div>';

      } else if (event.type === 'tool') {
        div.className = 'event tool';
        div.innerHTML =
          '<div class="tool-header">' +
            '<span class="tool-name">' + event.name + '</span>' +
          '</div>' +
          '<div class="tool-result">' + (event.result || '').slice(0, 120) + ((event.result || '').length > 120 ? '...' : '') + '</div>';

      } else if (event.type === 'text') {
        div.className = 'event text';
        div.innerHTML =
          '<div class="agent-label">Payout Agent</div>' +
          '<div>' + (event.content || '').replace(/\\n/g, '<br>') + '</div>';

      } else if (event.type === 'savings') {
        const s = event.savings;
        div.className = 'event savings';
        div.innerHTML =
          '<div class="savings-header">' +
            '<div class="savings-title">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>' +
              'Payout Summary' +
            '</div>' +
            '<div class="savings-status">All Settled</div>' +
          '</div>' +
          '<div class="savings-comparison">' +
            '<div class="savings-method wire">' +
              '<div class="method-label">Traditional Wires</div>' +
              '<div class="method-cost">$' + s.wireCostTotal + '</div>' +
              '<div class="method-time">' + s.wireSettlement + ' settlement</div>' +
            '</div>' +
            '<div class="savings-vs">' +
              '<div class="arrow">&#10132;</div>' +
              '<div class="vs-label">vs</div>' +
            '</div>' +
            '<div class="savings-method tempo">' +
              '<div class="method-label">Tempo Network</div>' +
              '<div class="method-cost">$' + s.tempoCostTotal + '</div>' +
              '<div class="method-time">' + s.avgSettlement + ' settlement</div>' +
            '</div>' +
          '</div>' +
          '<div class="savings-grid">' +
            '<div class="savings-stat">' +
              '<div class="stat-value saved">$' + s.savedAmount + '</div>' +
              '<div class="stat-label">Fees Saved</div>' +
            '</div>' +
            '<div class="savings-stat">' +
              '<div class="stat-value count">' + s.payoutCount + '</div>' +
              '<div class="stat-label">Payouts</div>' +
            '</div>' +
            '<div class="savings-stat">' +
              '<div class="stat-value speed">' + s.avgSettlement + '</div>' +
              '<div class="stat-label">Avg Settlement</div>' +
            '</div>' +
          '</div>' +
          '<div class="savings-footer">' +
            '<div class="savings-regions">' +
              s.regions.map(function(r) { return '<span class="region-tag">' + r + '</span>'; }).join('') +
            '</div>' +
            '<div class="savings-total">' +
              '<div class="total-label">Total Disbursed</div>' +
              '<div class="total-amount">$' + s.totalPaid + '</div>' +
            '</div>' +
          '</div>';
      }

      eventsEl.appendChild(div);
      eventsEl.scrollTop = eventsEl.scrollHeight;
    }

    function showLoading() {
      const emptyState = eventsEl.querySelector('.empty-state');
      if (emptyState) emptyState.remove();

      const div = document.createElement('div');
      div.className = 'loading';
      div.id = 'loading';
      div.innerHTML = '<div class="loading-spinner"></div><div class="loading-text">Payout agent processing...</div>';
      eventsEl.appendChild(div);
    }

    function hideLoading() {
      const el = document.getElementById('loading');
      if (el) el.remove();
    }

    async function runDemo() {
      const task = taskInput.value.trim();
      if (!task) return;

      runBtn.disabled = true;
      eventsEl.innerHTML = '';
      payoutCount = 0;
      totalPaid = 0;
      totalSaved = 0;
      updateStats();

      // Reset contractor dots
      document.querySelectorAll('.status-dot').forEach(function(d) {
        d.classList.remove('paid');
        d.style.background = '';
        d.style.boxShadow = '';
      });
      document.querySelectorAll('.contractor-card').forEach(function(c) {
        c.style.borderColor = '';
        c.style.boxShadow = '';
      });

      showLoading();

      try {
        const res = await fetch('/orchestrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ task: task })
        });
        const data = await res.json();

        hideLoading();

        if (data.error) {
          addEvent({ type: 'phase', title: 'Error: ' + data.error });
        } else if (Array.isArray(data)) {
          for (const event of data) {
            addEvent(event);
            await new Promise(function(r) { setTimeout(r, 120); });
          }
        } else {
          addEvent({ type: 'phase', title: 'Error: Unexpected response format' });
        }
      } catch (err) {
        hideLoading();
        addEvent({ type: 'phase', title: 'Error: ' + err.message });
      }

      runBtn.disabled = false;
    }

    taskInput.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' && !runBtn.disabled) runDemo();
    });
  </script>
</body>
</html>`;

// ─── HTTP Server ──────────────────────────────────────────────────────

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(html);
  } else if (req.method === "POST" && req.url === "/orchestrate") {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", async () => {
      try {
        const { task } = JSON.parse(body);
        const events = await runAgent(task);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(events));
      } catch (err: unknown) {
        const error = err as Error;
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: error.message }));
      }
    });
  } else {
    res.writeHead(404);
    res.end("Not found");
  }
});

server.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════════════════════════════════════╗
  ║           Instant Contractor Payouts | Tempo + Sponge            ║
  ║                                                                   ║
  ║   Running at: http://localhost:${PORT}                              ║
  ║                                                                   ║
  ║   Scenario: Deel / Ramp / DoorDash / Coupang / Shopify           ║
  ║                                                                   ║
  ║   Global contractors awaiting payout:                             ║
  ║   • Maria Santos    - PH - Data Labeler         - $4.50          ║
  ║   • Dmitri Volkov   - UA - AI Evaluator         - $8.00          ║
  ║   • Priya Sharma    - IN - Content Writer       - $12.00         ║
  ║   • Carlos Mendez   - MX - QA Tester            - $6.50          ║
  ║   • Aisha Okafor    - NG - Research Analyst     - $10.00         ║
  ║   • Yuki Tanaka     - JP - Translation Specialist - $15.00       ║
  ║                                                                   ║
  ║   Wire fees: $25/tx, 2-3 day settlement                          ║
  ║   Tempo:     $0/tx, < 1 second settlement                        ║
  ╚═══════════════════════════════════════════════════════════════════╝
  `);
});
