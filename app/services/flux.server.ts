/**
 * Flux Pro 1.1 Image Generation via Replicate
 *
 * Flux Pro is one of the best image generation models in 2026 for:
 * - Photorealistic quality
 * - Fast generation (~3-4 seconds)
 * - Excellent scene composition
 *
 * We use it for background generation (no product, no text).
 * Text is added via Cloudinary for crisp typography.
 */

const REPLICATE_API_URL = "https://api.replicate.com/v1/predictions";

// Flux Pro 1.1 model on Replicate
const FLUX_MODEL = "black-forest-labs/flux-1.1-pro";

export interface FluxGenerationRequest {
  prompt: string;
  width?: number;
  height?: number;
  aspectRatio?: "1:1" | "4:5" | "9:16" | "16:9" | "3:2";
  promptUpsampling?: boolean; // Enhance prompt automatically
  safetyTolerance?: number; // 1-5, higher = more permissive
  outputFormat?: "webp" | "jpg" | "png";
  outputQuality?: number; // 1-100
}

export interface FluxGenerationResult {
  imageUrl: string;
  seed?: number;
  prompt: string;
  duration: number;
}

/**
 * Generate an image using Flux Pro 1.1
 */
export async function generateFluxImage(
  request: FluxGenerationRequest,
  apiKey: string
): Promise<FluxGenerationResult> {
  const startTime = Date.now();

  console.log("[Flux] Generating image with prompt:", request.prompt.substring(0, 100));

  // Start prediction
  const createResponse = await fetch(REPLICATE_API_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Prefer": "wait", // Wait for result (synchronous mode)
    },
    body: JSON.stringify({
      model: FLUX_MODEL,
      input: {
        prompt: request.prompt,
        aspect_ratio: request.aspectRatio || "4:5",
        output_format: request.outputFormat || "webp",
        output_quality: request.outputQuality || 90,
        prompt_upsampling: request.promptUpsampling ?? true,
        safety_tolerance: request.safetyTolerance || 2,
      },
    }),
  });

  if (!createResponse.ok) {
    const error = await createResponse.text();
    console.error("[Flux] API error:", error);
    throw new Error(`Flux API error: ${createResponse.status} - ${error.substring(0, 200)}`);
  }

  const prediction = await createResponse.json() as {
    id: string;
    status: string;
    output?: string | string[];
    error?: string;
  };

  // Check for immediate result (sync mode with Prefer: wait)
  if (prediction.output) {
    const imageUrl = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    console.log("[Flux] Image generated in", Date.now() - startTime, "ms");

    return {
      imageUrl,
      prompt: request.prompt,
      duration: Date.now() - startTime,
    };
  }

  // If not immediate, poll for result
  if (prediction.status === "starting" || prediction.status === "processing") {
    const result = await pollForResult(prediction.id, apiKey);
    return {
      imageUrl: result,
      prompt: request.prompt,
      duration: Date.now() - startTime,
    };
  }

  if (prediction.error) {
    throw new Error(`Flux generation failed: ${prediction.error}`);
  }

  throw new Error("Unexpected Flux API response");
}

/**
 * Poll for prediction result
 */
async function pollForResult(predictionId: string, apiKey: string): Promise<string> {
  const maxAttempts = 60; // 60 seconds max

  for (let i = 0; i < maxAttempts; i++) {
    await new Promise(resolve => setTimeout(resolve, 1000));

    const response = await fetch(`${REPLICATE_API_URL}/${predictionId}`, {
      headers: {
        "Authorization": `Bearer ${apiKey}`,
      },
    });

    const prediction = await response.json() as {
      status: string;
      output?: string | string[];
      error?: string;
    };

    if (prediction.status === "succeeded" && prediction.output) {
      return Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    }

    if (prediction.status === "failed") {
      throw new Error(`Flux generation failed: ${prediction.error || "Unknown error"}`);
    }
  }

  throw new Error("Flux generation timed out");
}

/**
 * Generate multiple background variations in parallel
 */
export async function generateBackgroundVariations(
  productTitle: string,
  productDescription: string | undefined,
  apiKey: string,
  variations: ("minimal" | "lifestyle" | "bold")[] = ["minimal", "lifestyle", "bold"]
): Promise<Map<string, FluxGenerationResult>> {
  console.log("[Flux] Generating", variations.length, "background variations in parallel");

  const prompts: Record<string, string> = {
    minimal: `Professional product photography background for "${productTitle}".
Clean minimalist studio setting with soft gradient.
Neutral colors: white, light gray, or soft beige.
Soft diffused lighting from above.
Empty center area for product placement.
Premium e-commerce aesthetic.
No text, no product, no people.
8K quality, photorealistic.`,

    lifestyle: `Lifestyle scene background for "${productTitle}" advertisement.
${productDescription ? `Product context: ${productDescription.substring(0, 100)}` : ''}
Natural setting that complements the product category.
Warm, inviting atmosphere with natural lighting.
Subtle bokeh effect in background.
Empty center area for product placement.
Instagram-worthy aesthetic.
No text, no product, no people.
8K quality, photorealistic.`,

    bold: `Bold, vibrant advertising background for "${productTitle}".
Eye-catching gradient with complementary colors.
Modern, energetic feel suitable for social media ads.
Dynamic lighting with subtle glow effects.
Empty center area for product placement.
Premium brand aesthetic.
No text, no product, no people.
8K quality, photorealistic.`,
  };

  const results = new Map<string, FluxGenerationResult>();

  // Run all variations in parallel
  const promises = variations.map(async (variation) => {
    try {
      const result = await generateFluxImage(
        {
          prompt: prompts[variation],
          aspectRatio: "4:5",
          outputFormat: "webp",
          outputQuality: 90,
        },
        apiKey
      );
      results.set(variation, result);
    } catch (error) {
      console.error(`[Flux] ${variation} variation failed:`, error);
    }
  });

  await Promise.all(promises);

  console.log("[Flux] Generated", results.size, "variations successfully");
  return results;
}

/**
 * Check if Replicate API key is configured
 */
export function isFluxConfigured(apiKey?: string): boolean {
  return !!apiKey && apiKey.length > 10;
}
