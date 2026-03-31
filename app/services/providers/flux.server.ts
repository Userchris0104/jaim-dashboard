/**
 * FLUX Provider (via fal.ai ONLY)
 *
 * CRITICAL COMPLIANCE RULE:
 * FLUX.1 Kontext Pro MUST be accessed via fal.ai's commercial license.
 * NEVER use Black Forest Labs direct API (api.bfl.ai) - violates TOS for third-party SaaS.
 *
 * Best for: UGC-style content, scroll-stoppers, authentic creator aesthetic
 */

import { fal } from "@fal-ai/client";
import type { ImageProvider, ImageResult, ProviderOptions } from "./types";
import type { CreativeBrief } from "~/marketing/generation/creative-director.server";
import type { Product } from "~/lib/db.server";

const FAL_FLUX_MODEL = "fal-ai/flux-pro/kontext";

export class FluxProvider implements ImageProvider {
  name = "flux";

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
      throw new Error("FLUX Kontext requires product reference image");
    }

    // Configure client with API key
    this.configureClient();

    // Build instruction prompt for FLUX Kontext
    const instructionPrompt = this.buildFluxPrompt(brief, product, options);

    console.log(`[FLUX] Generating with Kontext Pro via fal.ai`);
    console.log(`[FLUX] Instruction: ${instructionPrompt.substring(0, 200)}...`);

    // Call fal.ai FLUX Kontext Pro (image-to-image endpoint)
    // Note: Image size is determined by the reference image, not explicitly set
    const result = await fal.subscribe(FAL_FLUX_MODEL, {
      input: {
        image_url: options.productImageUrl,
        prompt: instructionPrompt,
        num_inference_steps: 28, // Good balance of quality/speed
        guidance_scale: 3.5, // Moderate guidance for natural results
        seed: Date.now(), // For reproducibility in logs
      },
      logs: true,
      onQueueUpdate: (update: { status: string }) => {
        if (update.status === "IN_PROGRESS") {
          console.log("[FLUX] Generation in progress...");
        }
      },
    });

    const fluxResult = result as {
      images?: Array<{ url: string; content_type: string }>;
    };

    if (!fluxResult.images || fluxResult.images.length === 0) {
      throw new Error("No image returned from FLUX via fal.ai");
    }

    const imageUrl = fluxResult.images[0].url;
    const durationMs = Date.now() - startTime;

    console.log(`[FLUX] Image generated successfully in ${durationMs}ms`);

    return {
      imageUrl,
      provider: this.name,
      strategy: brief.creativeFormat,
      durationMs,
      metadata: {
        model: FAL_FLUX_MODEL,
        via: "fal.ai",
        compliance: "licensed",
      },
    };
  }

  private buildFluxPrompt(
    brief: CreativeBrief,
    product: Product,
    options: ProviderOptions
  ): string {
    // FLUX Kontext works best with simple, direct instructions
    // It uses the reference image as the base and modifies the context
    const parts: string[] = [];

    // For UGC styles, emphasize authenticity
    if (brief.creativeFormat === "ugc_style") {
      parts.push("Transform this into authentic user-generated content:");
      parts.push("- Real person's hand holding product toward camera");
      parts.push("- Casual home environment in background (bedroom, kitchen, living room)");
      parts.push("- Natural smartphone camera perspective");
      parts.push("- Warm natural lighting from window");
      parts.push("- Slight imperfection for authenticity");
      parts.push("- NO studio setup, NO professional photography");
    } else {
      // Default: lifestyle context
      parts.push(`Transform this into: ${brief.visualConcept}`);
      parts.push(`Setting: ${brief.promptFragments.scene}`);
      parts.push(`Style: ${brief.promptFragments.style}`);
      parts.push(`Lighting: ${brief.promptFragments.lighting}`);
    }

    // Add color mood
    parts.push(`Color mood: ${brief.colorMood.dominantMood}, ${brief.colorMood.temperature} tones`);

    // Critical: preserve product fidelity
    parts.push("CRITICAL: Keep the product EXACTLY as shown in reference image - same colors, same design, same every detail.");

    return parts.join("\n");
  }
}
