/**
 * Provider Types
 *
 * Unified interface for multi-provider image generation system.
 * All providers must implement ImageProvider interface.
 */

import type { CreativeBrief } from "~/marketing/generation/creative-director.server";
import type { Product } from "~/lib/db.server";

export interface ImageProvider {
  name: string;

  /**
   * Generate an image using this provider
   * @param brief - Creative brief from Creative Director
   * @param product - Product data
   * @param options - Provider-specific options
   * @returns Image result with URL and metadata
   */
  generate(
    brief: CreativeBrief,
    product: Product,
    options: ProviderOptions
  ): Promise<ImageResult>;

  /**
   * Check if provider is available (API key configured)
   */
  isAvailable(): boolean;
}

export interface ProviderOptions {
  // API keys
  apiKey?: string;

  // Output dimensions
  width: number;
  height: number;

  // Store context
  storeId: string;

  // Model selection (for FASHN and model-based providers)
  adIndex?: number;
  winningModelId?: string;

  // Reference images
  productImageUrl?: string;

  // Ad copy for text overlays
  headline?: string;
  cta?: string;

  // Seasonal context
  seasonalEvent?: string;
}

export interface ImageResult {
  imageUrl: string;           // base64 data URL or HTTP URL
  provider: string;            // Provider name that generated this image
  strategy: string;            // Creative strategy used
  durationMs: number;          // Generation time
  fallback?: boolean;          // True if this was a fallback provider
  metadata?: Record<string, unknown>; // Provider-specific metadata
}

export type ProviderName =
  | "gemini"
  | "flux"
  | "bria"
  | "fashn"
  | "ideogram";
