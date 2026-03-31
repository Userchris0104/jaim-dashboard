/**
 * Cloudflare R2 Storage Service
 *
 * Handles all file storage for generated ads:
 * - Images (static ads)
 * - Videos (animated + UGC)
 * - Thumbnails
 *
 * Falls back to local file storage in development when R2 isn't available.
 *
 * STORAGE LIMITS (to stay within 10GB free tier):
 * - Max image size: 500KB
 * - Max images per store: 500
 * - Auto-cleanup: Images older than 30 days
 */

import { writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

// ============================================================================
// Storage Limits Configuration
// ============================================================================

const STORAGE_LIMITS = {
  MAX_IMAGE_SIZE_BYTES: 5 * 1024 * 1024,  // 5MB per image (Gemini generates large images)
  MAX_IMAGES_PER_STORE: 500,              // Max 500 images per store
  MAX_TOTAL_STORAGE_BYTES: 8 * 1024 * 1024 * 1024, // 8GB (leave 2GB buffer)
  CLEANUP_AGE_DAYS: 30,                   // Delete images older than 30 days
  WARN_THRESHOLD_PERCENT: 80,             // Warn at 80% capacity
};

// R2 bucket binding comes from Cloudflare Workers context
export interface R2Context {
  R2: R2Bucket;
}

export interface UploadResult {
  key: string;
  url: string;
  size: number;
  contentType: string;
}

// Check if we're using mock mode (no R2 binding)
export function isUsingMockR2(context: unknown): boolean {
  const ctx = context as { cloudflare?: { env?: R2Context } };
  // In production, R2 binding should be available via context
  const hasR2 = !!ctx?.cloudflare?.env?.R2;
  console.log(`[R2] isUsingMockR2 check - hasR2: ${hasR2}`);
  return !hasR2;
}

// Local storage path for development
const LOCAL_STORAGE_PATH = "./public/generated-ads";

// Get R2 bucket from context
function getR2Bucket(context: unknown): R2Bucket | null {
  const ctx = context as { cloudflare?: { env?: R2Context } };
  return ctx?.cloudflare?.env?.R2 || null;
}

// R2 public domain for serving images (r2.dev subdomain)
const R2_PUBLIC_DOMAIN = "pub-a93b9ae117f6445399fab680378ee0b8.r2.dev";

// Generate public URL for R2 object
function getPublicUrl(key: string): string {
  return `https://${R2_PUBLIC_DOMAIN}/${key}`;
}

// Generate a unique key for storing files
function generateKey(storeId: string, adId: string, type: "image" | "video" | "thumbnail", extension: string): string {
  const timestamp = Date.now();
  return `stores/${storeId}/ads/${adId}/${type}_${timestamp}.${extension}`;
}

/**
 * Upload an image to R2, or local file system in development
 */
export async function uploadImage(
  context: unknown,
  storeId: string,
  adId: string,
  imageData: ArrayBuffer | Uint8Array,
  contentType: string = "image/png"
): Promise<UploadResult> {
  const r2 = getR2Bucket(context);
  const extension = contentType.split("/")[1] || "png";
  const key = generateKey(storeId, adId, "image", extension);
  const fileSize = imageData.byteLength;

  // Check file size limit (500KB max)
  if (fileSize > STORAGE_LIMITS.MAX_IMAGE_SIZE_BYTES) {
    console.warn(`[R2] Image too large: ${(fileSize / 1024).toFixed(1)}KB > ${STORAGE_LIMITS.MAX_IMAGE_SIZE_BYTES / 1024}KB limit`);
    throw new Error(`Image size ${(fileSize / 1024).toFixed(0)}KB exceeds 500KB limit`);
  }

  // Use local storage only if R2 binding is not available
  const useLocalStorage = !r2;
  console.log(`[R2] uploadImage - useLocalStorage: ${useLocalStorage}, hasR2: ${!!r2}`);

  if (useLocalStorage) {
    // Development mode: save to local file system
    console.log("[R2] Using local file storage (no R2 public domain configured)");
    try {
      const filePath = join(LOCAL_STORAGE_PATH, key);
      const dir = dirname(filePath);

      // Create directory if it doesn't exist
      if (!existsSync(dir)) {
        await mkdir(dir, { recursive: true });
      }

      // Write the file
      const uint8Array = imageData instanceof Uint8Array ? imageData : new Uint8Array(imageData);
      await writeFile(filePath, uint8Array);

      console.log("[R2] Local file saved:", filePath);
      return {
        key,
        url: `/generated-ads/${key}`,
        size: uint8Array.byteLength,
        contentType,
      };
    } catch (localError) {
      console.error("[R2] Local file save failed:", localError);
      throw localError;
    }
  }

  try {
    await r2.put(key, imageData, {
      httpMetadata: {
        contentType,
      },
    });

    console.log("[R2] Image uploaded to R2:", key);
    return {
      key,
      url: getPublicUrl(key),
      size: imageData.byteLength,
      contentType,
    };
  } catch (error) {
    console.error("[R2] Error uploading image:", error);
    throw error;
  }
}

/**
 * Upload a video to R2
 */
export async function uploadVideo(
  context: unknown,
  storeId: string,
  adId: string,
  videoData: ArrayBuffer | Uint8Array,
  contentType: string = "video/mp4"
): Promise<UploadResult> {
  const r2 = getR2Bucket(context);
  const extension = contentType.split("/")[1] || "mp4";
  const key = generateKey(storeId, adId, "video", extension);

  if (!r2) {
    console.log("[R2] Mock mode - simulating video upload for:", key);
    return {
      key,
      url: `/mock-assets/${key}`,
      size: videoData.byteLength,
      contentType,
    };
  }

  try {
    await r2.put(key, videoData, {
      httpMetadata: {
        contentType,
      },
    });

    console.log("[R2] Video uploaded:", key);
    return {
      key,
      url: getPublicUrl(key),
      size: videoData.byteLength,
      contentType,
    };
  } catch (error) {
    console.error("[R2] Error uploading video:", error);
    throw error;
  }
}

/**
 * Upload a thumbnail to R2
 */
export async function uploadThumbnail(
  context: unknown,
  storeId: string,
  adId: string,
  imageData: ArrayBuffer | Uint8Array,
  contentType: string = "image/jpeg"
): Promise<UploadResult> {
  const r2 = getR2Bucket(context);
  const extension = contentType.split("/")[1] || "jpg";
  const key = generateKey(storeId, adId, "thumbnail", extension);

  if (!r2) {
    console.log("[R2] Mock mode - simulating thumbnail upload for:", key);
    return {
      key,
      url: `/mock-assets/${key}`,
      size: imageData.byteLength,
      contentType,
    };
  }

  try {
    await r2.put(key, imageData, {
      httpMetadata: {
        contentType,
      },
    });

    console.log("[R2] Thumbnail uploaded:", key);
    return {
      key,
      url: getPublicUrl(key),
      size: imageData.byteLength,
      contentType,
    };
  } catch (error) {
    console.error("[R2] Error uploading thumbnail:", error);
    throw error;
  }
}

/**
 * Upload from URL (fetch and store)
 */
export async function uploadFromUrl(
  context: unknown,
  storeId: string,
  adId: string,
  sourceUrl: string,
  type: "image" | "video" | "thumbnail"
): Promise<UploadResult> {
  try {
    const response = await fetch(sourceUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch: ${response.status}`);
    }

    const contentType = response.headers.get("content-type") ||
      (type === "video" ? "video/mp4" : "image/png");
    const data = await response.arrayBuffer();

    switch (type) {
      case "video":
        return uploadVideo(context, storeId, adId, data, contentType);
      case "thumbnail":
        return uploadThumbnail(context, storeId, adId, data, contentType);
      default:
        return uploadImage(context, storeId, adId, data, contentType);
    }
  } catch (error) {
    console.error("[R2] Error uploading from URL:", error);
    throw error;
  }
}

/**
 * Upload a base64 data URL to R2
 * Converts data:image/png;base64,... to a public URL
 */
export async function uploadBase64Image(
  context: unknown,
  storeId: string,
  adId: string,
  dataUrl: string
): Promise<UploadResult> {
  // Parse the data URL
  const matches = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!matches) {
    throw new Error("Invalid base64 data URL format");
  }

  const contentType = matches[1];
  const base64Data = matches[2];

  // Convert base64 to ArrayBuffer
  const binaryString = atob(base64Data);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  return uploadImage(context, storeId, adId, bytes.buffer, contentType);
}

/**
 * Delete a file from R2
 */
export async function deleteFile(context: unknown, key: string): Promise<void> {
  const r2 = getR2Bucket(context);

  if (!r2) {
    console.log("[R2] Mock mode - simulating delete for:", key);
    return;
  }

  try {
    await r2.delete(key);
    console.log("[R2] File deleted:", key);
  } catch (error) {
    console.error("[R2] Error deleting file:", error);
    throw error;
  }
}

/**
 * Get a file from R2
 */
export async function getFile(context: unknown, key: string): Promise<R2ObjectBody | null> {
  const r2 = getR2Bucket(context);

  if (!r2) {
    console.log("[R2] Mock mode - cannot get file:", key);
    return null;
  }

  try {
    return await r2.get(key);
  } catch (error) {
    console.error("[R2] Error getting file:", error);
    return null;
  }
}

/**
 * List files for an ad
 */
export async function listAdFiles(
  context: unknown,
  storeId: string,
  adId: string
): Promise<string[]> {
  const r2 = getR2Bucket(context);
  const prefix = `stores/${storeId}/ads/${adId}/`;

  if (!r2) {
    console.log("[R2] Mock mode - cannot list files for:", prefix);
    return [];
  }

  try {
    const listed = await r2.list({ prefix });
    return listed.objects.map((obj) => obj.key);
  } catch (error) {
    console.error("[R2] Error listing files:", error);
    return [];
  }
}

// ============================================================================
// Storage Management (Stay within 10GB free tier)
// ============================================================================

export interface StorageStats {
  totalBytes: number;
  totalFiles: number;
  byStore: Record<string, { bytes: number; files: number }>;
  percentUsed: number;
  isNearLimit: boolean;
}

/**
 * Get current storage usage
 */
export async function getStorageStats(context: unknown): Promise<StorageStats> {
  const r2 = getR2Bucket(context);

  if (!r2) {
    return {
      totalBytes: 0,
      totalFiles: 0,
      byStore: {},
      percentUsed: 0,
      isNearLimit: false,
    };
  }

  try {
    const stats: StorageStats = {
      totalBytes: 0,
      totalFiles: 0,
      byStore: {},
      percentUsed: 0,
      isNearLimit: false,
    };

    // List all objects (paginated)
    let cursor: string | undefined;
    do {
      const listed = await r2.list({ cursor, limit: 1000 });

      for (const obj of listed.objects) {
        stats.totalBytes += obj.size;
        stats.totalFiles++;

        // Extract store ID from key: stores/{storeId}/ads/...
        const match = obj.key.match(/^stores\/([^/]+)\//);
        if (match) {
          const storeId = match[1];
          if (!stats.byStore[storeId]) {
            stats.byStore[storeId] = { bytes: 0, files: 0 };
          }
          stats.byStore[storeId].bytes += obj.size;
          stats.byStore[storeId].files++;
        }
      }

      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);

    stats.percentUsed = (stats.totalBytes / STORAGE_LIMITS.MAX_TOTAL_STORAGE_BYTES) * 100;
    stats.isNearLimit = stats.percentUsed >= STORAGE_LIMITS.WARN_THRESHOLD_PERCENT;

    return stats;
  } catch (error) {
    console.error("[R2] Error getting storage stats:", error);
    return {
      totalBytes: 0,
      totalFiles: 0,
      byStore: {},
      percentUsed: 0,
      isNearLimit: false,
    };
  }
}

/**
 * Check if we can upload (within limits)
 */
export async function canUpload(
  context: unknown,
  storeId: string,
  fileSize: number
): Promise<{ allowed: boolean; reason?: string }> {
  // Check file size limit
  if (fileSize > STORAGE_LIMITS.MAX_IMAGE_SIZE_BYTES) {
    return {
      allowed: false,
      reason: `File size ${(fileSize / 1024).toFixed(1)}KB exceeds limit of ${STORAGE_LIMITS.MAX_IMAGE_SIZE_BYTES / 1024}KB`,
    };
  }

  const r2 = getR2Bucket(context);
  if (!r2) {
    return { allowed: true }; // Allow in dev mode
  }

  try {
    const stats = await getStorageStats(context);

    // Check total storage limit
    if (stats.totalBytes + fileSize > STORAGE_LIMITS.MAX_TOTAL_STORAGE_BYTES) {
      return {
        allowed: false,
        reason: `Storage limit reached (${(stats.totalBytes / 1024 / 1024 / 1024).toFixed(2)}GB / 8GB)`,
      };
    }

    // Check per-store limit
    const storeStats = stats.byStore[storeId];
    if (storeStats && storeStats.files >= STORAGE_LIMITS.MAX_IMAGES_PER_STORE) {
      return {
        allowed: false,
        reason: `Store has reached max images (${STORAGE_LIMITS.MAX_IMAGES_PER_STORE})`,
      };
    }

    // Warn if near limit
    if (stats.isNearLimit) {
      console.warn(`[R2] Storage at ${stats.percentUsed.toFixed(1)}% - consider cleanup`);
    }

    return { allowed: true };
  } catch (error) {
    console.error("[R2] Error checking upload limits:", error);
    return { allowed: true }; // Allow on error to not block
  }
}

/**
 * Clean up old images (older than 30 days)
 */
export async function cleanupOldImages(context: unknown): Promise<{
  deleted: number;
  freedBytes: number;
  errors: string[];
}> {
  const r2 = getR2Bucket(context);
  const result = { deleted: 0, freedBytes: 0, errors: [] as string[] };

  if (!r2) {
    console.log("[R2] Mock mode - skipping cleanup");
    return result;
  }

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - STORAGE_LIMITS.CLEANUP_AGE_DAYS);

  try {
    let cursor: string | undefined;
    const keysToDelete: string[] = [];

    // Find old files
    do {
      const listed = await r2.list({ cursor, limit: 1000 });

      for (const obj of listed.objects) {
        if (obj.uploaded < cutoffDate) {
          keysToDelete.push(obj.key);
          result.freedBytes += obj.size;
        }
      }

      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);

    // Delete in batches
    for (const key of keysToDelete) {
      try {
        await r2.delete(key);
        result.deleted++;
      } catch (err) {
        result.errors.push(`Failed to delete ${key}: ${err}`);
      }
    }

    console.log(`[R2] Cleanup complete: deleted ${result.deleted} files, freed ${(result.freedBytes / 1024 / 1024).toFixed(2)}MB`);
    return result;
  } catch (error) {
    console.error("[R2] Error during cleanup:", error);
    result.errors.push(`Cleanup failed: ${error}`);
    return result;
  }
}

/**
 * Delete all images for a store (when store disconnects)
 */
export async function deleteStoreImages(context: unknown, storeId: string): Promise<{
  deleted: number;
  freedBytes: number;
}> {
  const r2 = getR2Bucket(context);
  const result = { deleted: 0, freedBytes: 0 };

  if (!r2) {
    return result;
  }

  const prefix = `stores/${storeId}/`;

  try {
    let cursor: string | undefined;

    do {
      const listed = await r2.list({ prefix, cursor, limit: 1000 });

      for (const obj of listed.objects) {
        await r2.delete(obj.key);
        result.deleted++;
        result.freedBytes += obj.size;
      }

      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);

    console.log(`[R2] Deleted ${result.deleted} files for store ${storeId}`);
    return result;
  } catch (error) {
    console.error("[R2] Error deleting store images:", error);
    return result;
  }
}

// Export limits for use elsewhere
export { STORAGE_LIMITS };
