/**
 * FASHN Provider (Direct API)
 *
 * FASHN.ai specializes in Product-to-Model AI for fashion e-commerce.
 * Generates realistic on-model product photography.
 *
 * Best for: model_lifestyle, emotion_lifestyle strategies for fashion/jewelry/accessories
 */

import type { ImageProvider, ImageResult, ProviderOptions } from "./types";
import type { CreativeBrief } from "~/marketing/generation/creative-director.server";
import type { Product } from "~/lib/db.server";
import { getStoreModels, selectModelPersona } from "~/marketing/generation/creative-director.server";

const FASHN_API_BASE = "https://api.fashn.ai/v1";

export class FashnProvider implements ImageProvider {
  name = "fashn";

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
      throw new Error("FASHN API key not configured");
    }

    if (!options.productImageUrl) {
      throw new Error("FASHN requires product reference image");
    }

    // Select model from store's unique model pool (3 models per gender)
    const rawGender = brief.modelDirection?.demographic.gender || "female";
    const gender: "female" | "male" = (rawGender === "female" || rawGender === "male") ? rawGender : "female";
    const storeModels = getStoreModels(options.storeId);
    const modelPersona = selectModelPersona(
      gender,
      options.storeId,
      options.adIndex || 0,
      options.winningModelId
    );

    console.log(`[FASHN] Generating on-model shot with ${modelPersona.name} (${modelPersona.id})`);

    // FASHN API v1.5+ expects:
    // - model_name: "product-to-model"
    // - inputs: { product_image, optional model_image, prompt, etc }

    const category = this.detectFashionCategory(product.title);
    const poseInstruction = brief.modelDirection?.pose || "natural standing pose, confident expression";

    // Build prompt for model persona and styling
    const modelDescription = modelPersona.description;
    const prompt = `${modelDescription}, ${poseInstruction}, ${brief.promptFragments.style || "professional fashion photography"}`;

    // Determine aspect ratio from dimensions
    const aspectRatio = this.getAspectRatio(options.width, options.height);

    const response = await fetch(`${FASHN_API_BASE}/run`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model_name: "product-to-model",
        inputs: {
          product_image: options.productImageUrl,
          prompt: prompt,
          aspect_ratio: aspectRatio,
          resolution: "1k", // Default resolution
          seed: Math.floor(Math.random() * 1000000),
          num_images: 1,
          output_format: "jpeg",
          return_base64: false,
        },
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`FASHN API error: ${response.status} - ${error}`);
    }

    const result = await response.json() as {
      id?: string;
      error?: string;
    };

    if (result.error) {
      throw new Error(`FASHN API error: ${result.error}`);
    }

    if (!result.id) {
      throw new Error("No prediction ID returned from FASHN API");
    }

    console.log(`[FASHN] Prediction created: ${result.id}, polling for completion...`);

    // Poll for completion (FASHN v1.5 uses async prediction pattern)
    const imageUrl = await this.pollForCompletion(result.id);

    const durationMs = Date.now() - startTime;

    console.log(`[FASHN] On-model image generated in ${durationMs}ms`);

    return {
      imageUrl,
      provider: this.name,
      strategy: brief.creativeFormat,
      durationMs,
      metadata: {
        modelPersona: modelPersona.name,
        modelId: modelPersona.id,
        category,
      },
    };
  }

  private getAspectRatio(width: number, height: number): string {
    const ratio = width / height;

    // Map to FASHN's supported aspect ratios
    if (Math.abs(ratio - 1) < 0.1) return "1:1"; // Square
    if (Math.abs(ratio - 0.75) < 0.1) return "3:4"; // Portrait
    if (Math.abs(ratio - 0.5625) < 0.1) return "9:16"; // Story
    if (Math.abs(ratio - 1.33) < 0.1) return "4:3"; // Landscape
    if (Math.abs(ratio - 1.78) < 0.1) return "16:9"; // Wide landscape

    // Default to portrait for most ad formats
    return height > width ? "3:4" : "4:3";
  }

  private detectFashionCategory(title: string): string {
    const lower = title.toLowerCase();

    if (/dress|gown/i.test(lower)) return "dress";
    if (/shirt|blouse|top/i.test(lower)) return "shirt";
    if (/pants|jeans|trousers/i.test(lower)) return "pants";
    if (/jacket|coat|blazer/i.test(lower)) return "jacket";
    if (/skirt/i.test(lower)) return "skirt";
    if (/shorts/i.test(lower)) return "shorts";
    if (/sweater|pullover/i.test(lower)) return "sweater";
    if (/hoodie/i.test(lower)) return "hoodie";
    if (/shoes|boots|sneakers/i.test(lower)) return "footwear";
    if (/jewelry|necklace|bracelet|ring|earring/i.test(lower)) return "jewelry";
    if (/watch/i.test(lower)) return "watch";
    if (/bag|purse|clutch/i.test(lower)) return "bag";

    return "apparel"; // Default
  }

  private async pollForCompletion(predictionId: string): Promise<string> {
    const maxAttempts = 60; // 60 attempts × 2s = 120s max wait (FASHN takes ~12s typically)
    const pollInterval = 2000; // 2 seconds

    for (let i = 0; i < maxAttempts; i++) {
      await new Promise(resolve => setTimeout(resolve, pollInterval));

      const response = await fetch(`${FASHN_API_BASE}/status/${predictionId}`, {
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
        },
      });

      if (!response.ok) {
        throw new Error(`FASHN poll failed: ${response.status}`);
      }

      const status = await response.json() as {
        id: string;
        status: string;
        output?: string[];
        error?: string;
      };

      if (status.status === "completed" && status.output && status.output.length > 0) {
        console.log(`[FASHN] Prediction completed after ${(i + 1) * 2}s`);
        return status.output[0]; // Return first image URL
      }

      if (status.status === "failed" || status.error) {
        const errorMsg = typeof status.error === 'string'
          ? status.error
          : JSON.stringify(status.error);
        throw new Error(`FASHN prediction failed: ${errorMsg || "unknown error"}`);
      }

      if (i % 5 === 0) {
        console.log(`[FASHN] Prediction ${predictionId} status: ${status.status}, attempt ${i + 1}/${maxAttempts}`);
      }
    }

    throw new Error("FASHN prediction timed out after 120 seconds");
  }
}
