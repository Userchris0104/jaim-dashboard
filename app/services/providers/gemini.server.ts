/**
 * Gemini Provider (Fallback)
 *
 * Uses Google Gemini 3.1 Flash Image for reliable image generation.
 * This is the proven fallback provider for all strategies.
 */

import type { ImageProvider, ImageResult, ProviderOptions } from "./types";
import type { CreativeBrief } from "~/marketing/generation/creative-director.server";
import type { Product } from "~/lib/db.server";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const MODEL_NAME = "gemini-3.1-flash-image-preview";

export class GeminiProvider implements ImageProvider {
  name = "gemini";

  private apiKey: string | undefined;

  constructor(apiKey?: string) {
    this.apiKey = apiKey;
  }

  isAvailable(): boolean {
    return !!this.apiKey;
  }

  async generate(
    brief: CreativeBrief,
    product: Product,
    options: ProviderOptions
  ): Promise<ImageResult> {
    const startTime = Date.now();

    if (!this.isAvailable()) {
      throw new Error("Gemini API key not configured");
    }

    // Build prompt from Creative Brief
    const prompt = this.buildPromptFromBrief(brief, product, options);

    // Get aspect ratio
    const aspectRatio = this.getAspectRatio(options.width, options.height);

    // Build request parts
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    // Add product image if provided
    if (options.productImageUrl) {
      const imageData = await this.imageUrlToBase64(options.productImageUrl);
      if (imageData) {
        parts.push({
          inlineData: {
            mimeType: imageData.mimeType,
            data: imageData.data,
          },
        });
      }
    }

    parts.push({ text: prompt });

    // Call Gemini API
    const response = await fetch(
      `${GEMINI_API_BASE}/${MODEL_NAME}:generateContent?key=${this.apiKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"],
            imageConfig: {
              aspectRatio: aspectRatio,
            },
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Gemini API error: ${response.status} - ${error}`);
    }

    const data = await response.json() as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            inlineData?: { mimeType: string; data: string };
          }>;
        };
        finishReason?: string;
      }>;
    };

    // Find image in response
    const candidate = data.candidates?.[0];
    const imagePart = candidate?.content?.parts?.find(part => part.inlineData);

    if (!imagePart?.inlineData) {
      throw new Error(`No image returned from Gemini API. Finish reason: ${candidate?.finishReason || 'unknown'}`);
    }

    // Convert base64 to data URL
    const imageUrl = `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`;

    const durationMs = Date.now() - startTime;

    console.log(`[Gemini] Image generated successfully in ${durationMs}ms`);

    return {
      imageUrl,
      provider: this.name,
      strategy: brief.creativeFormat,
      durationMs,
      metadata: {
        model: MODEL_NAME,
        aspectRatio,
      },
    };
  }

  private buildPromptFromBrief(
    brief: CreativeBrief,
    product: Product,
    options: ProviderOptions
  ): string {
    const parts: string[] = [];

    // Scene
    parts.push(`SCENE: ${brief.promptFragments.scene}`);

    // Subject
    parts.push(`SUBJECT: ${brief.promptFragments.subject}`);

    // Style
    parts.push(`STYLE: ${brief.promptFragments.style}`);

    // Lighting
    parts.push(`LIGHTING: ${brief.promptFragments.lighting}`);

    // Composition
    parts.push(`COMPOSITION: ${brief.promptFragments.composition}`);

    // Color mood
    parts.push(`COLOR MOOD: ${brief.colorMood.dominantMood}, ${brief.colorMood.temperature} temperature`);

    // Product presentation
    const pp = brief.productPresentation;
    parts.push(`PRODUCT PRESENTATION: ${pp.angle} angle, ${pp.focus}, ${pp.background.description}`);

    // Text overlay guidance (if headline/CTA provided)
    if (options.headline || options.cta) {
      parts.push(`TEXT OVERLAY: Headline "${options.headline || ''}", CTA "${options.cta || 'Shop Now'}"`);
    }

    // Avoid
    parts.push(`AVOID: ${brief.promptFragments.avoid.join(", ")}`);

    // Quality
    parts.push(`QUALITY: Professional e-commerce advertisement, Instagram/Meta ad quality, 8K resolution, sharp focus.`);

    return parts.join("\n\n");
  }

  private getAspectRatio(width: number, height: number): string {
    const ratio = width / height;

    if (Math.abs(ratio - 1) < 0.1) return "1:1";
    if (Math.abs(ratio - 16/9) < 0.1) return "16:9";
    if (Math.abs(ratio - 9/16) < 0.1) return "9:16";
    if (Math.abs(ratio - 4/3) < 0.1) return "4:3";
    if (Math.abs(ratio - 3/4) < 0.1) return "3:4";
    if (Math.abs(ratio - 4/5) < 0.1) return "4:5";
    if (Math.abs(ratio - 5/4) < 0.1) return "5:4";
    if (Math.abs(ratio - 3/2) < 0.1) return "3:2";
    if (Math.abs(ratio - 2/3) < 0.1) return "2:3";

    return "1:1"; // Default
  }

  private async imageUrlToBase64(url: string): Promise<{ data: string; mimeType: string } | null> {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;

      const arrayBuffer = await response.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      // Convert to base64 in chunks to avoid stack overflow
      const CHUNK_SIZE = 8192;
      let binaryString = '';
      for (let i = 0; i < uint8Array.length; i += CHUNK_SIZE) {
        const chunk = uint8Array.subarray(i, Math.min(i + CHUNK_SIZE, uint8Array.length));
        binaryString += String.fromCharCode.apply(null, Array.from(chunk));
      }
      const base64 = btoa(binaryString);
      const contentType = response.headers.get("content-type") || "image/jpeg";

      return { data: base64, mimeType: contentType };
    } catch (error) {
      console.error("[Gemini] Failed to fetch image for base64:", error);
      return null;
    }
  }
}
