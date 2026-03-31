/**
 * Test Two-Stage Pipeline with Real Product
 *
 * GET /api/test-real-product?productId=xxx - Generate ad for a real product
 */

import type { Route } from "./+types/api.test-real-product";
import { getDB } from "~/lib/db.server";
import { generateAdImage, generateAdsFromAllImages, AD_FORMATS } from "~/services/ad-generator.server";
import { uploadBase64Image, isUsingMockR2 } from "~/services/r2.server";

interface CloudflareEnv {
  DB: D1Database;
  CLAID_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  R2?: R2Bucket;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = (context as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;
  const db = getDB(context);

  const url = new URL(request.url);
  const productId = url.searchParams.get("productId") || "76c73bb2-8eac-4aac-b3ce-f5ed68e7400b";
  const useAllImages = url.searchParams.get("all") === "true";
  const imageIndex = parseInt(url.searchParams.get("image") || "0", 10);

  console.log("[TestRealProduct] Starting for product:", productId);

  // Get the product
  const product = await db.getProductById(productId);

  if (!product) {
    return Response.json({
      success: false,
      error: "Product not found",
      productId,
    }, { status: 404 });
  }

  // Get product images
  const allImageUrls: string[] = product.image_urls ? JSON.parse(product.image_urls) : [];

  if (allImageUrls.length === 0) {
    return Response.json({
      success: false,
      error: "Product has no images",
      product: { id: product.id, title: product.title },
    }, { status: 400 });
  }

  // Select which image(s) to use
  const productImageUrl = allImageUrls[Math.min(imageIndex, allImageUrls.length - 1)];

  console.log("[TestRealProduct] Product:", product.title);
  console.log("[TestRealProduct] Image URL:", productImageUrl.substring(0, 80));

  // Check API keys
  const claidApiKey = env.CLAID_API_KEY;
  const openaiApiKey = env.OPENAI_API_KEY;

  if (!claidApiKey || !openaiApiKey) {
    return Response.json({
      success: false,
      error: "Missing API keys",
      hasClaid: !!claidApiKey,
      hasOpenAI: !!openaiApiKey,
    }, { status: 500 });
  }

  // Detect if fashion product
  const productText = `${product.title} ${product.description || ''} ${product.product_type || ''}`.toLowerCase();
  const isFashion = /\b(jacket|coat|shirt|dress|pants|jeans)\b/.test(productText);

  try {
    const startTime = Date.now();

    // Generate ads for ALL images if requested
    if (useAllImages) {
      console.log(`[TestRealProduct] Generating ads for all ${allImageUrls.length} images`);

      const results = await generateAdsFromAllImages({
        product: {
          id: product.id,
          title: product.title,
          description: product.description || undefined,
          price: product.price || undefined,
          currency: product.currency,
          imageUrls: allImageUrls,
        },
        storeId: product.store_id,
        platform: "meta_feed",
        forceHumanPresence: isFashion ? "model" : undefined,
        format: "portrait",
        apiKeys: {
          claid: claidApiKey,
          openai: openaiApiKey,
        },
      });

      // Build HTML preview for all images
      const allAdsHtml = `
<!DOCTYPE html>
<html>
<head>
  <title>All Ads - ${product.title}</title>
  <style>
    body { margin: 0; padding: 20px; background: #1a1a2e; font-family: system-ui; color: white; }
    h1 { font-size: 24px; margin-bottom: 20px; }
    .ads-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 20px;
    }
    .ad-card {
      background: rgba(255,255,255,0.05);
      border-radius: 12px;
      overflow: hidden;
    }
    .ad-card img {
      width: 100%;
      aspect-ratio: 1024/1536;
      object-fit: cover;
    }
    .ad-card .meta {
      padding: 12px;
      font-size: 12px;
      opacity: 0.7;
    }
    .success { color: #4ade80; }
    .failed { color: #f87171; }
  </style>
</head>
<body>
  <h1>🎨 ${product.title} - All Variations (${results.length} images)</h1>
  <p>Total time: ${Date.now() - startTime}ms</p>

  <div class="ads-grid">
    ${results.map((r, i) => `
      <div class="ad-card">
        <img src="${r.imageUrl}" alt="Ad ${i + 1}" />
        <div class="meta">
          <span class="${r.stages.compositing.success ? 'success' : 'failed'}">
            ${r.stages.compositing.success ? '✅' : '❌'} Image ${i + 1}
          </span>
          <br/>Duration: ${r.totalDuration}ms
        </div>
      </div>
    `).join('')}
  </div>
</body>
</html>`;

      const acceptHeader = request.headers.get("Accept") || "";
      if (acceptHeader.includes("text/html")) {
        return new Response(allAdsHtml, {
          headers: { "Content-Type": "text/html" },
        });
      }

      return Response.json({
        success: true,
        product: { id: product.id, title: product.title },
        totalImages: allImageUrls.length,
        results: results.map((r, i) => ({
          imageIndex: i,
          success: r.stages.compositing.success,
          duration: r.totalDuration,
        })),
      });
    }

    // Generate single ad
    const result = await generateAdImage({
      product: {
        id: product.id,
        title: product.title,
        description: product.description || undefined,
        price: product.price || undefined,
        currency: product.currency,
        imageUrl: productImageUrl,
      },
      storeId: product.store_id,
      platform: "meta_feed",
      forceHumanPresence: isFashion ? "model" : undefined,
      format: "portrait",
      apiKeys: {
        claid: claidApiKey,
        openai: openaiApiKey,
      },
    });

    // Upload to R2 if base64
    let finalImageUrl = result.imageUrl;

    if (result.isBase64 && !isUsingMockR2(context)) {
      try {
        const uploadResult = await uploadBase64Image(
          context,
          product.store_id,
          `test-${Date.now()}`,
          result.imageUrl
        );
        finalImageUrl = uploadResult.url;
        console.log("[TestRealProduct] Uploaded to R2:", uploadResult.url);
      } catch (uploadError) {
        console.error("[TestRealProduct] R2 upload failed:", uploadError);
      }
    }

    // Check if any stages failed and include details
    const stageErrors: Record<string, string> = {};
    if (!result.stages.backgroundRemoval.success) {
      stageErrors.backgroundRemoval = "Failed - check Claid API";
    }
    if (!result.stages.sceneGeneration.success) {
      stageErrors.sceneGeneration = "Failed - check OpenAI API";
    }
    if (!result.stages.compositing.success) {
      stageErrors.compositing = "Failed - check compositing";
    }

    // Build an HTML preview showing the generated ad
    const previewHtml = `
<!DOCTYPE html>
<html>
<head>
  <title>Ad Preview - ${product.title}</title>
  <style>
    body { margin: 0; padding: 20px; background: #1a1a2e; font-family: system-ui; color: white; }
    h1 { font-size: 18px; margin-bottom: 10px; }
    .preview-container {
      display: flex;
      gap: 20px;
      flex-wrap: wrap;
    }
    .ad-container {
      position: relative;
      width: ${result.width}px;
      height: ${result.height}px;
      max-width: 100%;
      overflow: hidden;
      border-radius: 12px;
      box-shadow: 0 10px 40px rgba(0,0,0,0.5);
    }
    .ad-container img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .original-container {
      max-width: 300px;
    }
    .original-container img {
      width: 100%;
      border-radius: 8px;
    }
    .info { margin-top: 20px; font-size: 14px; opacity: 0.7; }
    .info code { background: rgba(255,255,255,0.1); padding: 2px 6px; border-radius: 4px; }
    .label { font-size: 12px; opacity: 0.6; margin-bottom: 8px; }
  </style>
</head>
<body>
  <h1>🎨 Generated Ad Preview</h1>
  <p>Product: <strong>${product.title}</strong> | Price: $${product.price}</p>

  <div class="preview-container">
    <div>
      <div class="label">Generated Ad (Inpainted)</div>
      <div class="ad-container">
        <img src="${result.imageUrl}" alt="Generated ad" />
      </div>
    </div>

    <div class="original-container">
      <div class="label">Original Product Image</div>
      <img src="${productImageUrl}" alt="Original product" />
      ${result.cleanedProductUrl ? `
        <div class="label" style="margin-top: 16px;">Cleaned Product (Claid)</div>
        <img src="${result.cleanedProductUrl}" alt="Cleaned product" style="background: #333;" />
      ` : ''}
    </div>
  </div>

  <div class="info">
    <p>⏱️ Generation time: <code>${result.totalDuration}ms</code></p>
    <p>📐 Dimensions: <code>${result.width}x${result.height}</code></p>
    <p>🔧 Method: <code>${result.stages.compositing.method || 'inpaint'}</code></p>
    <p>✅ Background removal: ${result.stages.backgroundRemoval.success ? 'Success' : 'Failed'} (${result.stages.backgroundRemoval.duration}ms)</p>
    <p>✅ Scene generation: ${result.stages.sceneGeneration.success ? 'Success' : 'Failed'} (${result.stages.sceneGeneration.duration}ms)</p>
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
      product: {
        id: product.id,
        title: product.title,
        price: product.price,
        originalImage: productImageUrl,
      },
      generation: {
        totalDuration: result.totalDuration,
        stages: result.stages,
        stageErrors: Object.keys(stageErrors).length > 0 ? stageErrors : undefined,
        cleanedProductUrl: result.cleanedProductUrl ?
          (result.cleanedProductUrl.startsWith("data:") ? `[base64 ${result.cleanedProductUrl.length} chars]` : result.cleanedProductUrl) : undefined,
      },
      // Include full data for programmatic access
      imageData: result.isBase64 ? result.imageUrl : undefined,
      cleanedProductData: result.cleanedProductUrl,
    });

  } catch (error) {
    console.error("[TestRealProduct] Error:", error);
    return Response.json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      errorStack: error instanceof Error ? error.stack?.substring(0, 500) : undefined,
      product: { id: product.id, title: product.title },
      productImageUrl: productImageUrl,
    }, { status: 500 });
  }
}
