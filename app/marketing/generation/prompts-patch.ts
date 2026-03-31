/**
 * Brand Guidance Patch for prompts.server.ts
 *
 * This patch adds optional brandGuidance to PromptInput, injecting the brand profile's
 * image generation guidance into the assembled prompt.
 *
 * Apply this patch to connect brand-profile.server.ts → buildJAIMPrompt()
 *
 * Usage:
 * 1. Get brand profile: const profile = await getBrandProfile(db, storeId)
 * 2. Extract guidance: const guidance = profile?.image_generation_guidance
 * 3. Pass to prompt: buildJAIMPrompt({ ...input, brandGuidance: guidance })
 */

import type { BrandGuidance, BrandIdentity, PromptInput } from "./prompts.server";
import type { BrandProfile } from "../shopify/brand-profile.server";
import { brandProfileToBrandIdentity } from "../shopify/brand-profile.server";

/**
 * Enhance PromptInput with brand profile data
 *
 * Takes a base PromptInput and enriches it with brand profile data,
 * including both BrandIdentity (colors, tone) and BrandGuidance (style directives).
 */
export function applyBrandProfile(
  input: PromptInput,
  profile: BrandProfile | null
): PromptInput {
  if (!profile) {
    return input;
  }

  // Convert profile to BrandIdentity
  const brandIdentity = brandProfileToBrandIdentity(profile);

  // Merge with any existing brand identity in input
  const mergedIdentity: Partial<BrandIdentity> = {
    ...brandIdentity,
    ...input.brandIdentity, // Input overrides profile
  };

  return {
    ...input,
    brandIdentity: mergedIdentity,
    brandGuidance: profile.image_generation_guidance,
  };
}

/**
 * Extract just the guidance portion from a brand profile
 *
 * Use this when you only need the style directives, not the full identity.
 */
export function extractBrandGuidance(profile: BrandProfile | null): BrandGuidance | undefined {
  return profile?.image_generation_guidance;
}

/**
 * Build a brand guidance chunk for manual prompt assembly
 *
 * Returns a formatted string that can be appended to any prompt.
 */
export function buildBrandGuidanceChunk(guidance: BrandGuidance): string {
  const parts: string[] = [];

  if (guidance.style_prompt) {
    parts.push(guidance.style_prompt);
  }

  if (guidance.color_directive) {
    parts.push(`Color directive: ${guidance.color_directive}`);
  }

  if (guidance.mood_keywords?.length > 0) {
    parts.push(`Mood: ${guidance.mood_keywords.join(", ")}`);
  }

  if (guidance.lighting_style) {
    parts.push(`Lighting: ${guidance.lighting_style}`);
  }

  if (guidance.background_style) {
    parts.push(`Background: ${guidance.background_style}`);
  }

  if (guidance.avoid_keywords?.length > 0) {
    parts.push(`Avoid: ${guidance.avoid_keywords.join(", ")}`);
  }

  return `Brand-specific guidance: ${parts.join(". ")}`;
}

/**
 * Check if brand guidance should be applied
 *
 * Returns true if the profile has meaningful guidance that differs from defaults.
 */
export function shouldApplyBrandGuidance(profile: BrandProfile | null): boolean {
  if (!profile) return false;

  const guidance = profile.image_generation_guidance;

  // Check if guidance has meaningful content
  return !!(
    guidance.style_prompt ||
    guidance.color_directive ||
    (guidance.mood_keywords && guidance.mood_keywords.length > 0)
  );
}

/**
 * Create default brand guidance for stores without a profile
 *
 * Returns neutral guidance that won't override auto-detection.
 */
export function getDefaultBrandGuidance(): BrandGuidance {
  return {
    style_prompt: "Professional e-commerce photography with clean, modern aesthetic",
    color_directive: "Use product's natural colors as primary, complement with neutral backgrounds",
    mood_keywords: ["professional", "clean", "trustworthy"],
    avoid_keywords: ["cluttered", "low quality", "amateur"],
    lighting_style: "Soft, even, professional studio lighting",
    background_style: "Clean neutral background that complements product",
  };
}

// =============================================================================
// TYPE RE-EXPORTS for convenience
// =============================================================================

export type { BrandGuidance, BrandIdentity, PromptInput } from "./prompts.server";
export type { BrandProfile } from "../shopify/brand-profile.server";
