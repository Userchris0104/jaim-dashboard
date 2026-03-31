/**
 * Ideogram Provider (Direct API)
 *
 * Ideogram 3.0 excels at text rendering in images.
 * Best for seasonal promotions that need prominent text overlays.
 *
 * Best for: seasonal campaigns with text-heavy creative (BFCM, Holiday Sales, etc.)
 */

import type { ImageProvider, ImageResult, ProviderOptions } from "./types";
import type { CreativeBrief } from "~/marketing/generation/creative-director.server";
import type { Product } from "~/lib/db.server";

const IDEOGRAM_API_BASE = "https://api.ideogram.ai/v1";
const IDEOGRAM_MODEL = "3.0";

export class IdeogramProvider implements ImageProvider {
  name = "ideogram";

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
      throw new Error("Ideogram API key not configured");
    }

    // Build promotional text overlay prompt
    const textOverlayPrompt = this.buildTextOverlayPrompt(brief, product, options);

    console.log(`[Ideogram] Generating seasonal promotional image with text overlay`);

    // Ideogram API call
    const response = await fetch(`${IDEOGRAM_API_BASE}/generate`, {
      method: "POST",
      headers: {
        "Api-Key": this.apiKey || "",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt: textOverlayPrompt,
        model: IDEOGRAM_MODEL,
        aspect_ratio: this.getAspectRatioString(options.width, options.height),
        magic_prompt_option: "AUTO", // Let Ideogram enhance the prompt
        style_type: "REALISTIC",
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Ideogram API error: ${response.status} - ${error}`);
    }

    const result = await response.json() as {
      data?: Array<{
        url: string;
        seed: number;
      }>;
    };

    if (!result.data || result.data.length === 0) {
      throw new Error("No image returned from Ideogram API");
    }

    const imageUrl = result.data[0].url;
    const durationMs = Date.now() - startTime;

    console.log(`[Ideogram] Promotional image with text generated in ${durationMs}ms`);

    return {
      imageUrl,
      provider: this.name,
      strategy: brief.creativeFormat,
      durationMs,
      metadata: {
        model: IDEOGRAM_MODEL,
        seed: result.data[0].seed,
        textOverlay: true,
      },
    };
  }

  private buildTextOverlayPrompt(
    brief: CreativeBrief,
    product: Product,
    options: ProviderOptions
  ): string {
    const parts: string[] = [];

    // Start with product and scene
    parts.push(`Professional advertisement for ${product.title}`);
    parts.push(brief.promptFragments.scene);

    // Prominent text overlay instructions
    const headline = options.headline || product.title;
    const cta = options.cta || "Shop Now";
    const seasonalText = options.seasonalEvent ? this.getSeasonalText(options.seasonalEvent) : "";

    parts.push(`\nTEXT OVERLAY (prominent, readable, professionally designed):`);
    parts.push(`- Main headline at top: "${headline}"`);

    if (seasonalText) {
      parts.push(`- Seasonal badge: "${seasonalText}"`);
    }

    if (product.price) {
      parts.push(`- Price tag: "${options.seasonalEvent ? 'SALE: ' : ''}$${product.price}"`);
    }

    parts.push(`- CTA button at bottom: "${cta}"`);

    // Typography guidance
    parts.push(`\nTYPOGRAPHY:`);
    parts.push(`- Headline: Bold sans-serif, large and clear`);
    parts.push(`- Price: Medium weight, contrasting color`);
    parts.push(`- CTA: White text on ${brief.colorMood.colorPalette.accent} button`);
    parts.push(`- All text must be crisp, readable, and professionally kerned`);

    // Style and mood
    parts.push(`\nSTYLE: ${brief.promptFragments.style}`);
    parts.push(`LIGHTING: ${brief.promptFragments.lighting}`);
    parts.push(`MOOD: ${brief.colorMood.dominantMood}`);

    // Color guidance
    if (seasonalText) {
      parts.push(`\nCOLOR SCHEME: ${this.getSeasonalColors(options.seasonalEvent!)}`);
    } else {
      parts.push(`\nCOLOR SCHEME: ${brief.colorMood.colorPalette.primary}, ${brief.colorMood.colorPalette.accent}`);
    }

    // Quality requirements
    parts.push(`\nQUALITY: Professional e-commerce advertisement, sharp text rendering, high-end commercial quality`);

    return parts.join("\n");
  }

  private getSeasonalText(event: string): string {
    const seasonal: Record<string, string> = {
      "black_friday": "BLACK FRIDAY SALE",
      "cyber_monday": "CYBER MONDAY",
      "holiday": "HOLIDAY SALE",
      "christmas": "CHRISTMAS SPECIAL",
      "new_year": "NEW YEAR SALE",
      "valentines": "VALENTINE'S DAY",
      "easter": "EASTER SALE",
      "mothers_day": "MOTHER'S DAY",
      "fathers_day": "FATHER'S DAY",
      "halloween": "HALLOWEEN SPECIAL",
    };

    return seasonal[event.toLowerCase()] || "SPECIAL OFFER";
  }

  private getSeasonalColors(event: string): string {
    const colors: Record<string, string> = {
      "black_friday": "Black background with gold accents",
      "cyber_monday": "Deep blue with electric cyan",
      "holiday": "Red and green with gold",
      "christmas": "Rich red, forest green, white",
      "new_year": "Midnight blue with gold sparkles",
      "valentines": "Red and pink with rose gold",
      "easter": "Soft pastels - lavender, mint, peach",
      "mothers_day": "Soft pink with white",
      "fathers_day": "Navy blue with silver",
      "halloween": "Orange and black with purple",
    };

    return colors[event.toLowerCase()] || "Bold contrasting colors";
  }

  private getAspectRatioString(width: number, height: number): string {
    const ratio = width / height;

    if (Math.abs(ratio - 1) < 0.1) return "ASPECT_1_1";
    if (Math.abs(ratio - 16/9) < 0.1) return "ASPECT_16_9";
    if (Math.abs(ratio - 9/16) < 0.1) return "ASPECT_9_16";
    if (Math.abs(ratio - 4/5) < 0.1) return "ASPECT_4_5";
    if (Math.abs(ratio - 3/2) < 0.1) return "ASPECT_3_2";

    return "ASPECT_4_5"; // Default portrait
  }
}
