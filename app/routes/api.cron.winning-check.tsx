/**
 * API Route: Cron - Winning Ad Check
 *
 * Scheduled endpoint that:
 * 1. Syncs metrics from Meta for in_campaign ads
 * 2. Calculates performance scores
 * 3. Detects winning ads
 * 4. Triggers variation generation for winners
 *
 * Can be triggered by:
 * - Cloudflare Cron Triggers (production)
 * - Manual call for testing
 */

import type { Route } from "./+types/api.cron.winning-check";
import { data } from "react-router";
import { getDB } from "~/lib/db.server";
import {
  syncStoreMetrics,
  syncMockMetrics,
} from "~/services/metrics-sync.server";
import {
  getOrCreateConfig,
  getWinningAdsNeedingVariations,
} from "~/services/winning-variations.server";
import { generateWinningAdVariations } from "~/models/ad.server";

interface CloudflareEnv {
  DB: D1Database;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const storeId = url.searchParams.get("store_id");
  const useMock = url.searchParams.get("mock") === "true";
  const generateVariations = url.searchParams.get("generate") !== "false";

  if (!storeId) {
    return data({ error: "store_id is required" }, { status: 400 });
  }

  try {
    const db = getDB(context);
    const env = context.cloudflare.env as CloudflareEnv;

    // Step 1: Sync metrics
    console.log(`[WinningCheck] Starting metrics sync for store: ${storeId}`);

    let syncResult;
    if (useMock) {
      // Use mock metrics for development
      syncResult = await syncMockMetrics(db, storeId);
    } else {
      // Sync real metrics from Meta
      syncResult = await syncStoreMetrics(db, storeId, env);
    }

    console.log(`[WinningCheck] Sync complete: ${syncResult.synced} ads synced, ${syncResult.newWinners.length} new winners`);

    // Step 2: Check for ads needing variations
    const config = await getOrCreateConfig(db, storeId);
    const adsNeedingVariations = await getWinningAdsNeedingVariations(db, storeId, config);

    console.log(`[WinningCheck] ${adsNeedingVariations.length} winning ads need variations`);

    // Step 3: Generate variations (if enabled)
    const variationsGenerated: Array<{ parentAdId: string; variationIds: string[] }> = [];

    if (generateVariations && config.autoGenerateEnabled && adsNeedingVariations.length > 0) {
      for (const winningAd of adsNeedingVariations) {
        try {
          console.log(`[WinningCheck] Generating variations for winning ad: ${winningAd.id}`);

          const results = await generateWinningAdVariations(db, winningAd.id, {
            openaiApiKey: env.OPENAI_API_KEY,
            geminiApiKey: env.GEMINI_API_KEY,
            context,
          });

          variationsGenerated.push({
            parentAdId: winningAd.id,
            variationIds: results.map(r => r.variationId),
          });

          console.log(`[WinningCheck] Generated ${results.length} variations for ad ${winningAd.id}`);
        } catch (varError) {
          console.error(`[WinningCheck] Failed to generate variations for ${winningAd.id}:`, varError);
        }
      }
    }

    return data({
      success: true,
      storeId,
      metrics: {
        synced: syncResult.synced,
        errors: syncResult.errors,
        newWinners: syncResult.newWinners,
      },
      variations: {
        adsNeedingVariations: adsNeedingVariations.length,
        generated: variationsGenerated,
        autoGenerateEnabled: config.autoGenerateEnabled,
      },
    });
  } catch (error) {
    console.error("[WinningCheck] Error:", error);
    return data(
      {
        error: error instanceof Error ? error.message : "Failed to run winning check",
      },
      { status: 500 }
    );
  }
}

/**
 * POST endpoint for manual trigger
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return data({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const body = await request.json();
    const { storeId, useMock = false, generateVariations = true } = body;

    if (!storeId) {
      return data({ error: "storeId is required" }, { status: 400 });
    }

    const db = getDB(context);
    const env = context.cloudflare.env as CloudflareEnv;

    // Sync metrics
    let syncResult;
    if (useMock) {
      syncResult = await syncMockMetrics(db, storeId);
    } else {
      syncResult = await syncStoreMetrics(db, storeId, env);
    }

    // Check for ads needing variations
    const config = await getOrCreateConfig(db, storeId);
    const adsNeedingVariations = await getWinningAdsNeedingVariations(db, storeId, config);

    // Generate variations if requested
    const variationsGenerated: Array<{ parentAdId: string; variationIds: string[] }> = [];

    if (generateVariations && config.autoGenerateEnabled) {
      for (const winningAd of adsNeedingVariations) {
        try {
          const results = await generateWinningAdVariations(db, winningAd.id, {
            openaiApiKey: env.OPENAI_API_KEY,
            geminiApiKey: env.GEMINI_API_KEY,
            context,
          });

          variationsGenerated.push({
            parentAdId: winningAd.id,
            variationIds: results.map(r => r.variationId),
          });
        } catch (varError) {
          console.error(`Failed to generate variations for ${winningAd.id}:`, varError);
        }
      }
    }

    return data({
      success: true,
      storeId,
      metrics: {
        synced: syncResult.synced,
        errors: syncResult.errors,
        newWinners: syncResult.newWinners,
      },
      variations: {
        adsNeedingVariations: adsNeedingVariations.length,
        generated: variationsGenerated,
      },
    });
  } catch (error) {
    console.error("Error in winning check action:", error);
    return data(
      {
        error: error instanceof Error ? error.message : "Failed to run winning check",
      },
      { status: 500 }
    );
  }
}
