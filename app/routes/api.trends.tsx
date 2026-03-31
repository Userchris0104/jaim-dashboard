/**
 * API Route: Trends
 *
 * GET /api/trends?category=skincare&niche=beauty
 * Returns top hooks, CTAs, and format recommendations based on Ad Library analysis.
 * Results are cached for 24 hours.
 */

import type { Route } from "./+types/api.trends";
import { data } from "react-router";
import { getTrendsForNiche, FALLBACK_TRENDS, type TrendAnalysis } from "~/services/adlibrary.server";
import { analyzeTrends, type TrendContext } from "~/services/trends.server";
import { getSeasonalContext, getCurrentQuarter } from "~/services/seasonal.server";

// In-memory cache for trends (24 hours TTL)
interface CacheEntry {
  data: TrendAnalysis & { seasonalContext?: ReturnType<typeof getSeasonalContext> };
  timestamp: number;
}

const trendsCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Get cached trends or fetch fresh data
 */
function getCachedTrends(cacheKey: string): CacheEntry | null {
  const cached = trendsCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached;
  }
  // Remove stale entry
  if (cached) {
    trendsCache.delete(cacheKey);
  }
  return null;
}

/**
 * Store trends in cache
 */
function cacheTrends(cacheKey: string, trendData: TrendAnalysis & { seasonalContext?: ReturnType<typeof getSeasonalContext> }): void {
  trendsCache.set(cacheKey, {
    data: trendData,
    timestamp: Date.now(),
  });
}

/**
 * GET /api/trends
 *
 * Query parameters:
 * - category: Product category (e.g., "skincare", "fashion", "jewelry")
 * - niche: Alias for category
 * - country: Target country (default: "US")
 * - includeSeasonal: Include seasonal context (default: true)
 */
export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category") || url.searchParams.get("niche") || "general";
  const country = url.searchParams.get("country") || "US";
  const includeSeasonal = url.searchParams.get("includeSeasonal") !== "false";

  // Create cache key
  const cacheKey = `${category.toLowerCase()}-${country.toLowerCase()}-${includeSeasonal}`;

  // Check cache first
  const cached = getCachedTrends(cacheKey);
  if (cached) {
    return data({
      success: true,
      source: "cache",
      cachedAt: new Date(cached.timestamp).toISOString(),
      expiresAt: new Date(cached.timestamp + CACHE_TTL_MS).toISOString(),
      ...cached.data,
    });
  }

  try {
    // Get trends from Ad Library fallback data
    const trends = getTrendsForNiche(category);

    // Enhance with seasonal context if requested
    let seasonalContext = null;
    if (includeSeasonal) {
      seasonalContext = getSeasonalContext();
    }

    // Build response
    const response = {
      category: trends.category,
      topHooks: trends.topHooks,
      topCTAs: trends.topCTAs,
      avgAdLength: trends.avgAdLength,
      popularFormats: trends.popularFormats,
      trendingKeywords: trends.trendingKeywords,
      emotionalTones: trends.emotionalTones,
      bestPerformingTimes: trends.bestPerformingTimes,
      demographicInsights: trends.demographicInsights,
      recommendations: trends.recommendations,
      seasonalContext: seasonalContext || undefined,
    };

    // Cache the result
    cacheTrends(cacheKey, response);

    return data({
      success: true,
      source: "fresh",
      cachedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + CACHE_TTL_MS).toISOString(),
      ...response,
    });
  } catch (error) {
    console.error("[API/Trends] Error fetching trends:", error);
    return data(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to fetch trends",
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/trends/analyze
 *
 * Analyze trends using OpenAI for a specific context.
 * Body: { niche: string, country: string, productCategory?: string }
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return data({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const body = await request.json() as {
      niche?: string;
      country?: string;
      productCategory?: string;
      priceRange?: "budget" | "mid" | "premium" | "luxury";
    };

    const trendContext: TrendContext = {
      niche: body.niche || "general",
      country: body.country || "US",
      productCategory: body.productCategory,
      priceRange: body.priceRange,
    };

    // Use the trends service for AI-powered analysis
    const insights = await analyzeTrends(trendContext);

    // Add seasonal context
    const seasonalContext = getSeasonalContext();

    return data({
      success: true,
      insights,
      seasonalContext,
    });
  } catch (error) {
    console.error("[API/Trends] Analysis error:", error);
    return data(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to analyze trends",
      },
      { status: 500 }
    );
  }
}

/**
 * Get available categories
 */
export function getAvailableCategories(): string[] {
  return Object.keys(FALLBACK_TRENDS);
}
