/**
 * S3/DigitalOcean Spaces Service
 *
 * Handles video storage and retrieval using S3-compatible storage.
 * Includes mock mode for development to avoid storage costs.
 */

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// Use mock mode in development unless explicitly disabled
const USE_MOCK = process.env.NODE_ENV === "development" && process.env.USE_REAL_S3 !== "true";

// DigitalOcean Spaces configuration
const SPACES_KEY = process.env.DO_SPACES_KEY || "";
const SPACES_SECRET = process.env.DO_SPACES_SECRET || "";
const SPACES_REGION = process.env.DO_SPACES_REGION || "nyc3";
const SPACES_BUCKET = process.env.DO_SPACES_BUCKET || "jaim-videos";
const SPACES_ENDPOINT =
  process.env.DO_SPACES_ENDPOINT || `https://${SPACES_REGION}.digitaloceanspaces.com`;

// Initialize S3 client (works with DigitalOcean Spaces)
const s3Client = USE_MOCK
  ? null
  : new S3Client({
      endpoint: SPACES_ENDPOINT,
      region: SPACES_REGION,
      credentials: {
        accessKeyId: SPACES_KEY,
        secretAccessKey: SPACES_SECRET,
      },
      forcePathStyle: false, // Required for DigitalOcean Spaces
    });

// Mock storage for development
const mockStorage = new Map<string, { url: string; contentType: string }>();

/**
 * Download a video from URL and upload to S3
 */
export async function uploadVideoFromUrl(
  sourceUrl: string,
  key: string
): Promise<{ url: string; key: string }> {
  // Mock mode for development
  if (USE_MOCK) {
    console.log("[MOCK] Uploading video from URL:", sourceUrl);
    console.log("[MOCK] Storage key:", key);
    const mockUrl = `https://mock-storage.local/${key}`;
    mockStorage.set(key, { url: sourceUrl, contentType: "video/mp4" });
    // In mock mode, just return the original URL so video still plays
    return {
      url: sourceUrl,
      key,
    };
  }

  // Download the video
  const response = await fetch(sourceUrl);

  if (!response.ok) {
    throw new Error(`Failed to download video: ${response.statusText}`);
  }

  const contentType = response.headers.get("content-type") || "video/mp4";
  const buffer = Buffer.from(await response.arrayBuffer());

  // Upload to S3
  const command = new PutObjectCommand({
    Bucket: SPACES_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    ACL: "public-read", // Make videos publicly accessible
  });

  await s3Client!.send(command);

  // Return the public URL
  const publicUrl = `${SPACES_ENDPOINT}/${SPACES_BUCKET}/${key}`;

  return {
    url: publicUrl,
    key,
  };
}

/**
 * Upload raw video buffer to S3
 */
export async function uploadVideo(
  buffer: Buffer,
  key: string,
  contentType: string = "video/mp4"
): Promise<{ url: string; key: string }> {
  // Mock mode for development
  if (USE_MOCK) {
    console.log("[MOCK] Uploading video buffer, key:", key);
    const mockUrl = `https://mock-storage.local/${key}`;
    mockStorage.set(key, { url: mockUrl, contentType });
    return {
      url: mockUrl,
      key,
    };
  }

  const command = new PutObjectCommand({
    Bucket: SPACES_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    ACL: "public-read",
  });

  await s3Client!.send(command);

  const publicUrl = `${SPACES_ENDPOINT}/${SPACES_BUCKET}/${key}`;

  return {
    url: publicUrl,
    key,
  };
}

/**
 * Upload a thumbnail image to S3
 */
export async function uploadThumbnail(
  sourceUrl: string,
  key: string
): Promise<{ url: string; key: string }> {
  // Mock mode for development
  if (USE_MOCK) {
    console.log("[MOCK] Uploading thumbnail from URL:", sourceUrl);
    mockStorage.set(key, { url: sourceUrl, contentType: "image/jpeg" });
    // Return original URL in mock mode
    return {
      url: sourceUrl,
      key,
    };
  }

  const response = await fetch(sourceUrl);

  if (!response.ok) {
    throw new Error(`Failed to download thumbnail: ${response.statusText}`);
  }

  const contentType = response.headers.get("content-type") || "image/jpeg";
  const buffer = Buffer.from(await response.arrayBuffer());

  const command = new PutObjectCommand({
    Bucket: SPACES_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    ACL: "public-read",
  });

  await s3Client!.send(command);

  const publicUrl = `${SPACES_ENDPOINT}/${SPACES_BUCKET}/${key}`;

  return {
    url: publicUrl,
    key,
  };
}

/**
 * Generate a presigned URL for temporary access
 */
export async function getPresignedUrl(
  key: string,
  expiresInSeconds: number = 3600
): Promise<string> {
  // Mock mode for development
  if (USE_MOCK) {
    const stored = mockStorage.get(key);
    return stored?.url || `https://mock-storage.local/${key}?expires=${expiresInSeconds}`;
  }

  const command = new GetObjectCommand({
    Bucket: SPACES_BUCKET,
    Key: key,
  });

  return getSignedUrl(s3Client!, command, { expiresIn: expiresInSeconds });
}

/**
 * Delete a file from S3
 */
export async function deleteFile(key: string): Promise<void> {
  // Mock mode for development
  if (USE_MOCK) {
    console.log("[MOCK] Deleting file:", key);
    mockStorage.delete(key);
    return;
  }

  const command = new DeleteObjectCommand({
    Bucket: SPACES_BUCKET,
    Key: key,
  });

  await s3Client!.send(command);
}

/**
 * Generate a unique key for a video file
 */
export function generateVideoKey(storeId: string, adId: string): string {
  const timestamp = Date.now();
  return `videos/${storeId}/${adId}/${timestamp}.mp4`;
}

/**
 * Generate a unique key for a thumbnail
 */
export function generateThumbnailKey(storeId: string, adId: string): string {
  const timestamp = Date.now();
  return `thumbnails/${storeId}/${adId}/${timestamp}.jpg`;
}

/**
 * Check if we're running in mock mode
 */
export function isUsingMockS3(): boolean {
  return USE_MOCK;
}
