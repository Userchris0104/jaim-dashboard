/**
 * API Route: Cron Metrics Sync
 *
 * POST /api/cron/metrics-sync
 * Syncs performance metrics from Meta Ads API for all active stores
 *
 * Should be scheduled to run every 6 hours
 */

import type { Route } from "./+types/api.cron.metrics-sync";
import { getDB } from "~/lib/db.server";
import { syncStoreMetrics, syncAllStoreMetrics, syncMockMetrics } from "~/services/metrics-sync.server";

interface CloudflareEnv {
  DB: D1Database;
}

/**
 * POST: Trigger metrics sync for all stores or a specific store
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  // Optional: Add a secret key for external cron services
  const url = new URL(request.url);
  const cronSecret = url.searchParams.get("secret");
  const expectedSecret = "jaim-cron-2024";

  if (cronSecret !== expectedSecret) {
    // Allow session-based auth as fallback
    const sessionCookie = request.headers.get("Cookie");
    if (!sessionCookie?.includes("jaim_session")) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const env = (context as unknown as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;
  const db = getDB(context as { cloudflare: { env: { DB: D1Database } } });

  // Check for specific store or mock mode
  const body = await request.json().catch(() => ({})) as { storeId?: string; mock?: boolean };

  console.log(`[MetricsCron] Sync triggered at ${new Date().toISOString()}`);

  try {
    if (body.storeId) {
      // Sync specific store
      const result = body.mock
        ? await syncMockMetrics(db, body.storeId)
        : await syncStoreMetrics(db, body.storeId, env);

      return Response.json({
        success: true,
        message: `Synced ${result.synced} ads for store`,
        result,
      });
    }

    // Sync all stores
    const results = await syncAllStoreMetrics(db, env);

    const totalSynced = results.reduce((sum, r) => sum + r.synced, 0);
    const totalErrors = results.reduce((sum, r) => sum + r.errors.length, 0);
    const newWinners = results.flatMap(r => r.newWinners);

    console.log(`[MetricsCron] Completed: ${totalSynced} ads synced, ${newWinners.length} new winners, ${totalErrors} errors`);

    return Response.json({
      success: true,
      message: `Synced ${totalSynced} ads across ${results.length} stores`,
      summary: {
        storesProcessed: results.length,
        totalAdsSynced: totalSynced,
        newWinners: newWinners.length,
        totalErrors,
      },
      results,
    });

  } catch (error) {
    console.error("[MetricsCron] Sync failed:", error);
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : "Sync failed" },
      { status: 500 }
    );
  }
}

/**
 * GET: Check metrics sync status
 */
export async function loader({ context }: Route.LoaderArgs) {
  const env = (context as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;

  try {
    // Get recent sync activity
    const recentSync = await env.DB
      .prepare(`
        SELECT COUNT(*) as count,
               MAX(last_metrics_sync_at) as last_sync
        FROM generated_ads
        WHERE status = 'in_campaign'
          AND last_metrics_sync_at > datetime('now', '-24 hours')
      `)
      .first<{ count: number; last_sync: string }>();

    // Get winning ads count
    const winners = await env.DB
      .prepare(`
        SELECT COUNT(*) as count
        FROM generated_ads
        WHERE is_winning = 1
      `)
      .first<{ count: number }>();

    return Response.json({
      service: "cron-metrics-sync",
      status: "ready",
      schedule: "Every 6 hours",
      stats: {
        adsSyncedLast24h: recentSync?.count || 0,
        lastSyncAt: recentSync?.last_sync || null,
        totalWinningAds: winners?.count || 0,
      },
      endpoints: {
        syncAll: "POST /api/cron/metrics-sync?secret=jaim-cron-2024",
        syncStore: "POST /api/cron/metrics-sync?secret=jaim-cron-2024 with body { storeId: string }",
        mockSync: "POST /api/cron/metrics-sync?secret=jaim-cron-2024 with body { storeId: string, mock: true }",
      },
    });

  } catch {
    return Response.json({
      service: "cron-metrics-sync",
      status: "ready",
      schedule: "Every 6 hours",
    });
  }
}
