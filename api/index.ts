import type { VercelRequest, VercelResponse } from "@vercel/node";

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Tempo Agentic Payment Demos</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0a0a0a;
      color: #e5e5e5;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .container {
      max-width: 640px;
      width: 100%;
      padding: 48px 24px;
    }
    h1 {
      font-size: 2rem;
      font-weight: 700;
      color: #ffffff;
      margin-bottom: 12px;
      letter-spacing: -0.02em;
    }
    .subtitle {
      color: #737373;
      font-size: 1rem;
      margin-bottom: 48px;
    }
    .demos {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    a.demo {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 20px 24px;
      background: #171717;
      border: 1px solid #262626;
      border-radius: 12px;
      text-decoration: none;
      color: #e5e5e5;
      transition: border-color 0.15s, background 0.15s;
    }
    a.demo:hover {
      border-color: #404040;
      background: #1c1c1c;
    }
    .demo-info { display: flex; flex-direction: column; gap: 4px; }
    .demo-name { font-size: 1.1rem; font-weight: 600; color: #ffffff; }
    .demo-desc { font-size: 0.85rem; color: #737373; }
    .arrow {
      font-size: 1.2rem;
      color: #525252;
      transition: color 0.15s, transform 0.15s;
    }
    a.demo:hover .arrow { color: #a3a3a3; transform: translateX(2px); }
  </style>
</head>
<body>
  <div class="container">
    <h1>Tempo Agentic Payment Demos</h1>
    <p class="subtitle">AI agents making autonomous payments on the Tempo network</p>
    <div class="demos">
      <a class="demo" href="https://doordash-agent.vercel.app" target="_blank">
        <div class="demo-info">
          <span class="demo-name">DoorDash Demo</span>
          <span class="demo-desc">Delivery payouts and supply chain payments</span>
        </div>
        <span class="arrow">&rarr;</span>
      </a>
      <a class="demo" href="https://contractor-payouts.vercel.app" target="_blank">
        <div class="demo-info">
          <span class="demo-name">Contractor Payments</span>
          <span class="demo-desc">Autonomous contractor payout orchestration</span>
        </div>
        <span class="arrow">&rarr;</span>
      </a>
      <a class="demo" href="https://shopify-agent-nu.vercel.app" target="_blank">
        <div class="demo-info">
          <span class="demo-name">Shopify Demo</span>
          <span class="demo-desc">AI shopping assistant with cart and checkout</span>
        </div>
        <span class="arrow">&rarr;</span>
      </a>
      <a class="demo" href="https://tempo-sponge-agent.vercel.app" target="_blank">
        <div class="demo-info">
          <span class="demo-name">GPU Marketplace</span>
          <span class="demo-desc">Autonomous GPU compute procurement and payment</span>
        </div>
        <span class="arrow">&rarr;</span>
      </a>
      <a class="demo" href="https://supply-chain-agent-lovat.vercel.app" target="_blank">
        <div class="demo-info">
          <span class="demo-name">Industrial Supply Chain</span>
          <span class="demo-desc">Inventory management with supplier bidding</span>
        </div>
        <span class="arrow">&rarr;</span>
      </a>
    </div>
  </div>
</body>
</html>`;

export default function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader("Content-Type", "text/html");
  res.status(200).send(html);
}
