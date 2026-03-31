/**
 * Nano Banana Pro Service (Google Gemini 3 Pro Image)
 *
 * AI image generation using Google's Nano Banana Pro model via AI Studio.
 * Generates styled product images for ads with advanced text rendering
 * and up to 4K resolution.
 */

export function isUsingMockImagen(): boolean {
  return !process.env.GOOGLE_AI_API_KEY;
}

export interface ImageGenerationRequest {
  prompt: string;
  width?: number;
  height?: number;
  aspectRatio?: "1:1" | "2:3" | "3:2" | "3:4" | "4:3" | "4:5" | "5:4" | "9:16" | "16:9";
  imageSize?: "1K" | "2K" | "4K";
  style?: "product-hero" | "lifestyle" | "minimal" | "luxury" | "playful";
}

export interface ImageGenerationResult {
  imageUrl: string;
  width: number;
  height: number;
  prompt: string;
}

// Ad format dimensions
export const AD_FORMATS = {
  square: { width: 1080, height: 1080, aspectRatio: "1:1" as const },
  portrait: { width: 1080, height: 1350, aspectRatio: "3:4" as const },
  story: { width: 1080, height: 1920, aspectRatio: "9:16" as const },
  tiktok: { width: 1080, height: 1920, aspectRatio: "9:16" as const },
  landscape: { width: 1920, height: 1080, aspectRatio: "16:9" as const },
} as const;

// Style prompts for different ad vibes
const STYLE_PROMPTS: Record<string, string> = {
  "product-hero": "professional product photography, studio lighting, clean background, commercial quality, 8k, sharp focus",
  "lifestyle": "lifestyle photography, natural lighting, cozy atmosphere, authentic, candid feel, warm tones",
  "minimal": "minimalist aesthetic, clean lines, white space, elegant simplicity, modern design",
  "luxury": "luxury brand aesthetic, premium quality, elegant lighting, sophisticated, high-end, gold accents",
  "playful": "vibrant colors, fun atmosphere, energetic, youthful, dynamic composition, bold",
};

/**
 * Generate a product ad image using Nano Banana Pro (Gemini 3 Pro Image)
 */
export async function generateProductImage(
  request: ImageGenerationRequest
): Promise<ImageGenerationResult> {
  const apiKey = process.env.GOOGLE_AI_API_KEY;

  const stylePrompt = request.style ? STYLE_PROMPTS[request.style] : STYLE_PROMPTS["product-hero"];
  const fullPrompt = `${request.prompt}, ${stylePrompt}`;

  const width = request.width || AD_FORMATS.square.width;
  const height = request.height || AD_FORMATS.square.height;
  const aspectRatio = request.aspectRatio || "1:1";
  const imageSize = request.imageSize || "2K"; // Default to 2K for quality

  if (!apiKey) {
    console.log("[Nano Banana Pro] Mock mode - returning placeholder");
    return {
      imageUrl: `https://placehold.co/${width}x${height}/1a1a2e/ffffff?text=Generated+Ad`,
      width,
      height,
      prompt: fullPrompt,
    };
  }

  try {
    // Nano Banana Pro (Gemini 3 Pro Image) via AI Studio API
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image-preview:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: fullPrompt }]
          }],
          generationConfig: {
            responseModalities: ["IMAGE"],
            imageConfig: {
              aspectRatio,
              imageSize,
            },
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Nano Banana Pro API error: ${response.status} - ${error}`);
    }

    const data = await response.json() as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType: string; data: string };
            text?: string;
          }>;
        };
      }>;
    };

    // Find the image part in the response
    const parts = data.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find(part => part.inlineData);

    if (!imagePart?.inlineData) {
      throw new Error("No image returned from API");
    }

    const { mimeType, data: imageData } = imagePart.inlineData;
    const imageUrl = `data:${mimeType};base64,${imageData}`;

    console.log("[Nano Banana Pro] Image generated successfully");
    return {
      imageUrl,
      width,
      height,
      prompt: fullPrompt,
    };
  } catch (error) {
    console.error("[Nano Banana Pro] Error generating image:", error);
    return {
      imageUrl: `https://placehold.co/${width}x${height}/1a1a2e/ffffff?text=Generation+Failed`,
      width,
      height,
      prompt: fullPrompt,
    };
  }
}

/**
 * Generate multiple ad images for a product
 */
export async function generateProductAdImages(
  productTitle: string,
  productDescription: string,
  styles: Array<{ style: ImageGenerationRequest["style"]; format: keyof typeof AD_FORMATS }>
): Promise<ImageGenerationResult[]> {
  const results: ImageGenerationResult[] = [];

  for (const { style, format } of styles) {
    const dimensions = AD_FORMATS[format];
    const prompt = `${productTitle} product advertisement, ${productDescription || "premium quality product"}`;

    const result = await generateProductImage({
      prompt,
      style,
      width: dimensions.width,
      height: dimensions.height,
      aspectRatio: dimensions.aspectRatio,
    });

    results.push(result);
  }

  return results;
}
