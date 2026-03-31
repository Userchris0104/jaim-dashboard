/**
 * Bria Provider (via fal.ai)
 *
 * Bria AI specializes in commercial product photography:
 * - Product Shot: Clean isolated product on white/solid background
 * - Lifestyle Shot: Product in styled environment
 *
 * Best for: clean_product, specs_focused, styled_product strategies
 */

import { fal } from "@fal-ai/client";
import type { ImageProvider, ImageResult, ProviderOptions } from "./types";
import type { CreativeBrief } from "~/marketing/generation/creative-director.server";
import type { Product } from "~/lib/db.server";

const FAL_BRIA_PRODUCT_SHOT = "fal-ai/bria/product-shot";
// Note: Bria uses scene_description param for lifestyle shots (same endpoint)

export class BriaProvider implements ImageProvider {
  name = "bria";

  private apiKey: string | undefined;

  constructor(apiKey?: string) {
    this.apiKey = apiKey;
  }

  private configureClient() {
    if (this.apiKey) {
      fal.config({
        credentials: this.apiKey,
      });
    }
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
      throw new Error("fal.ai API key not configured");
    }

    if (!options.productImageUrl) {
      throw new Error("Bria requires product reference image");
    }

    // Determine shot type based on strategy
    const isProductShot = brief.creativeFormat === "product_hero";
    const model = FAL_BRIA_PRODUCT_SHOT; // Same endpoint for both types

    console.log(`[Bria] Using ${isProductShot ? "Product Shot" : "Lifestyle Shot"} via fal.ai`);

    // Configure client with API key
    this.configureClient();

    let imageUrl: string;

    // Build input based on shot type
    const input: any = {
      image_url: options.productImageUrl,
    };

    if (isProductShot) {
      // Product Shot: Clean isolated product on solid background
      // Note: Bria product-shot endpoint doesn't use background_color in the standard way
      // It uses scene_description for all scene modifications
      input.scene_description = "Clean white studio background with professional lighting";
    } else {
      // Lifestyle Shot: Product in styled environment
      input.scene_description = this.buildEnvironmentPrompt(brief);
    }

    const result = await fal.subscribe(model, {
      input,
      logs: true,
      onQueueUpdate: (update: { status: string }) => {
        if (update.status === "IN_PROGRESS") {
          console.log(`[Bria] ${isProductShot ? "Product" : "Lifestyle"} shot generation in progress...`);
        }
      },
    });

    const briaResult = result as {
      images?: Array<{ url: string }>;
    };

    if (!briaResult.images || briaResult.images.length === 0) {
      throw new Error("No image returned from Bria");
    }

    imageUrl = briaResult.images[0].url;

    const durationMs = Date.now() - startTime;

    console.log(`[Bria] Image generated successfully in ${durationMs}ms`);

    return {
      imageUrl,
      provider: this.name,
      strategy: brief.creativeFormat,
      durationMs,
      metadata: {
        model,
        shotType: isProductShot ? "product" : "lifestyle",
      },
    };
  }

  private buildEnvironmentPrompt(brief: CreativeBrief): string {
    // Build environment description for Bria Lifestyle Shot
    const parts: string[] = [];

    // Scene setting
    parts.push(brief.promptFragments.scene);

    // Background type
    if (brief.productPresentation.background.description) {
      parts.push(brief.productPresentation.background.description);
    }

    // Lighting
    parts.push(`${brief.promptFragments.lighting}`);

    // Color mood
    parts.push(`Color atmosphere: ${brief.colorMood.dominantMood}`);

    // Style
    parts.push(`Style: ${brief.promptFragments.style}`);

    return parts.join(". ");
  }
}
