/**
 * API Route: Storage Management
 *
 * GET /api/storage - Check storage stats
 * POST /api/storage - Run cleanup
 */

import type { Route } from "./+types/api.storage";
import {
  getStorageStats,
  cleanupOldImages,
  STORAGE_LIMITS,
} from "~/services/r2.server";

/**
 * GET: Check storage usage
 */
export async function loader({ context }: Route.LoaderArgs) {
  try {
    const stats = await getStorageStats(context);

    return Response.json({
      success: true,
      storage: {
        used: {
          bytes: stats.totalBytes,
          mb: (stats.totalBytes / 1024 / 1024).toFixed(2),
          gb: (stats.totalBytes / 1024 / 1024 / 1024).toFixed(3),
        },
        limit: {
          bytes: STORAGE_LIMITS.MAX_TOTAL_STORAGE_BYTES,
          gb: (STORAGE_LIMITS.MAX_TOTAL_STORAGE_BYTES / 1024 / 1024 / 1024).toFixed(0),
        },
        percentUsed: stats.percentUsed.toFixed(1),
        totalFiles: stats.totalFiles,
        isNearLimit: stats.isNearLimit,
        byStore: Object.entries(stats.byStore).map(([storeId, data]) => ({
          storeId,
          files: data.files,
          mb: (data.bytes / 1024 / 1024).toFixed(2),
        })),
      },
      limits: {
        maxImageSizeKB: STORAGE_LIMITS.MAX_IMAGE_SIZE_BYTES / 1024,
        maxImagesPerStore: STORAGE_LIMITS.MAX_IMAGES_PER_STORE,
        cleanupAgeDays: STORAGE_LIMITS.CLEANUP_AGE_DAYS,
      },
    });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : "Failed to get stats" },
      { status: 500 }
    );
  }
}

/**
 * POST: Run cleanup (delete images older than 30 days)
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  // Simple auth check
  const url = new URL(request.url);
  const secret = url.searchParams.get("secret");
  if (secret !== "jaim-cron-2024") {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    console.log("[Storage] Running cleanup...");

    // Get stats before cleanup
    const beforeStats = await getStorageStats(context);

    // Run cleanup
    const result = await cleanupOldImages(context);

    // Get stats after cleanup
    const afterStats = await getStorageStats(context);

    return Response.json({
      success: true,
      cleanup: {
        deleted: result.deleted,
        freedMB: (result.freedBytes / 1024 / 1024).toFixed(2),
        errors: result.errors,
      },
      before: {
        files: beforeStats.totalFiles,
        mb: (beforeStats.totalBytes / 1024 / 1024).toFixed(2),
        percentUsed: beforeStats.percentUsed.toFixed(1),
      },
      after: {
        files: afterStats.totalFiles,
        mb: (afterStats.totalBytes / 1024 / 1024).toFixed(2),
        percentUsed: afterStats.percentUsed.toFixed(1),
      },
    });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : "Cleanup failed" },
      { status: 500 }
    );
  }
}
