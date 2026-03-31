/**
 * Ad Model (D1 Version)
 *
 * Handles ad generation orchestration and CRUD operations.
 * Focused on STATIC IMAGE ads using Nano Banana Pro for AI-generated creatives.
 * Simplified for Cloudflare Workers + D1.
 */

import { Database, type Product, type GeneratedAd, type AdStatus, type AdSource } from "~/lib/db.server";
import {
  generateAdScript,
  generateThreeVariants,
  type ProductInput,
  type TrendContextInput,
  type AdFocusType,
  type ThreeVariantResult,
} from "~/services/openai.server";
import { generateProductImage, AD_FORMATS, isUsingMockNanoBanana } from "~/services/nanobanana.server";
import { runAdPipeline } from "~/services/ad-pipeline.server";
import { uploadBase64Image, isUsingMockR2 } from "~/services/r2.server";
import { getTrendsForNiche, type TrendAnalysis } from "~/services/adlibrary.server";
import { getSeasonalContext, getUpcomingEvent, buildSeasonalEventPrompt } from "~/services/seasonal.server";
import { detectNiche } from "~/services/trends.server";
import {
  isGenerationAllowed,
  logGeneration,
  findBestAvailableCombination,
  suggestAlternativeStrategies,
  type GenerationCheckResult,
} from "~/marketing/generation/generation-log.server";
import {
  calculateCreativeIntelligence,
  selectCreativeStrategy,
  detectBrandTone,
  detectCategory,
  getColorPsychologyTier,
  type CreativeStrategy as PromptCreativeStrategy,
  type PlatformFormat,
  type BrandIdentity,
} from "~/marketing/generation/prompts.server";
import {
  getBrandProfile,
  brandProfileToBrandIdentity,
  type BrandProfile,
} from "~/marketing/shopify/brand-profile.server";
import type { CatalogueProduct } from "~/marketing/generation/creative-director.server";

// Feature flag for three-stage pixel-perfect pipeline
// Claid (background removal) → Gemini (background + text) → Cloudinary (composite)
// This keeps the product PIXEL PERFECT - AI never touches the product image
const USE_PIXEL_PERFECT_PIPELINE = true;

// Enable cross-product catalogue styling for all model ads
// When generating model-focused ads, fetch other products from the store
// and style the model with complementary items (e.g., jacket → jeans + t-shirt)
const USE_CATALOGUE_STYLING = true;

/**
 * Build a catalogue of products for cross-product styling
 * Excludes the hero product and returns up to 10 other products
 */
async function buildStoreCatalogue(
  db: Database,
  storeId: string,
  excludeProductId: string
): Promise<CatalogueProduct[]> {
  try {
    const result = await db.db
      .prepare(
        `SELECT id, title, product_type, price, currency, image_urls, tags
         FROM products
         WHERE store_id = ? AND id != ? AND is_active = 1
         ORDER BY performance_score DESC NULLS LAST
         LIMIT 10`
      )
      .bind(storeId, excludeProductId)
      .all();

    if (!result.results || result.results.length === 0) {
      return [];
    }

    return result.results.map((row: Record<string, unknown>) => {
      // Parse image URLs
      let imageUrl: string | undefined;
      if (row.image_urls) {
        try {
          const urls = JSON.parse(row.image_urls as string);
          imageUrl = Array.isArray(urls) && urls.length > 0 ? urls[0] : undefined;
        } catch {
          imageUrl = undefined;
        }
      }

      // Parse tags
      let tags: string[] = [];
      if (row.tags) {
        try {
          tags = JSON.parse(row.tags as string);
        } catch {
          tags = [];
        }
      }

      // Detect subcategory from title
      const title = (row.title as string) || "";
      const titleLower = title.toLowerCase();
      let subcategory: string | undefined;

      if (titleLower.includes("jean") || titleLower.includes("denim pant")) subcategory = "jeans";
      else if (titleLower.includes("t-shirt") || titleLower.includes("tee")) subcategory = "t-shirt";
      else if (titleLower.includes("shirt") || titleLower.includes("blouse")) subcategory = "shirt";
      else if (titleLower.includes("sweater") || titleLower.includes("knit")) subcategory = "sweater";
      else if (titleLower.includes("hoodie")) subcategory = "hoodie";
      else if (titleLower.includes("jacket") || titleLower.includes("coat")) subcategory = "jacket";
      else if (titleLower.includes("sneaker") || titleLower.includes("trainer")) subcategory = "sneakers";
      else if (titleLower.includes("boot")) subcategory = "boots";
      else if (titleLower.includes("heel") || titleLower.includes("pump")) subcategory = "heels";
      else if (titleLower.includes("watch")) subcategory = "watch";
      else if (titleLower.includes("bag") || titleLower.includes("purse")) subcategory = "bag";
      else if (titleLower.includes("shorts")) subcategory = "shorts";
      else if (titleLower.includes("pants") || titleLower.includes("pant") || titleLower.includes("trouser") || titleLower.includes("chino")) subcategory = "pants";
      else if (titleLower.includes("skirt")) subcategory = "skirt";
      else if (titleLower.includes("dress")) subcategory = "dress";

      console.log(`[BuildCatalogue] Product "${title}" → subcategory: ${subcategory || "unknown"}`);

      return {
        id: row.id as string,
        title,
        category: "fashion" as const, // Most catalogue styling is for fashion
        subcategory,
        price: row.price as number | undefined,
        imageUrl,
        tags,
      };
    });
  } catch (error) {
    console.error("[AdModel] Failed to build catalogue:", error);
    return [];
  }
}

// Re-export AdStatus from db.server for consistency
export type { AdStatus, AdSource } from "~/lib/db.server";

export interface AdGenerationResult {
  adId: string;
  status: AdStatus;
  error?: string;
  blocked?: boolean;
  blockReason?: string;
  suggestedAlternatives?: PromptCreativeStrategy[];
  usedStrategy?: PromptCreativeStrategy;
  usedFormat?: PlatformFormat;
}

/**
 * Create a new ad from a product
 */
// Type for Cloudflare Workers context with waitUntil
interface CloudflareContext {
  cloudflare: {
    env: Record<string, unknown>;
    ctx?: {
      waitUntil: (promise: Promise<unknown>) => void;
    };
  };
}

export async function createAdFromProduct(
  db: Database,
  productId: string,
  storeId: string,
  options: {
    runAsync?: boolean;
    openaiApiKey?: string;
    geminiApiKey?: string; // For image generation (legacy Gemini pipeline)
    claidApiKey?: string;  // For background removal (new two-stage pipeline)
    falApiKey?: string;       // FAL.AI (for FLUX + Bria multi-provider)
    fashnApiKey?: string;     // FASHN.AI (for fashion models multi-provider)
    ideogramApiKey?: string;  // Ideogram (for text overlays multi-provider)
    context?: unknown; // Cloudflare Workers context for R2 access
    // Generation log options
    enforceDeduplication?: boolean; // Default: true - check generation log
    preferredStrategy?: PromptCreativeStrategy; // Force a specific strategy
    preferredFormat?: PlatformFormat; // Default: portrait
    allowAlternatives?: boolean; // Default: true - use alternative if preferred blocked
  } = {}
): Promise<AdGenerationResult> {
  const {
    runAsync = true,
    openaiApiKey,
    geminiApiKey,
    claidApiKey,
    falApiKey,
    fashnApiKey,
    ideogramApiKey,
    context,
    enforceDeduplication = true,
    preferredStrategy,
    preferredFormat = "portrait",
    allowAlternatives = true,
  } = options;

  // Get the product
  const product = await db.getProductById(productId);

  if (!product) {
    throw new Error("Product not found");
  }

  if (product.store_id !== storeId) {
    throw new Error("Product does not belong to this store");
  }

  // ==========================================================================
  // GENERATION LOG CHECK - Prevent duplicate combinations within 14 days
  // ==========================================================================
  let selectedStrategy: PromptCreativeStrategy | undefined = preferredStrategy;
  let selectedFormat: PlatformFormat = preferredFormat;

  if (enforceDeduplication) {
    // Calculate CI scores for strategy selection and alternatives
    const ciScores = calculateCreativeIntelligence(
      product.title,
      product.description || "",
      product.price || undefined
    );

    // If no preferred strategy, auto-select based on CI scores
    if (!selectedStrategy) {
      const brandTone = detectBrandTone(product.title, product.description || "");
      selectedStrategy = selectCreativeStrategy(
        ciScores,
        product.price || undefined,
        brandTone,
        "meta_feed", // Default platform
        product.title,
        product.description || ""
      );
    }

    // Check if this combination is allowed
    const check = await isGenerationAllowed(
      db.db,
      productId,
      selectedStrategy,
      selectedFormat
    );

    if (!check.allowed) {
      console.log(`[Ad] Generation blocked: ${check.reason}`);

      if (allowAlternatives) {
        // Try to find an alternative
        const alternative = await findBestAvailableCombination(
          db.db,
          productId,
          selectedFormat,
          ciScores,
          preferredStrategy ? [preferredStrategy] : undefined
        );

        if (alternative) {
          console.log(`[Ad] Using alternative: ${alternative.strategy} (${alternative.format})`);
          selectedStrategy = alternative.strategy;
          selectedFormat = alternative.format;
        } else {
          // All combinations blocked
          return {
            adId: "",
            status: "FAILED",
            blocked: true,
            blockReason: "All creative combinations for this product have been used in the last 14 days. Try again later or choose a different product.",
            suggestedAlternatives: check.suggested_alternatives,
          };
        }
      } else {
        // No alternatives allowed, return blocked
        return {
          adId: "",
          status: "FAILED",
          blocked: true,
          blockReason: check.reason,
          suggestedAlternatives: check.suggested_alternatives,
        };
      }
    }

    console.log(`[Ad] Generation allowed: ${selectedStrategy} × ${selectedFormat}`);
  }

  // Create initial ad record (static image ad)
  const ad = await db.createAd({
    store_id: storeId,
    product_id: productId,
    script: "",
    video_style: "STATIC_IMAGE",
    title: `Ad for ${product.title}`,
  });

  if (runAsync) {
    // Create the pipeline promise with error handling for async mode
    const pipelinePromise = runAdGenerationPipeline(
      db, ad.id, product, storeId, openaiApiKey, geminiApiKey, claidApiKey, context,
      { forceStrategy: selectedStrategy, platformFormat: selectedFormat },
      falApiKey, fashnApiKey, ideogramApiKey  // Pass multi-provider keys
    ).then(async () => {
      // Log successful generation to prevent duplicates
      if (enforceDeduplication && selectedStrategy) {
        const ciScores = calculateCreativeIntelligence(
          product.title,
          product.description || "",
          product.price || undefined
        );
        const brandTone = detectBrandTone(product.title, product.description || "");
        const category = detectCategory(product.title, product.description || "");
        const colorTier = getColorPsychologyTier(product.price || undefined, category);

        await logGeneration(db.db, {
          store_id: storeId,
          product_id: productId,
          creative_strategy: selectedStrategy,
          platform_format: selectedFormat,
          ad_id: ad.id,
          brand_tone: brandTone,
          color_tier: colorTier,
          ci_scores: ciScores,
        });
      }
    }).catch((error) => {
      console.error(`Ad generation failed for ${ad.id}:`, error);
    });

    // Use waitUntil if available (Cloudflare Workers) to keep worker alive
    const cfContext = context as CloudflareContext | undefined;
    if (cfContext?.cloudflare?.ctx?.waitUntil) {
      console.log(`[Ad] Using waitUntil for background generation of ${ad.id}`);
      cfContext.cloudflare.ctx.waitUntil(pipelinePromise);
    } else {
      // Fallback: just fire and forget (may not complete in serverless)
      console.log(`[Ad] No waitUntil available, running in background for ${ad.id}`);
    }

    return {
      adId: ad.id,
      status: "DRAFT",
      usedStrategy: selectedStrategy,
      usedFormat: selectedFormat,
    };
  } else {
    // Run synchronously - let errors propagate
    try {
      await runAdGenerationPipeline(
        db, ad.id, product, storeId, openaiApiKey, geminiApiKey, claidApiKey, context,
        { forceStrategy: selectedStrategy, platformFormat: selectedFormat },
        falApiKey, fashnApiKey, ideogramApiKey  // Pass multi-provider keys
      );

      // Log successful generation to prevent duplicates
      if (enforceDeduplication && selectedStrategy) {
        const ciScores = calculateCreativeIntelligence(
          product.title,
          product.description || "",
          product.price || undefined
        );
        const brandTone = detectBrandTone(product.title, product.description || "");
        const category = detectCategory(product.title, product.description || "");
        const colorTier = getColorPsychologyTier(product.price || undefined, category);

        await logGeneration(db.db, {
          store_id: storeId,
          product_id: productId,
          creative_strategy: selectedStrategy,
          platform_format: selectedFormat,
          ad_id: ad.id,
          brand_tone: brandTone,
          color_tier: colorTier,
          ci_scores: ciScores,
        });
      }

      const updatedAd = await db.getAdById(ad.id);
      return {
        adId: ad.id,
        status: (updatedAd?.status as AdStatus) || "FAILED",
        usedStrategy: selectedStrategy,
        usedFormat: selectedFormat,
      };
    } catch (error) {
      console.error(`[Ad] Sync generation failed for ${ad.id}:`, error);
      return {
        adId: ad.id,
        status: "FAILED",
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  }
}

// ============================================================================
// 3-VARIANT AD STRATEGY: Benefit / Feature / Emotion
// ============================================================================

export interface ThreeVariantAdsResult {
  adIds: string[];
  variants: Array<{
    adId: string;
    focusType: AdFocusType;
    status: AdStatus;
  }>;
  suggestedOrder: AdFocusType[];
}

/**
 * Create 3 ad variants for a product with different copy angles:
 * - Benefit-Focused: Emphasizes transformation and outcomes
 * - Feature-Focused: Highlights specs, ingredients, materials
 * - Emotion-Focused: Triggers feelings and desires
 *
 * All 3 ads use the same image but different copy, perfect for A/B testing.
 */
export async function createThreeVariantAds(
  db: Database,
  productId: string,
  storeId: string,
  options: {
    runAsync?: boolean;
    openaiApiKey?: string;
    geminiApiKey?: string;
    claidApiKey?: string;
    falApiKey?: string;       // FAL.AI (for FLUX + Bria multi-provider)
    fashnApiKey?: string;     // FASHN.AI (for fashion models multi-provider)
    ideogramApiKey?: string;  // Ideogram (for text overlays multi-provider)
    context?: unknown;
  } = {}
): Promise<ThreeVariantAdsResult> {
  const { runAsync = true, openaiApiKey, geminiApiKey, claidApiKey, falApiKey, fashnApiKey, ideogramApiKey, context } = options;

  // Get the product
  const product = await db.getProductById(productId);
  if (!product) {
    throw new Error("Product not found");
  }

  if (product.store_id !== storeId) {
    throw new Error("Product does not belong to this store");
  }

  // Generate all 3 copy variants first
  console.log(`[3-Variant] Generating 3 copy variants for: ${product.title}`);

  const cleanDescription = product.description
    ? product.description.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
    : undefined;

  const productInput: ProductInput = {
    title: product.title,
    description: cleanDescription,
    price: product.price || undefined,
    currency: product.currency,
  };

  const variantResult = await generateThreeVariants(productInput, openaiApiKey, "meta");

  console.log(`[3-Variant] Suggested test order: ${variantResult.suggestedOrder.join(" → ")}`);
  console.log(`[3-Variant] Key benefits: ${variantResult.productAnalysis.keyBenefits.join(", ")}`);

  // Create 3 ad records
  const adIds: string[] = [];
  const variants: ThreeVariantAdsResult["variants"] = [];

  for (const variant of variantResult.variants) {
    const ad = await db.createAd({
      store_id: storeId,
      product_id: productId,
      script: "",
      video_style: "STATIC_IMAGE",
      title: `${product.title} - ${variant.focusType.toUpperCase()} Focus`,
    });

    // Update with the variant copy immediately
    await db.updateAdScript(ad.id, {
      script: variant.primaryText,
      concept: `${variant.focusType}-focused ad`,
      tone: variant.focusType === "emotion" ? "emotional" : variant.focusType === "benefit" ? "aspirational" : "informative",
      hookLine: variant.hookLine,
      callToAction: variant.ctaButton,
      adCopy: {
        primaryText: variant.primaryText,
        headline: variant.headline,
        description: variant.description,
        ctaButton: variant.ctaButton,
      },
    });

    // Store focus type in a custom field (using concept for now)
    await db.db
      .prepare("UPDATE generated_ads SET concept = ? WHERE id = ?")
      .bind(`${variant.focusType}_focused`, ad.id)
      .run();

    adIds.push(ad.id);
    variants.push({
      adId: ad.id,
      focusType: variant.focusType,
      status: "DRAFT",
    });
  }

  // Generate image (same for all 3 variants)
  const generateImagePromise = runThreeVariantImagePipeline(
    db,
    adIds,
    product,
    storeId,
    geminiApiKey,
    claidApiKey,
    context,
    falApiKey,       // Multi-provider keys
    fashnApiKey,
    ideogramApiKey
  );

  if (runAsync) {
    const cfContext = context as CloudflareContext | undefined;
    if (cfContext?.cloudflare?.ctx?.waitUntil) {
      cfContext.cloudflare.ctx.waitUntil(generateImagePromise);
    }
  } else {
    await generateImagePromise;
  }

  return {
    adIds,
    variants,
    suggestedOrder: variantResult.suggestedOrder,
  };
}

/**
 * Generate a single image and apply it to all 3 variant ads
 */
async function runThreeVariantImagePipeline(
  db: Database,
  adIds: string[],
  product: Product,
  storeId: string,
  geminiApiKey?: string,
  claidApiKey?: string,
  context?: unknown,
  falApiKey?: string,       // Multi-provider: FLUX + Bria
  fashnApiKey?: string,     // Multi-provider: FASHN.ai
  ideogramApiKey?: string   // Multi-provider: Ideogram
): Promise<void> {
  console.log(`[3-Variant] Generating shared image for ${adIds.length} variants`);

  // Fetch brand profile for consistent visuals
  let brandIdentity: Partial<BrandIdentity> | undefined;
  try {
    const brandProfile = await getBrandProfile(db.db, storeId);
    if (brandProfile) {
      brandIdentity = brandProfileToBrandIdentity(brandProfile);
      console.log(`[3-Variant] Using brand profile: ${brandProfile.brand_tone} tone`);
    }
  } catch {
    console.log(`[3-Variant] No brand profile available`);
  }

  // Build catalogue for cross-product styling (for model ads)
  let catalogue: CatalogueProduct[] = [];
  if (USE_CATALOGUE_STYLING) {
    catalogue = await buildStoreCatalogue(db, storeId, product.id);
    if (catalogue.length > 0) {
      console.log(`[3-Variant] Cross-product catalogue: ${catalogue.length} items`);
    }
  }

  // Get ad count for model rotation (each store uses same 3 models per gender)
  const adCountForRotation = await db.getAdCountForProduct(product.id);

  // Get winning models for this store (for brand consistency)
  const winningModels = await db.getWinningModels(storeId);
  if (winningModels.female || winningModels.male) {
    console.log(`[3-Variant] Winning models: female=${winningModels.female || 'none'}, male=${winningModels.male || 'none'}`);
  }

  const imageUrls = product.image_urls ? JSON.parse(product.image_urls) : [];
  const selectedImageUrl = imageUrls[0];

  let adImageUrl: string | null = null;

  // Detect product type
  const productText = `${product.title} ${product.description || ''} ${product.product_type || ''}`.toLowerCase();
  const isFashionProduct = /\b(jacket|coat|shirt|blouse|dress|skirt|pants|jeans|shorts|sweater|hoodie|cardigan|blazer|vest|top|leggings|jumpsuit|romper|bikini|swimwear|underwear|lingerie|pajamas|robe|scarf|hat|cap|beanie|gloves|belt|tie|bow tie|suspenders|socks|tights|stockings)\b/.test(productText);
  const isJewelry = /\b(necklace|bracelet|ring|earring|watch|anklet|brooch|pendant|chain|bangle|cuff)\b/.test(productText);
  const isShoes = /\b(shoe|boot|sneaker|heel|sandal|slipper|loafer|oxford|flat|pump|wedge|mule|clog|espadrille)\b/.test(productText);
  const shouldUseModel = isFashionProduct || isJewelry || isShoes;

  // Use pixel-perfect pipeline for non-fashion
  const usePixelPerfect = USE_PIXEL_PERFECT_PIPELINE && !shouldUseModel && geminiApiKey;

  if (usePixelPerfect) {
    try {
      const cfContext = context as CloudflareContext | undefined;
      const r2Bucket = cfContext?.cloudflare?.env?.R2 as R2Bucket | undefined;

      // Get first ad's copy for the image text overlay
      const firstAd = await db.getAdById(adIds[0]);

      const pipelineResult = await runAdPipeline({
        product: {
          id: product.id,
          title: product.title,
          description: product.description || undefined,
          price: product.price || undefined,
          currency: product.currency,
          imageUrl: selectedImageUrl,
        },
        adCopy: {
          headline: firstAd?.hook || product.title,
          cta: firstAd?.cta || "Shop Now",
        },
        width: AD_FORMATS.portrait.width,
        height: AD_FORMATS.portrait.height,
        geminiApiKey: geminiApiKey!,
        r2Context: r2Bucket ? {
          bucket: r2Bucket,
          publicUrlBase: `https://pub-a93b9ae117f6445399fab680378ee0b8.r2.dev`,
        } : undefined,
      });

      adImageUrl = pipelineResult.imageUrl;

      // Upload to R2 if base64
      if (adImageUrl && adImageUrl.startsWith("data:") && context && !isUsingMockR2(context)) {
        try {
          const uploadResult = await uploadBase64Image(context, storeId, adIds[0], adImageUrl);
          adImageUrl = uploadResult.url;
        } catch (uploadError) {
          console.error(`[3-Variant] R2 upload failed:`, uploadError);
        }
      }
    } catch (pipelineError) {
      console.error(`[3-Variant] Pixel-perfect pipeline failed:`, pipelineError);
    }
  }

  // Fallback to Gemini
  if (!adImageUrl && !isUsingMockNanoBanana(geminiApiKey)) {
    try {
      const imageResult = await generateProductImage({
        prompt: `${product.title} - premium product advertisement`,
        useJaimPrompt: true,
        productId: product.id,
        productTitle: product.title,
        productDescription: product.description || undefined,
        price: product.price || undefined,
        currency: product.currency,
        productImageUrl: selectedImageUrl,
        platform: "meta_feed",
        brandIdentity, // Brand profile guidance
        forceHumanPresence: shouldUseModel ? "model" : undefined,
        catalogue: shouldUseModel ? catalogue : undefined, // Cross-product styling for model ads
        storeId, // For consistent model selection (same 3 models per gender)
        adIndex: adCountForRotation, // Rotate through the 3 models
        winningModels, // Prioritize winning models for brand recognition (70/30 A/B)
        width: AD_FORMATS.portrait.width,
        height: AD_FORMATS.portrait.height,
        geminiApiKey,
        falApiKey,       // Multi-provider: FLUX + Bria
        fashnApiKey,     // Multi-provider: Fashion models
        ideogramApiKey,  // Multi-provider: Text overlays
      });

      adImageUrl = imageResult.imageUrl;
      const imageProvider = imageResult.provider || "gemini";
      const imageDuration = imageResult.durationMs;
      console.log(`[3-Variant] Image generated by ${imageProvider} in ${imageDuration || '?'}ms`);

      // Upload to R2 if base64
      if (adImageUrl && adImageUrl.startsWith("data:") && context && !isUsingMockR2(context)) {
        try {
          const uploadResult = await uploadBase64Image(context, storeId, adIds[0], adImageUrl);
          adImageUrl = uploadResult.url;
        } catch (uploadError) {
          console.error(`[3-Variant] R2 upload failed:`, uploadError);
        }
      }

      // Update all 3 ads with the same image and provider info
      const now = new Date().toISOString();
      for (const adId of adIds) {
        await db.db
          .prepare(
            "UPDATE generated_ads SET thumbnail_url = ?, provider = ?, generation_duration_ms = ?, status = 'inbox', updated_at = ? WHERE id = ?"
          )
          .bind(adImageUrl, imageProvider, imageDuration, now, adId)
          .run();
      }
    } catch (imgError) {
      console.error(`[3-Variant] Image generation failed:`, imgError);
      adImageUrl = selectedImageUrl || null;

      // Update all 3 ads with fallback image (no provider)
      const now = new Date().toISOString();
      for (const adId of adIds) {
        await db.db
          .prepare(
            "UPDATE generated_ads SET thumbnail_url = ?, status = 'inbox', updated_at = ? WHERE id = ?"
          )
          .bind(adImageUrl, now, adId)
          .run();
      }
    }
  } else if (!adImageUrl) {
    adImageUrl = selectedImageUrl || null;

    // Update all 3 ads with fallback image (no provider)
    const now = new Date().toISOString();
    for (const adId of adIds) {
      await db.db
        .prepare(
          "UPDATE generated_ads SET thumbnail_url = ?, status = 'inbox', updated_at = ? WHERE id = ?"
        )
        .bind(adImageUrl, now, adId)
        .run();
    }
  }

  console.log(`[3-Variant] All ${adIds.length} variants moved to inbox with shared image`);
}

/**
 * Run the ad generation pipeline (static image ads with Nano Banana Pro)
 *
 * Pipeline:
 * 1. Generate ad copy (headline, primary text, CTA) using AI
 * 2. Generate styled ad image using Gemini/Nano Banana Pro
 * 3. Upload to R2 if base64 data URL
 * 4. Mark as ready for inbox review
 */
async function runAdGenerationPipeline(
  db: Database,
  adId: string,
  product: Product,
  storeId: string,
  openaiApiKey?: string,
  geminiApiKey?: string,
  claidApiKey?: string,
  context?: unknown,
  generationOptions?: {
    forceStrategy?: PromptCreativeStrategy;
    platformFormat?: PlatformFormat;
  },
  falApiKey?: string,       // Multi-provider: FLUX + Bria via fal.ai
  fashnApiKey?: string,     // Multi-provider: FASHN.ai for fashion models
  ideogramApiKey?: string   // Multi-provider: Ideogram for text overlays
): Promise<void> {
  const { forceStrategy, platformFormat = "portrait" } = generationOptions || {};

  // DEBUG: Log multi-provider keys immediately
  console.log(`[AdModel] ===== PIPELINE MULTI-PROVIDER KEYS CHECK =====`);
  console.log(`[AdModel] falApiKey: ${falApiKey ? `present (${falApiKey.length} chars)` : 'MISSING'}`);
  console.log(`[AdModel] fashnApiKey: ${fashnApiKey ? `present (${fashnApiKey.length} chars)` : 'MISSING'}`);
  console.log(`[AdModel] ideogramApiKey: ${ideogramApiKey ? `present (${ideogramApiKey.length} chars)` : 'MISSING'}`);
  console.log(`[AdModel] geminiApiKey: ${geminiApiKey ? `present (${geminiApiKey.length} chars)` : 'MISSING'}`);
  console.log(`[AdModel] ================================================`);

  try {
    // Step 0: Fetch brand profile for store (cached in D1)
    let brandIdentity: Partial<BrandIdentity> | undefined;
    try {
      const brandProfile = await getBrandProfile(db.db, storeId);
      if (brandProfile) {
        brandIdentity = brandProfileToBrandIdentity(brandProfile);
        console.log(`[AdModel] Loaded brand profile: ${brandProfile.brand_tone} tone, ${brandProfile.color_mood} mood`);
      } else {
        console.log(`[AdModel] No brand profile found for store ${storeId}, using auto-detection`);
      }
    } catch (brandError) {
      console.error(`[AdModel] Failed to load brand profile:`, brandError);
      // Continue without brand profile - system will auto-detect
    }

    // Build catalogue for cross-product styling (for model ads)
    let catalogue: CatalogueProduct[] = [];
    if (USE_CATALOGUE_STYLING) {
      catalogue = await buildStoreCatalogue(db, storeId, product.id);
      if (catalogue.length > 0) {
        console.log(`[AdModel] Cross-product catalogue: ${catalogue.length} items for styling`);
      }
    }

    // Get winning models for this store (for brand consistency)
    const winningModels = await db.getWinningModels(storeId);
    if (winningModels.female || winningModels.male) {
      console.log(`[AdModel] Winning models: female=${winningModels.female || 'none'}, male=${winningModels.male || 'none'}`);
    }

    // Step 1: Generate ad copy with trend integration
    await db.updateAdStatus(adId, "GENERATING_SCRIPT");
    console.log(`[AdModel] Generating ad copy for: ${product.title}`);

    const imageUrls = product.image_urls ? JSON.parse(product.image_urls) : [];

    // Get existing ad count for this product to use different images for A/B testing
    const existingAdCount = await db.getAdCountForProduct(product.id);
    // Rotate through available images (excluding the current ad being generated)
    const imageIndex = imageUrls.length > 1 ? (existingAdCount - 1) % imageUrls.length : 0;
    const selectedImageUrl = imageUrls[imageIndex] || imageUrls[0];

    console.log(`[AdModel] Product has ${imageUrls.length} images, using image index ${imageIndex} for A/B variation`);

    // Detect product niche for trend analysis
    const productNiche = detectNiche([{
      title: product.title,
      description: product.description,
    }]);
    console.log(`[AdModel] Detected niche: ${productNiche}`);

    // Fetch trend data from Ad Library analysis
    const trends: TrendAnalysis = getTrendsForNiche(productNiche);
    console.log(`[AdModel] Loaded trend data for ${productNiche}: ${trends.topHooks.length} hooks, ${trends.topCTAs.length} CTAs`);

    // Get seasonal context
    const seasonalContext = getSeasonalContext();
    console.log(`[AdModel] Seasonal context: ${seasonalContext.quarter} - ${seasonalContext.season}`);

    // Check for Seasonal Days feature - inject event-specific prompts
    let seasonalEventPrompt: string | undefined;
    const store = await db.getStoreById(storeId);
    if (store?.seasonal_days === 1) {
      const upcomingEvent = getUpcomingEvent();
      if (upcomingEvent) {
        seasonalEventPrompt = buildSeasonalEventPrompt(upcomingEvent);
        console.log(`[AdModel] Seasonal Days enabled - injecting ${upcomingEvent.name} context (${upcomingEvent.urgencyLevel} urgency)`);
      } else {
        console.log(`[AdModel] Seasonal Days enabled but no upcoming event within 45 days`);
      }
    }

    // Build trend context for script generation
    const trendContext: TrendContextInput = {
      competitorHooks: trends.topHooks,
      winningCTAs: trends.topCTAs,
      trendingKeywords: trends.trendingKeywords,
      effectiveTones: trends.emotionalTones,
      demographicInsights: trends.demographicInsights,
      recommendations: trends.recommendations,
      fullTrendAnalysis: trends,
      seasonalContext: seasonalContext,
      includeSeasonal: true,
      seasonalEventPrompt: seasonalEventPrompt,
    };

    // Strip HTML tags from description for cleaner AI processing
    const cleanDescription = product.description
      ? product.description.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
      : undefined;

    console.log(`[AdModel] Product description length: ${cleanDescription?.length || 0} chars`);

    const productInput: ProductInput = {
      title: product.title,
      description: cleanDescription,
      price: product.price || undefined,
      currency: product.currency,
      imageUrls,
      niche: productNiche,
    };

    // Generate script with trend and seasonal context
    const scriptResult = await generateAdScript(
      productInput,
      openaiApiKey,
      { useTrends: true, niche: productNiche },
      trendContext
    );

    // Update ad with the generated ad copy
    await db.updateAdScript(adId, {
      script: scriptResult.script,
      concept: scriptResult.concept,
      tone: scriptResult.tone,
      targetAudience: scriptResult.targetAudience,
      hookLine: scriptResult.hookLine,
      callToAction: scriptResult.callToAction,
      duration: undefined, // No video duration for static ads
      adCopy: scriptResult.adCopy,
    });

    console.log(`[AdModel] Ad copy generated for ad ${adId}`);

    // Step 2: Generate styled ad image
    // Use two-stage pipeline (Claid + GPT Image) if available, otherwise fall back to Gemini
    let adImageUrl: string | null = null;

    // Detect if product is fashion/wearable - if so, use model
    const productText = `${product.title} ${product.description || ''} ${product.product_type || ''}`.toLowerCase();
    const isFashionProduct = /\b(jacket|coat|shirt|blouse|dress|skirt|pants|jeans|shorts|sweater|hoodie|cardigan|blazer|vest|top|leggings|jumpsuit|romper|bikini|swimwear|underwear|lingerie|pajamas|robe|scarf|hat|cap|beanie|gloves|belt|tie|bow tie|suspenders|socks|tights|stockings)\b/.test(productText);
    const isJewelry = /\b(necklace|bracelet|ring|earring|watch|anklet|brooch|pendant|chain|bangle|cuff)\b/.test(productText);
    const isShoes = /\b(shoe|boot|sneaker|heel|sandal|slipper|loafer|oxford|flat|pump|wedge|mule|clog|espadrille)\b/.test(productText);
    const shouldUseModel = isFashionProduct || isJewelry || isShoes;

    // Use pixel-perfect pipeline for non-fashion products
    // Fashion products need a model wearing the item, so they use Gemini directly
    const usePixelPerfect = USE_PIXEL_PERFECT_PIPELINE && !shouldUseModel && geminiApiKey;

    if (usePixelPerfect) {
      console.log(`[AdModel] Using PIXEL-PERFECT pipeline (Gemini + Cloudinary)`);

      try {
        // Get R2 context for caching and Cloudinary compositing
        const cfContext = context as CloudflareContext | undefined;
        const r2Bucket = cfContext?.cloudflare?.env?.R2 as R2Bucket | undefined;

        const pipelineResult = await runAdPipeline({
          product: {
            id: product.id,
            title: product.title,
            description: product.description || undefined,
            price: product.price || undefined,
            currency: product.currency,
            imageUrl: selectedImageUrl,
          },
          adCopy: {
            headline: scriptResult.hookLine || scriptResult.adCopy?.headline,
            cta: scriptResult.callToAction || scriptResult.adCopy?.cta,
          },
          width: AD_FORMATS.portrait.width,
          height: AD_FORMATS.portrait.height,
          geminiApiKey: geminiApiKey!,
          r2Context: r2Bucket ? {
            bucket: r2Bucket,
            publicUrlBase: `https://pub-a93b9ae117f6445399fab680378ee0b8.r2.dev`,
          } : undefined,
        });

        console.log(`[AdModel] Pixel-perfect pipeline completed in ${pipelineResult.totalDuration}ms`);
        console.log(`[AdModel] Stages: Claid=${pipelineResult.stages.claid.success}, Gemini=${pipelineResult.stages.gemini.success}, Composite=${pipelineResult.stages.composite.success}`);

        adImageUrl = pipelineResult.imageUrl;

        // Upload to R2 if base64
        if (adImageUrl && adImageUrl.startsWith("data:") && context && !isUsingMockR2(context)) {
          try {
            const uploadResult = await uploadBase64Image(context, storeId, adId, adImageUrl);
            console.log(`[AdModel] Image uploaded to R2: ${uploadResult.url}`);
            adImageUrl = uploadResult.url;
          } catch (uploadError) {
            console.error(`[AdModel] R2 upload failed, keeping data URL:`, uploadError);
          }
        }
      } catch (pipelineError) {
        console.error(`[AdModel] Pixel-perfect pipeline failed, falling back to Gemini:`, pipelineError);
        // Fall through to Gemini fallback
      }
    }

    // Fallback to Gemini/Nano Banana Pro if two-stage didn't produce an image
    let imageProvider: string | null = null;
    let imageDuration: number | undefined = undefined;

    if (!adImageUrl) {
      console.log(`[AdModel] Using GEMINI pipeline (fallback)`);
      console.log(`[AdModel] Gemini API key present:`, !!geminiApiKey, `(length: ${geminiApiKey?.length || 0})`);

      if (isUsingMockNanoBanana(geminiApiKey)) {
        console.log(`[AdModel] Gemini API not configured - using product image index ${imageIndex}`);
        adImageUrl = selectedImageUrl || null;
      } else {
        if (shouldUseModel) {
          console.log(`[AdModel] Fashion product detected - using model for better presentation`);
        }

        try {
          // Use pixel-perfect mode for non-fashion items (product stays exact)
          // Fashion items need model, so can't use pixel-perfect
          const usePixelPerfect = !shouldUseModel;

          // Use forced strategy from generation log if provided
          const imageResult = await generateProductImage({
            prompt: `${product.title} - ${scriptResult.concept || 'premium product'}`,
            useJaimPrompt: true,
            productId: product.id,
            productTitle: product.title,
            productDescription: product.description || undefined,
            price: product.price || undefined,
            currency: product.currency,
            productImageUrl: selectedImageUrl,
            platform: "meta_feed",
            brandIdentity, // Brand profile guidance for consistent visuals
            forceCreativeStrategy: forceStrategy, // From generation log deduplication
            forceHumanPresence: shouldUseModel ? "model" : undefined,
            catalogue: shouldUseModel ? catalogue : undefined, // Cross-product styling for model ads
            storeId, // For consistent model selection (same 3 models per gender)
            adIndex: existingAdCount, // Rotate through the 3 models
            winningModels, // Prioritize winning models for brand recognition (70/30 A/B)
            width: AD_FORMATS.portrait.width,
            height: AD_FORMATS.portrait.height,
            geminiApiKey,
            falApiKey,       // Multi-provider: FLUX + Bria
            fashnApiKey,     // Multi-provider: Fashion models
            ideogramApiKey,  // Multi-provider: Text overlays
            // Text overlay from generated ad copy
            headline: scriptResult.hookLine || scriptResult.adCopy?.headline,
            cta: scriptResult.callToAction || scriptResult.adCopy?.cta || "Shop Now",
            includeText: true,
            // Pixel-perfect mode: generate background only, product overlaid separately
            pixelPerfectMode: usePixelPerfect,
          });

          // Handle pixel-perfect mode - need to composite background + product
          if (imageResult.backgroundOnly && imageResult.productOverlayUrl) {
            console.log("[AdModel] Pixel-perfect mode - background generated, product will be CSS-composited");
            // For pixel-perfect, we generate background + text, product stays untouched
            // Frontend will composite them using CSS absolute positioning
          }

          adImageUrl = imageResult.imageUrl;
          imageProvider = imageResult.provider || "gemini";
          imageDuration = imageResult.durationMs;
          console.log(`[AdModel] Image generated by ${imageProvider} in ${imageDuration || '?'}ms - URL starts with:`, adImageUrl?.substring(0, 50));

          // Upload to R2 if base64
          if (adImageUrl && adImageUrl.startsWith("data:") && context && !isUsingMockR2(context)) {
            try {
              const uploadResult = await uploadBase64Image(context, storeId, adId, adImageUrl);
              console.log(`[AdModel] Image uploaded to R2: ${uploadResult.url}`);
              adImageUrl = uploadResult.url;
            } catch (uploadError) {
              console.error(`[AdModel] R2 upload failed, keeping data URL:`, uploadError);
            }
          }
        } catch (imgError) {
          const errorMessage = imgError instanceof Error ? imgError.message : String(imgError);
          console.error(`[AdModel] Gemini image generation failed, using product image:`, errorMessage);
          console.error(`[AdModel] Error stack:`, imgError instanceof Error ? imgError.stack?.substring(0, 1000) : 'N/A');
          adImageUrl = selectedImageUrl || null;

          // Store error in ad record for debugging (use existing error_message column)
          await db.db
            .prepare(`UPDATE generated_ads SET error_message = ? WHERE id = ?`)
            .bind(`AI generation failed: ${errorMessage.substring(0, 500)}`, adId)
            .run();
        }
      }
    }

    console.log(`[AdModel] Final ad image: ${adImageUrl?.substring(0, 80)}...`);

    // Step 3: Update with generated image, strategy used, provider, and mark as ready
    const now = new Date().toISOString();
    await db.db
      .prepare(
        `UPDATE generated_ads SET
          thumbnail_url = ?,
          creative_strategy = ?,
          provider = ?,
          generation_duration_ms = ?,
          status = 'inbox',
          updated_at = ?
        WHERE id = ?`
      )
      .bind(adImageUrl, forceStrategy || null, imageProvider, imageDuration, now, adId)
      .run();

    console.log(`[AdModel] Static ad ${adId} moved to inbox (strategy: ${forceStrategy || 'auto'})`);
    if (forceStrategy) {
      console.log(`[AdModel] Ad ${adId} used dedup-selected strategy: ${forceStrategy}`);
    }
  } catch (error) {
    console.error(`Ad generation pipeline failed for ${adId}:`, error);
    await db.updateAdStatus(adId, "FAILED", error instanceof Error ? error.message : "Unknown error");
    throw error;
  }
}

/**
 * Get ad by ID
 */
export async function getAd(db: Database, adId: string): Promise<GeneratedAd | null> {
  return db.getAdById(adId);
}

/**
 * Get ad status for polling
 */
export async function getAdStatus(db: Database, adId: string): Promise<{
  status: string;
  imageUrl?: string;
  script?: string;
  concept?: string;
  tone?: string;
  headline?: string;
  primaryText?: string;
  error?: string;
} | null> {
  const ad = await db.getAdById(adId);

  if (!ad) return null;

  return {
    status: ad.status,
    imageUrl: ad.thumbnail_url || undefined,
    script: ad.script || undefined,
    concept: ad.concept || undefined,
    tone: ad.tone || undefined,
    headline: ad.ad_headline || undefined,
    primaryText: ad.ad_primary_text || undefined,
    error: ad.error_message || undefined,
  };
}

/**
 * Get all ads for a store
 */
export async function getStoreAds(
  db: Database,
  storeId: string,
  limit: number = 50
): Promise<GeneratedAd[]> {
  return db.getAdsByStore(storeId, limit);
}

/**
 * Count ads by status for a store
 */
export async function getAdCountsByStatus(
  db: Database,
  storeId: string
): Promise<Record<string, number>> {
  return db.getAdCountsByStatus(storeId);
}

// ============================================================================
// Winning Ad Variations
// ============================================================================

import {
  type VariationType,
  type MetricPattern,
  type PerformanceMetrics,
  logVariationGeneration,
  analyzeMetricPattern,
  selectVariationStrategy,
} from "~/services/winning-variations.server";
import { generateScriptVariations } from "~/services/openai.server";

export interface VariationGenerationResult {
  variationId: string;
  variationType: VariationType;
  status: AdStatus;
  error?: string;
}

/**
 * Create a variation from a winning ad
 *
 * Variation Types:
 * - copy_only: Keep image, regenerate copy (hooks, headlines, CTAs)
 * - image_only: Keep copy, regenerate image with different JAIM strategy
 * - full: Regenerate both copy and image
 */
export async function createVariationFromWinningAd(
  db: Database,
  parentAdId: string,
  variationType: VariationType,
  triggerReason: MetricPattern | "manual",
  options: {
    openaiApiKey?: string;
    geminiApiKey?: string;
    context?: unknown;
    forceCreativeStrategy?: CreativeStrategy; // For image-only variations
  } = {}
): Promise<VariationGenerationResult> {
  const { openaiApiKey, geminiApiKey, context, forceCreativeStrategy } = options;

  // Get parent ad
  const parentAd = await db.getAdById(parentAdId);
  if (!parentAd) {
    throw new Error("Parent ad not found");
  }

  // Get product
  const product = parentAd.product_id ? await db.getProductById(parentAd.product_id) : null;
  if (!product) {
    throw new Error("Product not found for parent ad");
  }

  // Parse parent metrics
  let parentMetrics: PerformanceMetrics = {
    roas: 0, ctr: 0, conversionRate: 0,
    impressions: 0, clicks: 0, conversions: 0, spend: 0, revenue: 0,
  };
  if (parentAd.performance_metrics) {
    try {
      parentMetrics = JSON.parse(parentAd.performance_metrics);
    } catch {
      // Use defaults
    }
  }

  // Create suggestion reason text
  const reasonText = triggerReason === "manual"
    ? "Manual variation request"
    : `Auto-generated ${variationType} variation (${triggerReason}: score ${parentAd.performance_score || 0})`;

  // Create initial ad record using createAdWithSource to include variation metadata
  const variationAd = await db.createAdWithSource({
    store_id: parentAd.store_id,
    product_id: parentAd.product_id || undefined,
    script: variationType === "image_only" ? (parentAd.script || "") : "",
    video_style: "STATIC_IMAGE",
    title: `Variation of ${parentAd.title || product.title}`,
    source: "triggered_suggestion",
    parent_ad_id: parentAdId,
    suggestion_reason: reasonText,
  });

  // Update with variation_type
  await db.db
    .prepare("UPDATE generated_ads SET variation_type = ? WHERE id = ?")
    .bind(variationType, variationAd.id)
    .run();

  try {
    // Run variation generation pipeline
    await runVariationPipeline(
      db,
      variationAd.id,
      parentAd,
      product,
      variationType,
      {
        openaiApiKey,
        geminiApiKey,
        context,
        forceCreativeStrategy,
      }
    );

    // Log the variation generation
    await logVariationGeneration(
      db,
      parentAd.store_id,
      parentAdId,
      variationAd.id,
      variationType,
      triggerReason,
      parentMetrics,
      parentAd.performance_score || 0
    );

    return {
      variationId: variationAd.id,
      variationType,
      status: "inbox",
    };
  } catch (error) {
    return {
      variationId: variationAd.id,
      variationType,
      status: "FAILED",
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Run the variation generation pipeline
 */
async function runVariationPipeline(
  db: Database,
  variationAdId: string,
  parentAd: GeneratedAd,
  product: Product,
  variationType: VariationType,
  options: {
    openaiApiKey?: string;
    geminiApiKey?: string;
    context?: unknown;
    forceCreativeStrategy?: CreativeStrategy;
  }
): Promise<void> {
  const { openaiApiKey, geminiApiKey, context, forceCreativeStrategy } = options;
  const imageUrls = product.image_urls ? JSON.parse(product.image_urls) : [];

  // Fetch brand profile for consistent visuals
  let brandIdentity: Partial<BrandIdentity> | undefined;
  try {
    const brandProfile = await getBrandProfile(db.db, parentAd.store_id);
    if (brandProfile) {
      brandIdentity = brandProfileToBrandIdentity(brandProfile);
      console.log(`[AdVariation] Using brand profile: ${brandProfile.brand_tone} tone`);
    }
  } catch {
    console.log(`[AdVariation] No brand profile available`);
  }

  // Build catalogue for cross-product styling (for model ads)
  let catalogue: CatalogueProduct[] = [];
  if (USE_CATALOGUE_STYLING) {
    catalogue = await buildStoreCatalogue(db, parentAd.store_id, product.id);
    if (catalogue.length > 0) {
      console.log(`[AdVariation] Cross-product catalogue: ${catalogue.length} items`);
    }
  }

  // Get ad count for model rotation (each store uses same 3 models per gender)
  const adCountForRotation = await db.getAdCountForProduct(product.id);

  // Get winning models for this store (for brand consistency)
  const winningModels = await db.getWinningModels(parentAd.store_id);
  if (winningModels.female || winningModels.male) {
    console.log(`[AdVariation] Winning models: female=${winningModels.female || 'none'}, male=${winningModels.male || 'none'}`);
  }

  // Step 1: Generate copy (for copy_only and full variations)
  if (variationType === "copy_only" || variationType === "full") {
    await db.updateAdStatus(variationAdId, "GENERATING_SCRIPT");
    console.log(`[AdVariation] Generating copy variation for: ${product.title}`);

    // Detect product niche and fetch trend data
    const productNiche = detectNiche([{
      title: product.title,
      description: product.description,
    }]);

    // Fetch trend data for the variation
    const trends: TrendAnalysis = getTrendsForNiche(productNiche);
    const seasonalContext = getSeasonalContext();

    console.log(`[AdVariation] Using trend data for ${productNiche} with seasonal ${seasonalContext.quarter}`);

    // Check for Seasonal Days feature
    let seasonalEventPrompt: string | undefined;
    const store = await db.getStoreById(parentAd.store_id);
    if (store?.seasonal_days === 1) {
      const upcomingEvent = getUpcomingEvent();
      if (upcomingEvent) {
        seasonalEventPrompt = buildSeasonalEventPrompt(upcomingEvent);
        console.log(`[AdVariation] Seasonal Days enabled - injecting ${upcomingEvent.name} context`);
      }
    }

    const productInput: ProductInput = {
      title: product.title,
      description: product.description || undefined,
      price: product.price || undefined,
      currency: product.currency,
      imageUrls,
      niche: productNiche,
    };

    // Build trend context for script generation
    const trendContext: TrendContextInput = {
      competitorHooks: trends.topHooks,
      winningCTAs: trends.topCTAs,
      trendingKeywords: trends.trendingKeywords,
      effectiveTones: trends.emotionalTones,
      demographicInsights: trends.demographicInsights,
      recommendations: trends.recommendations,
      fullTrendAnalysis: trends,
      seasonalContext: seasonalContext,
      includeSeasonal: true,
      seasonalEventPrompt: seasonalEventPrompt,
    };

    // Generate script with trend context (single variation)
    const scriptResult = await generateAdScript(
      productInput,
      openaiApiKey,
      { useTrends: true, niche: productNiche },
      trendContext
    );

    // Update ad with the generated script
    await db.updateAdScript(variationAdId, {
      script: scriptResult.script,
      concept: scriptResult.concept,
      tone: scriptResult.tone,
      targetAudience: scriptResult.targetAudience,
      hookLine: scriptResult.hookLine,
      callToAction: scriptResult.callToAction,
      duration: undefined,
      adCopy: scriptResult.adCopy,
    });
  } else {
    // image_only: Copy parent ad's copy
    await db.updateAdScript(variationAdId, {
      script: parentAd.script || "",
      concept: parentAd.concept || undefined,
      tone: parentAd.tone || undefined,
      targetAudience: parentAd.target_audience || undefined,
      hookLine: parentAd.hook || undefined,
      callToAction: parentAd.cta || undefined,
      duration: undefined,
      adCopy: parentAd.ad_copy ? JSON.parse(parentAd.ad_copy) : undefined,
    });
  }

  // Step 2: Generate image (for image_only and full variations)
  let adImageUrl: string | null = null;

  if (variationType === "image_only" || variationType === "full") {
    if (!isUsingMockNanoBanana(geminiApiKey)) {
      console.log(`[AdVariation] Generating image variation with strategy: ${forceCreativeStrategy || "auto"}`);

      // Detect if product is fashion/wearable - if so, use model
      const productText = `${product.title} ${product.description || ''} ${product.product_type || ''}`.toLowerCase();
      const isFashionProduct = /\b(jacket|coat|shirt|blouse|dress|skirt|pants|jeans|shorts|sweater|hoodie|cardigan|blazer|vest|top|leggings|jumpsuit|romper|bikini|swimwear|underwear|lingerie|pajamas|robe|scarf|hat|cap|beanie|gloves|belt|tie|bow tie|suspenders|socks|tights|stockings)\b/.test(productText);
      const isJewelry = /\b(necklace|bracelet|ring|earring|watch|anklet|brooch|pendant|chain|bangle|cuff)\b/.test(productText);
      const isShoes = /\b(shoe|boot|sneaker|heel|sandal|slipper|loafer|oxford|flat|pump|wedge|mule|clog|espadrille)\b/.test(productText);
      const shouldUseModel = isFashionProduct || isJewelry || isShoes;

      try {
        const imageResult = await generateProductImage({
          prompt: `${product.title} - premium product advertisement`,
          useJaimPrompt: true,
          productId: product.id,
          productTitle: product.title,
          productDescription: product.description || undefined,
          price: product.price || undefined,
          currency: product.currency,
          productImageUrl: imageUrls[0],
          platform: "meta_feed",
          brandIdentity, // Brand profile guidance
          forceCreativeStrategy, // Use different strategy for variation
          forceHumanPresence: shouldUseModel ? "model" : undefined, // Fashion products get models
          catalogue: shouldUseModel ? catalogue : undefined, // Cross-product styling for model ads
          storeId: parentAd.store_id, // For consistent model selection
          adIndex: adCountForRotation, // Rotate through the 3 models
          winningModels, // Prioritize winning models for brand recognition (70/30 A/B)
          width: AD_FORMATS.portrait.width,
          height: AD_FORMATS.portrait.height,
          geminiApiKey,
          falApiKey,       // Multi-provider: FLUX + Bria
          fashnApiKey,     // Multi-provider: Fashion models
          ideogramApiKey,  // Multi-provider: Text overlays
        });

        adImageUrl = imageResult.imageUrl;
        const imageProvider = imageResult.provider || "gemini";
        const imageDuration = imageResult.durationMs;
        console.log(`[AdVariation] Image generated by ${imageProvider} in ${imageDuration || '?'}ms`);

        // Upload if base64
        if (adImageUrl && adImageUrl.startsWith("data:") && context) {
          if (!isUsingMockR2(context)) {
            try {
              const uploadResult = await uploadBase64Image(context, parentAd.store_id, variationAdId, adImageUrl);
              adImageUrl = uploadResult.url;
            } catch {
              adImageUrl = imageUrls[0] || null;
            }
          } else {
            // Dev mode
            try {
              const key = `stores/${parentAd.store_id}/ads/${variationAdId}/image_${Date.now()}.png`;
              const response = await fetch("http://localhost:5173/api/dev-image", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ key, dataUrl: adImageUrl }),
              });
              const result = await response.json() as { success?: boolean; url?: string };
              if (result.success && result.url) {
                adImageUrl = result.url;
              } else {
                adImageUrl = imageUrls[0] || null;
              }
            } catch {
              adImageUrl = imageUrls[0] || null;
            }
          }
        }

        // Update with image and provider info
        const now = new Date().toISOString();
        await db.db
          .prepare(
            "UPDATE generated_ads SET thumbnail_url = ?, provider = ?, generation_duration_ms = ?, status = 'inbox', updated_at = ? WHERE id = ?"
          )
          .bind(adImageUrl, imageProvider, imageDuration, now, variationAdId)
          .run();

        console.log(`[AdVariation] Variation ${variationAdId} created and moved to inbox`);
        return;
      } catch (imgError) {
        console.error(`[AdVariation] Image generation failed:`, imgError);
        adImageUrl = imageUrls[0] || null;
      }
    } else {
      adImageUrl = imageUrls[0] || null;
    }
  } else {
    // copy_only: Copy parent ad's image
    adImageUrl = parentAd.thumbnail_url || imageUrls[0] || null;
  }

  // Step 3: Update with image and mark as ready (fallback path - no provider info)
  const now = new Date().toISOString();
  await db.db
    .prepare(
      "UPDATE generated_ads SET thumbnail_url = ?, status = 'inbox', updated_at = ? WHERE id = ?"
    )
    .bind(adImageUrl, now, variationAdId)
    .run();

  console.log(`[AdVariation] Variation ${variationAdId} created and moved to inbox`);
}

/**
 * Generate multiple variations for a winning ad based on its performance pattern
 */
export async function generateWinningAdVariations(
  db: Database,
  parentAdId: string,
  options: {
    openaiApiKey?: string;
    geminiApiKey?: string;
    context?: unknown;
  } = {}
): Promise<VariationGenerationResult[]> {
  // Get parent ad and its metrics
  const parentAd = await db.getAdById(parentAdId);
  if (!parentAd) {
    throw new Error("Parent ad not found");
  }

  // Parse metrics and determine pattern
  let metrics: PerformanceMetrics = {
    roas: 0, ctr: 0, conversionRate: 0,
    impressions: 0, clicks: 0, conversions: 0, spend: 0, revenue: 0,
  };
  if (parentAd.performance_metrics) {
    try {
      metrics = JSON.parse(parentAd.performance_metrics);
    } catch {
      // Use defaults
    }
  }

  const pattern = analyzeMetricPattern(metrics);
  const strategy = selectVariationStrategy(pattern);

  console.log(`[AdVariation] Generating ${strategy.count} ${strategy.variationType} variations for pattern: ${pattern}`);

  const results: VariationGenerationResult[] = [];

  // Determine creative strategies for image variations
  const creativeStrategies: CreativeStrategy[] = ["emotion_lifestyle", "specs_focused", "ugc_discovery"];

  for (let i = 0; i < strategy.count; i++) {
    const forceStrategy: CreativeStrategy | undefined = strategy.variationType !== "copy_only"
      ? creativeStrategies[i % creativeStrategies.length]
      : undefined;

    const result = await createVariationFromWinningAd(
      db,
      parentAdId,
      strategy.variationType,
      pattern,
      {
        ...options,
        forceCreativeStrategy: forceStrategy,
      }
    );

    results.push(result);
  }

  return results;
}

// ============================================================================
// Swipe Deck Generation (Ad Tinder)
// ============================================================================

import {
  DEFAULT_DECK,
  getStorePreferences,
  applyPreferencesToDeck,
  generatePreferenceNote,
  type DeckSlot,
  type CreativeStrategy,
  type HumanPresence,
  type ColorMood,
  type BrandTone,
} from "~/marketing/generation/store-preferences.server";

export interface SwipeDeckResult {
  deckId: string;
  adIds: string[];
  status: "generating";
  preferenceNote: string | null;
  slotsGenerated: number;
}

export interface DeckAdStatus {
  adId: string;
  slotNumber: number;
  status: AdStatus;
  strategy: CreativeStrategy;
  humanPresence: HumanPresence;
  colorMood: ColorMood;
  brandTone: BrandTone;
  imageUrl?: string;
  headline?: string;
  primaryText?: string;
  error?: string;
}

/**
 * Create a structured swipe deck for a product.
 *
 * Generates 8 ad variations covering different creative strategies,
 * human presence levels, and color moods. When store has preferences
 * with confidence >= 0.4, biases 60% toward preferred styles while
 * keeping 40% as exploration slots.
 *
 * All variations are generated in parallel using Promise.allSettled()
 * so one failure doesn't block the others.
 *
 * @param db - Database instance
 * @param productId - Product to generate ads for
 * @param storeId - Store ID (for preferences lookup)
 * @param options - Generation options including API keys and context
 * @returns Deck info with adIds for polling
 */
export async function createSwipeDeckForProduct(
  db: Database,
  productId: string,
  storeId: string,
  options: {
    openaiApiKey?: string;
    geminiApiKey?: string;
    context?: unknown;
  } = {}
): Promise<SwipeDeckResult> {
  const { openaiApiKey, geminiApiKey, context } = options;

  // Get the product
  const product = await db.getProductById(productId);
  if (!product) {
    throw new Error("Product not found");
  }

  if (product.store_id !== storeId) {
    throw new Error("Product does not belong to this store");
  }

  // Step 1: Load store preferences
  const preferences = await getStorePreferences(db, storeId);
  console.log(`[SwipeDeck] Store ${storeId} preferences:`, preferences ? `confidence ${preferences.confidence}` : "none");

  // Step 2: Build deck structure (applies preferences if confidence >= 0.4)
  const deck = applyPreferencesToDeck(DEFAULT_DECK, preferences);
  console.log(`[SwipeDeck] Deck structure:`, deck.map(s => s.strategy).join(", "));

  // Generate deck ID
  const deckId = crypto.randomUUID();

  // Step 3: Create ad records for each slot
  const adIds: string[] = [];
  const adCreationPromises: Promise<void>[] = [];

  for (const slot of deck) {
    const adPromise = (async () => {
      const ad = await db.createAd({
        store_id: storeId,
        product_id: productId,
        script: "",
        video_style: "STATIC_IMAGE",
        title: `${product.title} - ${formatSlotName(slot.strategy)}`,
      });

      // Update with deck metadata
      await db.db
        .prepare(
          `UPDATE generated_ads SET
           deck_id = ?, slot_number = ?, creative_strategy = ?,
           human_presence = ?, color_mood = ?, brand_tone = ?,
           status = 'swipe_pending'
           WHERE id = ?`
        )
        .bind(
          deckId,
          slot.slotNumber,
          slot.strategy,
          slot.humanPresence,
          slot.colorMood,
          slot.brandTone,
          ad.id
        )
        .run();

      adIds.push(ad.id);
    })();

    adCreationPromises.push(adPromise);
  }

  // Wait for all ad records to be created
  await Promise.all(adCreationPromises);

  // Step 4: Fire all generation jobs in parallel using Promise.allSettled()
  const generationPromises = deck.map((slot, index) =>
    runDeckSlotGeneration(
      db,
      adIds[index],
      product,
      storeId,
      slot,
      openaiApiKey,
      geminiApiKey,
      context
    ).catch((error) => {
      console.error(`[SwipeDeck] Slot ${slot.slotNumber} generation failed:`, error);
      // Don't rethrow - Promise.allSettled handles this
    })
  );

  // Use waitUntil if available (Cloudflare Workers)
  const cfContext = context as CloudflareContext | undefined;
  if (cfContext?.cloudflare?.ctx?.waitUntil) {
    console.log(`[SwipeDeck] Using waitUntil for parallel generation of ${adIds.length} variations`);
    cfContext.cloudflare.ctx.waitUntil(Promise.allSettled(generationPromises));
  } else {
    // Fallback: fire and forget
    Promise.allSettled(generationPromises);
  }

  // Generate preference note
  const preferenceNote = generatePreferenceNote(preferences);

  return {
    deckId,
    adIds,
    status: "generating",
    preferenceNote,
    slotsGenerated: deck.length,
  };
}

/**
 * Run generation for a single deck slot.
 *
 * Uses forced creative strategy from the slot definition
 * rather than auto-detecting from product.
 */
async function runDeckSlotGeneration(
  db: Database,
  adId: string,
  product: Product,
  storeId: string,
  slot: DeckSlot,
  openaiApiKey?: string,
  geminiApiKey?: string,
  context?: unknown
): Promise<void> {
  try {
    console.log(`[SwipeDeck] Generating slot ${slot.slotNumber}: ${slot.strategy}`);

    // Fetch brand profile for consistent visuals
    let brandIdentity: Partial<BrandIdentity> | undefined;
    try {
      const brandProfile = await getBrandProfile(db.db, storeId);
      if (brandProfile) {
        brandIdentity = brandProfileToBrandIdentity(brandProfile);
        console.log(`[SwipeDeck] Using brand profile: ${brandProfile.brand_tone} tone`);
      }
    } catch {
      // Continue without brand profile
    }

    // Build catalogue for cross-product styling (for model ads)
    let catalogue: CatalogueProduct[] = [];
    if (USE_CATALOGUE_STYLING) {
      catalogue = await buildStoreCatalogue(db, storeId, product.id);
      if (catalogue.length > 0) {
        console.log(`[SwipeDeck] Cross-product catalogue: ${catalogue.length} items`);
      }
    }

    // Get ad count for model rotation (each store uses same 3 models per gender)
    const adCountForRotation = await db.getAdCountForProduct(product.id);

    // Get winning models for this store (for brand consistency)
    const winningModels = await db.getWinningModels(storeId);
    if (winningModels.female || winningModels.male) {
      console.log(`[SwipeDeck] Winning models: female=${winningModels.female || 'none'}, male=${winningModels.male || 'none'}`);
    }

    // Update status
    await db.updateAdStatus(adId, "GENERATING_SCRIPT");

    const imageUrls = product.image_urls ? JSON.parse(product.image_urls) : [];
    const selectedImageUrl = imageUrls[0];

    // Detect niche for trend data
    const productNiche = detectNiche([{
      title: product.title,
      description: product.description,
    }]);

    // Get trend data
    const trends = getTrendsForNiche(productNiche);
    const seasonalContext = getSeasonalContext();

    // Check for Seasonal Days feature
    let seasonalEventPrompt: string | undefined;
    const store = await db.getStoreById(storeId);
    if (store?.seasonal_days === 1) {
      const upcomingEvent = getUpcomingEvent();
      if (upcomingEvent) {
        seasonalEventPrompt = buildSeasonalEventPrompt(upcomingEvent);
        console.log(`[SwipeDeck] Seasonal Days enabled - injecting ${upcomingEvent.name} context`);
      }
    }

    // Build trend context
    const trendContext: TrendContextInput = {
      competitorHooks: trends.topHooks,
      winningCTAs: trends.topCTAs,
      trendingKeywords: trends.trendingKeywords,
      effectiveTones: trends.emotionalTones,
      demographicInsights: trends.demographicInsights,
      recommendations: trends.recommendations,
      fullTrendAnalysis: trends,
      seasonalContext: seasonalContext,
      includeSeasonal: true,
      seasonalEventPrompt: seasonalEventPrompt,
    };

    // Clean description
    const cleanDescription = product.description
      ? product.description.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
      : undefined;

    const productInput: ProductInput = {
      title: product.title,
      description: cleanDescription,
      price: product.price || undefined,
      currency: product.currency,
      imageUrls,
      niche: productNiche,
    };

    // Generate ad copy
    const scriptResult = await generateAdScript(
      productInput,
      openaiApiKey,
      { useTrends: true, niche: productNiche },
      trendContext
    );

    // Update ad with copy
    await db.updateAdScript(adId, {
      script: scriptResult.script,
      concept: scriptResult.concept,
      tone: scriptResult.tone,
      targetAudience: scriptResult.targetAudience,
      hookLine: scriptResult.hookLine,
      callToAction: scriptResult.callToAction,
      duration: undefined,
      adCopy: scriptResult.adCopy,
    });

    // Generate image with forced strategy
    let adImageUrl: string | null = null;

    if (!isUsingMockNanoBanana(geminiApiKey)) {
      try {
        const imageResult = await generateProductImage({
          prompt: `${product.title} - ${slot.strategy} style`,
          useJaimPrompt: true,
          productId: product.id,
          productTitle: product.title,
          productDescription: product.description || undefined,
          price: product.price || undefined,
          currency: product.currency,
          productImageUrl: selectedImageUrl,
          platform: "meta_feed",
          brandIdentity, // Brand profile guidance
          forceCreativeStrategy: slot.strategy, // Force the slot's strategy
          forceHumanPresence: slot.humanPresence,
          forceColorMood: slot.colorMood,
          catalogue: slot.humanPresence === "model" ? catalogue : undefined, // Cross-product styling for model ads
          storeId, // For consistent model selection (same 3 models per gender)
          adIndex: adCountForRotation, // Rotate through the 3 models
          winningModels, // Prioritize winning models for brand recognition (70/30 A/B)
          width: AD_FORMATS.portrait.width,
          height: AD_FORMATS.portrait.height,
          geminiApiKey,
          falApiKey,       // Multi-provider: FLUX + Bria
          fashnApiKey,     // Multi-provider: Fashion models
          ideogramApiKey,  // Multi-provider: Text overlays
        });

        adImageUrl = imageResult.imageUrl;
        const imageProvider = imageResult.provider || "gemini";
        const imageDuration = imageResult.durationMs;
        console.log(`[SwipeDeck] Image generated by ${imageProvider} in ${imageDuration || '?'}ms`);

        // Upload to R2 if base64
        if (adImageUrl && adImageUrl.startsWith("data:") && context) {
          if (!isUsingMockR2(context)) {
            try {
              const uploadResult = await uploadBase64Image(context, storeId, adId, adImageUrl);
              adImageUrl = uploadResult.url;
            } catch {
              // Keep data URL as fallback
            }
          }
        }

        // Mark as ready for swiping with provider info
        const now = new Date().toISOString();
        await db.db
          .prepare(
            "UPDATE generated_ads SET thumbnail_url = ?, provider = ?, generation_duration_ms = ?, status = 'swipe_pending', updated_at = ? WHERE id = ?"
          )
          .bind(adImageUrl, imageProvider, imageDuration, now, adId)
          .run();

        console.log(`[SwipeDeck] Slot ${slot.slotNumber} (${slot.strategy}) ready for swiping`);
        return;
      } catch (imgError) {
        console.error(`[SwipeDeck] Image generation failed for slot ${slot.slotNumber}:`, imgError);
        adImageUrl = selectedImageUrl || null;
      }
    } else {
      adImageUrl = selectedImageUrl || null;
    }

    // Mark as ready for swiping (fallback path - no provider info)
    const now = new Date().toISOString();
    await db.db
      .prepare(
        "UPDATE generated_ads SET thumbnail_url = ?, status = 'swipe_pending', updated_at = ? WHERE id = ?"
      )
      .bind(adImageUrl, now, adId)
      .run();

    console.log(`[SwipeDeck] Slot ${slot.slotNumber} (${slot.strategy}) ready for swiping`);
  } catch (error) {
    console.error(`[SwipeDeck] Slot ${slot.slotNumber} failed:`, error);
    await db.updateAdStatus(adId, "FAILED", error instanceof Error ? error.message : "Unknown error");
    throw error;
  }
}

/**
 * Get all ads in a deck with their current status.
 *
 * @param db - Database instance
 * @param deckId - The deck ID to query
 * @returns Array of ad statuses ordered by slot number
 */
export async function getDeckAds(db: Database, deckId: string): Promise<DeckAdStatus[]> {
  const result = await db.db
    .prepare(
      `SELECT id, slot_number, status, creative_strategy, human_presence,
              color_mood, brand_tone, thumbnail_url, ad_headline, ad_primary_text,
              error_message
       FROM generated_ads
       WHERE deck_id = ?
       ORDER BY slot_number ASC`
    )
    .bind(deckId)
    .all<{
      id: string;
      slot_number: number;
      status: string;
      creative_strategy: string;
      human_presence: string;
      color_mood: string;
      brand_tone: string;
      thumbnail_url: string | null;
      ad_headline: string | null;
      ad_primary_text: string | null;
      error_message: string | null;
    }>();

  return (result.results || []).map((row) => ({
    adId: row.id,
    slotNumber: row.slot_number,
    status: row.status as AdStatus,
    strategy: row.creative_strategy as CreativeStrategy,
    humanPresence: row.human_presence as HumanPresence,
    colorMood: row.color_mood as ColorMood,
    brandTone: row.brand_tone as BrandTone,
    imageUrl: row.thumbnail_url || undefined,
    headline: row.ad_headline || undefined,
    primaryText: row.ad_primary_text || undefined,
    error: row.error_message || undefined,
  }));
}

/**
 * Get deck info including preference note.
 */
export async function getDeckInfo(
  db: Database,
  deckId: string,
  storeId: string
): Promise<{
  ads: DeckAdStatus[];
  preferenceNote: string | null;
  allReady: boolean;
  readyCount: number;
  totalCount: number;
}> {
  const ads = await getDeckAds(db, deckId);
  const preferences = await getStorePreferences(db, storeId);
  const preferenceNote = generatePreferenceNote(preferences);

  const readyCount = ads.filter(
    (a) => a.status === "swipe_pending" || a.status === "inbox"
  ).length;
  const allReady = readyCount === ads.length && ads.length > 0;

  return {
    ads,
    preferenceNote,
    allReady,
    readyCount,
    totalCount: ads.length,
  };
}

/**
 * Format slot strategy name for display
 */
function formatSlotName(strategy: CreativeStrategy): string {
  const names: Record<CreativeStrategy, string> = {
    specs_focused: "Specs Focus",
    emotion_lifestyle: "Lifestyle",
    ugc_discovery: "UGC Discovery",
    styled_product: "Styled Product",
    scroll_stopper: "Scroll Stopper",
    ugc_relatable: "UGC Relatable",
    ugc_aspirational: "UGC Aspirational",
    clean_product: "Clean Product",
  };
  return names[strategy] || strategy;
}
