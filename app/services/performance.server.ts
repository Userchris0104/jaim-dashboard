/**
 * Performance Service (D1 Version)
 *
 * Tracks ad performance and provides insights.
 * Simplified for Cloudflare Workers + D1.
 */

import { Database, type GeneratedAd } from "~/lib/db.server";

export interface AdPerformanceScore {
  adId: string;
  productId: string | null;
  title: string | null;
  overallScore: number;
  metrics: {
    roas: number;
    ctr: number;
    conversionRate: number;
    impressions: number;
    clicks: number;
    spend: number;
    revenue: number;
  };
  status: "winner" | "testing" | "underperformer" | "no_data";
  recommendation: "scale" | "continue" | "pause" | "review";
}

export interface ProductPerformanceSummary {
  productId: string;
  productTitle: string;
  totalVariations: number;
  winningAdId: string | null;
  averageRoas: number;
  bestRoas: number;
  totalSpend: number;
  totalRevenue: number;
  status: "has_winner" | "testing" | "needs_attention" | "no_data";
}

/**
 * Generate performance insights for the merchant
 */
export async function generatePerformanceInsights(
  db: Database,
  storeId: string
): Promise<{
  topPerformers: Array<{ adId: string; productTitle: string; roas: number }>;
  needsAttention: Array<{ adId: string; productTitle: string; reason: string }>;
  suggestions: string[];
  overallHealth: "excellent" | "good" | "fair" | "poor";
}> {
  // Get ads for the store
  const ads = await db.getAdsByStore(storeId, 50);

  if (ads.length === 0) {
    return {
      topPerformers: [],
      needsAttention: [],
      suggestions: ["Sync your products to start generating ads automatically"],
      overallHealth: "fair",
    };
  }

  // For now return basic insights - metrics would come from ad platforms
  const readyAds = ads.filter((a) => a.status === "VIDEO_READY" || a.status === "PUBLISHED");
  const failedAds = ads.filter((a) => a.status === "FAILED");
  const pendingAds = ads.filter((a) => a.status === "DRAFT" || a.status === "GENERATING_SCRIPT" || a.status === "GENERATING_VIDEO");

  const suggestions: string[] = [];

  if (readyAds.length > 0) {
    suggestions.push(`${readyAds.length} ads ready for publishing`);
  }
  if (failedAds.length > 0) {
    suggestions.push(`${failedAds.length} ads need attention - check for errors`);
  }
  if (pendingAds.length > 0) {
    suggestions.push(`${pendingAds.length} ads currently generating`);
  }
  if (ads.length === 0) {
    suggestions.push("Sync your products to start generating ads automatically");
  }

  let overallHealth: "excellent" | "good" | "fair" | "poor" = "fair";
  const successRate = ads.length > 0 ? readyAds.length / ads.length : 0;
  if (successRate >= 0.8) overallHealth = "excellent";
  else if (successRate >= 0.6) overallHealth = "good";
  else if (successRate < 0.3 && ads.length > 0) overallHealth = "poor";

  return {
    topPerformers: readyAds.slice(0, 5).map((ad) => ({
      adId: ad.id,
      productTitle: ad.title || "Untitled",
      roas: 0, // Would come from metrics
    })),
    needsAttention: failedAds.slice(0, 5).map((ad) => ({
      adId: ad.id,
      productTitle: ad.title || "Untitled",
      reason: ad.error_message || "Generation failed",
    })),
    suggestions,
    overallHealth,
  };
}

/**
 * Get store performance summary
 */
export async function getStorePerformanceSummary(
  db: Database,
  storeId: string
): Promise<{
  totalAds: number;
  readyAds: number;
  failedAds: number;
  pendingAds: number;
}> {
  const counts = await db.getAdCountsByStatus(storeId);

  return {
    totalAds: Object.values(counts).reduce((sum, c) => sum + c, 0),
    readyAds: (counts["VIDEO_READY"] || 0) + (counts["PUBLISHED"] || 0),
    failedAds: counts["FAILED"] || 0,
    pendingAds: (counts["DRAFT"] || 0) + (counts["GENERATING_SCRIPT"] || 0) + (counts["SCRIPT_READY"] || 0) + (counts["GENERATING_VIDEO"] || 0),
  };
}
