/**
 * Test Pipeline V2 - Optimized 2026 Stack
 *
 * GET /api/test-pipeline-v2?productId=xxx
 *
 * Generates 9 ad assets (3 variations × 3 formats) in ~5 seconds
 */

import type { Route } from "./+types/api.test-pipeline-v2";
import { getDB } from "~/lib/db.server";
import { runAdPipelineV2 } from "~/services/ad-pipeline-v2.server";

interface CloudflareEnv {
  DB: D1Database;
  REMOVEBG_API_KEY?: string;
  REPLICATE_API_KEY?: string;
  GEMINI_API_KEY?: string;
  R2?: R2Bucket;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = (context as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;
  const db = getDB(context);

  const url = new URL(request.url);
  const productId = url.searchParams.get("productId") || "6215c163-182e-457f-9d98-6c4e7ba91274";
  const category = (url.searchParams.get("category") || "jewelry") as "fashion" | "jewelry" | "skincare" | "pets" | "general";
  const hasSale = url.searchParams.get("sale") === "true";
  const isNew = url.searchParams.get("new") === "true";

  // Demo mode: use static images for testing different categories
  const demoMode = url.searchParams.get("demo") === "true";
  const demoImages: Record<string, { product: string; title: string; price: number; compareAtPrice?: number; createdAt?: string }> = {
    jewelry: { product: "https://jaim-ads.pages.dev/jewelry-1.png", title: "Filigree Pendant", price: 89, compareAtPrice: 129 }, // On sale!
    fashion: { product: "https://jaim-ads.pages.dev/fashion-1.png", title: "Green Floral Shirt", price: 165, createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString() }, // New! (3 days ago)
    skincare: { product: "https://jaim-ads.pages.dev/skincare-1.png", title: "Radiance Facial Oil", price: 49 },
    pets: { product: "https://jaim-ads.pages.dev/pets-1.png", title: "Cozy Corduroy Bed", price: 89 },
  };

  console.log("[TestV2] Starting optimized pipeline for:", productId);

  // Check API keys
  const removeBgApiKey = env.REMOVEBG_API_KEY;
  const replicateApiKey = env.REPLICATE_API_KEY;
  const geminiApiKey = env.GEMINI_API_KEY;
  const r2Bucket = env.R2;

  const diagnostics = {
    hasRemoveBg: !!removeBgApiKey,
    hasReplicate: !!replicateApiKey,
    hasGemini: !!geminiApiKey,
    hasR2: !!r2Bucket,
    bgGenerator: replicateApiKey ? "Flux Pro" : geminiApiKey ? "Gemini" : "NONE",
  };

  if (!removeBgApiKey) {
    return Response.json({
      success: false,
      error: "REMOVEBG_API_KEY not configured",
      diagnostics,
    }, { status: 500 });
  }

  if (!replicateApiKey && !geminiApiKey) {
    return Response.json({
      success: false,
      error: "Neither REPLICATE_API_KEY nor GEMINI_API_KEY configured. Need at least one for background generation.",
      diagnostics,
    }, { status: 500 });
  }

  // Get product - either from DB or demo images
  let productData: {
    id: string;
    title: string;
    price: number;
    compareAtPrice?: number;
    currency: string;
    imageUrl: string;
    createdAt?: string;
  };

  if (demoMode && demoImages[category]) {
    const demo = demoImages[category];
    productData = {
      id: `demo-${category}`,
      title: demo.title,
      price: demo.price,
      compareAtPrice: demo.compareAtPrice,
      currency: "USD",
      imageUrl: demo.product,
      createdAt: demo.createdAt,
    };
  } else {
    const product = await db.getProductById(productId);
    if (!product) {
      return Response.json({
        success: false,
        error: "Product not found. Try ?demo=true for demo mode.",
        productId,
      }, { status: 404 });
    }

    const imageUrls: string[] = product.image_urls ? JSON.parse(product.image_urls) : [];
    if (imageUrls.length === 0) {
      return Response.json({
        success: false,
        error: "Product has no images",
      }, { status: 400 });
    }

    productData = {
      id: product.id,
      title: product.title,
      price: product.price || 0,
      currency: product.currency || "USD",
      imageUrl: imageUrls[0],
    };
  }

  try {
    const result = await runAdPipelineV2({
      product: {
        id: productData.id,
        title: productData.title,
        price: productData.price,
        compareAtPrice: productData.compareAtPrice, // For sale detection
        currency: productData.currency,
        imageUrl: productData.imageUrl,
        category, // Category-specific styling
        createdAt: productData.createdAt, // For "new product" detection
      },
      adCopy: {
        headline: `Get Your ${productData.title}!`,
        cta: "Shop Now",
      },
      // Only pass explicit trends if URL params are set, otherwise auto-detect
      trends: hasSale || isNew ? {
        hasActiveSale: hasSale,
        isNewProduct: isNew,
      } : undefined,
      removeBgApiKey,
      replicateApiKey,
      geminiApiKey,
      variations: ["minimal", "lifestyle", "bold"],
      formats: ["square", "portrait", "story"],
      r2Context: r2Bucket ? {
        bucket: r2Bucket,
        publicUrlBase: "https://pub-a93b9ae117f6445399fab680378ee0b8.r2.dev",
      } : undefined,
    });

    // Build HTML preview
    const previewHtml = `
<!DOCTYPE html>
<html>
<head>
  <title>Pipeline V2 - ${productData.title}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      background: #0a0a0f;
      font-family: system-ui, -apple-system, sans-serif;
      color: white;
    }
    h1 { font-size: 24px; margin-bottom: 8px; }
    .subtitle { opacity: 0.7; margin-bottom: 24px; }
    .stats {
      display: flex;
      gap: 24px;
      margin-bottom: 32px;
      flex-wrap: wrap;
    }
    .stat {
      background: rgba(255,255,255,0.05);
      padding: 16px 24px;
      border-radius: 12px;
    }
    .stat-value { font-size: 32px; font-weight: bold; color: #4ade80; }
    .stat-label { font-size: 12px; opacity: 0.6; margin-top: 4px; }
    .variations {
      display: flex;
      flex-direction: column;
      gap: 32px;
    }
    .variation {
      background: rgba(255,255,255,0.03);
      border-radius: 16px;
      padding: 20px;
    }
    .variation-title {
      font-size: 18px;
      font-weight: 600;
      margin-bottom: 16px;
      text-transform: capitalize;
    }
    .formats {
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
    }
    .format {
      background: rgba(255,255,255,0.05);
      border-radius: 12px;
      overflow: hidden;
    }
    .format img {
      display: block;
      max-height: 400px;
      width: auto;
    }
    .format-label {
      padding: 8px 12px;
      font-size: 12px;
      opacity: 0.7;
      text-align: center;
    }
    .timing {
      margin-top: 32px;
      padding: 16px;
      background: rgba(255,255,255,0.03);
      border-radius: 12px;
      font-size: 14px;
    }
    .timing-row {
      display: flex;
      justify-content: space-between;
      padding: 4px 0;
    }
    .cleaned-product {
      margin-top: 24px;
    }
    .cleaned-product img {
      height: 200px;
      background: #333;
      border-radius: 8px;
    }
  </style>
</head>
<body>
  <h1>✨ Pipeline V2 Results</h1>
  <p class="subtitle">${productData.title} | ${category.toUpperCase()} style | ${diagnostics.bgGenerator}</p>
  <p class="subtitle" style="font-size: 12px; margin-top: 8px;">
    Demo: <a href="?demo=true&category=jewelry">jewelry</a> |
    <a href="?demo=true&category=fashion">fashion</a> |
    <a href="?demo=true&category=skincare">skincare</a> |
    <a href="?demo=true&category=pets">pets</a>
  </p>
  <p class="subtitle" style="font-size: 12px; margin-top: 4px;">
    Banners: <a href="?demo=true&category=jewelry&sale=true">+ SALE</a> |
    <a href="?demo=true&category=jewelry&new=true">+ NEW</a>
  </p>

  <div class="stats">
    <div class="stat">
      <div class="stat-value">${result.totalAssets}</div>
      <div class="stat-label">Total Assets</div>
    </div>
    <div class="stat">
      <div class="stat-value">${(result.timing.total / 1000).toFixed(1)}s</div>
      <div class="stat-label">Total Time</div>
    </div>
    <div class="stat">
      <div class="stat-value">${result.variations.length}</div>
      <div class="stat-label">Variations</div>
    </div>
  </div>

  <div class="trends" style="margin-bottom: 24px; padding: 16px; background: rgba(139,92,246,0.1); border-radius: 12px; border: 1px solid rgba(139,92,246,0.3);">
    <h3 style="font-size: 14px; margin: 0 0 12px 0; color: #a78bfa;">🔍 Auto-Detected Trends</h3>
    <div style="display: flex; gap: 16px; flex-wrap: wrap;">
      ${result.detectedTrends.hasActiveSale ? `
        <div style="background: #FF3366; padding: 6px 12px; border-radius: 20px; font-size: 12px; font-weight: 600;">
          ${result.detectedTrends.salePercentage}% OFF SALE
        </div>
      ` : ''}
      ${result.detectedTrends.isNewProduct ? `
        <div style="background: #8B5CF6; padding: 6px 12px; border-radius: 20px; font-size: 12px; font-weight: 600;">
          NEW PRODUCT
        </div>
      ` : ''}
      ${result.detectedTrends.seasonalEventName ? `
        <div style="background: #F59E0B; padding: 6px 12px; border-radius: 20px; font-size: 12px; font-weight: 600;">
          ${result.detectedTrends.seasonalEventName}
        </div>
      ` : ''}
      ${!result.detectedTrends.hasActiveSale && !result.detectedTrends.isNewProduct && !result.detectedTrends.seasonalEventName ? `
        <div style="opacity: 0.6; font-size: 12px;">No special trends detected - showing clean ads</div>
      ` : ''}
    </div>
    ${result.detectedTrends.suggestedBannerText ? `
      <div style="margin-top: 12px; font-size: 12px; opacity: 0.8;">
        Suggested banner: <strong>${result.detectedTrends.suggestedBannerText}</strong>
      </div>
    ` : ''}
  </div>

  <div class="variations">
    ${result.variations.map(v => `
      <div class="variation">
        <div class="variation-title">${v.style} Style</div>
        <div class="formats">
          ${v.formats.square ? `
            <div class="format">
              <a href="${v.formats.square}" target="_blank">
                <img src="${v.formats.square}" alt="Square" />
              </a>
              <div class="format-label">1:1 Square</div>
            </div>
          ` : ''}
          ${v.formats.portrait ? `
            <div class="format">
              <a href="${v.formats.portrait}" target="_blank">
                <img src="${v.formats.portrait}" alt="Portrait" />
              </a>
              <div class="format-label">4:5 Portrait</div>
            </div>
          ` : ''}
          ${v.formats.story ? `
            <div class="format">
              <a href="${v.formats.story}" target="_blank">
                <img src="${v.formats.story}" alt="Story" />
              </a>
              <div class="format-label">9:16 Story</div>
            </div>
          ` : ''}
        </div>
      </div>
    `).join('')}
  </div>

  <div class="timing">
    <div class="timing-row">
      <span>Remove.bg (parallel)</span>
      <span>${result.timing.removeBg}ms</span>
    </div>
    <div class="timing-row">
      <span>${diagnostics.bgGenerator} × 3 (parallel)</span>
      <span>${result.timing.fluxGeneration}ms</span>
    </div>
    <div class="timing-row">
      <span>Cloudinary Compositing</span>
      <span>${result.timing.compositing}ms</span>
    </div>
    <div class="timing-row" style="border-top: 1px solid rgba(255,255,255,0.1); margin-top: 8px; padding-top: 8px; font-weight: bold;">
      <span>Total</span>
      <span>${result.timing.total}ms</span>
    </div>
  </div>

  <div class="cleaned-product">
    <p style="font-size: 14px; opacity: 0.7; margin-bottom: 8px;">Cleaned Product (cached)</p>
    <img src="${result.cleanedProductUrl}" alt="Cleaned product" />
  </div>
</body>
</html>
    `;

    // Return HTML for browser, JSON for API
    const acceptHeader = request.headers.get("Accept") || "";
    if (acceptHeader.includes("text/html")) {
      return new Response(previewHtml, {
        headers: { "Content-Type": "text/html" },
      });
    }

    return Response.json({
      success: true,
      diagnostics,
      product: { id: productData.id, title: productData.title },
      result,
    });

  } catch (error) {
    console.error("[TestV2] Error:", error);
    return Response.json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      diagnostics,
    }, { status: 500 });
  }
}
