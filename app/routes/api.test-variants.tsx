/**
 * Test Endpoint for Phase 1 Features
 *
 * GET /api/test-variants - Test 3-variant ad generation
 * GET /api/test-variants?type=suggest - Test ad type suggestion
 * GET /api/test-variants?type=focus - Test focus order suggestion
 */

import type { Route } from "./+types/api.test-variants";
import {
  generateThreeVariants,
  suggestAdType,
  getSuggestedFocusOrder,
  type ProductInput,
} from "~/services/openai.server";

interface CloudflareEnv {
  OPENAI_API_KEY?: string;
}

// Sample products for testing
const SAMPLE_PRODUCTS: Record<string, ProductInput> = {
  skincare: {
    title: "Vitamin C Brightening Serum",
    description: "A powerful 20% Vitamin C serum with Hyaluronic Acid and Niacinamide. Reduces dark spots, evens skin tone, and boosts collagen production. Dermatologist tested, suitable for all skin types.",
    price: 45,
    currency: "USD",
    niche: "skincare",
  },
  fashion: {
    title: "Premium Cashmere Sweater",
    description: "Luxuriously soft 100% cashmere sweater. Ribbed cuffs and hem, relaxed fit. Perfect for layering or wearing alone. Dry clean only.",
    price: 189,
    currency: "USD",
    niche: "fashion",
  },
  tech: {
    title: "Wireless Noise-Canceling Earbuds",
    description: "40-hour battery life, active noise cancellation, IPX5 water resistant. Bluetooth 5.3 with multipoint connection. Touch controls and voice assistant support.",
    price: 129,
    currency: "USD",
    niche: "tech",
  },
  jewelry: {
    title: "14K Gold Vermeil Pendant Necklace",
    description: "Delicate 14K gold vermeil pendant on a 18-inch chain. Hypoallergenic, tarnish-resistant. Comes in a gift-ready box.",
    price: 78,
    currency: "USD",
    niche: "jewelry",
  },
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = (context as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;
  const apiKey = env.OPENAI_API_KEY;

  const url = new URL(request.url);
  const testType = url.searchParams.get("type") || "variants";
  const productType = url.searchParams.get("product") || "skincare";
  const platform = (url.searchParams.get("platform") || "meta") as "meta" | "tiktok";

  const product = SAMPLE_PRODUCTS[productType] || SAMPLE_PRODUCTS.skincare;

  const diagnostics = {
    hasOpenAI: !!apiKey,
    testType,
    productType,
    platform,
    usingMock: !apiKey,
  };

  console.log("[TestVariants] Starting test:", diagnostics);

  const startTime = Date.now();

  try {
    let result: any;

    switch (testType) {
      case "suggest":
        // Test AI-suggested ad type
        result = await suggestAdType(product, apiKey, platform);
        break;

      case "focus":
        // Test focus order suggestion
        result = await getSuggestedFocusOrder(product, apiKey);
        break;

      case "variants":
      default:
        // Test 3-variant generation
        result = await generateThreeVariants(product, apiKey, platform);
        break;
    }

    const duration = Date.now() - startTime;

    // Build HTML preview for browser
    const acceptHeader = request.headers.get("Accept") || "";
    if (acceptHeader.includes("text/html")) {
      return new Response(buildHtmlPreview(testType, product, result, diagnostics, duration), {
        headers: { "Content-Type": "text/html" },
      });
    }

    return Response.json({
      success: true,
      diagnostics,
      duration: `${duration}ms`,
      product: { title: product.title, niche: product.niche },
      result,
    });

  } catch (error) {
    console.error("[TestVariants] Error:", error);
    return Response.json({
      success: false,
      diagnostics,
      error: error instanceof Error ? error.message : "Unknown error",
    }, { status: 500 });
  }
}

function buildHtmlPreview(
  testType: string,
  product: ProductInput,
  result: any,
  diagnostics: any,
  duration: number
): string {
  let resultHtml = "";

  if (testType === "variants") {
    resultHtml = `
      <div class="analysis">
        <h3>Product Analysis</h3>
        <div class="analysis-grid">
          <div>
            <strong>Key Benefits:</strong>
            <ul>${result.productAnalysis?.keyBenefits?.map((b: string) => `<li>${b}</li>`).join("") || "<li>N/A</li>"}</ul>
          </div>
          <div>
            <strong>Key Features:</strong>
            <ul>${result.productAnalysis?.keyFeatures?.map((f: string) => `<li>${f}</li>`).join("") || "<li>N/A</li>"}</ul>
          </div>
          <div>
            <strong>Emotional Triggers:</strong>
            <ul>${result.productAnalysis?.emotionalTriggers?.map((e: string) => `<li>${e}</li>`).join("") || "<li>N/A</li>"}</ul>
          </div>
        </div>
        <p><strong>Suggested Test Order:</strong> ${result.suggestedOrder?.join(" → ") || "N/A"}</p>
      </div>

      <div class="variants">
        ${result.variants?.map((v: any) => `
          <div class="variant ${v.focusType}">
            <div class="variant-header">
              <span class="badge ${v.focusType}">${v.focusType.toUpperCase()}</span>
              <span class="cta">${v.ctaButton}</span>
            </div>
            <div class="variant-content">
              <div class="hook">"${v.hookLine}"</div>
              <div class="primary-text">${v.primaryText}</div>
              <div class="headline">${v.headline}</div>
              <div class="description">${v.description}</div>
            </div>
            <div class="reasoning">${v.reasoning}</div>
          </div>
        `).join("") || "No variants generated"}
      </div>
    `;
  } else if (testType === "suggest") {
    resultHtml = `
      <div class="suggestion">
        <div class="ad-type ${result.adType}">
          <span class="type-icon">${result.adType === "video" ? "🎬" : "🖼️"}</span>
          <span class="type-label">${result.adType?.toUpperCase()} ADS</span>
          <span class="confidence ${result.confidence}">${result.confidence} confidence</span>
        </div>
        <p class="reasoning">${result.reasoning}</p>
        <div class="considerations">
          <strong>Considerations:</strong>
          <ul>
            ${result.considerations?.map((c: string) => `<li>${c}</li>`).join("") || ""}
          </ul>
        </div>
      </div>
    `;
  } else if (testType === "focus") {
    resultHtml = `
      <div class="focus-order">
        <div class="order-flow">
          ${result.order?.map((o: string, i: number) => `
            <div class="order-item">
              <span class="order-num">${i + 1}</span>
              <span class="order-type ${o}">${o.toUpperCase()}</span>
            </div>
            ${i < result.order.length - 1 ? '<span class="arrow">→</span>' : ''}
          `).join("") || ""}
        </div>
        <p class="reasoning">${result.reasoning}</p>
      </div>
    `;
  }

  return `
<!DOCTYPE html>
<html>
<head>
  <title>Test: ${testType} | ${product.title}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: #0a0a0f;
      font-family: system-ui, -apple-system, sans-serif;
      color: white;
    }
    h1 { font-size: 24px; margin-bottom: 8px; }
    h3 { margin: 0 0 12px 0; color: #a78bfa; }
    .subtitle { opacity: 0.7; margin-bottom: 24px; }
    .nav { margin-bottom: 24px; font-size: 14px; }
    .nav a { color: #60a5fa; margin-right: 16px; }
    .stats {
      display: flex;
      gap: 16px;
      margin-bottom: 24px;
    }
    .stat {
      background: rgba(255,255,255,0.05);
      padding: 12px 20px;
      border-radius: 8px;
    }
    .stat-value { font-size: 24px; font-weight: bold; color: #4ade80; }
    .stat-label { font-size: 11px; opacity: 0.6; }

    /* Analysis */
    .analysis {
      background: rgba(139,92,246,0.1);
      border: 1px solid rgba(139,92,246,0.3);
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 24px;
    }
    .analysis-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 20px;
      margin-bottom: 16px;
    }
    .analysis ul { margin: 8px 0; padding-left: 20px; }
    .analysis li { margin: 4px 0; font-size: 14px; }

    /* Variants */
    .variants {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 20px;
    }
    .variant {
      background: rgba(255,255,255,0.03);
      border-radius: 12px;
      padding: 16px;
      border: 2px solid transparent;
    }
    .variant.benefit { border-color: #4ade80; }
    .variant.feature { border-color: #60a5fa; }
    .variant.emotion { border-color: #f472b6; }
    .variant-header {
      display: flex;
      justify-content: space-between;
      margin-bottom: 12px;
    }
    .badge {
      padding: 4px 10px;
      border-radius: 20px;
      font-size: 11px;
      font-weight: 600;
    }
    .badge.benefit { background: #4ade80; color: #000; }
    .badge.feature { background: #60a5fa; color: #000; }
    .badge.emotion { background: #f472b6; color: #000; }
    .cta { font-size: 12px; opacity: 0.7; }
    .hook {
      font-style: italic;
      color: #fbbf24;
      margin-bottom: 12px;
      font-size: 14px;
    }
    .primary-text {
      font-size: 15px;
      line-height: 1.5;
      margin-bottom: 12px;
    }
    .headline {
      font-weight: 600;
      font-size: 16px;
      margin-bottom: 8px;
    }
    .description {
      font-size: 13px;
      opacity: 0.7;
      margin-bottom: 12px;
    }
    .reasoning {
      font-size: 12px;
      opacity: 0.5;
      border-top: 1px solid rgba(255,255,255,0.1);
      padding-top: 12px;
      margin-top: 12px;
    }

    /* Ad Type Suggestion */
    .suggestion { text-align: center; padding: 40px; }
    .ad-type {
      display: inline-flex;
      align-items: center;
      gap: 12px;
      background: rgba(255,255,255,0.05);
      padding: 20px 40px;
      border-radius: 16px;
      margin-bottom: 24px;
    }
    .type-icon { font-size: 48px; }
    .type-label { font-size: 32px; font-weight: bold; }
    .confidence {
      padding: 4px 12px;
      border-radius: 20px;
      font-size: 12px;
    }
    .confidence.high { background: #4ade80; color: #000; }
    .confidence.medium { background: #fbbf24; color: #000; }
    .confidence.low { background: #f87171; color: #000; }
    .suggestion .reasoning { font-size: 16px; opacity: 0.8; max-width: 600px; margin: 0 auto 24px; }
    .considerations { text-align: left; max-width: 400px; margin: 0 auto; }
    .considerations ul { padding-left: 20px; }

    /* Focus Order */
    .focus-order { text-align: center; padding: 40px; }
    .order-flow {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 16px;
      margin-bottom: 32px;
    }
    .order-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
    .order-num {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: rgba(255,255,255,0.1);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: bold;
    }
    .order-type {
      padding: 8px 16px;
      border-radius: 8px;
      font-weight: 600;
    }
    .order-type.benefit { background: #4ade80; color: #000; }
    .order-type.feature { background: #60a5fa; color: #000; }
    .order-type.emotion { background: #f472b6; color: #000; }
    .arrow { font-size: 24px; opacity: 0.5; }
    .focus-order .reasoning { font-size: 16px; opacity: 0.8; }
  </style>
</head>
<body>
  <h1>Phase 1 Feature Test: ${testType.toUpperCase()}</h1>
  <p class="subtitle">${product.title} | ${product.niche} | ${diagnostics.usingMock ? "MOCK MODE" : "OpenAI"}</p>

  <div class="nav">
    <strong>Test:</strong>
    <a href="?type=variants&product=${diagnostics.productType}">3 Variants</a>
    <a href="?type=suggest&product=${diagnostics.productType}">Ad Type</a>
    <a href="?type=focus&product=${diagnostics.productType}">Focus Order</a>
    |
    <strong>Product:</strong>
    <a href="?type=${testType}&product=skincare">Skincare</a>
    <a href="?type=${testType}&product=fashion">Fashion</a>
    <a href="?type=${testType}&product=tech">Tech</a>
    <a href="?type=${testType}&product=jewelry">Jewelry</a>
    |
    <strong>Platform:</strong>
    <a href="?type=${testType}&product=${diagnostics.productType}&platform=meta">Meta</a>
    <a href="?type=${testType}&product=${diagnostics.productType}&platform=tiktok">TikTok</a>
  </div>

  <div class="stats">
    <div class="stat">
      <div class="stat-value">${duration}ms</div>
      <div class="stat-label">Generation Time</div>
    </div>
    <div class="stat">
      <div class="stat-value">${diagnostics.platform.toUpperCase()}</div>
      <div class="stat-label">Platform</div>
    </div>
    <div class="stat">
      <div class="stat-value">${diagnostics.usingMock ? "MOCK" : "AI"}</div>
      <div class="stat-label">Mode</div>
    </div>
  </div>

  ${resultHtml}
</body>
</html>
  `;
}
