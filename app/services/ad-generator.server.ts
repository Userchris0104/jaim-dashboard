/**
 * Ad Generator Service - Two-Stage Pipeline Orchestrator
 *
 * Orchestrates the complete ad image generation pipeline:
 * 1. Background removal (Claid API) - isolate product with transparent BG
 * 2. Scene generation (GPT Image) - create ad background/environment
 * 3. Compositing - merge product onto scene with pixel-perfect preservation
 *
 * This replaces the single-stage Gemini/NanoBanana approach.
 */

import { removeBackground, isUsingMockClaid, type ClaidResult } from "./claid.server";
import { generateAdScene, isUsingMockGPTImage, AD_FORMATS, type SceneGenerationRequest } from "./gpt-image.server";
import { inpaintSceneAroundProduct, type CompositeResult } from "./compositor.server";
import type { Platform, BrandIdentity, CreativeStrategy } from "~/marketing/generation/prompts.server";

export interface AdGenerationRequest {
  /** Product information */
  product: {
    id: string;
    title: string;
    description?: string;
    price?: number;
    currency?: string;
    imageUrl: string;
  };
  /** Store ID for caching */
  storeId: string;
  /** Target platform */
  platform?: Platform;
  /** Brand identity for styling */
  brandIdentity?: Partial<BrandIdentity>;
  /** Force creative strategy */
  forceCreativeStrategy?: CreativeStrategy;
  /** Force human presence level */
  forceHumanPresence?: "none" | "hands" | "model";
  /** Force color mood */
  forceColorMood?: string;
  /** Output format */
  format?: keyof typeof AD_FORMATS;
  /** Custom headline text for ad overlay */
  headline?: string;
  /** Custom CTA text for ad overlay */
  cta?: string;
  /** Whether to include text overlay on the ad */
  includeText?: boolean;
  /** API keys */
  apiKeys: {
    claid?: string;
    openai?: string;
    gemini?: string; // Fallback to old pipeline
  };
  /** R2 context for caching */
  r2Context?: {
    bucket: R2Bucket;
    publicUrlBase: string;
  };
  /** Cached cleaned image URL (skip Claid if available) */
  cachedCleanedImageUrl?: string;
}

export interface AdGenerationResult {
  /** Final ad image as base64 data URL or public URL */
  imageUrl: string;
  /** Whether the image is a base64 data URL */
  isBase64: boolean;
  /** Cleaned product image URL (transparent background) - PIXEL PERFECT */
  cleanedProductUrl?: string;
  /** Scene/background image URL (for CSS compositing) */
  sceneImageUrl?: string;
  /** The prompt used for scene generation */
  scenePrompt?: string;
  /** CSS compositing layers - product preserved PIXEL PERFECT */
  compositeLayers?: {
    /** Scene/background image (base64 or URL) */
    sceneUrl: string;
    /** Product image with transparent background (base64 or URL) - EXACT pixels */
    productUrl: string;
    /** CSS positioning for product overlay */
    productCss: {
      position: "absolute";
      top: string;
      left: string;
      transform: string;
      maxWidth: string;
      maxHeight: string;
      objectFit: "contain";
    };
  };
  /** Pipeline stages completed */
  stages: {
    backgroundRemoval: { success: boolean; duration?: number; cached?: boolean };
    sceneGeneration: { success: boolean; duration?: number };
    compositing: { success: boolean; duration?: number; method?: string };
  };
  /** Total generation time */
  totalDuration: number;
  /** Output dimensions */
  width: number;
  height: number;
}

/**
 * Check if using mock/placeholder mode
 */
export function isUsingMockAdGenerator(apiKeys: AdGenerationRequest["apiKeys"]): boolean {
  return !apiKeys.claid || !apiKeys.openai;
}

/**
 * Upload base64 image to R2 and return public URL
 */
async function uploadToR2(
  base64Data: string,
  key: string,
  r2Context: NonNullable<AdGenerationRequest["r2Context"]>
): Promise<string> {
  // Extract raw base64 data
  const match = base64Data.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid base64 format");
  }

  const [, mimeType, data] = match;
  const binaryString = atob(data);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  await r2Context.bucket.put(key, bytes, {
    httpMetadata: {
      contentType: mimeType,
    },
  });

  return `${r2Context.publicUrlBase}/${key}`;
}

/**
 * Check if cleaned product image exists in R2 cache
 */
async function getCleanedImageFromCache(
  storeId: string,
  productId: string,
  r2Context: NonNullable<AdGenerationRequest["r2Context"]>
): Promise<string | null> {
  const key = `stores/${storeId}/products/${productId}/cleaned.png`;

  try {
    const object = await r2Context.bucket.head(key);
    if (object) {
      return `${r2Context.publicUrlBase}/${key}`;
    }
  } catch {
    // Object doesn't exist
  }

  return null;
}

/**
 * Main ad generation pipeline
 *
 * Stage 1: Background Removal (Claid)
 * - Check R2 cache for cleaned product image
 * - If not cached, call Claid API to remove background
 * - Cache the cleaned image to R2
 *
 * Stage 2: Scene Generation (GPT Image)
 * - Generate ad background/scene based on product context
 * - Scene includes designated product placement area
 *
 * Stage 3: Compositing
 * - Composite cleaned product onto generated scene
 * - Product pixels preserved exactly
 *
 * @returns Final ad image ready for use
 */
export async function generateAdImage(
  request: AdGenerationRequest
): Promise<AdGenerationResult> {
  const startTime = Date.now();

  const {
    product,
    storeId,
    platform = "meta_feed",
    brandIdentity,
    forceCreativeStrategy,
    forceHumanPresence,
    forceColorMood,
    format = "portrait",
    headline,
    cta,
    includeText = true,
    apiKeys,
    r2Context,
    cachedCleanedImageUrl,
  } = request;

  const dimensions = AD_FORMATS[format] || AD_FORMATS.portrait;
  const { width, height } = dimensions;

  const stages: AdGenerationResult["stages"] = {
    backgroundRemoval: { success: false },
    sceneGeneration: { success: false },
    compositing: { success: false },
  };

  console.log(`[AdGenerator] Starting pipeline for: ${product.title}`);
  console.log(`[AdGenerator] Format: ${format} (${width}x${height})`);

  // Check if we have all required API keys
  if (!apiKeys.claid || !apiKeys.openai) {
    console.warn("[AdGenerator] Missing API keys - returning placeholder");
    return {
      imageUrl: `https://placehold.co/${width}x${height}/1a1a2e/ffffff?text=Configure+API+Keys`,
      isBase64: false,
      stages,
      totalDuration: Date.now() - startTime,
      width,
      height,
    };
  }

  let cleanedProductUrl: string;

  // ==========================================================================
  // STAGE 1: Background Removal
  // ==========================================================================
  const stage1Start = Date.now();

  try {
    // Check cache first
    if (cachedCleanedImageUrl) {
      console.log("[AdGenerator] Using provided cached cleaned image");
      cleanedProductUrl = cachedCleanedImageUrl;
      stages.backgroundRemoval = {
        success: true,
        duration: Date.now() - stage1Start,
        cached: true,
      };
    } else if (r2Context) {
      const cached = await getCleanedImageFromCache(storeId, product.id, r2Context);
      if (cached) {
        console.log("[AdGenerator] Found cleaned image in R2 cache");
        cleanedProductUrl = cached;
        stages.backgroundRemoval = {
          success: true,
          duration: Date.now() - stage1Start,
          cached: true,
        };
      } else {
        // Remove background and cache
        console.log("[AdGenerator] Stage 1: Removing background via Claid");
        const claidResult = await removeBackground(product.imageUrl, {
          apiKey: apiKeys.claid,
          returnBase64: true,
        });

        // Cache to R2
        if (claidResult.cleanedImageBase64) {
          const cacheKey = `stores/${storeId}/products/${product.id}/cleaned.png`;
          cleanedProductUrl = await uploadToR2(
            claidResult.cleanedImageBase64,
            cacheKey,
            r2Context
          );
          console.log("[AdGenerator] Cached cleaned image to R2");
        } else {
          cleanedProductUrl = claidResult.cleanedImageUrl;
        }

        stages.backgroundRemoval = {
          success: true,
          duration: Date.now() - stage1Start,
          cached: false,
        };
      }
    } else {
      // No R2 context - just remove background without caching
      console.log("[AdGenerator] Stage 1: Removing background (no cache)");
      const claidResult = await removeBackground(product.imageUrl, {
        apiKey: apiKeys.claid,
        returnBase64: false,
      });
      cleanedProductUrl = claidResult.cleanedImageUrl;
      stages.backgroundRemoval = {
        success: true,
        duration: Date.now() - stage1Start,
        cached: false,
      };
    }
  } catch (error) {
    console.error("[AdGenerator] Stage 1 failed:", error);
    stages.backgroundRemoval = {
      success: false,
      duration: Date.now() - stage1Start,
    };
    // Use original image as fallback
    cleanedProductUrl = product.imageUrl;
  }

  // ==========================================================================
  // STAGE 2: Inpainting - Generate scene AROUND the product
  // ==========================================================================
  // This is the key innovation: instead of generating a separate scene and
  // then compositing, we use OpenAI's edit API to fill in the transparent
  // background of the cleaned product image with a professional scene.
  // The product pixels are PRESERVED EXACTLY - only transparent areas are filled.
  // ==========================================================================
  const stage2Start = Date.now();

  try {
    console.log("[AdGenerator] Stage 2: Inpainting scene around product");

    const inpaintResult = await inpaintSceneAroundProduct({
      productImage: cleanedProductUrl,
      productTitle: product.title,
      productDescription: product.description,
      price: product.price,
      currency: product.currency || "$",
      headline,
      cta,
      includeText,
      openaiApiKey: apiKeys.openai,
      width,
      height,
    });

    // Mark both stages as successful (we combined them)
    stages.sceneGeneration = {
      success: true,
      duration: Date.now() - stage2Start,
    };
    stages.compositing = {
      success: true,
      duration: 0, // Included in scene generation
      method: inpaintResult.method,
    };

    console.log(`[AdGenerator] Pipeline complete in ${Date.now() - startTime}ms`);
    console.log("[AdGenerator] Product preserved PIXEL-PERFECT via inpainting");

    return {
      imageUrl: inpaintResult.compositeImageBase64,
      isBase64: true,
      cleanedProductUrl: stages.backgroundRemoval.success ? cleanedProductUrl : undefined,
      stages,
      totalDuration: Date.now() - startTime,
      width: inpaintResult.width,
      height: inpaintResult.height,
    };

  } catch (error) {
    console.error("[AdGenerator] Stage 2 (inpainting) failed:", error);
    // Re-throw to allow Gemini fallback in ad.server.ts
    // Do NOT return cleaned product URL as the ad image - that's not a real ad
    throw new Error(`Inpainting failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Generate multiple ad variations for a product
 * Useful for A/B testing different styles
 */
export async function generateAdVariations(
  request: AdGenerationRequest,
  variations: Array<{
    strategy?: CreativeStrategy;
    humanPresence?: "none" | "hands" | "model";
    colorMood?: string;
    format?: keyof typeof AD_FORMATS;
  }>
): Promise<AdGenerationResult[]> {
  const results: AdGenerationResult[] = [];

  // Generate cleaned product image once (shared across variations)
  let cleanedProductUrl = request.cachedCleanedImageUrl;

  if (!cleanedProductUrl && request.apiKeys.claid) {
    try {
      const claidResult = await removeBackground(request.product.imageUrl, {
        apiKey: request.apiKeys.claid,
        returnBase64: false,
      });
      cleanedProductUrl = claidResult.cleanedImageUrl;
    } catch (error) {
      console.error("[AdGenerator] Failed to pre-clean product:", error);
    }
  }

  // Generate each variation
  for (const variation of variations) {
    const result = await generateAdImage({
      ...request,
      forceCreativeStrategy: variation.strategy || request.forceCreativeStrategy,
      forceHumanPresence: variation.humanPresence || request.forceHumanPresence,
      forceColorMood: variation.colorMood || request.forceColorMood,
      format: variation.format || request.format,
      cachedCleanedImageUrl: cleanedProductUrl,
    });

    results.push(result);
  }

  return results;
}

/**
 * Generate ads from ALL product images
 *
 * Creates one ad variation per product image, using the same
 * background removal + inpainting pipeline for each.
 *
 * @param request - Base request with product info
 * @param imageUrls - Array of all product image URLs
 * @returns Array of generation results, one per image
 */
export async function generateAdsFromAllImages(
  request: Omit<AdGenerationRequest, 'product'> & {
    product: Omit<AdGenerationRequest['product'], 'imageUrl'> & {
      imageUrls: string[];
    };
  }
): Promise<AdGenerationResult[]> {
  const { product, ...restRequest } = request;
  const { imageUrls, ...productInfo } = product;

  console.log(`[AdGenerator] Generating ads for ${imageUrls.length} product images`);

  const results: AdGenerationResult[] = [];

  for (let i = 0; i < imageUrls.length; i++) {
    const imageUrl = imageUrls[i];
    console.log(`[AdGenerator] Processing image ${i + 1}/${imageUrls.length}`);

    try {
      const result = await generateAdImage({
        ...restRequest,
        product: {
          ...productInfo,
          imageUrl,
        },
      });

      results.push(result);
    } catch (error) {
      console.error(`[AdGenerator] Failed to generate ad for image ${i + 1}:`, error);
      // Continue with other images even if one fails
      results.push({
        imageUrl: imageUrl,
        isBase64: false,
        stages: {
          backgroundRemoval: { success: false },
          sceneGeneration: { success: false },
          compositing: { success: false },
        },
        totalDuration: 0,
        width: 1024,
        height: 1536,
      });
    }
  }

  console.log(`[AdGenerator] Completed ${results.filter(r => r.stages.compositing.success).length}/${imageUrls.length} ads`);

  return results;
}

// Re-export format constants
export { AD_FORMATS };
