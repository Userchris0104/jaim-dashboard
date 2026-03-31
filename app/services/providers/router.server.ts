/**
 * Image Provider Router
 *
 * Smart routing system that selects the optimal image generation provider
 * based on creative strategy, product characteristics, and business constraints.
 *
 * Provider Selection Logic:
 * - model_lifestyle & emotion_lifestyle → FASHN.ai (on-model fashion)
 * - clean_product & specs_focused → Bria Product Shot via fal.ai
 * - styled_product → Bria Lifestyle Shot via fal.ai
 * - ugc_discovery & scroll_stopper → FLUX.1 Kontext Pro via fal.ai
 * - seasonal + event within 45 days + text needed → Ideogram 3.0
 * - all fallbacks → Gemini (proven reliable)
 *
 * CRITICAL COMPLIANCE:
 * FLUX must ONLY be accessed via fal.ai. NEVER use BFL direct API.
 */

import type { CreativeBrief } from "~/marketing/generation/creative-director.server";
import type { Product } from "~/lib/db.server";
import type { ImageProvider, ImageResult, ProviderOptions } from "./types";
import { GeminiProvider } from "./gemini.server";
import { FluxProvider } from "./flux.server";
import { BriaProvider } from "./bria.server";
import { FashnProvider } from "./fashn.server";
import { IdeogramProvider } from "./ideogram.server";
import { getUpcomingEvent } from "~/services/seasonal.server";

export interface ProviderEnvironment {
  GEMINI_API_KEY?: string;
  FAL_API_KEY?: string;      // Covers both FLUX and Bria via fal.ai
  FASHN_API_KEY?: string;
  IDEOGRAM_API_KEY?: string;
}

export class ImageProviderRouter {
  private gemini: GeminiProvider;
  private flux: FluxProvider;
  private bria: BriaProvider;
  private fashn: FashnProvider;
  private ideogram: IdeogramProvider;

  constructor(env: ProviderEnvironment) {
    this.gemini = new GeminiProvider(env.GEMINI_API_KEY);
    this.flux = new FluxProvider(env.FAL_API_KEY);
    this.bria = new BriaProvider(env.FAL_API_KEY);
    this.fashn = new FashnProvider(env.FASHN_API_KEY);
    this.ideogram = new IdeogramProvider(env.IDEOGRAM_API_KEY);
  }

  /**
   * Route image generation to the optimal provider based on creative strategy
   */
  async generate(
    brief: CreativeBrief,
    product: Product,
    options: ProviderOptions
  ): Promise<ImageResult> {
    const strategy = brief.creativeFormat;
    const seasonalEvent = options.seasonalEvent;

    console.log(`[ProviderRouter] === PROVIDER ROUTER CALLED ===`);
    console.log(`[ProviderRouter] Product: ${product.title}`);
    console.log(`[ProviderRouter] Strategy: ${strategy}`);
    console.log(`[ProviderRouter] Product image URL: ${options.productImageUrl?.substring(0, 80)}...`);
    console.log(`[ProviderRouter] Available providers:`, this.getAvailableProviders().join(', '));

    // PRIORITY 1: Seasonal events with text overlay (if Ideogram available)
    if (seasonalEvent && this.shouldUseIdeogram(seasonalEvent)) {
      if (this.ideogram.isAvailable()) {
        try {
          console.log(`[ProviderRouter] Selected: Ideogram (seasonal event: ${seasonalEvent})`);
          return await this.ideogram.generate(brief, product, {
            ...options,
            apiKey: options.apiKey,
          });
        } catch (error) {
          console.error(`[ProviderRouter] Ideogram failed:`, error);
          // Fall through to other providers
        }
      } else {
        console.log(`[ProviderRouter] Ideogram not available for seasonal event ${seasonalEvent}`);
      }
    }

    // PRIORITY 2: Model lifestyle shots for fashion (if FASHN available)
    if (strategy === "model_lifestyle" && this.isFashionProduct(product)) {
      if (this.fashn.isAvailable()) {
        try {
          console.log(`[ProviderRouter] Selected: FASHN (fashion model lifestyle)`);
          return await this.fashn.generate(brief, product, options);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          const errorStack = error instanceof Error ? error.stack : undefined;
          console.error(`[ProviderRouter] FASHN failed:`, errorMessage);
          if (errorStack) console.error(`[ProviderRouter] FASHN stack:`, errorStack.substring(0, 500));
          // Fall through to Gemini
        }
      } else {
        console.log(`[ProviderRouter] FASHN not available, falling back to Gemini for model shot`);
      }
    }

    // PRIORITY 3: Product hero shots (if Bria available)
    if (strategy === "product_hero") {
      if (this.bria.isAvailable()) {
        try {
          console.log(`[ProviderRouter] Selected: Bria Product Shot`);
          return await this.bria.generate(brief, product, options);
        } catch (error) {
          console.error(`[ProviderRouter] Bria failed:`, error);
          // Fall through to Gemini
        }
      } else {
        console.log(`[ProviderRouter] Bria not available, falling back to Gemini for product shot`);
      }
    }

    // PRIORITY 4: UGC style (if FLUX available via fal.ai)
    if (strategy === "ugc_style") {
      if (this.flux.isAvailable()) {
        try {
          console.log(`[ProviderRouter] Selected: FLUX Kontext Pro via fal.ai (UGC style)`);
          return await this.flux.generate(brief, product, options);
        } catch (error) {
          console.error(`[ProviderRouter] FLUX failed:`, error);
          // Fall through to Gemini
        }
      } else {
        console.log(`[ProviderRouter] FLUX not available, falling back to Gemini for UGC`);
      }
    }

    // FALLBACK: Gemini for all other cases
    if (this.gemini.isAvailable()) {
      console.log(`[ProviderRouter] Selected: Gemini (fallback)`);
      const result = await this.gemini.generate(brief, product, options);
      result.fallback = true;
      return result;
    }

    throw new Error("No image providers available");
  }

  /**
   * Check if seasonal event is within 45 days and needs text overlay
   */
  private shouldUseIdeogram(seasonalEvent: string): boolean {
    const upcomingEvent = getUpcomingEvent();

    if (!upcomingEvent) {
      return false;
    }

    // Check if event matches and is within urgency window
    const eventLower = seasonalEvent.toLowerCase();
    const upcomingLower = upcomingEvent.name.toLowerCase();

    if (upcomingLower.includes(eventLower) || eventLower.includes(upcomingLower)) {
      // Use Ideogram for high urgency events (< 14 days out)
      return upcomingEvent.urgencyLevel === "high";
    }

    return false;
  }

  /**
   * Detect if product is fashion/wearable
   */
  private isFashionProduct(product: Product): boolean {
    const text = `${product.title} ${product.description || ''} ${product.product_type || ''}`.toLowerCase();

    return /\b(dress|shirt|blouse|pants|jeans|jacket|coat|sweater|hoodie|skirt|top|shorts|shoes|boots|sneakers|heels|jewelry|necklace|bracelet|ring|earring|watch)\b/.test(text);
  }

  /**
   * Get available providers (for debugging/telemetry)
   */
  getAvailableProviders(): string[] {
    const available: string[] = [];

    if (this.gemini.isAvailable()) available.push("gemini");
    if (this.flux.isAvailable()) available.push("flux");
    if (this.bria.isAvailable()) available.push("bria");
    if (this.fashn.isAvailable()) available.push("fashn");
    if (this.ideogram.isAvailable()) available.push("ideogram");

    return available;
  }
}
