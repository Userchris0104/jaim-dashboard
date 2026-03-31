/**
 * Test Pixel-Perfect Pipeline
 *
 * Tests the Claid + Gemini + Cloudinary compositing pipeline
 * GET /api/test-pixel-perfect?productId=xxx - Test with a specific product
 */

import type { Route } from "./+types/api.test-pixel-perfect";
import { getDB } from "~/lib/db.server";
import { runAdPipeline } from "~/services/ad-pipeline.server";
import { AD_FORMATS } from "~/services/nanobanana.server";

interface CloudflareEnv {
  DB: D1Database;
  GEMINI_API_KEY?: string;
  REMOVEBG_API_KEY?: string;
  R2?: R2Bucket;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = (context as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;
  const db = getDB(context);

  const url = new URL(request.url);
  // Default to lamp product
  const productId = url.searchParams.get("productId") || "6215c163-182e-457f-9d98-6c4e7ba91274";

  console.log("[TestPixelPerfect] Starting for product:", productId);

  // Check API keys
  const geminiApiKey = env.GEMINI_API_KEY;
  const removeBgApiKey = env.REMOVEBG_API_KEY;
  const r2Bucket = env.R2;

  const diagnostics = {
    hasGemini: !!geminiApiKey,
    hasRemoveBg: !!removeBgApiKey,
    hasR2: !!r2Bucket,
  };

  if (!geminiApiKey) {
    return Response.json({
      success: false,
      error: "GEMINI_API_KEY not configured",
      diagnostics,
    }, { status: 500 });
  }

  // Get the product
  const product = await db.getProductById(productId);

  if (!product) {
    return Response.json({
      success: false,
      error: "Product not found",
      productId,
      diagnostics,
    }, { status: 404 });
  }

  // Get product image
  const imageUrls: string[] = product.image_urls ? JSON.parse(product.image_urls) : [];

  if (imageUrls.length === 0) {
    return Response.json({
      success: false,
      error: "Product has no images",
      product: { id: product.id, title: product.title },
      diagnostics,
    }, { status: 400 });
  }

  const productImageUrl = imageUrls[0];

  console.log("[TestPixelPerfect] Product:", product.title);
  console.log("[TestPixelPerfect] Image URL:", productImageUrl.substring(0, 80));

  try {
    const startTime = Date.now();

    // Run the pixel-perfect pipeline
    const result = await runAdPipeline({
      product: {
        id: product.id,
        title: product.title,
        description: product.description || undefined,
        price: product.price || undefined,
        currency: product.currency,
        imageUrl: productImageUrl,
      },
      adCopy: {
        headline: `Get Your ${product.title}!`,
        cta: "Shop Now",
      },
      width: AD_FORMATS.portrait.width,
      height: AD_FORMATS.portrait.height,
      geminiApiKey,
      removeBgApiKey, // For background removal
      r2Context: r2Bucket ? {
        bucket: r2Bucket,
        publicUrlBase: `https://pub-a93b9ae117f6445399fab680378ee0b8.r2.dev`,
      } : undefined,
    });

    const totalTime = Date.now() - startTime;

    console.log("[TestPixelPerfect] Pipeline complete!");
    console.log("[TestPixelPerfect] Stages:", JSON.stringify(result.stages, null, 2));
    console.log("[TestPixelPerfect] Final URL:", result.imageUrl.substring(0, 100));

    // Build HTML preview
    const previewHtml = `
<!DOCTYPE html>
<html>
<head>
  <title>Pixel-Perfect Ad - ${product.title}</title>
  <style>
    body { margin: 0; padding: 20px; background: #1a1a2e; font-family: system-ui; color: white; }
    h1 { font-size: 18px; margin-bottom: 10px; }
    .preview-container {
      display: flex;
      gap: 20px;
      flex-wrap: wrap;
    }
    .ad-container {
      width: 540px;
      max-width: 100%;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 10px 40px rgba(0,0,0,0.5);
    }
    .ad-container img {
      width: 100%;
      aspect-ratio: 1080/1350;
      object-fit: cover;
    }
    .original-container {
      max-width: 200px;
    }
    .original-container img {
      width: 100%;
      border-radius: 8px;
      margin-bottom: 10px;
    }
    .info { margin-top: 20px; font-size: 14px; opacity: 0.7; }
    .info code { background: rgba(255,255,255,0.1); padding: 2px 6px; border-radius: 4px; }
    .label { font-size: 12px; opacity: 0.6; margin-bottom: 8px; }
    .stage { margin: 4px 0; }
    .success { color: #4ade80; }
    .failed { color: #f87171; }
  </style>
</head>
<body>
  <h1>✨ Pixel-Perfect Ad Preview</h1>
  <p>Product: <strong>${product.title}</strong> | Pipeline: Gemini → Cloudinary (with auto bg removal)</p>

  <div class="preview-container">
    <div>
      <div class="label">Final Ad (Product is PIXEL PERFECT)</div>
      <div class="ad-container">
        <img src="${result.imageUrl}" alt="Generated ad" />
      </div>
    </div>

    <div class="original-container">
      <div class="label">Original Product</div>
      <img src="${productImageUrl}" alt="Original product" />


      ${result.stages.gemini.backgroundUrl ? `
        <div class="label">Generated Background (Gemini)</div>
        <img src="${result.stages.gemini.backgroundUrl}" alt="Background" />
      ` : ''}
    </div>
  </div>

  <div class="info">
    <p>⏱️ Total time: <code>${result.totalDuration}ms</code></p>
    <div class="stage ${result.stages.removeBg.success ? 'success' : 'failed'}">
      Stage 1 (Remove.bg): ${result.stages.removeBg.success ? '✅' : '⚠️ Skipped'} ${result.stages.removeBg.duration}ms
      ${result.stages.removeBg.cleanedImageUrl ? `<br/><a href="${result.stages.removeBg.cleanedImageUrl}" target="_blank" style="color:#60a5fa;font-size:11px;">View cleaned product</a>` : ''}
    </div>
    <div class="stage ${result.stages.gemini.success ? 'success' : 'failed'}">
      Stage 2 (Gemini Background): ${result.stages.gemini.success ? '✅' : '❌'} ${result.stages.gemini.duration}ms
    </div>
    <div class="stage ${result.stages.composite.success ? 'success' : 'failed'}">
      Stage 3 (Cloudinary Composite): ${result.stages.composite.success ? '✅' : '❌'} ${result.stages.composite.duration}ms
    </div>
    <p>📎 Final URL: <a href="${result.imageUrl}" target="_blank" style="color:#60a5fa;">${result.imageUrl.substring(0, 80)}...</a></p>
  </div>
</body>
</html>
    `;

    // If browser request, return HTML preview
    const acceptHeader = request.headers.get("Accept") || "";
    if (acceptHeader.includes("text/html")) {
      return new Response(previewHtml, {
        headers: { "Content-Type": "text/html" },
      });
    }

    return Response.json({
      success: true,
      diagnostics,
      product: { id: product.id, title: product.title },
      totalTime,
      stages: result.stages,
      finalImageUrl: result.imageUrl,
    });

  } catch (error) {
    console.error("[TestPixelPerfect] Error:", error);
    return Response.json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      errorStack: error instanceof Error ? error.stack?.substring(0, 500) : undefined,
      diagnostics,
      product: { id: product.id, title: product.title },
    }, { status: 500 });
  }
}
