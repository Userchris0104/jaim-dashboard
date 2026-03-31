/**
 * Veo 3.1 Service (Google Video Generation)
 *
 * Generates short video ads using Google's Veo 3.1 model via Gemini API.
 * Used for animated product showcases.
 */

export function isUsingMockVeo(): boolean {
  return !process.env.GOOGLE_AI_API_KEY;
}

export interface VideoGenerationRequest {
  prompt: string;
  sourceImageUrl?: string;
  duration?: 4 | 6 | 8; // Veo 3.1 only supports 4, 6, or 8 seconds
  aspectRatio?: "16:9" | "9:16" | "1:1";
  style?: "cinematic" | "dynamic" | "smooth" | "energetic";
}

export interface VideoGenerationResult {
  videoUrl: string;
  thumbnailUrl?: string;
  duration: number;
  aspectRatio: string;
  status: "completed" | "processing" | "failed";
  operationId?: string;
}

// Video format presets
export const VIDEO_FORMATS = {
  landscape: { aspectRatio: "16:9" as const, width: 1920, height: 1080 },
  portrait: { aspectRatio: "9:16" as const, width: 1080, height: 1920 },
  square: { aspectRatio: "1:1" as const, width: 1080, height: 1080 },
} as const;

// Motion style prompts
const MOTION_STYLES: Record<string, string> = {
  cinematic: "cinematic camera movement, slow motion, dramatic lighting transitions, professional commercial quality",
  dynamic: "dynamic camera angles, fast cuts, energetic movement, attention-grabbing motion",
  smooth: "smooth transitions, gentle camera pan, elegant movement, premium feel",
  energetic: "quick zooms, vibrant motion, playful camera work, youthful energy",
};

/**
 * Generate a video using Google Veo 3.1
 */
export async function generateVideo(
  request: VideoGenerationRequest
): Promise<VideoGenerationResult> {
  const apiKey = process.env.GOOGLE_AI_API_KEY;

  const duration = request.duration || 8; // Number: 4, 6, or 8
  const aspectRatio = request.aspectRatio || "9:16";
  const motionStyle = request.style ? MOTION_STYLES[request.style] : MOTION_STYLES.cinematic;

  const fullPrompt = `${request.prompt}, ${motionStyle}`;

  if (!apiKey) {
    console.log("[Veo] Mock mode - returning placeholder");
    return {
      videoUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
      thumbnailUrl: `https://placehold.co/1080x1920/1a1a2e/ffffff?text=Video+Ad`,
      duration,
      aspectRatio,
      status: "completed",
    };
  }

  try {
    // Veo 3.1 via Gemini API - uses predictLongRunning for async generation
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/veo-3.1-generate-preview:predictLongRunning?key=${apiKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          instances: [{ prompt: fullPrompt }],
          parameters: {
            aspectRatio,
            durationSeconds: duration, // Number: 4, 6, or 8
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Veo API error: ${response.status} - ${error}`);
    }

    const data = await response.json() as {
      name?: string;
      done?: boolean;
      response?: {
        predictions?: Array<{ video?: string; videoUri?: string; thumbnail?: string }>;
      };
    };

    // Veo returns an operation name for async processing
    if (data.name && !data.done) {
      console.log("[Veo] Video generation started, operation:", data.name);
      return {
        videoUrl: "",
        duration,
        aspectRatio,
        status: "processing",
        operationId: data.name,
      };
    }

    // If immediate result (Veo 3.1 returns video URL, not base64)
    const videoData = data.response?.predictions?.[0]?.video;
    const videoUri = data.response?.predictions?.[0]?.videoUri;
    if (videoUri || videoData) {
      const videoUrl = videoUri || (videoData ? `data:video/mp4;base64,${videoData}` : "");
      console.log("[Veo] Video generated successfully");
      return {
        videoUrl,
        duration,
        aspectRatio,
        status: "completed",
      };
    }

    return {
      videoUrl: "",
      duration,
      aspectRatio,
      status: "processing",
      operationId: data.name,
    };
  } catch (error) {
    console.error("[Veo] Error generating video:", error);
    return {
      videoUrl: "",
      duration,
      aspectRatio,
      status: "failed",
    };
  }
}

/**
 * Check status of a video generation operation
 */
export async function checkVideoStatus(operationId: string): Promise<VideoGenerationResult> {
  const apiKey = process.env.GOOGLE_AI_API_KEY;

  if (!apiKey) {
    return {
      videoUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
      duration: 8,
      aspectRatio: "9:16",
      status: "completed",
    };
  }

  try {
    // Check operation status
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${operationId}?key=${apiKey}`,
      {
        headers: {
          "Content-Type": "application/json",
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Status check failed: ${response.status}`);
    }

    const data = await response.json() as {
      done?: boolean;
      response?: {
        predictions?: Array<{ video?: string; videoUri?: string; thumbnail?: string }>;
      };
      error?: { message: string };
    };

    if (data.error) {
      return {
        videoUrl: "",
        duration: 8,
        aspectRatio: "9:16",
        status: "failed",
      };
    }

    if (!data.done) {
      return {
        videoUrl: "",
        duration: 8,
        aspectRatio: "9:16",
        status: "processing",
        operationId,
      };
    }

    const prediction = data.response?.predictions?.[0];
    const videoUrl = prediction?.videoUri || (prediction?.video ? `data:video/mp4;base64,${prediction.video}` : "");
    return {
      videoUrl,
      duration: 8,
      aspectRatio: "9:16",
      status: videoUrl ? "completed" : "failed",
    };
  } catch (error) {
    console.error("[Veo] Error checking status:", error);
    return {
      videoUrl: "",
      duration: 8,
      aspectRatio: "9:16",
      status: "failed",
    };
  }
}

/**
 * Generate product showcase video from an image
 */
export async function generateProductVideo(
  productTitle: string,
  productImageUrl: string,
  style: VideoGenerationRequest["style"] = "cinematic",
  aspectRatio: VideoGenerationRequest["aspectRatio"] = "9:16"
): Promise<VideoGenerationResult> {
  const prompt = `${productTitle} product showcase advertisement, elegant product reveal, premium quality, commercial grade`;

  return generateVideo({
    prompt,
    sourceImageUrl: productImageUrl,
    duration: 8, // Number: 4, 6, or 8 seconds
    aspectRatio,
    style,
  });
}

/**
 * Generate multiple video variations
 */
export async function generateVideoVariations(
  productTitle: string,
  productImageUrl: string,
  count: number = 3
): Promise<VideoGenerationResult[]> {
  const styles: Array<VideoGenerationRequest["style"]> = ["cinematic", "dynamic", "smooth"];
  const results: VideoGenerationResult[] = [];

  // Generate in parallel for faster results
  const promises = [];
  for (let i = 0; i < Math.min(count, styles.length); i++) {
    promises.push(
      generateProductVideo(productTitle, productImageUrl, styles[i], "9:16")
    );
  }

  return Promise.all(promises);
}
