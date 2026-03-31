/**
 * Autopilot Service (D1 Version)
 *
 * The brain of JAIM - handles autonomous ad generation.
 * Uses the unified ad pipeline to generate 10 ads per product:
 * - 5 Static Images (Nano Banana + Bannerbear)
 * - 3 Short Videos (Veo 3.1)
 * - 2 UGC Videos (Claude + Higgsfield)
 */

import { Database, type Product } from "~/lib/db.server";
import { generateAdsForProduct, generatePreviewAds, type GeneratedAd } from "./adpipeline.server";
import type { ProductInput } from "./claude.server";

// Default ad counts per product
const DEFAULT_STATIC_IMAGES = 5;
const DEFAULT_SHORT_VIDEOS = 3;
const DEFAULT_UGC_VIDEOS = 2;

// Minimum product score to be eligible for ad generation
const MIN_PRODUCT_SCORE = 0.3;

export interface AutopilotConfig {
  storeId: string;
  enabled: boolean;
  staticImageCount: number;
  shortVideoCount: number;
  ugcVideoCount: number;
  autoPauseThreshold: number;
  autoScaleThreshold: number;
  dailyBudget?: number;
}

export interface ProductScore {
  productId: string;
  score: number;
  factors: {
    hasImages: boolean;
    hasDescription: boolean;
    priceOptimal: boolean;
    recentlyAdded: boolean;
  };
}

export interface AutopilotResult {
  productsProcessed: number;
  adsGenerated: number;
  adsFailed: number;
  productResults: Array<{
    productId: string;
    productTitle: string;
    staticImages: number;
    shortVideos: number;
    ugcVideos: number;
    failed: number;
  }>;
  processingTime: number;
}

/**
 * Score products to determine ad generation priority
 */
export function scoreProduct(product: Product): ProductScore {
  const imageUrls = product.image_urls ? JSON.parse(product.image_urls) : [];

  const factors = {
    hasImages: imageUrls.length > 0,
    hasDescription: !!product.description && product.description.length > 50,
    priceOptimal: (product.price || 0) >= 20 && (product.price || 0) <= 500,
    recentlyAdded: Date.now() - new Date(product.synced_at).getTime() < 7 * 24 * 60 * 60 * 1000,
  };

  // Calculate score (0-1)
  let score = 0;
  if (factors.hasImages) score += 0.3;
  if (factors.hasDescription) score += 0.2;
  if (factors.priceOptimal) score += 0.2;
  if (factors.recentlyAdded) score += 0.15;
  score += 0.15; // New products get benefit of doubt

  return {
    productId: product.id,
    score,
    factors,
  };
}

/**
 * Convert database product to ProductInput for pipeline
 */
function toProductInput(product: Product): ProductInput {
  const imageUrls = product.image_urls ? JSON.parse(product.image_urls) : [];

  return {
    title: product.title,
    description: product.description || undefined,
    price: product.price || undefined,
    currency: product.currency || "USD",
    imageUrls,
    category: undefined, // Could be extracted from Shopify
    vendor: undefined,
  };
}

/**
 * Select top products for ad generation
 */
export async function selectProductsForAds(
  db: Database,
  storeId: string,
  limit: number = 5
): Promise<Product[]> {
  // Get all active products
  const products = await db.getProductsByStore(storeId);

  // Score and sort products
  const scored = products
    .map((product) => ({
      product,
      ...scoreProduct(product),
    }))
    .filter((p) => p.score >= MIN_PRODUCT_SCORE)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((p) => p.product);
}

/**
 * Generate ads for a single product using the pipeline
 */
export async function generateAdsForSingleProduct(
  db: Database,
  product: Product,
  storeId: string,
  context: unknown,
  options?: {
    staticImageCount?: number;
    shortVideoCount?: number;
    ugcVideoCount?: number;
  }
): Promise<{
  success: boolean;
  adsCreated: number;
  adsFailed: number;
  adIds: string[];
}> {
  console.log(`[Autopilot] Generating ads for: ${product.title}`);

  try {
    // Run the full pipeline
    const result = await generateAdsForProduct({
      product: toProductInput(product),
      storeId,
      context,
      options: {
        staticImageCount: options?.staticImageCount ?? DEFAULT_STATIC_IMAGES,
        shortVideoCount: options?.shortVideoCount ?? DEFAULT_SHORT_VIDEOS,
        ugcVideoCount: options?.ugcVideoCount ?? DEFAULT_UGC_VIDEOS,
      },
    });

    // Save each generated ad to database
    const adIds: string[] = [];
    for (const ad of result.ads) {
      if (ad.status === "completed" || ad.status === "processing") {
        const savedAd = await db.createAd({
          store_id: storeId,
          product_id: product.id,
          script: ad.copy.headline,
          concept: ad.copy.subheadline,
          video_style: "STATIC_IMAGE", // Static image ads only
          video_url: ad.assetUrl || undefined,
          thumbnail_url: ad.thumbnailUrl,
          duration: ad.duration,
          status: ad.status === "completed" ? "VIDEO_READY" : "GENERATING_VIDEO",
          title: `${product.title} - ${ad.angle} (${ad.format})`,
        });
        adIds.push(savedAd.id);
      }
    }

    console.log(`[Autopilot] Created ${adIds.length} ads for ${product.title}`);

    return {
      success: true,
      adsCreated: result.totalGenerated,
      adsFailed: result.totalFailed,
      adIds,
    };
  } catch (error) {
    console.error(`[Autopilot] Failed to generate ads for ${product.title}:`, error);
    return {
      success: false,
      adsCreated: 0,
      adsFailed: 1,
      adIds: [],
    };
  }
}

/**
 * Run autopilot for a store - generates 10 ads per product
 */
export async function runAutopilotForStore(
  db: Database,
  storeId: string,
  context: unknown,
  maxProducts: number = 5,
  options?: {
    staticImageCount?: number;
    shortVideoCount?: number;
    ugcVideoCount?: number;
  }
): Promise<AutopilotResult> {
  const startTime = Date.now();
  console.log(`[Autopilot] Starting for store ${storeId}`);

  // Select top products
  const products = await selectProductsForAds(db, storeId, maxProducts);

  if (products.length === 0) {
    console.log("[Autopilot] No eligible products found");
    return {
      productsProcessed: 0,
      adsGenerated: 0,
      adsFailed: 0,
      productResults: [],
      processingTime: Date.now() - startTime,
    };
  }

  let totalAdsGenerated = 0;
  let totalAdsFailed = 0;
  const productResults: AutopilotResult["productResults"] = [];

  // Process each product
  for (const product of products) {
    const result = await generateAdsForSingleProduct(
      db,
      product,
      storeId,
      context,
      options
    );

    totalAdsGenerated += result.adsCreated;
    totalAdsFailed += result.adsFailed;

    productResults.push({
      productId: product.id,
      productTitle: product.title,
      staticImages: options?.staticImageCount ?? DEFAULT_STATIC_IMAGES,
      shortVideos: options?.shortVideoCount ?? DEFAULT_SHORT_VIDEOS,
      ugcVideos: options?.ugcVideoCount ?? DEFAULT_UGC_VIDEOS,
      failed: result.adsFailed,
    });
  }

  const processingTime = Date.now() - startTime;
  console.log(`[Autopilot] Complete! ${totalAdsGenerated} ads for ${productResults.length} products in ${processingTime}ms`);

  return {
    productsProcessed: productResults.length,
    adsGenerated: totalAdsGenerated,
    adsFailed: totalAdsFailed,
    productResults,
    processingTime,
  };
}

/**
 * Quick preview - generate 3 sample ads for a product
 */
export async function runPreviewForProduct(
  db: Database,
  product: Product,
  storeId: string,
  context: unknown
): Promise<{
  success: boolean;
  ads: GeneratedAd[];
}> {
  console.log(`[Autopilot] Generating preview for: ${product.title}`);

  try {
    const result = await generatePreviewAds(
      toProductInput(product),
      storeId,
      context
    );

    return {
      success: true,
      ads: result.ads,
    };
  } catch (error) {
    console.error(`[Autopilot] Preview failed:`, error);
    return {
      success: false,
      ads: [],
    };
  }
}

/**
 * Get autopilot status for a store
 */
export async function getAutopilotStatus(
  db: Database,
  storeId: string
): Promise<{
  isActive: boolean;
  pendingAds: number;
  processingAds: number;
  completedAds: number;
  failedAds: number;
  eligibleProducts: number;
  adsByType: {
    staticImages: number;
    shortVideos: number;
    ugcVideos: number;
  };
}> {
  const [adCounts, eligibleProducts] = await Promise.all([
    db.getAdCountsByStatus(storeId),
    selectProductsForAds(db, storeId, 100),
  ]);

  const processingStatuses = ["DRAFT", "GENERATING_SCRIPT", "SCRIPT_READY", "GENERATING_VIDEO"];
  const processingAds = processingStatuses.reduce((sum, status) => sum + (adCounts[status] || 0), 0);

  // Get counts by video style (type)
  const adsByStyle = await db.getAdCountsByStyle(storeId);

  return {
    isActive: processingAds > 0,
    pendingAds: adCounts["DRAFT"] || 0,
    processingAds,
    completedAds: (adCounts["VIDEO_READY"] || 0) + (adCounts["PUBLISHED"] || 0),
    failedAds: adCounts["FAILED"] || 0,
    eligibleProducts: eligibleProducts.length,
    adsByType: {
      staticImages: adsByStyle["STATIC_IMAGE"] || 0,
      shortVideos: adsByStyle["PRODUCT_SHOWCASE"] || 0,
      ugcVideos: adsByStyle["AVATAR_SPOKESPERSON"] || 0,
    },
  };
}

/**
 * Pause autopilot for underperforming ads
 */
export async function pauseUnderperformingAds(
  db: Database,
  storeId: string,
  threshold: number = 0.5
): Promise<number> {
  // This would integrate with analytics to pause ads with low CTR/ROAS
  // For now, just return 0 as placeholder
  console.log(`[Autopilot] Checking for underperforming ads (threshold: ${threshold})`);
  return 0;
}

/**
 * Scale up winning ads
 */
export async function scaleWinningAds(
  db: Database,
  storeId: string,
  threshold: number = 2.0
): Promise<number> {
  // This would identify high-performing ads for increased budget
  // For now, just return 0 as placeholder
  console.log(`[Autopilot] Checking for winning ads to scale (threshold: ${threshold})`);
  return 0;
}

// ============ HYBRID AUTOPILOT (NEW INBOX WORKFLOW) ============

export interface HybridAutopilotResult {
  adsGenerated: number;
  productIds: string[];
  skipped: { productId: string; reason: string }[];
  errors: string[];
}

export interface PerformanceScoringResult {
  productsScored: number;
  topPerformers: string[];
  errors: string[];
}

/**
 * Calculate performance score with reason tags for a product
 * In production, this would pull data from Shopify sales and Meta campaign data
 */
export function calculatePerformanceScoreWithTags(product: Product): {
  score: number;
  reasonTags: string[];
} {
  const imageUrls = product.image_urls ? JSON.parse(product.image_urls) : [];
  const reasonTags: string[] = [];
  let score = 50; // Base score

  // Factor 1: Has images (better for ads)
  if (imageUrls.length >= 3) {
    score += 15;
    reasonTags.push("Good imagery");
  } else if (imageUrls.length >= 1) {
    score += 5;
  }

  // Factor 2: Has description (better for script generation)
  if (product.description && product.description.length > 100) {
    score += 10;
    reasonTags.push("Rich description");
  }

  // Factor 3: Price point (mid-range often performs better)
  if (product.price) {
    if (product.price >= 20 && product.price <= 100) {
      score += 10;
      reasonTags.push("Sweet spot price");
    } else if (product.price > 100) {
      score += 5;
      reasonTags.push("Premium");
    }
  }

  // Factor 4: Product type (certain categories may perform better)
  if (product.product_type) {
    const highPerformingTypes = ["apparel", "beauty", "electronics", "accessories"];
    if (highPerformingTypes.some(t => product.product_type!.toLowerCase().includes(t))) {
      score += 10;
      reasonTags.push("High-demand category");
    }
  }

  // Cap score at 100
  score = Math.min(100, score);

  return { score, reasonTags };
}

/**
 * Run performance scoring for all products in a store
 */
export async function runPerformanceScoring(
  db: Database,
  storeId: string
): Promise<PerformanceScoringResult> {
  const result: PerformanceScoringResult = {
    productsScored: 0,
    topPerformers: [],
    errors: [],
  };

  try {
    const products = await db.getProductsByStore(storeId);

    for (const product of products) {
      try {
        const { score, reasonTags } = calculatePerformanceScoreWithTags(product);
        await db.updateProductPerformanceScore(product.id, score, reasonTags);
        result.productsScored++;

        if (score >= 70) {
          result.topPerformers.push(product.id);
        }
      } catch (error) {
        result.errors.push(`Failed to score ${product.id}: ${error}`);
      }
    }
  } catch (error) {
    result.errors.push(`Failed to fetch products: ${error}`);
  }

  return result;
}

/**
 * Check if we can generate an ad for a product based on guardrails
 */
export async function canGenerateForProduct(
  db: Database,
  storeId: string,
  productId: string
): Promise<{ allowed: boolean; reason?: string }> {
  const settings = await db.getAutopilotSettings(storeId);
  if (!settings) {
    return { allowed: true }; // No settings = allow all
  }

  // Check weekly store limit
  const weeklyCount = await db.getWeeklyGenerationCount(storeId);
  if (weeklyCount >= settings.max_ads_per_week) {
    return { allowed: false, reason: "Weekly store limit reached" };
  }

  // Check weekly product limit
  const productWeeklyCount = await db.getWeeklyGenerationCountForProduct(storeId, productId);
  if (productWeeklyCount >= settings.max_ads_per_product_per_week) {
    return { allowed: false, reason: "Weekly product limit reached" };
  }

  // Check min days between same product
  const recentGenerations = await db.getRecentGenerationsForProduct(
    storeId,
    productId,
    settings.min_days_between_same_product
  );
  if (recentGenerations.length > 0) {
    return { allowed: false, reason: "Min days between generations not met" };
  }

  return { allowed: true };
}

/**
 * Run hybrid autopilot generation
 * Generates ads for top-performing autopilot-enabled products
 * Ads land in inbox (not auto-approved)
 */
export async function runHybridAutopilot(
  db: Database,
  storeId: string,
  source: "scheduled_autopilot" | "triggered_suggestion" = "scheduled_autopilot",
  openaiApiKey?: string,
  geminiApiKey?: string,
  claidApiKey?: string,
  context?: unknown
): Promise<HybridAutopilotResult> {
  const result: HybridAutopilotResult = {
    adsGenerated: 0,
    productIds: [],
    skipped: [],
    errors: [],
  };

  try {
    // Get autopilot settings
    let settings = await db.getAutopilotSettings(storeId);
    if (!settings) {
      settings = await db.upsertAutopilotSettings(storeId, {});
    }

    // Check if autopilot is enabled
    if (settings.generation_mode === "manual") {
      console.log("[HybridAutopilot] Manual mode - skipping");
      return result;
    }

    // Get autopilot-enabled products sorted by performance score
    const products = await db.getAutopilotEnabledProducts(storeId);

    if (products.length === 0) {
      console.log("[HybridAutopilot] No autopilot-enabled products");
      return result;
    }

    console.log(`[HybridAutopilot] Processing ${products.length} autopilot-enabled products`);

    // Process each product
    for (const product of products) {
      const canGenerate = await canGenerateForProduct(db, storeId, product.id);

      if (!canGenerate.allowed) {
        result.skipped.push({
          productId: product.id,
          reason: canGenerate.reason || "Unknown",
        });
        continue;
      }

      try {
        // Trigger the 3-variant generation pipeline for A/B testing
        // Creates 3 ads with different copy angles: benefit, feature, emotion
        const { createThreeVariantAds } = await import("~/models/ad.server");
        const variantResult = await createThreeVariantAds(db, product.id, storeId, {
          runAsync: true,
          openaiApiKey,
          geminiApiKey,
          claidApiKey,
          context,
        });

        // Log the generation for each variant
        for (const adId of variantResult.adIds) {
          await db.logAutopilotGeneration(storeId, product.id, adId, source);
        }

        // Update result with the 3 variant ads
        result.adsGenerated += variantResult.adIds.length;
        result.productIds.push(product.id);

        console.log(`[HybridAutopilot] Queued 3-variant ad generation for ${product.title}`);
        console.log(`[HybridAutopilot] Test order: ${variantResult.suggestedOrder.join(" → ")}`);
      } catch (error) {
        result.errors.push(`Failed to generate for ${product.id}: ${error}`);
      }
    }
  } catch (error) {
    result.errors.push(`Hybrid autopilot failed: ${error}`);
  }

  console.log(`[HybridAutopilot] Complete: ${result.adsGenerated} ads queued`);
  return result;
}

/**
 * Trigger suggestion for a specific product
 * Used when a product's score changes significantly
 */
export async function triggerProductSuggestion(
  db: Database,
  storeId: string,
  productId: string,
  openaiApiKey?: string,
  geminiApiKey?: string,
  claidApiKey?: string,
  context?: unknown
): Promise<{ success: boolean; adId?: string; error?: string }> {
  try {
    const settings = await db.getAutopilotSettings(storeId);
    if (!settings || settings.generation_mode === "manual") {
      return { success: false, error: "Autopilot not enabled" };
    }

    const canGenerate = await canGenerateForProduct(db, storeId, productId);
    if (!canGenerate.allowed) {
      return { success: false, error: canGenerate.reason };
    }

    const product = await db.getProductById(productId);
    if (!product) {
      return { success: false, error: "Product not found" };
    }

    // Trigger 3-variant generation for A/B testing
    // Creates 3 ads with different copy angles: benefit, feature, emotion
    const { createThreeVariantAds } = await import("~/models/ad.server");
    const variantResult = await createThreeVariantAds(db, productId, storeId, {
      runAsync: true,
      openaiApiKey,
      geminiApiKey,
      claidApiKey,
      context,
    });

    // Log generation for each variant
    for (const adId of variantResult.adIds) {
      await db.logAutopilotGeneration(storeId, productId, adId, "triggered_suggestion");
    }

    console.log(`[Autopilot] Triggered 3-variant generation for ${product.title}`);
    console.log(`[Autopilot] Test order: ${variantResult.suggestedOrder.join(" → ")}`);

    return { success: true, adId: variantResult.adIds[0] };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
