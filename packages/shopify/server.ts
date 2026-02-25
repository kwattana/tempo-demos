import { createServer } from "http";
import { execSync } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { config } from "dotenv";
import Anthropic from "@anthropic-ai/sdk";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
config({ path: join(__dirname, ".env"), override: true });

const WALLET_SCRIPT = "/Users/kenwattana/Desktop/sponge-wallet-1.0.2/scripts/wallet.mjs";
const PORT = 3000;

// ─── Shopify Product Catalog ──────────────────────────────────────────────────
// Simulates products from a Shopify storefront
const PRODUCTS = [
  {
    id: "gid://shopify/Product/1001",
    title: "Tempo Developer Hoodie",
    vendor: "Tempo Official",
    productType: "Apparel",
    description:
      "Premium black hoodie with embroidered Tempo logo. Made from 100% organic cotton french terry. Perfect for late-night coding sessions.",
    priceAmount: "89.00",
    priceCurrency: "USD",
    compareAtPrice: "110.00",
    image: "hoodie",
    variants: [
      { id: "v-1001-s", title: "S", available: true },
      { id: "v-1001-m", title: "M", available: true },
      { id: "v-1001-l", title: "L", available: true },
      { id: "v-1001-xl", title: "XL", available: false },
    ],
    tags: ["apparel", "hoodie", "developer", "bestseller"],
    inventoryQuantity: 142,
  },
  {
    id: "gid://shopify/Product/1002",
    title: "Stablecoin Hardware Wallet",
    vendor: "Tempo Official",
    productType: "Electronics",
    description:
      "Air-gapped hardware wallet with pathUSD native support. Secure element chip, OLED display, USB-C and Bluetooth connectivity. Supports Tempo, Ethereum, Base, and Solana.",
    priceAmount: "149.00",
    priceCurrency: "USD",
    compareAtPrice: null,
    image: "wallet",
    variants: [
      { id: "v-1002-black", title: "Matte Black", available: true },
      { id: "v-1002-silver", title: "Silver", available: true },
    ],
    tags: ["electronics", "hardware-wallet", "security", "featured"],
    inventoryQuantity: 87,
  },
  {
    id: "gid://shopify/Product/1003",
    title: "Blockchain Architecture Book",
    vendor: "Paradigm Press",
    productType: "Books",
    description:
      'Comprehensive guide to building on payments-first blockchains. Covers Tempo protocol design, stablecoin settlement, sub-second finality, and gas sponsorship. 420 pages, hardcover.',
    priceAmount: "45.00",
    priceCurrency: "USD",
    compareAtPrice: "55.00",
    image: "book",
    variants: [
      { id: "v-1003-hc", title: "Hardcover", available: true },
      { id: "v-1003-pb", title: "Paperback", available: true },
      { id: "v-1003-digital", title: "Digital (PDF)", available: true },
    ],
    tags: ["books", "education", "blockchain", "bestseller"],
    inventoryQuantity: 314,
  },
  {
    id: "gid://shopify/Product/1004",
    title: "Tempo Desk Mat",
    vendor: "Tempo Official",
    productType: "Accessories",
    description:
      "XXL desk mat (900x400mm) with premium stitched edges. Features subtle Tempo circuit pattern. Anti-slip rubber base, machine washable.",
    priceAmount: "35.00",
    priceCurrency: "USD",
    compareAtPrice: null,
    image: "deskmat",
    variants: [{ id: "v-1004-one", title: "One Size", available: true }],
    tags: ["accessories", "desk", "merch"],
    inventoryQuantity: 203,
  },
  {
    id: "gid://shopify/Product/1005",
    title: "pathUSD Sticker Pack",
    vendor: "Tempo Official",
    productType: "Accessories",
    description:
      "Set of 12 die-cut holographic stickers. Includes pathUSD logo, Tempo wordmark, sub-second finality badge, and blockchain-themed designs. Waterproof vinyl.",
    priceAmount: "12.00",
    priceCurrency: "USD",
    compareAtPrice: null,
    image: "stickers",
    variants: [{ id: "v-1005-one", title: "Pack of 12", available: true }],
    tags: ["accessories", "stickers", "merch", "gift"],
    inventoryQuantity: 589,
  },
  {
    id: "gid://shopify/Product/1006",
    title: "Developer Conference Pass",
    vendor: "Tempo Events",
    productType: "Events",
    description:
      "Full-access pass to Tempo DevCon 2026. 3-day event with workshops on agentic payments, stablecoin infrastructure, and MCP integrations. Includes meals and swag bag.",
    priceAmount: "299.00",
    priceCurrency: "USD",
    compareAtPrice: "450.00",
    image: "conference",
    variants: [
      { id: "v-1006-general", title: "General Admission", available: true },
      { id: "v-1006-vip", title: "VIP", available: true },
    ],
    tags: ["events", "conference", "developer", "featured"],
    inventoryQuantity: 50,
  },
];

// ─── Merchant wallet (Shopify store owner receives payments here) ─────────────
const MERCHANT_WALLET = "0x3dE559862716E147ac763efaA569126C809d69B0";
const MERCHANT_NAME = "Tempo Merch Store";

// ─── Shopping cart state (in-memory per session) ──────────────────────────────
interface CartItem {
  productId: string;
  variantId: string;
  title: string;
  variant: string;
  price: string;
  quantity: number;
}

let cart: CartItem[] = [];

function getCartTotal(): string {
  return cart
    .reduce((sum, item) => sum + parseFloat(item.price) * item.quantity, 0)
    .toFixed(2);
}

// ─── Sponge API (direct REST calls for Tempo operations) ─────────────────────
const SPONGE_API_URL = "https://api.wallet.paysponge.com";
const SPONGE_API_KEY = process.env.SPONGE_API_KEY || "";

async function spongeApi(
  method: string,
  path: string,
  params?: Record<string, unknown>
): Promise<string> {
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${SPONGE_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    let url = `${SPONGE_API_URL}${path}`;
    const opts: RequestInit = { method, headers };

    if (method === "GET" && params) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) qs.set(k, String(v));
      }
      const s = qs.toString();
      if (s) url += `?${s}`;
    } else if (params) {
      opts.body = JSON.stringify(params);
    }

    const res = await fetch(url, opts);
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      if (res.ok) return JSON.stringify({ status: "success", data: json });
      return JSON.stringify({ status: "error", data: json });
    } catch {
      return JSON.stringify({ status: res.ok ? "success" : "error", data: text });
    }
  } catch (error: unknown) {
    return JSON.stringify({ status: "error", message: (error as Error).message });
  }
}

// ─── Wallet Tool Execution ────────────────────────────────────────────────────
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

// ─── Claude Tools for Shopping ────────────────────────────────────────────────
const SHOPPING_TOOLS: Anthropic.Tool[] = [
  {
    name: "browse_products",
    description:
      "Browse the Shopify store product catalog. Can filter by category, search term, or return all products.",
    input_schema: {
      type: "object" as const,
      properties: {
        category: {
          type: "string",
          description:
            "Filter by product type: 'Apparel', 'Electronics', 'Books', 'Accessories', 'Events'",
        },
        search: {
          type: "string",
          description: "Search term to filter products by title or description",
        },
      },
      required: [],
    },
  },
  {
    name: "get_product_details",
    description:
      "Get full details for a specific product including variants, inventory, and pricing.",
    input_schema: {
      type: "object" as const,
      properties: {
        product_id: {
          type: "string",
          description: "The Shopify product ID",
        },
      },
      required: ["product_id"],
    },
  },
  {
    name: "add_to_cart",
    description: "Add a product variant to the shopping cart.",
    input_schema: {
      type: "object" as const,
      properties: {
        product_id: {
          type: "string",
          description: "The Shopify product ID",
        },
        variant_id: {
          type: "string",
          description: "The variant ID to add",
        },
        quantity: {
          type: "number",
          description: "Quantity to add (default 1)",
        },
      },
      required: ["product_id", "variant_id"],
    },
  },
  {
    name: "view_cart",
    description: "View the current shopping cart contents and total.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "remove_from_cart",
    description: "Remove an item from the shopping cart.",
    input_schema: {
      type: "object" as const,
      properties: {
        product_id: {
          type: "string",
          description: "The product ID to remove from cart",
        },
      },
      required: ["product_id"],
    },
  },
  {
    name: "get_balance",
    description:
      "Check the shopper's wallet balance on Tempo blockchain. Returns pathUSD stablecoin balance.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "checkout_and_pay",
    description:
      "Complete the purchase NOW: sends pathUSD from the shopper's wallet to the merchant's Shopify wallet on Tempo. Call this to finalize the order and settle payment on-chain. The cart must have items.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "request_tempo_faucet",
    description:
      "Request free testnet pathUSD tokens to fund the wallet for shopping. Use this if the balance is too low.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
];

// ─── Tool execution logic ─────────────────────────────────────────────────────
async function executeTool(
  name: string,
  input: Record<string, unknown>
): Promise<{ result: string; sideEffects?: Record<string, unknown> }> {
  switch (name) {
    case "browse_products": {
      let filtered = [...PRODUCTS];
      if (input.category) {
        filtered = filtered.filter(
          (p) =>
            p.productType.toLowerCase() ===
            (input.category as string).toLowerCase()
        );
      }
      if (input.search) {
        const q = (input.search as string).toLowerCase();
        filtered = filtered.filter(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            p.tags.some((t) => t.includes(q))
        );
      }
      const catalog = filtered.map((p) => ({
        id: p.id,
        title: p.title,
        vendor: p.vendor,
        type: p.productType,
        price: `$${p.priceAmount}`,
        compareAt: p.compareAtPrice ? `$${p.compareAtPrice}` : null,
        variants: p.variants.length,
        inStock: p.variants.some((v) => v.available),
        tags: p.tags,
      }));
      return {
        result: JSON.stringify({
          status: "success",
          store: MERCHANT_NAME,
          products: catalog,
          total: catalog.length,
        }),
      };
    }

    case "get_product_details": {
      const product = PRODUCTS.find((p) => p.id === input.product_id);
      if (!product)
        return {
          result: JSON.stringify({
            status: "error",
            message: "Product not found",
          }),
        };
      return {
        result: JSON.stringify({
          status: "success",
          product: {
            ...product,
            price: `$${product.priceAmount}`,
            compareAt: product.compareAtPrice
              ? `$${product.compareAtPrice}`
              : null,
          },
        }),
      };
    }

    case "add_to_cart": {
      const product = PRODUCTS.find((p) => p.id === input.product_id);
      if (!product)
        return {
          result: JSON.stringify({
            status: "error",
            message: "Product not found",
          }),
        };
      const variant = product.variants.find(
        (v) => v.id === input.variant_id
      );
      if (!variant)
        return {
          result: JSON.stringify({
            status: "error",
            message: "Variant not found",
          }),
        };
      if (!variant.available)
        return {
          result: JSON.stringify({
            status: "error",
            message: "Variant out of stock",
          }),
        };

      const qty = (input.quantity as number) || 1;
      const existing = cart.find(
        (c) =>
          c.productId === input.product_id &&
          c.variantId === (input.variant_id as string)
      );
      if (existing) {
        existing.quantity += qty;
      } else {
        cart.push({
          productId: product.id,
          variantId: input.variant_id as string,
          title: product.title,
          variant: variant.title,
          price: product.priceAmount,
          quantity: qty,
        });
      }

      return {
        result: JSON.stringify({
          status: "success",
          message: `Added ${qty}x ${product.title} (${variant.title}) to cart`,
          cartTotal: `$${getCartTotal()}`,
          cartItems: cart.length,
        }),
        sideEffects: { cartUpdated: true },
      };
    }

    case "view_cart": {
      if (cart.length === 0) {
        return {
          result: JSON.stringify({
            status: "success",
            cart: [],
            total: "$0.00",
            message: "Cart is empty",
          }),
        };
      }
      return {
        result: JSON.stringify({
          status: "success",
          cart: cart.map((item) => ({
            product: item.title,
            variant: item.variant,
            price: `$${item.price}`,
            quantity: item.quantity,
            subtotal: `$${(parseFloat(item.price) * item.quantity).toFixed(2)}`,
          })),
          total: `$${getCartTotal()}`,
          itemCount: cart.reduce((sum, item) => sum + item.quantity, 0),
          paymentMethod: "pathUSD on Tempo (sub-second settlement, zero gas fees)",
          merchantWallet: MERCHANT_WALLET,
        }),
      };
    }

    case "remove_from_cart": {
      const idx = cart.findIndex((c) => c.productId === input.product_id);
      if (idx === -1)
        return {
          result: JSON.stringify({
            status: "error",
            message: "Item not in cart",
          }),
        };
      const removed = cart.splice(idx, 1)[0];
      return {
        result: JSON.stringify({
          status: "success",
          message: `Removed ${removed.title} from cart`,
          cartTotal: `$${getCartTotal()}`,
        }),
        sideEffects: { cartUpdated: true },
      };
    }

    case "get_balance": {
      const raw = await spongeApi("GET", "/api/balances", { chain: "tempo" });
      return { result: raw };
    }

    case "request_tempo_faucet": {
      // Testnet wallet is pre-funded. Return balance confirmation.
      const raw = await spongeApi("GET", "/api/balances", { chain: "tempo" });
      try {
        const bal = JSON.parse(raw);
        const tempoData = bal?.data?.tempo;
        const pathUSD = tempoData?.balances?.find(
          (b: { token: string }) => b.token === "pathUSD"
        );
        return {
          result: JSON.stringify({
            status: "success",
            message: "Testnet wallet is pre-funded with pathUSD",
            balance: pathUSD?.amount || "unknown",
            currency: "pathUSD",
            chain: "Tempo Testnet",
          }),
        };
      } catch {
        return { result: raw };
      }
    }

    case "checkout_and_pay": {
      if (cart.length === 0) {
        return {
          result: JSON.stringify({
            status: "error",
            message: "Cart is empty. Add items before checkout.",
          }),
        };
      }

      const total = getCartTotal();
      const orderItems = cart.map((item) => ({
        title: item.title,
        variant: item.variant,
        qty: item.quantity,
        price: item.price,
      }));

      // Execute real tempo transfer via Sponge REST API
      const raw = await spongeApi("POST", "/api/transfers/tempo", {
        to: MERCHANT_WALLET,
        amount: total,
      });

      let paymentResult;
      try {
        paymentResult = JSON.parse(raw);
      } catch {
        paymentResult = { status: "error", raw };
      }

      if (paymentResult.status === "success") {
        const order = {
          status: "success",
          orderId: `SHP-${Date.now().toString(36).toUpperCase()}`,
          store: MERCHANT_NAME,
          items: orderItems,
          subtotal: `$${total}`,
          shipping: "$0.00 (digital / free shipping)",
          tax: "$0.00",
          totalPaid: `${total} pathUSD`,
          payment: {
            method: "Stablecoin (pathUSD) via Tempo",
            chain: "Tempo Testnet",
            from: "Shopper Agent Wallet",
            to: MERCHANT_WALLET,
            amount: `${total} pathUSD`,
            txHash: paymentResult.data?.transactionHash || paymentResult.data?.data?.transactionHash || "pending",
            settlement: "Sub-second (confirmed)",
            gasFee: "$0.00 (Sponsored)",
          },
          shopify: {
            orderStatus: "Confirmed",
            fulfillment: "Processing",
            notification: "Merchant notified via Shopify webhook",
          },
        };

        // Clear cart after successful payment
        cart = [];

        return {
          result: JSON.stringify(order),
          sideEffects: { orderCompleted: true, cartCleared: true },
        };
      }

      return { result: raw };
    }

    default:
      return {
        result: JSON.stringify({
          status: "error",
          message: `Unknown tool: ${name}`,
        }),
      };
  }
}

// ─── Agent system prompt ──────────────────────────────────────────────────────
function buildSystemPrompt(): string {
  const cartSummary =
    cart.length === 0
      ? "CART: Empty"
      : `CART (${cart.length} item${cart.length > 1 ? "s" : ""}, total $${getCartTotal()}):\n${cart.map((c) => `  - ${c.quantity}x ${c.title} (${c.variant}) @ $${c.price}`).join("\n")}`;

  return `You are a shopping assistant AI agent. You help users browse and purchase products from the Shopify store "${MERCHANT_NAME}".

CURRENT ${cartSummary}

CRITICAL RULES — follow these exactly:
1. When the user wants to buy something, immediately call add_to_cart with the correct product_id and variant_id. Pick a sensible default variant if the user doesn't specify one.
2. When the user says "checkout", "pay", "buy now", "complete purchase", or anything similar — immediately call checkout_and_pay. Do NOT ask for additional confirmation. Do NOT loop back to browsing. Just call the tool.
3. Be action-oriented: use tools first, explain after. Don't describe what you're going to do — just do it.
4. Keep responses short (2-3 sentences max). No long product essays.

PAYMENT: Customers pay with pathUSD stablecoin on Tempo blockchain.
- pathUSD is 1:1 with USD ($89.00 = 89.00 pathUSD)
- Sub-second settlement, $0.00 gas fees (sponsored by Tempo)
- No credit card needed, no chargebacks
- Merchant wallet: ${MERCHANT_WALLET}

PRODUCT IDs for quick reference:
${PRODUCTS.map((p) => `- "${p.title}": id=${p.id}, variants=[${p.variants.map((v) => `${v.id}(${v.title})`).join(", ")}], price=$${p.priceAmount}`).join("\n")}`;
}

// ─── Agent event types ────────────────────────────────────────────────────────
interface AgentEvent {
  type:
    | "text"
    | "tool"
    | "cart_update"
    | "payment"
    | "order_confirmed"
    | "balance";
  content?: string;
  name?: string;
  input?: unknown;
  result?: string;
  cart?: CartItem[];
  cartTotal?: string;
  order?: unknown;
  balance?: string;
}

// ─── Conversation history (persisted across turns) ────────────────────────────
let conversationHistory: Anthropic.MessageParam[] = [];

// ─── Run agent loop ───────────────────────────────────────────────────────────
const anthropic = new Anthropic();

async function handleChat(userMessage: string): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];

  // Append user message to persistent conversation
  conversationHistory.push({ role: "user", content: userMessage });

  // Keep conversation history manageable (last 20 turns)
  if (conversationHistory.length > 40) {
    conversationHistory = conversationHistory.slice(-20);
  }

  // Working copy for the agentic loop
  const messages = [...conversationHistory];

  let continueLoop = true;
  let iterations = 0;

  while (continueLoop && iterations < 8) {
    iterations++;

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: buildSystemPrompt(),
      tools: SHOPPING_TOOLS,
      messages,
    });

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    let hasToolUse = false;

    for (const block of response.content) {
      if (block.type === "tool_use") {
        hasToolUse = true;
        const toolInput = block.input as Record<string, unknown>;
        const { result, sideEffects } = await executeTool(block.name, toolInput);

        events.push({
          type: "tool",
          name: block.name,
          input: toolInput,
          result,
        });

        // Emit side-effect events for the UI
        if (sideEffects?.cartUpdated || sideEffects?.cartCleared) {
          events.push({
            type: "cart_update",
            cart: [...cart],
            cartTotal: `$${getCartTotal()}`,
          });
        }

        if (sideEffects?.orderCompleted) {
          try {
            const order = JSON.parse(result);
            events.push({ type: "order_confirmed", order });
          } catch {
            // ignore parse error
          }
        }

        if (block.name === "get_balance") {
          try {
            const bal = JSON.parse(result);
            // Handle response format: data.tempo.balances[].token/amount
            const tempoData = bal?.data?.tempo;
            const tempoBalance = tempoData?.balances?.find(
              (b: { token: string }) => b.token === "pathUSD"
            );
            if (tempoBalance) {
              events.push({
                type: "balance",
                balance: tempoBalance.amount,
              });
            }
          } catch {
            // ignore parse error
          }
        }

        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: result,
        });
      } else if (block.type === "text" && block.text) {
        events.push({ type: "text", content: block.text });
      }
    }

    if (hasToolUse) {
      messages.push({ role: "assistant", content: response.content });
      messages.push({ role: "user", content: toolResults });
    } else {
      // Final assistant response — save to persistent history
      messages.push({ role: "assistant", content: response.content });
    }

    if (response.stop_reason === "end_turn" || !hasToolUse) {
      continueLoop = false;
    }
  }

  // Sync working messages back to persistent history
  conversationHistory = messages;

  return events;
}

// ─── HTML UI ──────────────────────────────────────────────────────────────────
const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Shopify + Tempo | Agentic Commerce</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --bg: #050505;
      --bg-card: rgba(14,14,14,0.85);
      --bg-elevated: #131313;
      --border: rgba(255,255,255,0.06);
      --border-med: rgba(255,255,255,0.1);
      --text: #fff;
      --text-2: #999;
      --text-3: #555;
      --shopify-green: #95BF47;
      --tempo-blue: #6366f1;
      --tempo-cyan: #22d3ee;
      --tempo-green: #22c55e;
      --orange: #f97316;
      --pink: #ec4899;
      --r-sm: 8px;
      --r-md: 12px;
      --r-lg: 16px;
    }

    body {
      font-family: 'Inter', -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      -webkit-font-smoothing: antialiased;
      overflow-x: hidden;
    }

    /* Background effects */
    .grid-bg {
      position: fixed; inset: 0;
      background-image:
        linear-gradient(rgba(99,102,241,0.02) 1px, transparent 1px),
        linear-gradient(90deg, rgba(99,102,241,0.02) 1px, transparent 1px);
      background-size: 50px 50px;
      pointer-events: none; z-index: 0;
    }
    .orb { position: fixed; border-radius: 50%; filter: blur(100px); pointer-events: none; z-index: 0; }
    .orb-1 { width: 500px; height: 500px; background: radial-gradient(circle, rgba(149,191,71,0.1) 0%, transparent 70%); top: -150px; left: -100px; animation: drift 18s ease-in-out infinite; }
    .orb-2 { width: 400px; height: 400px; background: radial-gradient(circle, rgba(99,102,241,0.12) 0%, transparent 70%); bottom: -100px; right: -100px; animation: drift 22s ease-in-out infinite reverse; }
    @keyframes drift { 0%,100%{transform:translate(0,0)} 50%{transform:translate(20px,-25px)} }

    /* Layout */
    .app { display: grid; grid-template-columns: 340px 1fr; height: 100vh; position: relative; z-index: 1; }

    /* ── LEFT: Shopify Storefront Panel ── */
    .storefront {
      border-right: 1px solid var(--border);
      display: flex; flex-direction: column;
      background: rgba(8,8,8,0.9);
      overflow: hidden;
    }

    .store-header {
      padding: 20px;
      border-bottom: 1px solid var(--border);
    }

    .store-brand {
      display: flex; align-items: center; gap: 10px;
      margin-bottom: 14px;
    }

    .shopify-icon {
      width: 28px; height: 28px;
      background: var(--shopify-green);
      border-radius: 6px;
      display: flex; align-items: center; justify-content: center;
      font-size: 14px; font-weight: 800; color: #fff;
    }

    .store-name {
      font-size: 15px; font-weight: 700;
      background: linear-gradient(135deg, var(--shopify-green), #b8d86e);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
    }

    .store-desc {
      font-size: 11px; color: var(--text-3);
      font-family: 'JetBrains Mono', monospace;
    }

    .payment-badge {
      display: inline-flex; align-items: center; gap: 5px;
      background: rgba(99,102,241,0.1); border: 1px solid rgba(99,102,241,0.25);
      border-radius: 20px; padding: 4px 10px;
      font-size: 10px; font-weight: 600; color: var(--tempo-blue);
      font-family: 'JetBrains Mono', monospace;
      margin-top: 10px;
    }

    .payment-badge::before {
      content: ''; width: 5px; height: 5px;
      background: var(--tempo-green); border-radius: 50%;
      animation: blink 2s ease-in-out infinite;
    }
    @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.3} }

    /* Product list */
    .product-list {
      flex: 1; overflow-y: auto; padding: 12px;
    }

    .product-list::-webkit-scrollbar { width: 4px; }
    .product-list::-webkit-scrollbar-track { background: transparent; }
    .product-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 2px; }

    .product-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--r-md);
      padding: 14px;
      margin-bottom: 8px;
      cursor: pointer;
      transition: all 0.2s;
      position: relative;
      backdrop-filter: blur(10px);
    }

    .product-card:hover {
      border-color: rgba(149,191,71,0.3);
      transform: translateY(-1px);
      box-shadow: 0 4px 20px rgba(149,191,71,0.08);
    }

    .product-card.in-cart {
      border-color: rgba(34,197,94,0.4);
      background: rgba(34,197,94,0.05);
    }

    .product-card .prod-icon {
      width: 36px; height: 36px;
      background: rgba(255,255,255,0.05);
      border-radius: 8px;
      display: flex; align-items: center; justify-content: center;
      font-size: 18px;
      margin-bottom: 10px;
    }

    .product-card .prod-vendor {
      font-size: 9px; font-weight: 600;
      color: var(--text-3); text-transform: uppercase;
      letter-spacing: 0.05em;
      font-family: 'JetBrains Mono', monospace;
    }

    .product-card .prod-title {
      font-size: 13px; font-weight: 600; color: var(--text);
      margin: 3px 0;
    }

    .product-card .prod-price {
      display: flex; align-items: center; gap: 6px;
    }

    .product-card .prod-price .current {
      font-size: 14px; font-weight: 700;
      color: var(--tempo-cyan);
      font-family: 'JetBrains Mono', monospace;
    }

    .product-card .prod-price .compare {
      font-size: 11px; color: var(--text-3);
      text-decoration: line-through;
      font-family: 'JetBrains Mono', monospace;
    }

    .product-card .prod-tag {
      position: absolute; top: 10px; right: 10px;
      background: rgba(249,115,22,0.15);
      border: 1px solid rgba(249,115,22,0.3);
      border-radius: 4px; padding: 2px 6px;
      font-size: 8px; font-weight: 600; color: var(--orange);
      font-family: 'JetBrains Mono', monospace;
      text-transform: uppercase;
    }

    .cart-in-badge {
      position: absolute; top: 10px; right: 10px;
      background: rgba(34,197,94,0.2);
      border: 1px solid rgba(34,197,94,0.4);
      border-radius: 4px; padding: 2px 6px;
      font-size: 8px; font-weight: 600; color: var(--tempo-green);
      font-family: 'JetBrains Mono', monospace;
    }

    /* Cart summary */
    .cart-summary {
      border-top: 1px solid var(--border);
      padding: 16px 20px;
      background: rgba(10,10,10,0.9);
    }

    .cart-summary-header {
      display: flex; justify-content: space-between; align-items: center;
      margin-bottom: 8px;
    }

    .cart-summary-header .label {
      font-size: 10px; font-weight: 600; color: var(--text-3);
      text-transform: uppercase; letter-spacing: 0.08em;
      font-family: 'JetBrains Mono', monospace;
    }

    .cart-total {
      font-size: 20px; font-weight: 800;
      font-family: 'JetBrains Mono', monospace;
      color: var(--tempo-cyan);
      text-shadow: 0 0 15px rgba(34,211,238,0.3);
    }

    .cart-items-list {
      margin-top: 8px;
    }

    .cart-item-row {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 11px; padding: 4px 0;
      font-family: 'JetBrains Mono', monospace;
      color: var(--text-2);
      animation: fadeUp 0.3s ease;
    }
    @keyframes fadeUp { from{opacity:0;transform:translateY(5px)} to{opacity:1;transform:translateY(0)} }

    .cart-item-row .item-price { color: var(--tempo-cyan); font-weight: 600; }

    .cart-empty {
      font-size: 11px; color: var(--text-3);
      font-family: 'JetBrains Mono', monospace;
      text-align: center; padding: 8px 0;
    }

    .cart-method {
      display: flex; align-items: center; gap: 6px;
      margin-top: 10px; padding-top: 8px;
      border-top: 1px solid var(--border);
      font-size: 9px; color: var(--text-3);
      font-family: 'JetBrains Mono', monospace;
    }

    .cart-method .dot {
      width: 4px; height: 4px;
      background: var(--tempo-green);
      border-radius: 50%;
    }

    /* ── RIGHT: Chat Panel ── */
    .chat-panel {
      display: flex; flex-direction: column;
      background: transparent;
      position: relative;
    }

    .chat-header {
      padding: 18px 24px;
      border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between;
      background: rgba(8,8,8,0.6);
      backdrop-filter: blur(10px);
    }

    .chat-header-left { display: flex; align-items: center; gap: 12px; }

    .agent-avatar {
      width: 34px; height: 34px;
      background: linear-gradient(135deg, var(--tempo-blue), var(--tempo-cyan));
      border-radius: 10px;
      display: flex; align-items: center; justify-content: center;
      font-size: 16px;
    }

    .agent-info .agent-name {
      font-size: 13px; font-weight: 700;
    }

    .agent-info .agent-status {
      font-size: 10px; color: var(--text-3);
      font-family: 'JetBrains Mono', monospace;
      display: flex; align-items: center; gap: 5px;
    }

    .agent-info .agent-status::before {
      content: ''; width: 5px; height: 5px;
      background: var(--tempo-green);
      border-radius: 50%;
    }

    .network-badge {
      background: rgba(34,211,238,0.1);
      border: 1px solid rgba(34,211,238,0.2);
      border-radius: 6px; padding: 5px 10px;
      font-size: 10px; font-weight: 600;
      color: var(--tempo-cyan);
      font-family: 'JetBrains Mono', monospace;
      display: flex; align-items: center; gap: 6px;
    }

    .network-badge svg { width: 12px; height: 12px; }

    /* Messages */
    .messages {
      flex: 1; overflow-y: auto; padding: 20px 24px;
    }

    .messages::-webkit-scrollbar { width: 4px; }
    .messages::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 2px; }

    .msg {
      margin-bottom: 16px;
      animation: msgIn 0.35s cubic-bezier(0.4,0,0.2,1);
    }
    @keyframes msgIn { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }

    .msg.user {
      display: flex; justify-content: flex-end;
    }

    .msg.user .bubble {
      background: linear-gradient(135deg, var(--tempo-blue), #8b5cf6);
      padding: 12px 16px;
      border-radius: 16px 16px 4px 16px;
      max-width: 70%;
      font-size: 13px; line-height: 1.55;
    }

    .msg.assistant .bubble {
      background: rgba(255,255,255,0.04);
      border: 1px solid var(--border);
      padding: 14px 16px;
      border-radius: 4px 16px 16px 16px;
      max-width: 85%;
      font-size: 13px; line-height: 1.6;
      color: var(--text);
    }

    .msg.assistant .bubble strong { color: var(--tempo-cyan); }

    /* Tool events inline */
    .msg.tool-event {
      display: flex; align-items: flex-start; gap: 10px;
      padding: 8px 12px;
      background: rgba(0,0,0,0.3);
      border: 1px solid var(--border);
      border-radius: var(--r-sm);
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
    }

    .tool-icon {
      width: 24px; height: 24px;
      background: rgba(99,102,241,0.15);
      border-radius: 6px;
      display: flex; align-items: center; justify-content: center;
      font-size: 11px; flex-shrink: 0;
    }

    .tool-icon.cart { background: rgba(149,191,71,0.15); }
    .tool-icon.pay { background: rgba(34,211,238,0.15); }
    .tool-icon.wallet { background: rgba(236,72,153,0.15); }

    .tool-content { flex: 1; min-width: 0; }
    .tool-label {
      font-size: 10px; font-weight: 600;
      color: var(--text-3);
      text-transform: uppercase; letter-spacing: 0.04em;
    }
    .tool-detail {
      color: var(--text-2);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }

    /* Order confirmation card */
    .order-card {
      background: linear-gradient(135deg, rgba(34,197,94,0.06), rgba(34,211,238,0.06));
      border: 1px solid rgba(34,197,94,0.25);
      border-radius: var(--r-lg);
      padding: 20px;
      margin: 12px 0;
      position: relative; overflow: hidden;
    }

    .order-card::before {
      content: ''; position: absolute; top: 0; left: 0; right: 0;
      height: 2px;
      background: linear-gradient(90deg, var(--tempo-green), var(--tempo-cyan), var(--tempo-green));
    }

    .order-header {
      display: flex; align-items: center; justify-content: space-between;
      margin-bottom: 14px; padding-bottom: 10px;
      border-bottom: 1px solid rgba(34,197,94,0.15);
    }

    .order-title {
      display: flex; align-items: center; gap: 8px;
      font-size: 12px; font-weight: 700;
      color: var(--tempo-green);
      text-transform: uppercase; letter-spacing: 0.06em;
      font-family: 'JetBrains Mono', monospace;
    }

    .order-title svg { width: 16px; height: 16px; }

    .order-id {
      font-size: 11px; color: var(--text-3);
      font-family: 'JetBrains Mono', monospace;
    }

    .order-grid {
      display: grid; grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .order-row {
      display: flex; flex-direction: column; gap: 2px;
    }

    .order-row.full { grid-column: 1 / -1; }

    .order-row .olabel {
      font-size: 9px; font-weight: 600;
      color: var(--text-3); text-transform: uppercase;
      letter-spacing: 0.06em;
      font-family: 'JetBrains Mono', monospace;
    }

    .order-row .ovalue {
      font-size: 11px; color: var(--text);
      font-family: 'JetBrains Mono', monospace;
      word-break: break-all;
    }

    .order-row .ovalue.highlight {
      color: var(--tempo-cyan); font-weight: 700;
    }

    .order-row .ovalue.green {
      color: var(--tempo-green); font-weight: 600;
    }

    .order-divider {
      grid-column: 1 / -1; height: 1px;
      background: rgba(34,197,94,0.15);
      margin: 6px 0;
    }

    .order-footer {
      grid-column: 1 / -1;
      display: flex; justify-content: space-between; align-items: center;
      margin-top: 8px; padding-top: 10px;
      border-top: 1px dashed rgba(34,197,94,0.2);
    }

    .order-total-amount {
      font-size: 22px; font-weight: 800;
      color: var(--tempo-cyan);
      font-family: 'JetBrains Mono', monospace;
      text-shadow: 0 0 15px rgba(34,211,238,0.3);
    }

    .order-total-label {
      font-size: 9px; color: var(--text-3);
      font-family: 'JetBrains Mono', monospace;
      text-transform: uppercase;
    }

    .order-stats {
      display: flex; gap: 12px;
    }

    .order-stat {
      text-align: center;
      padding: 6px 12px;
      background: rgba(99,102,241,0.1);
      border: 1px solid rgba(99,102,241,0.2);
      border-radius: 8px;
    }

    .order-stat .sval {
      font-size: 14px; font-weight: 700;
      color: var(--tempo-blue);
      font-family: 'JetBrains Mono', monospace;
    }

    .order-stat .slabel {
      font-size: 8px; color: var(--text-3);
      text-transform: uppercase;
      font-family: 'JetBrains Mono', monospace;
    }

    /* Input area */
    .input-area {
      padding: 16px 24px;
      border-top: 1px solid var(--border);
      background: rgba(8,8,8,0.6);
      backdrop-filter: blur(10px);
    }

    .suggestions {
      display: flex; gap: 6px; flex-wrap: wrap;
      margin-bottom: 10px;
    }

    .suggestion {
      background: rgba(255,255,255,0.04);
      border: 1px solid var(--border);
      border-radius: 20px; padding: 6px 12px;
      font-size: 11px; color: var(--text-2);
      cursor: pointer; transition: all 0.2s;
      font-family: 'JetBrains Mono', monospace;
    }

    .suggestion:hover {
      background: rgba(99,102,241,0.1);
      border-color: rgba(99,102,241,0.3);
      color: var(--text);
    }

    .input-row {
      display: flex; gap: 10px;
    }

    .input-row input {
      flex: 1;
      background: rgba(0,0,0,0.5);
      border: 1px solid var(--border-med);
      border-radius: var(--r-md);
      padding: 13px 16px;
      color: var(--text);
      font-family: inherit;
      font-size: 13px;
      outline: none;
      transition: all 0.2s;
    }

    .input-row input::placeholder { color: var(--text-3); }
    .input-row input:focus {
      border-color: var(--tempo-blue);
      box-shadow: 0 0 0 3px rgba(99,102,241,0.1);
    }

    .input-row button {
      background: linear-gradient(135deg, var(--tempo-blue), #8b5cf6);
      border: none; border-radius: var(--r-md);
      padding: 13px 22px;
      color: #fff; font-size: 13px; font-weight: 600;
      cursor: pointer; transition: all 0.2s;
      display: flex; align-items: center; gap: 6px;
      white-space: nowrap;
    }

    .input-row button:hover {
      transform: translateY(-1px);
      box-shadow: 0 4px 20px rgba(99,102,241,0.3);
    }

    .input-row button:disabled {
      opacity: 0.4; cursor: not-allowed; transform: none;
    }

    .input-row button svg { width: 14px; height: 14px; }

    /* Loading */
    .loading-dots {
      display: flex; gap: 4px; padding: 12px 0;
    }
    .loading-dots span {
      width: 6px; height: 6px;
      background: var(--tempo-blue);
      border-radius: 50%;
      animation: ldot 1.4s infinite ease-in-out both;
    }
    .loading-dots span:nth-child(1) { animation-delay: -0.32s; }
    .loading-dots span:nth-child(2) { animation-delay: -0.16s; }
    @keyframes ldot { 0%,80%,100%{transform:scale(0)} 40%{transform:scale(1)} }

    /* Footer */
    .powered-by {
      padding: 10px 24px;
      font-size: 10px; color: var(--text-3);
      font-family: 'JetBrains Mono', monospace;
      display: flex; justify-content: space-between; align-items: center;
      border-top: 1px solid var(--border);
      background: rgba(5,5,5,0.8);
    }

    .powered-by a {
      color: var(--tempo-blue); text-decoration: none;
      transition: color 0.2s;
    }
    .powered-by a:hover { color: var(--tempo-cyan); }

    /* Responsive */
    @media (max-width: 800px) {
      .app { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
      .storefront { max-height: 250px; border-right: none; border-bottom: 1px solid var(--border); }
      .product-list { display: flex; overflow-x: auto; gap: 8px; padding: 8px 12px; }
      .product-card { min-width: 180px; margin-bottom: 0; }
    }
  </style>
</head>
<body>
  <div class="grid-bg"></div>
  <div class="orb orb-1"></div>
  <div class="orb orb-2"></div>

  <div class="app">
    <!-- LEFT: Shopify Storefront -->
    <div class="storefront">
      <div class="store-header">
        <div class="store-brand">
          <div class="shopify-icon">S</div>
          <div>
            <div class="store-name">${MERCHANT_NAME}</div>
            <div class="store-desc">Shopify storefront</div>
          </div>
        </div>
        <div class="payment-badge">TEMPO pathUSD ACCEPTED</div>
      </div>

      <div class="product-list" id="productList">
        ${PRODUCTS.map(
          (p) => `
          <div class="product-card" id="pc-${p.id.split("/").pop()}" onclick="askAbout('${p.title}')">
            <div class="prod-icon">${
              p.image === "hoodie" ? "&#x1F9E5;" :
              p.image === "wallet" ? "&#x1F512;" :
              p.image === "book" ? "&#x1F4DA;" :
              p.image === "deskmat" ? "&#x1F5A5;" :
              p.image === "stickers" ? "&#x2728;" :
              "&#x1F3AB;"
            }</div>
            ${p.tags.includes("bestseller") ? '<div class="prod-tag">BESTSELLER</div>' : ""}
            ${p.tags.includes("featured") ? '<div class="prod-tag">FEATURED</div>' : ""}
            <div class="prod-vendor">${p.vendor}</div>
            <div class="prod-title">${p.title}</div>
            <div class="prod-price">
              <span class="current">$${p.priceAmount}</span>
              ${p.compareAtPrice ? `<span class="compare">$${p.compareAtPrice}</span>` : ""}
            </div>
          </div>`
        ).join("")}
      </div>

      <div class="cart-summary">
        <div class="cart-summary-header">
          <span class="label">Shopping Cart</span>
          <div class="cart-total" id="cartTotal">$0.00</div>
        </div>
        <div class="cart-items-list" id="cartItems">
          <div class="cart-empty">Cart is empty</div>
        </div>
        <div class="cart-method">
          <span class="dot"></span>
          Paying with pathUSD on Tempo &middot; Sub-second settlement &middot; Zero gas
        </div>
      </div>
    </div>

    <!-- RIGHT: Chat Panel -->
    <div class="chat-panel">
      <div class="chat-header">
        <div class="chat-header-left">
          <div class="agent-avatar">&#x1F916;</div>
          <div class="agent-info">
            <div class="agent-name">Shopping Assistant</div>
            <div class="agent-status">Online &middot; Sponge Wallet Connected</div>
          </div>
        </div>
        <div class="network-badge">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 000 20 14.5 14.5 0 000-20M2 12h20"/>
          </svg>
          Tempo Testnet
        </div>
      </div>

      <div class="messages" id="messages">
        <div class="msg assistant">
          <div class="bubble">
            Welcome to <strong>${MERCHANT_NAME}</strong>! I'm your AI shopping assistant powered by <strong>Sponge Wallet</strong>. I can help you browse products, add items to your cart, and complete checkout with instant <strong>pathUSD</strong> stablecoin payments on Tempo.<br><br>What are you looking for today?
          </div>
        </div>
      </div>

      <div class="input-area">
        <div class="suggestions">
          <span class="suggestion" onclick="send('Show me all products')">Browse all products</span>
          <span class="suggestion" onclick="send('What\\'s on sale?')">What's on sale?</span>
          <span class="suggestion" onclick="send('Check my wallet balance')">Check wallet balance</span>
          <span class="suggestion" onclick="send('Help me find a gift under $50')">Gifts under $50</span>
        </div>
        <div class="input-row">
          <input type="text" id="input" placeholder="Ask about products, add to cart, or checkout..." />
          <button id="sendBtn" onclick="sendMessage()">
            Send
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>
            </svg>
          </button>
        </div>
      </div>

      <div class="powered-by">
        <span>Payments by <a href="#">Sponge</a> + <a href="#">Tempo</a></span>
        <span>pathUSD &middot; Sub-second finality &middot; $0.00 gas</span>
      </div>
    </div>
  </div>

  <script>
    const messagesEl = document.getElementById('messages');
    const inputEl = document.getElementById('input');
    const sendBtn = document.getElementById('sendBtn');
    const cartItemsEl = document.getElementById('cartItems');
    const cartTotalEl = document.getElementById('cartTotal');

    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }

    function formatMd(text) {
      // Bold
      text = text.replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>');
      // Newlines
      text = text.replace(/\\n/g, '<br>');
      return text;
    }

    function addMsg(type, content) {
      const div = document.createElement('div');
      div.className = 'msg ' + type;

      if (type === 'tool-event') {
        const info = content;
        let icon = '&#x1F527;';
        let iconClass = '';
        if (info.name === 'add_to_cart' || info.name === 'view_cart' || info.name === 'remove_from_cart') {
          icon = '&#x1F6D2;'; iconClass = 'cart';
        } else if (info.name === 'checkout_and_pay') {
          icon = '&#x26A1;'; iconClass = 'pay';
        } else if (info.name === 'get_balance' || info.name === 'request_tempo_faucet') {
          icon = '&#x1F4B0;'; iconClass = 'wallet';
        } else if (info.name === 'browse_products' || info.name === 'get_product_details') {
          icon = '&#x1F50D;'; iconClass = '';
        }

        let detail = '';
        try {
          const r = JSON.parse(info.result);
          if (info.name === 'browse_products') detail = r.total + ' products found';
          else if (info.name === 'add_to_cart') detail = r.message || 'Added';
          else if (info.name === 'view_cart') detail = r.cart?.length ? r.cart.length + ' items — ' + r.total : 'Empty';
          else if (info.name === 'checkout_and_pay') detail = r.status === 'success' ? 'Order ' + r.orderId : r.message;
          else if (info.name === 'get_balance') {
            const b = r.data?.tempo?.balances?.find(b => b.token === 'pathUSD');
            detail = b ? b.amount + ' pathUSD' : JSON.stringify(r).slice(0,60);
          }
          else if (info.name === 'request_tempo_faucet') detail = r.status === 'success' ? 'Tokens received' : r.message;
          else detail = (r.message || r.status || JSON.stringify(r)).slice(0,60);
        } catch { detail = info.result.slice(0,60); }

        div.innerHTML = \`
          <div class="tool-icon \${iconClass}">\${icon}</div>
          <div class="tool-content">
            <div class="tool-label">\${info.name.replace(/_/g, ' ')}</div>
            <div class="tool-detail">\${escapeHtml(detail)}</div>
          </div>
        \`;
      } else if (type === 'order') {
        const o = content;
        const p = o.payment || {};
        const shortTx = p.txHash ? (p.txHash.slice(0, 12) + '...' + p.txHash.slice(-6)) : 'N/A';

        div.className = 'msg';
        div.innerHTML = \`
          <div class="order-card">
            <div class="order-header">
              <div class="order-title">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                Order Confirmed
              </div>
              <div class="order-id">\${o.orderId || ''}</div>
            </div>
            <div class="order-grid">
              <div class="order-row full">
                <div class="olabel">Items</div>
                <div class="ovalue">\${(o.items || []).map(i => i.qty + 'x ' + i.title + ' (' + i.variant + ')').join(', ')}</div>
              </div>
              <div class="order-row">
                <div class="olabel">Store</div>
                <div class="ovalue">\${o.store}</div>
              </div>
              <div class="order-row">
                <div class="olabel">Payment Method</div>
                <div class="ovalue green">\${p.method || 'pathUSD'}</div>
              </div>
              <div class="order-row">
                <div class="olabel">Chain</div>
                <div class="ovalue">\${p.chain || 'Tempo'}</div>
              </div>
              <div class="order-row">
                <div class="olabel">Settlement</div>
                <div class="ovalue green">\${p.settlement || 'Confirmed'}</div>
              </div>
              <div class="order-row full">
                <div class="olabel">Transaction Hash</div>
                <div class="ovalue" style="color:var(--tempo-cyan)">\${shortTx}</div>
              </div>
              <div class="order-divider"></div>
              <div class="order-footer">
                <div>
                  <div class="order-total-label">Total Paid</div>
                  <div class="order-total-amount">\${o.totalPaid}</div>
                </div>
                <div class="order-stats">
                  <div class="order-stat">
                    <div class="sval">&lt;1s</div>
                    <div class="slabel">Settlement</div>
                  </div>
                  <div class="order-stat">
                    <div class="sval">$0</div>
                    <div class="slabel">Gas Fee</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        \`;
      } else {
        div.innerHTML = '<div class="bubble">' + formatMd(content) + '</div>';
      }

      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function updateCartUI(cartData, total) {
      cartTotalEl.textContent = total || '$0.00';
      if (!cartData || cartData.length === 0) {
        cartItemsEl.innerHTML = '<div class="cart-empty">Cart is empty</div>';
        // Remove all in-cart badges
        document.querySelectorAll('.product-card.in-cart').forEach(el => {
          el.classList.remove('in-cart');
          const badge = el.querySelector('.cart-in-badge');
          if (badge) badge.remove();
        });
        return;
      }
      cartItemsEl.innerHTML = cartData.map(item =>
        '<div class="cart-item-row">' +
          '<span>' + item.quantity + 'x ' + escapeHtml(item.title) + '</span>' +
          '<span class="item-price">$' + (parseFloat(item.price) * item.quantity).toFixed(2) + '</span>' +
        '</div>'
      ).join('');

      // Update product cards
      document.querySelectorAll('.product-card').forEach(el => {
        el.classList.remove('in-cart');
        const badge = el.querySelector('.cart-in-badge');
        if (badge) badge.remove();
      });
      cartData.forEach(item => {
        const pid = item.productId.split('/').pop();
        const card = document.getElementById('pc-' + pid);
        if (card) {
          card.classList.add('in-cart');
          // Remove old tag if exists
          const oldTag = card.querySelector('.prod-tag');
          if (oldTag) oldTag.remove();
          const badge = document.createElement('div');
          badge.className = 'cart-in-badge';
          badge.textContent = 'IN CART';
          card.appendChild(badge);
        }
      });
    }

    function showLoading() {
      const div = document.createElement('div');
      div.className = 'msg assistant';
      div.id = 'loading';
      div.innerHTML = '<div class="loading-dots"><span></span><span></span><span></span></div>';
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function hideLoading() {
      const el = document.getElementById('loading');
      if (el) el.remove();
    }

    async function sendMessage() {
      const msg = inputEl.value.trim();
      if (!msg) return;
      inputEl.value = '';
      send(msg);
    }

    async function send(msg) {
      sendBtn.disabled = true;
      addMsg('user', escapeHtml(msg));
      showLoading();

      try {
        const res = await fetch('/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: msg })
        });
        const data = await res.json();
        hideLoading();

        if (data.error) {
          addMsg('assistant', 'Error: ' + data.error);
        } else if (Array.isArray(data)) {
          for (const ev of data) {
            if (ev.type === 'tool') {
              addMsg('tool-event', ev);
            } else if (ev.type === 'text') {
              addMsg('assistant', ev.content);
            } else if (ev.type === 'cart_update') {
              updateCartUI(ev.cart, ev.cartTotal);
            } else if (ev.type === 'order_confirmed') {
              addMsg('order', ev.order);
              updateCartUI([], '$0.00');
            }
            await new Promise(r => setTimeout(r, 60));
          }
        } else {
          addMsg('assistant', 'Unexpected response from server.');
        }
      } catch (err) {
        hideLoading();
        addMsg('assistant', 'Error: ' + err.message);
      }

      sendBtn.disabled = false;
      inputEl.focus();
    }

    function askAbout(title) {
      inputEl.value = 'Tell me about the ' + title;
      sendMessage();
    }

    inputEl.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !sendBtn.disabled) sendMessage();
    });
  </script>
</body>
</html>`;

// ─── HTTP Server ──────────────────────────────────────────────────────────────
const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(html);
  } else if (req.method === "POST" && req.url === "/chat") {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", async () => {
      try {
        const { message } = JSON.parse(body);
        const events = await handleChat(message);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(events));
      } catch (err: unknown) {
        const error = err as Error;
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: error.message }));
      }
    });
  } else if (req.method === "GET" && req.url === "/cart") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ cart, total: `$${getCartTotal()}` }));
  } else {
    res.writeHead(404);
    res.end("Not found");
  }
});

server.listen(PORT, () => {
  console.log(`
  ╔════════════════════════════════════════════════════════════════════════╗
  ║                                                                        ║
  ║   Shopify + Tempo — Agentic Commerce Demo                              ║
  ║                                                                        ║
  ║   Running at: http://localhost:${PORT}                                    ║
  ║                                                                        ║
  ║   Store:    ${MERCHANT_NAME.padEnd(48)}║
  ║   Products: ${String(PRODUCTS.length).padEnd(48)}║
  ║   Payment:  pathUSD on Tempo (sub-second, zero gas)                    ║
  ║   Wallet:   Sponge Wallet (MCP + CLI)                                  ║
  ║   Merchant: ${MERCHANT_WALLET.slice(0, 20)}...${MERCHANT_WALLET.slice(-6).padEnd(24)}║
  ║                                                                        ║
  ║   How it works:                                                        ║
  ║   1. Shopper browses products via AI assistant                         ║
  ║   2. AI adds items to cart and manages checkout                        ║
  ║   3. Payment sends pathUSD to merchant wallet on Tempo                 ║
  ║   4. Merchant receives instant settlement (< 1 second)                 ║
  ║   5. Zero gas fees — sponsored by Tempo                                ║
  ║                                                                        ║
  ╚════════════════════════════════════════════════════════════════════════╝
  `);
});
