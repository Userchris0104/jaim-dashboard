/**
 * HeyGen Service
 *
 * Handles AI avatar video generation using HeyGen API.
 * Includes mock mode for development to avoid API costs.
 * https://docs.heygen.com/reference/
 */

import { sleep } from "~/lib/utils";

const HEYGEN_API_BASE = "https://api.heygen.com";
const HEYGEN_API_KEY = process.env.HEYGEN_API_KEY || "";

// Use mock mode in development unless explicitly disabled
const USE_MOCK = process.env.NODE_ENV === "development" && process.env.USE_REAL_HEYGEN !== "true";

// Sample video URL for mock mode (a placeholder video)
const MOCK_VIDEO_URL = "https://sample-videos.com/video321/mp4/720/big_buck_bunny_720p_1mb.mp4";
const MOCK_THUMBNAIL_URL = "https://via.placeholder.com/1080x1920/6366f1/ffffff?text=Mock+Video";

function getHeaders(): Record<string, string> {
  if (!HEYGEN_API_KEY && !USE_MOCK) {
    throw new Error("HEYGEN_API_KEY is not configured");
  }
  return {
    "X-Api-Key": HEYGEN_API_KEY,
    "Content-Type": "application/json",
  };
}

export interface VideoGenerationOptions {
  avatarId?: string;
  voiceId?: string;
  aspectRatio?: "16:9" | "9:16" | "1:1";
  quality?: "low" | "medium" | "high";
}

export interface VideoGenerationResult {
  videoId: string;
  status: "pending" | "processing" | "completed" | "failed";
}

export interface VideoStatusResult {
  videoId: string;
  status: "pending" | "processing" | "completed" | "failed";
  videoUrl?: string;
  thumbnailUrl?: string;
  duration?: number;
  error?: string;
}

// Default avatar - using a HeyGen stock avatar
const DEFAULT_AVATAR_ID = "Daisy-inskirt-20220818";
const DEFAULT_VOICE_ID = "1bd001e7e50f421d891986aad5c37e7d"; // Sara - casual US female

// Mock video generation tracking
const mockVideoJobs = new Map<string, { status: string; createdAt: number }>();

/**
 * Create a video generation job with HeyGen
 */
export async function createVideo(
  script: string,
  options: VideoGenerationOptions = {}
): Promise<VideoGenerationResult> {
  // Mock mode for development
  if (USE_MOCK) {
    const mockVideoId = `mock_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    mockVideoJobs.set(mockVideoId, { status: "processing", createdAt: Date.now() });
    console.log("[MOCK] Created video job:", mockVideoId);
    console.log("[MOCK] Script:", script.substring(0, 100) + "...");
    return {
      videoId: mockVideoId,
      status: "pending",
    };
  }

  const {
    avatarId = DEFAULT_AVATAR_ID,
    voiceId = DEFAULT_VOICE_ID,
    aspectRatio = "9:16", // Vertical for social media
  } = options;

  // Determine dimensions based on aspect ratio
  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };

  const { width, height } = dimensions[aspectRatio];

  const payload = {
    video_inputs: [
      {
        character: {
          type: "avatar",
          avatar_id: avatarId,
          avatar_style: "normal",
        },
        voice: {
          type: "text",
          input_text: script,
          voice_id: voiceId,
          speed: 1.0,
        },
        background: {
          type: "color",
          value: "#FAFAFA", // Light background
        },
      },
    ],
    dimension: { width, height },
    aspect_ratio: null,
    test: true, // Always use test mode for now (watermarked but cheaper)
  };

  const response = await fetch(`${HEYGEN_API_BASE}/v2/video/generate`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`HeyGen video creation failed: ${error}`);
  }

  const data = await response.json() as {
    error?: { message?: string } | string;
    data?: { video_id: string };
  };

  if (data.error) {
    const errorMessage = typeof data.error === 'string' ? data.error : data.error.message;
    throw new Error(`HeyGen error: ${errorMessage || data.error}`);
  }

  return {
    videoId: data.data!.video_id,
    status: "pending",
  };
}

/**
 * Check the status of a video generation job
 */
export async function checkVideoStatus(
  videoId: string
): Promise<VideoStatusResult> {
  // Mock mode for development
  if (USE_MOCK) {
    const job = mockVideoJobs.get(videoId);
    if (!job) {
      return { videoId, status: "failed", error: "Job not found" };
    }

    // Simulate processing time (5 seconds)
    const elapsed = Date.now() - job.createdAt;
    if (elapsed < 5000) {
      console.log("[MOCK] Video still processing...", Math.round(elapsed / 1000), "s");
      return { videoId, status: "processing" };
    }

    // After 5 seconds, mark as completed
    console.log("[MOCK] Video completed!");
    return {
      videoId,
      status: "completed",
      videoUrl: MOCK_VIDEO_URL,
      thumbnailUrl: MOCK_THUMBNAIL_URL,
      duration: 30,
    };
  }

  const response = await fetch(
    `${HEYGEN_API_BASE}/v1/video_status.get?video_id=${videoId}`,
    {
      method: "GET",
      headers: getHeaders(),
    }
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`HeyGen status check failed: ${error}`);
  }

  const data = await response.json() as {
    error?: { message?: string } | string;
    data?: {
      video_id: string;
      status: string;
      video_url?: string;
      thumbnail_url?: string;
      duration?: number;
      error?: string;
    };
  };

  if (data.error) {
    const errorMessage = typeof data.error === 'string' ? data.error : data.error.message;
    throw new Error(`HeyGen error: ${errorMessage || data.error}`);
  }

  const videoData = data.data!;

  // Map HeyGen status to our status
  let status: VideoStatusResult["status"];
  switch (videoData.status) {
    case "pending":
    case "waiting":
      status = "pending";
      break;
    case "processing":
      status = "processing";
      break;
    case "completed":
      status = "completed";
      break;
    case "failed":
    case "error":
      status = "failed";
      break;
    default:
      status = "processing";
  }

  return {
    videoId,
    status,
    videoUrl: videoData.video_url,
    thumbnailUrl: videoData.thumbnail_url,
    duration: videoData.duration,
    error: videoData.error,
  };
}

/**
 * Wait for video generation to complete (with polling)
 */
export async function waitForVideoCompletion(
  videoId: string,
  maxWaitMs: number = 600000, // 10 minutes max
  pollIntervalMs: number = USE_MOCK ? 1000 : 10000, // Poll faster in mock mode
  onProgress?: (status: VideoStatusResult) => void
): Promise<VideoStatusResult> {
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
      throw new Error(`Video generation failed: ${status.error || "Unknown error"}`);
    }

    await sleep(pollIntervalMs);
  }

  throw new Error("Video generation timed out");
}

/**
 * List available avatars from HeyGen
 */
export async function listAvatars(): Promise<
  Array<{ avatar_id: string; avatar_name: string; preview_image_url: string }>
> {
  if (USE_MOCK) {
    return [
      { avatar_id: "mock_avatar_1", avatar_name: "Mock Avatar 1", preview_image_url: MOCK_THUMBNAIL_URL },
      { avatar_id: "mock_avatar_2", avatar_name: "Mock Avatar 2", preview_image_url: MOCK_THUMBNAIL_URL },
    ];
  }

  const response = await fetch(`${HEYGEN_API_BASE}/v2/avatars`, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to list avatars: ${error}`);
  }

  const data = await response.json() as { data?: { avatars?: Array<{ avatar_id: string; avatar_name: string; preview_image_url: string }> } };
  return data.data?.avatars || [];
}

/**
 * List available voices from HeyGen
 */
export async function listVoices(): Promise<
  Array<{ voice_id: string; name: string; language: string; gender: string }>
> {
  if (USE_MOCK) {
    return [
      { voice_id: "mock_voice_1", name: "Mock Voice 1", language: "en-US", gender: "female" },
      { voice_id: "mock_voice_2", name: "Mock Voice 2", language: "en-US", gender: "male" },
    ];
  }

  const response = await fetch(`${HEYGEN_API_BASE}/v2/voices`, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to list voices: ${error}`);
  }

  const data = await response.json() as { data?: { voices?: Array<{ voice_id: string; name: string; language: string; gender: string }> } };
  return data.data?.voices || [];
}

/**
 * Get remaining credits/quota from HeyGen
 */
export async function getQuota(): Promise<{
  remainingCredits: number;
  usedCredits: number;
}> {
  if (USE_MOCK) {
    return { remainingCredits: 999, usedCredits: 1 };
  }

  const response = await fetch(`${HEYGEN_API_BASE}/v2/user/remaining_quota`, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to get quota: ${error}`);
  }

  const data = await response.json() as { data?: { remaining_quota?: number; used_quota?: number } };
  return {
    remainingCredits: data.data?.remaining_quota || 0,
    usedCredits: data.data?.used_quota || 0,
  };
}

/**
 * Check if we're running in mock mode
 */
export function isUsingMockHeyGen(): boolean {
  return USE_MOCK;
}
