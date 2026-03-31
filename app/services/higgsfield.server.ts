/**
 * Higgsfield Service
 *
 * Handles cinematic AI video generation using Higgsfield API.
 * Best for: Product showcase videos with camera movements and effects.
 *
 * Complements HeyGen (avatar/spokesperson) with cinematic product shots.
 *
 * API: https://www.higgsfieldapi.com/
 */

import { sleep } from "~/lib/utils";

const HIGGSFIELD_API_BASE = process.env.HIGGSFIELD_API_URL || "https://api.higgsfieldapi.com";
const HIGGSFIELD_API_KEY = process.env.HIGGSFIELD_API_KEY || "";

// Use mock mode in development unless explicitly disabled
const USE_MOCK = process.env.NODE_ENV === "development" && process.env.USE_REAL_HIGGSFIELD !== "true";

// Mock video URLs
const MOCK_VIDEO_URL = "https://sample-videos.com/video321/mp4/720/big_buck_bunny_720p_1mb.mp4";
const MOCK_THUMBNAIL_URL = "https://via.placeholder.com/1080x1920/ec4899/ffffff?text=Higgsfield+Video";

function getHeaders(): Record<string, string> {
  if (!HIGGSFIELD_API_KEY && !USE_MOCK) {
    throw new Error("HIGGSFIELD_API_KEY is not configured");
  }
  return {
    Authorization: `Bearer ${HIGGSFIELD_API_KEY}`,
    "Content-Type": "application/json",
  };
}

export type CameraMotion =
  | "push_in"
  | "pull_back"
  | "pan_left"
  | "pan_right"
  | "tilt_up"
  | "tilt_down"
  | "orbit"
  | "zoom_in"
  | "zoom_out"
  | "dolly"
  | "static";

export type VideoStyle =
  | "cinematic"
  | "commercial"
  | "social_media"
  | "luxury"
  | "energetic"
  | "minimal";

export interface HiggsfieldVideoOptions {
  prompt: string;
  imageUrl?: string; // Product image to animate
  duration?: 5 | 10; // seconds
  resolution?: "480p" | "720p" | "1080p";
  aspectRatio?: "16:9" | "9:16" | "1:1";
  cameraMotion?: CameraMotion;
  style?: VideoStyle;
  withAudio?: boolean;
}

export interface HiggsfieldVideoResult {
  videoId: string;
  status: "pending" | "processing" | "completed" | "failed";
}

export interface HiggsfieldStatusResult {
  videoId: string;
  status: "pending" | "processing" | "completed" | "failed";
  videoUrl?: string;
  thumbnailUrl?: string;
  duration?: number;
  error?: string;
}

// Mock video tracking
const mockVideoJobs = new Map<string, { status: string; createdAt: number }>();

/**
 * Generate a cinematic product video with Higgsfield
 */
export async function createProductVideo(
  options: HiggsfieldVideoOptions
): Promise<HiggsfieldVideoResult> {
  const {
    prompt,
    imageUrl,
    duration = 5,
    resolution = "1080p",
    aspectRatio = "9:16",
    cameraMotion = "push_in",
    style = "commercial",
    withAudio = false,
  } = options;

  // Mock mode for development
  if (USE_MOCK) {
    const mockVideoId = `hf_mock_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    mockVideoJobs.set(mockVideoId, { status: "processing", createdAt: Date.now() });
    console.log("[MOCK Higgsfield] Created video job:", mockVideoId);
    console.log("[MOCK Higgsfield] Prompt:", prompt.substring(0, 100) + "...");
    console.log("[MOCK Higgsfield] Camera motion:", cameraMotion);
    return {
      videoId: mockVideoId,
      status: "pending",
    };
  }

  const payload = {
    prompt,
    image_url: imageUrl,
    duration,
    resolution,
    aspect_ratio: aspectRatio,
    camera_motion: cameraMotion,
    style,
    audio: withAudio,
  };

  const response = await fetch(`${HIGGSFIELD_API_BASE}/v1/video/generate`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Higgsfield video creation failed: ${error}`);
  }

  const data = await response.json() as { id?: string; video_id?: string };

  return {
    videoId: data.id || data.video_id || '',
    status: "pending",
  };
}

/**
 * Check video generation status
 */
export async function checkVideoStatus(
  videoId: string
): Promise<HiggsfieldStatusResult> {
  // Mock mode
  if (USE_MOCK) {
    const job = mockVideoJobs.get(videoId);
    if (!job) {
      return { videoId, status: "failed", error: "Job not found" };
    }

    // Simulate processing time (6 seconds for Higgsfield)
    const elapsed = Date.now() - job.createdAt;
    if (elapsed < 6000) {
      console.log("[MOCK Higgsfield] Video processing...", Math.round(elapsed / 1000), "s");
      return { videoId, status: "processing" };
    }

    console.log("[MOCK Higgsfield] Video completed!");
    return {
      videoId,
      status: "completed",
      videoUrl: MOCK_VIDEO_URL,
      thumbnailUrl: MOCK_THUMBNAIL_URL,
      duration: 5,
    };
  }

  const response = await fetch(`${HIGGSFIELD_API_BASE}/v1/video/${videoId}`, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Higgsfield status check failed: ${error}`);
  }

  const data = await response.json() as {
    status?: string;
    video_url?: string;
    output_url?: string;
    thumbnail_url?: string;
    duration?: number;
    error?: string;
    message?: string;
  };

  let status: HiggsfieldStatusResult["status"] = "processing";
  if (data.status === "completed" || data.status === "success") {
    status = "completed";
  } else if (data.status === "failed" || data.status === "error") {
    status = "failed";
  } else if (data.status === "pending" || data.status === "queued") {
    status = "pending";
  }

  return {
    videoId,
    status,
    videoUrl: data.video_url || data.output_url,
    thumbnailUrl: data.thumbnail_url,
    duration: data.duration,
    error: data.error || data.message,
  };
}

/**
 * Wait for video completion with polling
 */
export async function waitForVideoCompletion(
  videoId: string,
  maxWaitMs: number = 300000, // 5 minutes
  pollIntervalMs: number = USE_MOCK ? 1000 : 5000,
  onProgress?: (status: HiggsfieldStatusResult) => void
): Promise<HiggsfieldStatusResult> {
  const startTime = Date.now();

  while (Date.now() - startTime < maxWaitMs) {
    const status = await checkVideoStatus(videoId);

    if (onProgress) {
      onProgress(status);
    }

    if (status.status === "completed") {
      return status;
    }

    if (status.status === "failed") {
      throw new Error(`Higgsfield video generation failed: ${status.error || "Unknown error"}`);
    }

    await sleep(pollIntervalMs);
  }

  throw new Error("Higgsfield video generation timed out");
}

/**
 * Generate a product showcase video from product data
 */
export async function createProductShowcase(
  product: {
    title: string;
    description: string | null;
    imageUrl: string;
    price: number;
    currency: string;
  },
  options: {
    style?: VideoStyle;
    cameraMotion?: CameraMotion;
    aspectRatio?: "16:9" | "9:16" | "1:1";
  } = {}
): Promise<HiggsfieldVideoResult> {
  const { style = "commercial", cameraMotion = "push_in", aspectRatio = "9:16" } = options;

  // Create a cinematic prompt for the product
  const prompt = buildProductPrompt(product, style);

  return createProductVideo({
    prompt,
    imageUrl: product.imageUrl,
    duration: 5,
    resolution: "1080p",
    aspectRatio,
    cameraMotion,
    style,
    withAudio: false,
  });
}

/**
 * Build a cinematic prompt for product video
 */
function buildProductPrompt(
  product: {
    title: string;
    description: string | null;
    price: number;
    currency: string;
  },
  style: VideoStyle
): string {
  const styleDescriptions: Record<VideoStyle, string> = {
    cinematic: "cinematic lighting, dramatic shadows, film grain, high production value",
    commercial: "bright studio lighting, clean background, professional product photography",
    social_media: "vibrant colors, trendy aesthetic, eye-catching, scroll-stopping",
    luxury: "elegant, premium feel, soft lighting, sophisticated, aspirational",
    energetic: "dynamic movement, bold colors, high energy, exciting",
    minimal: "clean, minimal, white space, modern, simple",
  };

  const styleDesc = styleDescriptions[style];

  return `Product showcase video for "${product.title}". ${styleDesc}. Professional e-commerce advertisement quality. Focus on the product with smooth camera movement revealing details and features. High quality, 4K resolution aesthetic.`;
}

/**
 * Get recommended camera motion based on product type
 */
export function getRecommendedCameraMotion(productTitle: string): CameraMotion {
  const title = productTitle.toLowerCase();

  // Jewelry, watches, small items - orbit to show all angles
  if (title.includes("ring") || title.includes("watch") || title.includes("jewelry") || title.includes("earring")) {
    return "orbit";
  }

  // Fashion items - pan to show length
  if (title.includes("dress") || title.includes("coat") || title.includes("pants") || title.includes("shirt")) {
    return "tilt_down";
  }

  // Tech products - push in to show details
  if (title.includes("phone") || title.includes("laptop") || title.includes("gadget") || title.includes("electronic")) {
    return "push_in";
  }

  // Beauty products - zoom in for texture
  if (title.includes("serum") || title.includes("cream") || title.includes("makeup") || title.includes("skincare")) {
    return "zoom_in";
  }

  // Default - push in works for most products
  return "push_in";
}

/**
 * Check if using mock mode
 */
export function isUsingMockHiggsfield(): boolean {
  return USE_MOCK;
}

/**
 * Get available camera motions with descriptions
 */
export function getCameraMotions(): Array<{ id: CameraMotion; name: string; description: string }> {
  return [
    { id: "push_in", name: "Push In", description: "Camera moves toward the product, building intensity" },
    { id: "pull_back", name: "Pull Back", description: "Camera moves away, revealing the full product" },
    { id: "pan_left", name: "Pan Left", description: "Camera sweeps left across the product" },
    { id: "pan_right", name: "Pan Right", description: "Camera sweeps right across the product" },
    { id: "tilt_up", name: "Tilt Up", description: "Camera tilts upward along the product" },
    { id: "tilt_down", name: "Tilt Down", description: "Camera tilts downward along the product" },
    { id: "orbit", name: "Orbit", description: "Camera circles around the product (great for jewelry)" },
    { id: "zoom_in", name: "Zoom In", description: "Smooth zoom into product details" },
    { id: "zoom_out", name: "Zoom Out", description: "Zoom out to reveal full product" },
    { id: "dolly", name: "Dolly", description: "Smooth lateral movement past the product" },
    { id: "static", name: "Static", description: "No camera movement, focus on product animation" },
  ];
}
