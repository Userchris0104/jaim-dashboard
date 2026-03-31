/**
 * Ad Pipeline V2 - Optimized 2026 Stack
 *
 * PARALLEL EXECUTION:
 * ┌─ Remove.bg (1.5s) ─────────┐
 * │                            ├─→ Cloudinary Composite
 * └─ Flux Pro ×3 (3-4s) ───────┘
 *
 * OUTPUT: 9 assets (3 variations × 3 formats)
 *
 * Stack:
 * - Remove.bg: Product background removal
 * - Flux Pro 1.1: Photorealistic backgrounds (via Replicate)
 * - Cloudinary: Text overlays + compositing
 */

import { removeBackground, isRemoveBgConfigured } from "./removebg.server";
import { generateFluxImage, isFluxConfigured } from "./flux.server";
import {
  buildAdWithTextOverlays,
  generateAllFormats,
  AD_FORMATS,
  type TextOverlayConfig,
  type AdFormat,
  type ProductCategory,
} from "./cloudinary-text.server";
import {
  detectTrends,
  formatTrendsForPipeline,
  type ProductForTrends,
} from "./trend-detection.server";

// Gemini API for fallback background generation (same model as ad-pipeline.server.ts)
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_IMAGE_MODEL = "gemini-3.1-flash-image-preview";

export interface AdPipelineV2Request {
  product: {
    id: string;
    title: string;
    description?: string;
    price?: number;
    compareAtPrice?: number; // For sale detection
    currency?: string;
    imageUrl: string;
    category?: ProductCategory; // fashion, jewelry, skincare, pets, general
    createdAt?: string | Date; // For "new product" detection
  };
  adCopy: {
    headline?: string;
    cta?: string;
  };
  // Trending/promotional context
  trends?: {
    hasActiveSale?: boolean;
    isNewProduct?: boolean;
    seasonalEvent?: string;
  };
  // API Keys
  removeBgApiKey: string;
  replicateApiKey?: string; // Optional - falls back to Gemini
  geminiApiKey?: string; // Fallback for backgrounds
  // Options
  variations?: ("minimal" | "lifestyle" | "bold")[];
  formats?: ("square" | "portrait" | "story")[];
  // R2 for caching
  r2Context?: {
    bucket: R2Bucket;
    publicUrlBase: string;
  };
}

export interface AdVariation {
  style: "minimal" | "lifestyle" | "bold";
  formats: {
    square?: string;
    portrait?: string;
    story?: string;
  };
  backgroundUrl: string;
}

export interface AdPipelineV2Result {
  success: boolean;
  variations: AdVariation[];
  cleanedProductUrl: string;
  totalAssets: number;
  timing: {
    removeBg: number;
    fluxGeneration: number;
    compositing: number;
    total: number;
  };
  detectedTrends: {
    hasActiveSale: boolean;
    salePercentage?: number;
    isNewProduct: boolean;
    seasonalEvent?: string;
    seasonalEventName?: string;
    suggestedBannerText?: string;
  };
}

/**
 * Background prompts for each variation style
 */
const BACKGROUND_PROMPTS: Record<string, (title: string, desc?: string) => string> = {
  minimal: (title) => `Professional product photography background.
Clean minimalist studio setting with soft gradient.
Neutral colors: white to light gray gradient.
Soft diffused lighting from above and sides.
Empty center area for product placement.
Premium e-commerce aesthetic, Apple-style quality.
No text, no product, no people, no logos.
8K resolution, photorealistic, studio lighting.`,

  lifestyle: (title, desc) => `Lifestyle scene background for ${title} advertisement.
${desc ? `Context: ${desc.substring(0, 80)}` : ""}
Natural, warm setting that complements the product.
Soft natural lighting, golden hour feel.
Subtle depth of field with bokeh.
Empty center area for product placement.
Instagram-worthy, aspirational lifestyle aesthetic.
No text, no product, no people, no logos.
8K resolution, photorealistic.`,

  bold: (title) => `Bold, eye-catching advertising background for ${title}.
Vibrant gradient with modern color palette.
Deep purple to coral orange gradient, or teal to pink.
Dynamic lighting with subtle glow effects.
Empty center area for product placement.
Social media ad aesthetic, scroll-stopping.
No text, no product, no people, no logos.
8K resolution, high contrast, vibrant.`,
};

/**
 * Run the optimized V2 pipeline
 */
export async function runAdPipelineV2(
  request: AdPipelineV2Request
): Promise<AdPipelineV2Result> {
  const startTime = Date.now();
  const {
    product,
    adCopy,
    trends,
    removeBgApiKey,
    replicateApiKey,
    geminiApiKey,
    variations = ["minimal", "lifestyle", "bold"],
    formats = ["square", "portrait", "story"],
    r2Context,
  } = request;

  const category = product.category || "general";

  // Auto-detect trends if not explicitly provided
  const autoTrends = detectTrends({
    id: product.id,
    title: product.title,
    price: product.price,
    compareAtPrice: product.compareAtPrice,
    createdAt: product.createdAt,
    category,
  });

  // Merge explicit trends with auto-detected (explicit overrides auto)
  const effectiveTrends = {
    hasActiveSale: trends?.hasActiveSale ?? autoTrends.hasActiveSale,
    isNewProduct: trends?.isNewProduct ?? autoTrends.isNewProduct,
    seasonalEvent: trends?.seasonalEvent ?? autoTrends.seasonalEvent,
  };

  console.log("[PipelineV2] Auto-detected trends:", {
    hasActiveSale: autoTrends.hasActiveSale,
    salePercentage: autoTrends.salePercentage,
    isNewProduct: autoTrends.isNewProduct,
    seasonalEvent: autoTrends.seasonalEvent,
    suggestedBanner: autoTrends.suggestedBannerText,
  });

  // Determine which background generator to use
  const useFlux = isFluxConfigured(replicateApiKey);
  const useGemini = !useFlux && !!geminiApiKey;
  const bgGenerator = useFlux ? "Flux Pro" : useGemini ? "Gemini" : null;

  console.log("[PipelineV2] Starting optimized pipeline");
  console.log("[PipelineV2] Background generator:", bgGenerator || "NONE");
  console.log("[PipelineV2] Generating", variations.length, "variations ×", formats.length, "formats");

  // Validate API keys
  if (!isRemoveBgConfigured(removeBgApiKey)) {
    throw new Error("Remove.bg API key not configured");
  }
  if (!useFlux && !useGemini) {
    throw new Error("Neither REPLICATE_API_KEY nor GEMINI_API_KEY configured for background generation");
  }

  // ============================================================
  // PARALLEL STAGE: Remove.bg + Background Generation (all variations)
  // ============================================================
  const parallelStart = Date.now();

  // Start Remove.bg
  const removeBgPromise = removeProductBackground(
    product.imageUrl,
    product.id,
    removeBgApiKey,
    r2Context
  );

  // Start all background generations in parallel
  const bgPromises = variations.map((style) => {
    if (useFlux && replicateApiKey) {
      return generateFluxBackground(
        style,
        product.title,
        product.description,
        replicateApiKey,
        r2Context
      );
    } else if (geminiApiKey) {
      return generateGeminiBackground(
        style,
        product.title,
        product.description,
        geminiApiKey,
        r2Context
      );
    }
    return Promise.resolve(null);
  });

  // Wait for all parallel operations
  const [cleanedProductUrl, ...backgroundResults] = await Promise.all([
    removeBgPromise,
    ...bgPromises,
  ]);

  const removeBgTime = Date.now() - parallelStart;
  const bgGenTime = Date.now() - parallelStart;

  console.log(`[PipelineV2] Parallel stage complete (${bgGenerator}):`, Date.now() - parallelStart, "ms");
  console.log("[PipelineV2] Cleaned product:", cleanedProductUrl.substring(0, 60));

  // ============================================================
  // COMPOSITING STAGE: Build all variations × formats
  // ============================================================
  const compositingStart = Date.now();

  const price = product.price
    ? `${product.currency || "$"}${product.price}`
    : undefined;

  const textConfig: TextOverlayConfig = {
    headline: adCopy.headline,
    price,
    cta: adCopy.cta,
  };

  const resultVariations: AdVariation[] = [];

  for (let i = 0; i < variations.length; i++) {
    const style = variations[i];
    const bgResult = backgroundResults[i];

    if (!bgResult) {
      console.error(`[PipelineV2] ${style} background generation failed`);
      continue;
    }

    const variation: AdVariation = {
      style,
      formats: {},
      backgroundUrl: bgResult.backgroundUrl,
    };

    // Generate each format
    for (const formatKey of formats) {
      const format = AD_FORMATS[formatKey];
      if (!format) continue;

      const adUrl = buildAdWithTextOverlays(
        bgResult.backgroundUrl,
        cleanedProductUrl,
        textConfig,
        format,
        category,
        effectiveTrends
      );

      variation.formats[formatKey as keyof typeof variation.formats] = adUrl;
    }

    resultVariations.push(variation);
  }

  const compositingTime = Date.now() - compositingStart;
  const totalTime = Date.now() - startTime;

  // Count total assets
  const totalAssets = resultVariations.reduce(
    (sum, v) => sum + Object.keys(v.formats).length,
    0
  );

  console.log("[PipelineV2] ✅ Complete!");
  console.log("[PipelineV2] Generated", totalAssets, "assets in", totalTime, "ms");

  return {
    success: true,
    variations: resultVariations,
    cleanedProductUrl,
    totalAssets,
    timing: {
      removeBg: removeBgTime,
      fluxGeneration: bgGenTime,
      compositing: compositingTime,
      total: totalTime,
    },
    detectedTrends: {
      hasActiveSale: autoTrends.hasActiveSale,
      salePercentage: autoTrends.salePercentage,
      isNewProduct: autoTrends.isNewProduct,
      seasonalEvent: autoTrends.seasonalEvent,
      seasonalEventName: autoTrends.seasonalEventName,
      suggestedBannerText: autoTrends.suggestedBannerText,
    },
  };
}

/**
 * Remove product background with caching
 */
async function removeProductBackground(
  imageUrl: string,
  productId: string,
  apiKey: string,
  r2Context?: AdPipelineV2Request["r2Context"]
): Promise<string> {
  // Check cache first
  if (r2Context) {
    const cacheKey = `products/${productId}/cleaned.png`;
    try {
      const cached = await r2Context.bucket.head(cacheKey);
      if (cached) {
        console.log("[PipelineV2] Using cached cleaned product");
        return `${r2Context.publicUrlBase}/${cacheKey}`;
      }
    } catch {
      // Not cached
    }
  }

  console.log("[PipelineV2] Removing background with Remove.bg...");
  const result = await removeBackground(imageUrl, apiKey);

  // Cache to R2
  if (r2Context) {
    const cacheKey = `products/${productId}/cleaned.png`;
    const match = result.imageBase64.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      const [, mimeType, data] = match;
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      await r2Context.bucket.put(cacheKey, bytes, {
        httpMetadata: { contentType: mimeType },
      });
      console.log("[PipelineV2] Cached cleaned product to R2");
      return `${r2Context.publicUrlBase}/${cacheKey}`;
    }
  }

  // Return base64 if no R2
  return result.imageBase64;
}

/**
 * Generate a background using Flux Pro
 */
async function generateFluxBackground(
  style: "minimal" | "lifestyle" | "bold",
  productTitle: string,
  productDescription: string | undefined,
  apiKey: string,
  r2Context?: AdPipelineV2Request["r2Context"]
): Promise<{ backgroundUrl: string; duration: number } | null> {
  try {
    console.log(`[PipelineV2] Generating ${style} background with Flux Pro...`);

    const prompt = BACKGROUND_PROMPTS[style](productTitle, productDescription);

    const result = await generateFluxImage(
      {
        prompt,
        aspectRatio: "4:5",
        outputFormat: "webp",
        outputQuality: 90,
      },
      apiKey
    );

    // Upload to R2 for Cloudinary access
    if (r2Context && result.imageUrl) {
      // Flux returns a URL, download and upload to R2
      const response = await fetch(result.imageUrl);
      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      const bgKey = `temp/backgrounds/flux_${style}_${Date.now()}.webp`;
      await r2Context.bucket.put(bgKey, bytes, {
        httpMetadata: { contentType: "image/webp" },
      });

      const r2Url = `${r2Context.publicUrlBase}/${bgKey}`;
      console.log(`[PipelineV2] ${style} background uploaded to R2`);

      return {
        backgroundUrl: r2Url,
        duration: result.duration,
      };
    }

    return {
      backgroundUrl: result.imageUrl,
      duration: result.duration,
    };
  } catch (error) {
    console.error(`[PipelineV2] ${style} background failed:`, error);
    return null;
  }
}

/**
 * Generate a background using Gemini (fallback when Replicate not available)
 */
async function generateGeminiBackground(
  style: "minimal" | "lifestyle" | "bold",
  productTitle: string,
  productDescription: string | undefined,
  apiKey: string,
  r2Context?: AdPipelineV2Request["r2Context"]
): Promise<{ backgroundUrl: string; duration: number } | null> {
  const startTime = Date.now();

  try {
    console.log(`[PipelineV2] Generating ${style} background with Gemini...`);

    const prompt = BACKGROUND_PROMPTS[style](productTitle, productDescription);

    const response = await fetch(
      `${GEMINI_API_BASE}/${GEMINI_IMAGE_MODEL}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            responseModalities: ["IMAGE"],
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error(`[PipelineV2] Gemini error:`, error);
      throw new Error(`Gemini API error: ${response.status}`);
    }

    const result = await response.json() as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            inlineData?: { mimeType: string; data: string };
          }>;
        };
      }>;
    };

    // Extract image from response
    const candidate = result.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const imagePart = parts.find(p => p.inlineData);

    if (!imagePart?.inlineData) {
      console.error(`[PipelineV2] No image in Gemini response`);
      return null;
    }

    const { mimeType, data } = imagePart.inlineData;
    const duration = Date.now() - startTime;

    // Upload to R2 for Cloudinary access
    if (r2Context) {
      const ext = mimeType.includes("png") ? "png" : "jpg";
      const bgKey = `temp/backgrounds/gemini_${style}_${Date.now()}.${ext}`;
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

      await r2Context.bucket.put(bgKey, bytes, {
        httpMetadata: { contentType: mimeType },
      });

      const r2Url = `${r2Context.publicUrlBase}/${bgKey}`;
      console.log(`[PipelineV2] ${style} background uploaded to R2 (Gemini) in ${duration}ms`);

      return { backgroundUrl: r2Url, duration };
    }

    // Return base64 data URL if no R2
    return {
      backgroundUrl: `data:${mimeType};base64,${data}`,
      duration,
    };
  } catch (error) {
    console.error(`[PipelineV2] ${style} Gemini background failed:`, error);
    return null;
  }
}
