/**
 * GPT Image Service - Scene Generation
 *
 * Stage 2 of the two-stage ad generation pipeline.
 * Generates ad scene backgrounds using OpenAI's gpt-image-1 model.
 * Product will be composited onto the generated scene.
 *
 * API: OpenAI Images API with gpt-image-1
 */

import {
  generateAdPrompt,
  type Platform,
  type BrandIdentity,
  type CreativeStrategy,
} from "~/marketing/generation/prompts.server";

const OPENAI_API_BASE = "https://api.openai.com/v1";

// Ad format dimensions (matching nanobanana.server.ts)
export const AD_FORMATS = {
  square: { width: 1024, height: 1024 },      // 1:1 Feed
  portrait: { width: 1024, height: 1536 },    // 2:3 (closest to 4:5)
  story: { width: 1024, height: 1792 },       // 9:16 Stories/Reels
  tiktok: { width: 1024, height: 1792 },      // 9:16
  landscape: { width: 1792, height: 1024 },   // 16:9
} as const;

export interface SceneGenerationRequest {
  /** Product title for context */
  productTitle: string;
  /** Product description */
  productDescription?: string;
  /** Product price for color psychology */
  price?: number;
  /** Currency code */
  currency?: string;
  /** Target platform */
  platform?: Platform;
  /** Brand identity for styling */
  brandIdentity?: Partial<BrandIdentity>;
  /** Force specific creative strategy */
  forceCreativeStrategy?: CreativeStrategy;
  /** Force human presence level */
  forceHumanPresence?: "none" | "hands" | "model";
  /** Force color mood */
  forceColorMood?: string;
  /** Output dimensions */
  width?: number;
  height?: number;
  /** OpenAI API key */
  openaiApiKey: string;
}

export interface SceneGenerationResult {
  /** Generated scene image as base64 data URL */
  sceneImageBase64: string;
  /** The prompt used for generation */
  prompt: string;
  /** Output dimensions */
  width: number;
  height: number;
}

/**
 * Check if using mock mode
 */
export function isUsingMockGPTImage(apiKey?: string): boolean {
  return !apiKey;
}

/**
 * Get the size parameter for OpenAI API based on dimensions
 * Valid sizes: 1024x1024, 1024x1536 (portrait), 1536x1024 (landscape)
 */
function getOpenAISize(width: number, height: number): string {
  const ratio = width / height;

  // OpenAI gpt-image-1 supports only: 1024x1024, 1024x1536, 1536x1024
  if (Math.abs(ratio - 1) < 0.1) return "1024x1024";
  if (ratio < 1) {
    // Portrait (taller than wide)
    return "1024x1536";
  } else {
    // Landscape (wider than tall)
    return "1536x1024";
  }
}

/**
 * Build a scene-only prompt (no product, just the environment/background)
 */
function buildScenePrompt(request: SceneGenerationRequest): string {
  const {
    productTitle,
    productDescription,
    price,
    platform = "meta_feed",
    brandIdentity,
    forceCreativeStrategy,
    forceHumanPresence,
    forceColorMood,
  } = request;

  // Use JAIM prompt architecture but modify for scene-only generation
  const fullPrompt = generateAdPrompt({
    productTitle,
    productDescription,
    price,
    currency: request.currency,
    platform,
    brandIdentity,
    forceCreativeStrategy,
    forceHumanPresence,
    forceColorMood,
  });

  // Modify the prompt to focus on scene/background generation
  // The product will be composited later, so we need an empty space for it
  const scenePrompt = `Generate an advertisement BACKGROUND SCENE for a product placement.

IMPORTANT RULES:
1. DO NOT include any product in the image
2. Leave a clear, well-lit FOCAL AREA where a product will be placed later
3. The focal area should be approximately 40-60% of the frame
4. Generate ONLY the environment, setting, and atmosphere

SCENE CONTEXT:
Product that will be placed: "${productTitle}"
${productDescription ? `Product type: ${productDescription.substring(0, 100)}` : ""}

${forceHumanPresence === "model" ? `
INCLUDE A MODEL:
- Show a stylish person in the scene
- Leave their hands/body area clear for product placement
- Model should be looking at or gesturing toward the focal area
` : forceHumanPresence === "hands" ? `
INCLUDE HANDS:
- Show well-manicured hands in the frame
- Position hands as if they will be holding/presenting a product
- Leave the hand area clear for product compositing
` : `
NO HUMANS:
- Scene should be product-focused without any people
- Create an aspirational setting appropriate for the product
`}

STYLE GUIDANCE (from brand):
${fullPrompt.substring(0, 800)}

OUTPUT:
- Professional advertising quality
- Clean, well-lit composition
- Clear focal point for product placement
- No text, watermarks, or logos
- ${platform === "tiktok_reels" || platform === "stories" ? "Vertical composition (9:16)" : "Square or slightly portrait composition"}
`;

  return scenePrompt;
}

/**
 * Generate an ad scene/background using GPT Image
 */
export async function generateAdScene(
  request: SceneGenerationRequest
): Promise<SceneGenerationResult> {
  const { openaiApiKey } = request;

  const width = request.width || AD_FORMATS.square.width;
  const height = request.height || AD_FORMATS.square.height;

  const prompt = buildScenePrompt(request);

  console.log(`[GPTImage] Generating scene for: ${request.productTitle}`);
  console.log(`[GPTImage] Prompt length: ${prompt.length} chars`);

  if (!openaiApiKey) {
    console.log("[GPTImage] No API key - returning placeholder");
    return {
      sceneImageBase64: `https://placehold.co/${width}x${height}/1a1a2e/ffffff?text=Scene+Background`,
      prompt,
      width,
      height,
    };
  }

  try {
    const size = getOpenAISize(width, height);
    console.log(`[GPTImage] Using size: ${size}`);

    // GPT Image 1 always returns base64 JSON, no need to specify response_format
    const response = await fetch(`${OPENAI_API_BASE}/images/generations`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${openaiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-image-1",
        prompt,
        n: 1,
        size,
        quality: "high",
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[GPTImage] API error: ${response.status}`, errorText.substring(0, 300));
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json() as {
      data?: Array<{
        b64_json?: string;
        url?: string;
      }>;
    };

    const imageData = data.data?.[0];

    if (!imageData?.b64_json) {
      console.error("[GPTImage] No image in response");
      throw new Error("OpenAI API returned no image");
    }

    // Parse the size to get actual dimensions
    const [actualWidth, actualHeight] = size.split("x").map(Number);

    const result: SceneGenerationResult = {
      sceneImageBase64: `data:image/png;base64,${imageData.b64_json}`,
      prompt,
      width: actualWidth,
      height: actualHeight,
    };

    console.log("[GPTImage] Scene generated successfully");
    return result;

  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[GPTImage] Error:", message);
    throw new Error(`Scene generation failed: ${message}`);
  }
}

/**
 * Generate scene with product compositing instructions
 * This variant generates a scene with a designated product placement zone
 */
export async function generateSceneWithPlaceholder(
  request: SceneGenerationRequest & {
    /** Approximate product dimensions for placeholder sizing */
    productAspectRatio?: number;
    /** Position hint: center, bottom-center, left, right */
    placementPosition?: "center" | "bottom-center" | "left" | "right";
  }
): Promise<SceneGenerationResult> {
  // Enhance the request with placeholder positioning info
  const enhancedRequest = {
    ...request,
  };

  // For now, use the standard scene generation
  // The compositing service will handle the actual placement
  return generateAdScene(enhancedRequest);
}
