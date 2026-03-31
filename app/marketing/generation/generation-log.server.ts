/**
 * Generation Log Service
 *
 * Prevents same product × strategy × format combination within 14 days.
 * This is critical for preventing ad fatigue from repetitive creatives.
 *
 * Key functions:
 * - isGenerationAllowed() - Check if a combination can be generated
 * - logGeneration() - Record a new generation
 * - getRecentGenerations() - Get history for a product
 * - suggestAlternativeStrategies() - Get available strategies when blocked
 * - cleanupExpiredLogs() - Remove old entries (called by cron)
 *
 * Deduplication window: 14 days (configurable)
 */

import type { D1Database } from "@cloudflare/workers-types";
import type {
  CreativeStrategy,
  PlatformFormat,
  ProductCreativeIntelligence,
  BrandTone,
  PriceColorTier,
} from "./prompts.server";

// =============================================================================
// CONFIGURATION
// =============================================================================

/**
 * Deduplication window in days.
 * Same product × strategy × format cannot be regenerated within this period.
 */
export const DEDUP_WINDOW_DAYS = 14;

/**
 * All available creative strategies for fallback suggestions
 */
export const ALL_STRATEGIES: CreativeStrategy[] = [
  "specs_focused",
  "emotion_lifestyle",
  "hands_only",
  "clean_product",
  "styled_product",
  "ugc_discovery",
  "ugc_aspirational",
  "ugc_relatable",
  "scroll_stopper",
];

/**
 * All available platform formats
 */
export const ALL_FORMATS: PlatformFormat[] = [
  "square",
  "portrait",
  "story",
  "tiktok",
  "landscape",
];

// =============================================================================
// TYPES
// =============================================================================

export interface GenerationLogEntry {
  id?: number;
  store_id: string;
  product_id: string;
  creative_strategy: CreativeStrategy;
  platform_format: PlatformFormat;
  human_presence?: "none" | "hands" | "model";
  ad_id: string;
  brand_tone?: BrandTone;
  color_tier?: PriceColorTier;
  ci_scores?: ProductCreativeIntelligence;
  created_at?: string;
  expires_at?: string;
}

export interface GenerationCheckResult {
  allowed: boolean;
  reason?: string;
  existing_ad_id?: string;
  days_until_available?: number;
  suggested_alternatives?: CreativeStrategy[];
}

export interface RecentGeneration {
  creative_strategy: CreativeStrategy;
  platform_format: PlatformFormat;
  human_presence?: string;
  ad_id: string;
  created_at: string;
  expires_at: string;
  days_until_available: number;
}

export interface AvailableStrategy {
  strategy: CreativeStrategy;
  format: PlatformFormat;
  priority: number; // Lower = better match for product
  reason: string;
}

// =============================================================================
// CORE FUNCTIONS
// =============================================================================

/**
 * Check if a generation is allowed for the given combination.
 *
 * Returns allowed: true if the combination hasn't been generated in the last 14 days.
 * If blocked, returns suggested alternatives.
 *
 * @param db - D1 database instance
 * @param productId - Product ID
 * @param strategy - Creative strategy to check
 * @param format - Platform format to check
 * @returns Check result with alternatives if blocked
 */
export async function isGenerationAllowed(
  db: D1Database,
  productId: string,
  strategy: CreativeStrategy,
  format: PlatformFormat
): Promise<GenerationCheckResult> {
  const now = new Date().toISOString();

  // Check for existing non-expired entry
  const existing = await db
    .prepare(
      `SELECT ad_id, created_at, expires_at,
              CAST((julianday(expires_at) - julianday(?)) AS INTEGER) as days_until_available
       FROM generation_log
       WHERE product_id = ?
         AND creative_strategy = ?
         AND platform_format = ?
         AND expires_at > ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .bind(now, productId, strategy, format, now)
    .first<{
      ad_id: string;
      created_at: string;
      expires_at: string;
      days_until_available: number;
    }>();

  if (existing) {
    // Blocked - get alternatives
    const alternatives = await suggestAlternativeStrategies(
      db,
      productId,
      format,
      5
    );

    return {
      allowed: false,
      reason: `This product × strategy × format was generated ${existing.days_until_available} days ago. Available again in ${existing.days_until_available} days.`,
      existing_ad_id: existing.ad_id,
      days_until_available: existing.days_until_available,
      suggested_alternatives: alternatives.map((a) => a.strategy),
    };
  }

  return { allowed: true };
}

/**
 * Log a new generation to prevent duplicate combinations.
 *
 * @param db - D1 database instance
 * @param entry - Generation log entry
 */
export async function logGeneration(
  db: D1Database,
  entry: GenerationLogEntry
): Promise<void> {
  const now = new Date();
  const createdAt = now.toISOString();

  // Calculate expiration date (14 days from now)
  const expiresAt = new Date(now);
  expiresAt.setDate(expiresAt.getDate() + DEDUP_WINDOW_DAYS);
  const expiresAtStr = expiresAt.toISOString();

  await db
    .prepare(
      `INSERT INTO generation_log (
        store_id, product_id, creative_strategy, platform_format,
        human_presence, ad_id, brand_tone, color_tier, ci_scores,
        created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(store_id, product_id, creative_strategy, platform_format, ad_id)
      DO UPDATE SET
        human_presence = excluded.human_presence,
        brand_tone = excluded.brand_tone,
        color_tier = excluded.color_tier,
        ci_scores = excluded.ci_scores,
        created_at = excluded.created_at,
        expires_at = excluded.expires_at`
    )
    .bind(
      entry.store_id,
      entry.product_id,
      entry.creative_strategy,
      entry.platform_format,
      entry.human_presence || null,
      entry.ad_id,
      entry.brand_tone || null,
      entry.color_tier || null,
      entry.ci_scores ? JSON.stringify(entry.ci_scores) : null,
      createdAt,
      expiresAtStr
    )
    .run();

  console.log(
    `[GenerationLog] Logged: ${entry.product_id} × ${entry.creative_strategy} × ${entry.platform_format} (expires: ${expiresAtStr})`
  );
}

/**
 * Get recent generations for a product.
 *
 * @param db - D1 database instance
 * @param productId - Product ID
 * @param includeExpired - Whether to include expired entries
 * @param limit - Maximum entries to return
 * @returns Recent generation entries
 */
export async function getRecentGenerations(
  db: D1Database,
  productId: string,
  includeExpired: boolean = false,
  limit: number = 20
): Promise<RecentGeneration[]> {
  const now = new Date().toISOString();

  const query = includeExpired
    ? `SELECT creative_strategy, platform_format, human_presence, ad_id,
              created_at, expires_at,
              MAX(0, CAST((julianday(expires_at) - julianday(?)) AS INTEGER)) as days_until_available
       FROM generation_log
       WHERE product_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    : `SELECT creative_strategy, platform_format, human_presence, ad_id,
              created_at, expires_at,
              CAST((julianday(expires_at) - julianday(?)) AS INTEGER) as days_until_available
       FROM generation_log
       WHERE product_id = ? AND expires_at > ?
       ORDER BY created_at DESC
       LIMIT ?`;

  const bindings = includeExpired
    ? [now, productId, limit]
    : [now, productId, now, limit];

  const result = await db
    .prepare(query)
    .bind(...bindings)
    .all<{
      creative_strategy: string;
      platform_format: string;
      human_presence: string | null;
      ad_id: string;
      created_at: string;
      expires_at: string;
      days_until_available: number;
    }>();

  return (result.results || []).map((row) => ({
    creative_strategy: row.creative_strategy as CreativeStrategy,
    platform_format: row.platform_format as PlatformFormat,
    human_presence: row.human_presence || undefined,
    ad_id: row.ad_id,
    created_at: row.created_at,
    expires_at: row.expires_at,
    days_until_available: row.days_until_available,
  }));
}

/**
 * Suggest alternative strategies that haven't been used recently.
 *
 * Prioritizes strategies based on product category and CI scores if available.
 *
 * @param db - D1 database instance
 * @param productId - Product ID
 * @param format - Platform format to check (defaults to portrait)
 * @param limit - Maximum suggestions to return
 * @param ciScores - Optional CI scores for prioritization
 * @returns Available strategies with priority scores
 */
export async function suggestAlternativeStrategies(
  db: D1Database,
  productId: string,
  format: PlatformFormat = "portrait",
  limit: number = 5,
  ciScores?: ProductCreativeIntelligence
): Promise<AvailableStrategy[]> {
  const now = new Date().toISOString();

  // Get blocked strategies for this product × format
  const blocked = await db
    .prepare(
      `SELECT creative_strategy
       FROM generation_log
       WHERE product_id = ? AND platform_format = ? AND expires_at > ?`
    )
    .bind(productId, format, now)
    .all<{ creative_strategy: string }>();

  const blockedStrategies = new Set(
    (blocked.results || []).map((r) => r.creative_strategy)
  );

  // Filter to available strategies
  const available = ALL_STRATEGIES.filter((s) => !blockedStrategies.has(s));

  if (available.length === 0) {
    // All strategies blocked - return empty (caller should try different format)
    return [];
  }

  // Prioritize based on CI scores if provided
  const prioritized: AvailableStrategy[] = available.map((strategy) => {
    let priority = 50; // Default middle priority
    let reason = "Available for generation";

    if (ciScores) {
      // Adjust priority based on CI scores
      switch (strategy) {
        case "specs_focused":
          priority = ciScores.specsScore >= 75 ? 10 : 70;
          reason =
            ciScores.specsScore >= 75
              ? "Recommended: High specs score"
              : "May not suit product";
          break;
        case "emotion_lifestyle":
          priority = ciScores.humanScore >= 65 ? 15 : 60;
          reason =
            ciScores.humanScore >= 65
              ? "Recommended: High human score"
              : "Available alternative";
          break;
        case "hands_only":
          priority =
            ciScores.humanScore >= 40 && ciScores.humanScore < 65 ? 20 : 55;
          reason =
            ciScores.humanScore >= 40 && ciScores.humanScore < 65
              ? "Recommended: Medium human score"
              : "Available alternative";
          break;
        case "styled_product":
          priority = ciScores.sceneScore >= 50 ? 25 : 50;
          reason =
            ciScores.sceneScore >= 50
              ? "Recommended: High scene score"
              : "Available alternative";
          break;
        case "clean_product":
          priority = ciScores.humanScore < 40 ? 20 : 60;
          reason =
            ciScores.humanScore < 40
              ? "Recommended: Low human score"
              : "Available alternative";
          break;
        case "ugc_discovery":
        case "ugc_aspirational":
        case "ugc_relatable":
          priority = ciScores.ugcScore >= 60 ? 30 : 65;
          reason =
            ciScores.ugcScore >= 60
              ? "Recommended: High UGC score"
              : "Available alternative";
          break;
        case "scroll_stopper":
          priority = 40; // Always a good fallback
          reason = "Pattern interruption option";
          break;
      }
    }

    return { strategy, format, priority, reason };
  });

  // Sort by priority (lower = better)
  prioritized.sort((a, b) => a.priority - b.priority);

  return prioritized.slice(0, limit);
}

/**
 * Get all blocked combinations for a product.
 *
 * Useful for showing the user what's been generated recently.
 *
 * @param db - D1 database instance
 * @param productId - Product ID
 * @returns Map of format -> blocked strategies
 */
export async function getBlockedCombinations(
  db: D1Database,
  productId: string
): Promise<Map<PlatformFormat, Set<CreativeStrategy>>> {
  const now = new Date().toISOString();

  const result = await db
    .prepare(
      `SELECT creative_strategy, platform_format
       FROM generation_log
       WHERE product_id = ? AND expires_at > ?`
    )
    .bind(productId, now)
    .all<{ creative_strategy: string; platform_format: string }>();

  const blocked = new Map<PlatformFormat, Set<CreativeStrategy>>();

  for (const row of result.results || []) {
    const format = row.platform_format as PlatformFormat;
    const strategy = row.creative_strategy as CreativeStrategy;

    if (!blocked.has(format)) {
      blocked.set(format, new Set());
    }
    blocked.get(format)!.add(strategy);
  }

  return blocked;
}

/**
 * Check if any combination is available for a product.
 *
 * Useful for determining if a product can have new ads generated.
 *
 * @param db - D1 database instance
 * @param productId - Product ID
 * @param format - Optional specific format to check
 * @returns Whether generation is possible
 */
export async function hasAvailableCombinations(
  db: D1Database,
  productId: string,
  format?: PlatformFormat
): Promise<boolean> {
  const blocked = await getBlockedCombinations(db, productId);

  if (format) {
    const blockedStrategies = blocked.get(format) || new Set();
    return blockedStrategies.size < ALL_STRATEGIES.length;
  }

  // Check all formats
  for (const fmt of ALL_FORMATS) {
    const blockedStrategies = blocked.get(fmt) || new Set();
    if (blockedStrategies.size < ALL_STRATEGIES.length) {
      return true;
    }
  }

  return false;
}

/**
 * Find the best available combination for a product.
 *
 * Used when auto-generating to pick the optimal strategy that hasn't been used.
 *
 * @param db - D1 database instance
 * @param productId - Product ID
 * @param preferredFormat - Preferred format (defaults to portrait for Meta)
 * @param ciScores - CI scores for prioritization
 * @param preferredStrategies - Optional list of preferred strategies to try first
 * @returns Best available combination or null if all blocked
 */
export async function findBestAvailableCombination(
  db: D1Database,
  productId: string,
  preferredFormat: PlatformFormat = "portrait",
  ciScores?: ProductCreativeIntelligence,
  preferredStrategies?: CreativeStrategy[]
): Promise<{ strategy: CreativeStrategy; format: PlatformFormat } | null> {
  // First try preferred format
  const alternatives = await suggestAlternativeStrategies(
    db,
    productId,
    preferredFormat,
    ALL_STRATEGIES.length,
    ciScores
  );

  if (alternatives.length > 0) {
    // If preferred strategies provided, try those first
    if (preferredStrategies && preferredStrategies.length > 0) {
      for (const preferred of preferredStrategies) {
        const match = alternatives.find((a) => a.strategy === preferred);
        if (match) {
          return { strategy: match.strategy, format: preferredFormat };
        }
      }
    }
    // Otherwise return top priority
    return { strategy: alternatives[0].strategy, format: preferredFormat };
  }

  // Try other formats
  for (const format of ALL_FORMATS) {
    if (format === preferredFormat) continue;

    const altFormatStrategies = await suggestAlternativeStrategies(
      db,
      productId,
      format,
      1,
      ciScores
    );

    if (altFormatStrategies.length > 0) {
      return { strategy: altFormatStrategies[0].strategy, format };
    }
  }

  // All combinations blocked
  return null;
}

// =============================================================================
// CLEANUP & MAINTENANCE
// =============================================================================

/**
 * Clean up expired log entries.
 *
 * Should be called by cron job (e.g., weekly).
 * Keeps the table size manageable while preserving history.
 *
 * @param db - D1 database instance
 * @param keepDays - Keep expired entries for this many additional days (for analytics)
 * @returns Number of entries deleted
 */
export async function cleanupExpiredLogs(
  db: D1Database,
  keepDays: number = 30
): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - keepDays);
  const cutoffStr = cutoff.toISOString();

  const result = await db
    .prepare(`DELETE FROM generation_log WHERE expires_at < ?`)
    .bind(cutoffStr)
    .run();

  const deleted = result.meta?.changes || 0;
  console.log(`[GenerationLog] Cleanup: deleted ${deleted} expired entries`);

  return deleted;
}

/**
 * Get generation statistics for a store.
 *
 * Useful for analytics and understanding generation patterns.
 *
 * @param db - D1 database instance
 * @param storeId - Store ID
 * @param days - Look back period in days
 * @returns Statistics object
 */
export async function getGenerationStats(
  db: D1Database,
  storeId: string,
  days: number = 30
): Promise<{
  total_generations: number;
  unique_products: number;
  strategy_distribution: Record<string, number>;
  format_distribution: Record<string, number>;
  blocked_count: number;
}> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffStr = cutoff.toISOString();
  const now = new Date().toISOString();

  // Total generations
  const totalResult = await db
    .prepare(
      `SELECT COUNT(*) as count FROM generation_log
       WHERE store_id = ? AND created_at >= ?`
    )
    .bind(storeId, cutoffStr)
    .first<{ count: number }>();

  // Unique products
  const uniqueResult = await db
    .prepare(
      `SELECT COUNT(DISTINCT product_id) as count FROM generation_log
       WHERE store_id = ? AND created_at >= ?`
    )
    .bind(storeId, cutoffStr)
    .first<{ count: number }>();

  // Strategy distribution
  const strategyResult = await db
    .prepare(
      `SELECT creative_strategy, COUNT(*) as count FROM generation_log
       WHERE store_id = ? AND created_at >= ?
       GROUP BY creative_strategy`
    )
    .bind(storeId, cutoffStr)
    .all<{ creative_strategy: string; count: number }>();

  // Format distribution
  const formatResult = await db
    .prepare(
      `SELECT platform_format, COUNT(*) as count FROM generation_log
       WHERE store_id = ? AND created_at >= ?
       GROUP BY platform_format`
    )
    .bind(storeId, cutoffStr)
    .all<{ platform_format: string; count: number }>();

  // Currently blocked count
  const blockedResult = await db
    .prepare(
      `SELECT COUNT(*) as count FROM generation_log
       WHERE store_id = ? AND expires_at > ?`
    )
    .bind(storeId, now)
    .first<{ count: number }>();

  const strategyDist: Record<string, number> = {};
  for (const row of strategyResult.results || []) {
    strategyDist[row.creative_strategy] = row.count;
  }

  const formatDist: Record<string, number> = {};
  for (const row of formatResult.results || []) {
    formatDist[row.platform_format] = row.count;
  }

  return {
    total_generations: totalResult?.count || 0,
    unique_products: uniqueResult?.count || 0,
    strategy_distribution: strategyDist,
    format_distribution: formatDist,
    blocked_count: blockedResult?.count || 0,
  };
}
