#!/usr/bin/env bun

/**
 * Compute Marketplace Demo
 *
 * Multi-agent autonomous compute trading:
 * - Research Agent (Buyer) needs inference
 * - Provider Agents advertise prices + SLA
 * - Real-time bidding and negotiation
 * - Automatic payment via Tempo/Sponge MCP
 * - Access token delivery and job execution
 *
 * No humans. No invoices. No contracts.
 */

import { createServer } from "http";
import { BuyerAgent, MarketplaceEvent } from "./agents/buyer-agent.js";
import { PROVIDER_AGENTS } from "./agents/provider-agent.js";

const SPONGE_API_KEY = process.env.SPONGE_API_KEY || "";
const PORT = 3001;

async function runMarketplace(
  taskType: "inference" | "embeddings",
  quantity: number,
  maxBudget: number,
  maxLatencyMs: number
): Promise<MarketplaceEvent[]> {
  const buyer = new BuyerAgent(
    {
      maxBudget,
      maxPricePerUnit: taskType === "embeddings" ? 0.001 : 0.00001, // per embedding or per token
      requiredSLA: {
        maxLatencyMs,
        uptimePercent: 95,
      },
      minProviderRating: 4.0,
    },
    SPONGE_API_KEY
  );

  const description =
    taskType === "embeddings"
      ? `${quantity.toLocaleString()} embeddings for document search`
      : `${quantity.toLocaleString()} tokens for inference`;

  return buyer.executeRequest({
    taskType,
    quantity,
    description,
  });
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Compute Marketplace | Agent-to-Agent Trading</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --bg-primary: #030303;
      --bg-card: rgba(12,12,12,0.9);
      --bg-elevated: #151515;
      --border-subtle: rgba(255,255,255,0.06);
      --border-medium: rgba(255,255,255,0.1);
      --text-primary: #fff;
      --text-secondary: #8b8b8b;
      --text-muted: #555;
      --accent-buyer: #22d3ee;
      --accent-provider: #a78bfa;
      --accent-system: #10b981;
      --accent-payment: #f59e0b;
      --radius-sm: 6px;
      --radius-md: 10px;
      --radius-lg: 16px;
    }

    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      background: var(--bg-primary);
      min-height: 100vh;
      color: var(--text-primary);
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .grid-bg {
      position: fixed;
      inset: 0;
      background-image:
        linear-gradient(rgba(34,211,238,0.015) 1px, transparent 1px),
        linear-gradient(90deg, rgba(34,211,238,0.015) 1px, transparent 1px);
      background-size: 50px 50px;
      pointer-events: none;
    }

    .orbs {
      position: fixed;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .orb {
      position: absolute;
      border-radius: 50%;
      filter: blur(120px);
    }
    .orb-1 {
      width: 600px; height: 600px;
      background: radial-gradient(circle, rgba(34,211,238,0.1) 0%, transparent 70%);
      top: -200px; left: -100px;
      animation: orbit 30s ease-in-out infinite;
    }
    .orb-2 {
      width: 400px; height: 400px;
      background: radial-gradient(circle, rgba(167,139,250,0.08) 0%, transparent 70%);
      bottom: -100px; right: -50px;
      animation: orbit 25s ease-in-out infinite reverse;
    }
    .orb-3 {
      width: 300px; height: 300px;
      background: radial-gradient(circle, rgba(16,185,129,0.06) 0%, transparent 70%);
      top: 50%; left: 50%;
      transform: translate(-50%, -50%);
      animation: pulse 10s ease-in-out infinite;
    }
    @keyframes orbit {
      0%, 100% { transform: translate(0, 0); }
      33% { transform: translate(30px, -20px); }
      66% { transform: translate(-20px, 30px); }
    }
    @keyframes pulse {
      0%, 100% { opacity: 0.5; transform: translate(-50%, -50%) scale(1); }
      50% { opacity: 0.8; transform: translate(-50%, -50%) scale(1.1); }
    }

    .container {
      max-width: 1300px;
      margin: 0 auto;
      padding: 20px;
      position: relative;
      z-index: 1;
    }

    header {
      text-align: center;
      padding: 24px 0 20px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: linear-gradient(135deg, rgba(34,211,238,0.1), rgba(167,139,250,0.1));
      border: 1px solid rgba(34,211,238,0.3);
      border-radius: 24px;
      padding: 8px 16px;
      font-size: 11px;
      font-weight: 600;
      color: var(--accent-buyer);
      margin-bottom: 16px;
      font-family: 'JetBrains Mono', monospace;
      letter-spacing: 0.05em;
    }
    .badge-dot {
      width: 8px; height: 8px;
      background: var(--accent-buyer);
      border-radius: 50%;
      animation: blink 2s ease-in-out infinite;
    }
    @keyframes blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.3; }
    }

    header h1 {
      font-size: 32px;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-bottom: 8px;
      background: linear-gradient(135deg, #fff 0%, #22d3ee 40%, #a78bfa 70%, #10b981 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    header p {
      color: var(--text-secondary);
      font-size: 14px;
      max-width: 700px;
      margin: 0 auto;
    }
    .highlight-buyer { color: var(--accent-buyer); font-weight: 600; }
    .highlight-provider { color: var(--accent-provider); font-weight: 600; }
    .highlight-payment { color: var(--accent-payment); font-weight: 600; }

    .main-layout {
      display: grid;
      grid-template-columns: 280px 1fr 320px;
      gap: 16px;
      margin-top: 16px;
    }

    @media (max-width: 1100px) {
      .main-layout { grid-template-columns: 1fr; }
    }

    .panel {
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      border: 1px solid var(--border-subtle);
      backdrop-filter: blur(20px);
      overflow: hidden;
    }

    .panel-header {
      padding: 12px 16px;
      border-bottom: 1px solid var(--border-subtle);
      font-size: 10px;
      font-weight: 600;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.1em;
      font-family: 'JetBrains Mono', monospace;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .panel-header .icon { font-size: 14px; }
    .panel-header.buyer { border-left: 3px solid var(--accent-buyer); }
    .panel-header.provider { border-left: 3px solid var(--accent-provider); }
    .panel-header.system { border-left: 3px solid var(--accent-system); }

    /* Provider Cards */
    .providers-list {
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-height: 500px;
      overflow-y: auto;
    }

    .provider-card {
      background: rgba(0,0,0,0.3);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 12px;
      transition: all 0.3s;
      position: relative;
    }
    .provider-card::before {
      content: '';
      position: absolute;
      left: 0; top: 0; bottom: 0;
      width: 3px;
      background: var(--accent-provider);
      opacity: 0.3;
      border-radius: 3px 0 0 3px;
    }
    .provider-card.bidding {
      border-color: var(--accent-provider);
      background: rgba(167,139,250,0.1);
      animation: bidPulse 1s ease-out;
    }
    .provider-card.selected {
      border-color: var(--accent-system);
      background: rgba(16,185,129,0.15);
      box-shadow: 0 0 30px rgba(16,185,129,0.2);
    }
    .provider-card.selected::before {
      background: var(--accent-system);
      opacity: 1;
    }
    @keyframes bidPulse {
      0% { transform: scale(1.02); }
      100% { transform: scale(1); }
    }

    .provider-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 8px;
    }
    .provider-name {
      font-size: 12px;
      font-weight: 600;
      color: var(--accent-provider);
    }
    .provider-model {
      font-size: 10px;
      color: var(--text-muted);
      margin-top: 2px;
    }
    .provider-status {
      font-size: 9px;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(255,255,255,0.05);
      color: var(--text-muted);
    }
    .provider-status.bidding {
      background: rgba(167,139,250,0.2);
      color: var(--accent-provider);
    }
    .provider-status.selected {
      background: rgba(16,185,129,0.2);
      color: var(--accent-system);
    }

    .provider-specs {
      display: flex;
      gap: 12px;
      font-size: 10px;
      color: var(--text-secondary);
      margin-top: 6px;
    }
    .provider-specs span {
      display: flex;
      align-items: center;
      gap: 3px;
    }

    .provider-pricing {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .provider-price {
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .provider-sla {
      font-size: 9px;
      color: var(--text-muted);
    }

    /* Request Config */
    .config-content {
      padding: 16px;
    }

    .request-display {
      background: rgba(34,211,238,0.05);
      border: 1px solid rgba(34,211,238,0.2);
      border-radius: var(--radius-md);
      padding: 16px;
      margin-bottom: 16px;
      text-align: center;
    }
    .request-icon {
      font-size: 32px;
      margin-bottom: 8px;
    }
    .request-text {
      font-size: 14px;
      font-weight: 600;
      color: var(--accent-buyer);
      margin-bottom: 4px;
    }
    .request-desc {
      font-size: 11px;
      color: var(--text-secondary);
    }

    .config-group {
      margin-bottom: 14px;
    }
    .config-group label {
      display: block;
      font-size: 10px;
      font-weight: 500;
      color: var(--text-muted);
      margin-bottom: 6px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .config-row {
      display: flex;
      gap: 8px;
    }

    .config-group select,
    .config-group input {
      flex: 1;
      background: rgba(0,0,0,0.4);
      border: 1px solid var(--border-medium);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      color: var(--text-primary);
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      outline: none;
      transition: all 0.2s;
    }
    .config-group select:focus,
    .config-group input:focus {
      border-color: var(--accent-buyer);
      box-shadow: 0 0 0 2px rgba(34,211,238,0.1);
    }
    .config-group select {
      cursor: pointer;
    }
    .config-group select option {
      background: #111;
    }

    .run-btn {
      width: 100%;
      background: linear-gradient(135deg, var(--accent-buyer), #0891b2);
      border: none;
      border-radius: var(--radius-md);
      padding: 14px;
      color: #000;
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.2s;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .run-btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 0 40px rgba(34,211,238,0.4);
    }
    .run-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      transform: none;
    }

    /* Activity Feed */
    .feed-content {
      padding: 12px;
      min-height: 500px;
      max-height: 500px;
      overflow-y: auto;
    }

    .event {
      margin-bottom: 8px;
      animation: eventSlide 0.3s ease-out;
    }
    @keyframes eventSlide {
      from { opacity: 0; transform: translateX(-10px); }
      to { opacity: 1; transform: translateX(0); }
    }

    .event-phase {
      text-align: center;
      padding: 10px 16px;
      margin: 16px 0;
      background: linear-gradient(135deg, rgba(16,185,129,0.1), rgba(34,211,238,0.05));
      border: 1px solid rgba(16,185,129,0.3);
      border-radius: var(--radius-sm);
      font-family: 'JetBrains Mono', monospace;
      font-size: 10px;
      font-weight: 700;
      color: var(--accent-system);
      letter-spacing: 0.15em;
    }

    .event-card {
      background: rgba(0,0,0,0.3);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 10px 12px;
      position: relative;
    }
    .event-card::before {
      content: '';
      position: absolute;
      left: 0; top: 0; bottom: 0;
      width: 2px;
      border-radius: 2px 0 0 2px;
    }
    .event-card.buyer::before { background: var(--accent-buyer); }
    .event-card.provider::before { background: var(--accent-provider); }
    .event-card.system::before { background: var(--accent-system); }

    .event-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 4px;
    }
    .event-agent {
      font-size: 9px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    .event-agent.buyer { color: var(--accent-buyer); }
    .event-agent.provider { color: var(--accent-provider); }
    .event-agent.system { color: var(--accent-system); }

    .event-time {
      font-size: 9px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }

    .event-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
      margin-bottom: 2px;
    }
    .event-message {
      font-size: 11px;
      color: var(--text-secondary);
    }

    .event-payment {
      background: linear-gradient(135deg, rgba(245,158,11,0.15), rgba(245,158,11,0.05));
      border: 1px solid rgba(245,158,11,0.3);
      border-radius: var(--radius-md);
      padding: 16px;
      text-align: center;
      margin: 12px 0;
    }
    .payment-amount {
      font-size: 28px;
      font-weight: 700;
      color: var(--accent-payment);
      font-family: 'JetBrains Mono', monospace;
    }
    .payment-label {
      font-size: 10px;
      color: var(--text-secondary);
      margin-top: 4px;
      text-transform: uppercase;
      letter-spacing: 0.1em;
    }
    .payment-status {
      display: inline-block;
      margin-top: 8px;
      padding: 4px 10px;
      background: rgba(16,185,129,0.2);
      color: var(--accent-system);
      font-size: 10px;
      font-weight: 600;
      border-radius: 12px;
    }

    .event-complete {
      background: linear-gradient(135deg, rgba(16,185,129,0.2), rgba(34,211,238,0.1));
      border: 1px solid rgba(16,185,129,0.4);
      border-radius: var(--radius-md);
      padding: 16px;
      text-align: center;
      margin: 16px 0;
    }
    .complete-icon {
      font-size: 32px;
      margin-bottom: 8px;
    }
    .complete-title {
      font-size: 14px;
      font-weight: 700;
      color: var(--accent-system);
      margin-bottom: 4px;
    }
    .complete-message {
      font-size: 11px;
      color: var(--text-secondary);
    }

    .event-error {
      background: rgba(239,68,68,0.1);
      border: 1px solid rgba(239,68,68,0.3);
      border-left: 3px solid #ef4444;
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      font-size: 11px;
      color: #ef4444;
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 400px;
      color: var(--text-muted);
      text-align: center;
    }
    .empty-icon {
      font-size: 48px;
      margin-bottom: 16px;
      opacity: 0.5;
    }
    .empty-text {
      font-size: 12px;
      font-family: 'JetBrains Mono', monospace;
    }
    .empty-sub {
      font-size: 10px;
      margin-top: 4px;
      opacity: 0.7;
    }

    .loading-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 60px 20px;
    }
    .loading-spinner {
      width: 40px; height: 40px;
      border: 3px solid var(--border-subtle);
      border-top-color: var(--accent-buyer);
      border-radius: 50%;
      animation: spin 1s linear infinite;
      margin-bottom: 16px;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .loading-text {
      font-size: 11px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }

    footer {
      margin-top: 20px;
      padding: 16px 0;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10px;
      color: var(--text-muted);
      font-family: 'JetBrains Mono', monospace;
    }
    footer a {
      color: var(--accent-buyer);
      text-decoration: none;
      transition: color 0.2s;
    }
    footer a:hover { color: var(--accent-system); }

    .flow-diagram {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 12px;
      background: rgba(0,0,0,0.3);
      border-radius: var(--radius-sm);
      margin-bottom: 12px;
      font-size: 10px;
      color: var(--text-muted);
    }
    .flow-step {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .flow-step.active { color: var(--accent-system); }
    .flow-arrow { opacity: 0.3; }
  </style>
</head>
<body>
  <div class="grid-bg"></div>
  <div class="orbs">
    <div class="orb orb-1"></div>
    <div class="orb orb-2"></div>
    <div class="orb orb-3"></div>
  </div>

  <div class="container">
    <header>
      <div class="badge">
        <span class="badge-dot"></span>
        AGENT-TO-AGENT MARKETPLACE
      </div>
      <h1>Autonomous Compute Trading</h1>
      <p>
        <span class="highlight-buyer">Research Agent</span> broadcasts compute requests.
        <span class="highlight-provider">Provider Agents</span> bid and negotiate.
        <span class="highlight-payment">Payment flows automatically</span> via Tempo + Sponge.
        <br>No humans. No invoices. No contracts.
      </p>
    </header>

    <div class="main-layout">
      <!-- Left: Provider Agents -->
      <div class="panel">
        <div class="panel-header provider">
          <span class="icon">🤖</span>
          Provider Agents
        </div>
        <div class="providers-list" id="providersList">
          <!-- Populated by JS -->
        </div>
      </div>

      <!-- Center: Activity Feed -->
      <div class="panel">
        <div class="panel-header system">
          <span class="icon">📡</span>
          Marketplace Activity
        </div>
        <div class="feed-content" id="feed">
          <div class="empty-state">
            <div class="empty-icon">🔄</div>
            <div class="empty-text">Waiting for compute request...</div>
            <div class="empty-sub">Configure and broadcast to start trading</div>
          </div>
        </div>
      </div>

      <!-- Right: Buyer Agent Config -->
      <div class="panel">
        <div class="panel-header buyer">
          <span class="icon">🔬</span>
          Research Agent (Buyer)
        </div>
        <div class="config-content">
          <div class="request-display">
            <div class="request-icon">🧠</div>
            <div class="request-text" id="requestText">50,000 Embeddings</div>
            <div class="request-desc">for document search index</div>
          </div>

          <div class="flow-diagram">
            <span class="flow-step">Broadcast</span>
            <span class="flow-arrow">→</span>
            <span class="flow-step">Bids</span>
            <span class="flow-arrow">→</span>
            <span class="flow-step">Select</span>
            <span class="flow-arrow">→</span>
            <span class="flow-step">Pay</span>
            <span class="flow-arrow">→</span>
            <span class="flow-step">Execute</span>
          </div>

          <div class="config-group">
            <label>Task Type</label>
            <select id="taskType">
              <option value="embeddings">Embeddings</option>
              <option value="inference">Inference (Tokens)</option>
            </select>
          </div>

          <div class="config-group">
            <label>Quantity</label>
            <input type="number" id="quantity" value="50000" placeholder="50000">
          </div>

          <div class="config-group">
            <label>Budget Constraints</label>
            <div class="config-row">
              <input type="number" id="maxBudget" value="100" placeholder="Max Budget ($)">
              <input type="number" id="maxLatency" value="10000" placeholder="Max Latency (ms)">
            </div>
          </div>

          <button class="run-btn" id="runBtn" onclick="broadcast()">
            <span>📡</span> Broadcast Request
          </button>
        </div>
      </div>
    </div>

    <footer>
      <span>// Agents participating in an economy</span>
      <a href="https://tempo.xyz" target="_blank">Tempo ↗</a>
    </footer>
  </div>

  <script>
    const providersList = document.getElementById('providersList');
    const feed = document.getElementById('feed');
    const runBtn = document.getElementById('runBtn');

    // Provider data from server
    const providers = ${JSON.stringify(
      PROVIDER_AGENTS.map((p) => ({
        id: p.id,
        ...p.getCapabilities(),
      }))
    )};

    let providerStates = {};

    function renderProviders() {
      providersList.innerHTML = providers.map(p => {
        const state = providerStates[p.id] || 'idle';
        return \`
          <div class="provider-card \${state}" data-id="\${p.id}">
            <div class="provider-header">
              <div>
                <div class="provider-name">\${p.name}</div>
                <div class="provider-model">\${p.model}</div>
              </div>
              <div class="provider-status \${state}">
                \${state === 'idle' ? 'Ready' : state === 'bidding' ? 'Bidding...' : 'Selected'}
              </div>
            </div>
            <div class="provider-specs">
              <span>🎮 \${p.gpu}</span>
              <span>📍 \${p.region}</span>
              <span>⭐ \${p.rating}</span>
            </div>
            <div class="provider-pricing">
              <div class="provider-price">$\${p.pricePerEmbedding.toFixed(5)}/embed</div>
              <div class="provider-sla">\${p.sla.maxLatencyMs}ms max</div>
            </div>
          </div>
        \`;
      }).join('');
    }

    function updateProviderState(id, state) {
      providerStates[id] = state;
      renderProviders();
    }

    function resetProviderStates() {
      providerStates = {};
      renderProviders();
    }

    function addEvent(event) {
      const empty = feed.querySelector('.empty-state');
      if (empty) empty.remove();
      const loading = feed.querySelector('.loading-state');
      if (loading) loading.remove();

      const div = document.createElement('div');
      div.className = 'event';

      if (event.type === 'phase') {
        div.innerHTML = \`<div class="event-phase">\${event.title}</div>\`;
      } else if (event.type === 'broadcast') {
        div.innerHTML = \`
          <div class="event-card buyer">
            <div class="event-header">
              <span class="event-agent buyer">\${event.agentName || 'Buyer'}</span>
            </div>
            <div class="event-title">\${event.title}</div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'bid') {
        updateProviderState(event.data?.providerId, 'bidding');
        div.innerHTML = \`
          <div class="event-card provider">
            <div class="event-header">
              <span class="event-agent provider">\${event.agentName}</span>
            </div>
            <div class="event-title">\${event.title}</div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'selection') {
        resetProviderStates();
        updateProviderState(event.data?.selected?.providerId, 'selected');
        div.innerHTML = \`
          <div class="event-card buyer">
            <div class="event-header">
              <span class="event-agent buyer">\${event.agentName}</span>
            </div>
            <div class="event-title">\${event.title}</div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'quote' || event.type === 'access' || event.type === 'job') {
        div.innerHTML = \`
          <div class="event-card provider">
            <div class="event-header">
              <span class="event-agent provider">\${event.agentName}</span>
            </div>
            <div class="event-title">\${event.title}</div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'payment') {
        const status = event.data?.status === 'confirmed' ? 'CONFIRMED' : 'DEMO';
        div.innerHTML = \`
          <div class="event-payment">
            <div class="payment-amount">\${parseFloat(event.data?.amount || 0).toFixed(2)} pathUSD</div>
            <div class="payment-label">Payment Sent via Tempo</div>
            <div class="payment-status">\${status}</div>
          </div>
        \`;
      } else if (event.type === 'complete') {
        div.innerHTML = \`
          <div class="event-complete">
            <div class="complete-icon">✅</div>
            <div class="complete-title">\${event.title}</div>
            <div class="complete-message">\${event.message}</div>
          </div>
        \`;
      } else if (event.type === 'error') {
        div.innerHTML = \`<div class="event-error">✗ \${event.message}</div>\`;
      } else if (event.type === 'info' || event.type === 'evaluation') {
        const agentClass = event.agent || 'system';
        div.innerHTML = \`
          <div class="event-card \${agentClass}">
            <div class="event-header">
              <span class="event-agent \${agentClass}">\${event.agentName || event.agent || 'System'}</span>
            </div>
            <div class="event-message">\${event.message}</div>
          </div>
        \`;
      }

      feed.appendChild(div);
      feed.scrollTop = feed.scrollHeight;
    }

    function showLoading() {
      const empty = feed.querySelector('.empty-state');
      if (empty) empty.remove();

      const div = document.createElement('div');
      div.className = 'loading-state';
      div.innerHTML = \`
        <div class="loading-spinner"></div>
        <div class="loading-text">Broadcasting to marketplace...</div>
      \`;
      feed.appendChild(div);
    }

    async function broadcast() {
      const taskType = document.getElementById('taskType').value;
      const quantity = parseInt(document.getElementById('quantity').value) || 50000;
      const maxBudget = parseFloat(document.getElementById('maxBudget').value) || 100;
      const maxLatency = parseInt(document.getElementById('maxLatency').value) || 10000;

      runBtn.disabled = true;
      feed.innerHTML = '';
      resetProviderStates();
      showLoading();

      try {
        const res = await fetch('/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ taskType, quantity, maxBudget, maxLatency })
        });
        const events = await res.json();

        feed.innerHTML = '';

        for (const event of events) {
          addEvent(event);
          await new Promise(r => setTimeout(r, 120));
        }
      } catch (err) {
        feed.innerHTML = '';
        addEvent({ type: 'error', message: 'Failed to run: ' + err.message });
      }

      runBtn.disabled = false;
    }

    // Update request display
    function updateRequestDisplay() {
      const taskType = document.getElementById('taskType').value;
      const quantity = parseInt(document.getElementById('quantity').value) || 50000;
      const text = taskType === 'embeddings'
        ? \`\${quantity.toLocaleString()} Embeddings\`
        : \`\${quantity.toLocaleString()} Tokens\`;
      document.getElementById('requestText').textContent = text;
    }

    document.getElementById('taskType').addEventListener('change', updateRequestDisplay);
    document.getElementById('quantity').addEventListener('input', updateRequestDisplay);

    // Initial render
    renderProviders();
  </script>
</body>
</html>`;

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(html);
  } else if (req.method === "POST" && req.url === "/broadcast") {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", async () => {
      try {
        const { taskType, quantity, maxBudget, maxLatency } = JSON.parse(body);
        const events = await runMarketplace(
          taskType as "inference" | "embeddings",
          quantity,
          maxBudget,
          maxLatency
        );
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
  ╔═════════════════════════════════════════════════════════════════════╗
  ║                                                                     ║
  ║   🔄 COMPUTE MARKETPLACE                                            ║
  ║                                                                     ║
  ║   Agent-to-Agent Autonomous Trading                                 ║
  ║                                                                     ║
  ║   Running at: http://localhost:${PORT}                                  ║
  ║                                                                     ║
  ║   Flow:                                                             ║
  ║   1. Research Agent broadcasts compute request                      ║
  ║   2. Provider Agents respond with bids                              ║
  ║   3. Buyer evaluates and selects cheapest SLA-fit                   ║
  ║   4. Provider issues formal quote                                   ║
  ║   5. Buyer pays instantly via Tempo (Sponge MCP)                    ║
  ║   6. Provider returns access token                                  ║
  ║   7. Job runs, usage logged                                         ║
  ║                                                                     ║
  ║   No humans. No invoices. No contracts.                             ║
  ║                                                                     ║
  ╚═════════════════════════════════════════════════════════════════════╝
  `);
});
