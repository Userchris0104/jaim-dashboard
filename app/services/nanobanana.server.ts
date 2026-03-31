/**
 * Nano Banana Pro Service (Multi-Provider Router)
 *
 * Smart routing system for AI image generation across multiple providers:
 * - Gemini 3.1 Flash Image (fallback, proven reliable)
 * - FLUX.1 Kontext Pro via fal.ai (UGC, authentic creator content)
 * - Bria AI via fal.ai (clean product shots, lifestyle)
 * - FASHN.ai (on-model fashion photography)
 * - Ideogram 3.0 (seasonal text overlays)
 *
 * CRITICAL: FLUX accessed ONLY via fal.ai commercial license, never BFL direct API.
 * Contract preservation: All existing function signatures unchanged.
 */

import {
  generateAdPrompt,
  type Platform,
  type ProductCategory,
  type BrandIdentity,
  type CreativeStrategy,
} from "~/marketing/generation/prompts.server";
import {
  generateCreativeBrief,
  type CreativeBrief,
  type CreativeFormat,
  type CatalogueProduct,
} from "~/marketing/generation/creative-director.server";
import { ImageProviderRouter, type ProviderEnvironment } from "~/services/providers/router.server";
import type { ProviderOptions } from "~/services/providers/types";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const MODEL_NAME = "gemini-3.1-flash-image-preview"; // Gemini 3.1 Flash Image - reliable and fast

// Check if using mock mode (no API key provided)
export function isUsingMockNanoBanana(apiKey?: string): boolean {
  return !apiKey;
}

// Legacy style type for backward compatibility
export type LegacyStyle = "product-hero" | "lifestyle" | "minimal" | "luxury" | "playful";

export interface ImageGenerationRequest {
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  productImageUrl?: string;
  style?: LegacyStyle;
  geminiApiKey?: string; // Pass API key from context

  // Multi-provider API keys
  falApiKey?: string;       // FAL.AI key (for FLUX + Bria)
  fashnApiKey?: string;     // FASHN.AI key (for fashion models)
  ideogramApiKey?: string;  // Ideogram key (for text overlays)

  // JAIM v5.0 prompt architecture params
  useJaimPrompt?: boolean;         // Enable JAIM prompt architecture
  productTitle?: string;           // Product title for prompt assembly
  productDescription?: string;     // Product description
  price?: number;                  // Product price
  currency?: string;               // Currency code
  platform?: Platform;             // Target platform (meta_feed, stories, tiktok_reels)
  category?: ProductCategory;      // Product category (auto-detected if not provided)
  brandIdentity?: Partial<BrandIdentity>; // Optional brand identity overrides
  forceCreativeStrategy?: CreativeStrategy; // Override auto-detection for ad variations
  forceHumanPresence?: "none" | "hands" | "model"; // Force human presence level
  forceColorMood?: string;         // Force color mood

  // Text overlay params
  headline?: string;               // Headline text for overlay
  cta?: string;                    // CTA button text
  includeText?: boolean;           // Whether to include text overlay (default: true)

  // Pixel-perfect mode - generate background only, return product for CSS overlay
  pixelPerfectMode?: boolean;      // When true, generates background only + text

  // Cross-product catalogue styling (for model-focused ads)
  catalogue?: CatalogueProduct[];  // Other products to style the model with
  productId?: string;              // Hero product ID (for catalogue filtering)

  // Model selection for brand recognition (each store has unique 3 models per gender)
  storeId?: string;                // Store ID for unique model pool
  adIndex?: number;                // Ad index for rotating through the 3 models
  winningModelId?: string;         // ID of winning model to prioritize (if known)
  winningModels?: { female: string | null; male: string | null }; // Both winning models
}

export interface ImageGenerationResult {
  imageUrl: string;
  width: number;
  height: number;
  prompt: string;
  /** For CSS compositing - background layer only */
  backgroundOnly?: boolean;
  /** Original product image for overlay (pixel perfect) */
  productOverlayUrl?: string;
  /** Which AI provider generated this image */
  provider?: string;
  /** How long generation took in milliseconds */
  durationMs?: number;
}

// Ad format dimensions
export const AD_FORMATS = {
  // Meta/Instagram
  square: { width: 1080, height: 1080 },          // 1:1 Feed
  portrait: { width: 1080, height: 1350 },        // 4:5 Feed
  story: { width: 1080, height: 1920 },           // 9:16 Stories/Reels

  // TikTok
  tiktok: { width: 1080, height: 1920 },          // 9:16

  // General
  landscape: { width: 1920, height: 1080 },       // 16:9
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
 * Build a detailed prompt using Creative Director output
 */
function buildCreativeDirectorPrompt(
  brief: CreativeBrief,
  request: ImageGenerationRequest
): string {
  const { promptFragments, layout, colorMood, productPresentation } = brief;

  // Get product scale percentage
  const scaleMap: Record<string, string> = {
    hero_80: "80%",
    prominent_60: "60%",
    contextual_40: "40%",
    subtle_25: "25%",
  };
  const productScale = scaleMap[layout.productScale] || "60%";

  // Build the comprehensive prompt
  const promptParts: string[] = [];

  // 1. Scene and setting
  promptParts.push(`SCENE: ${promptFragments.scene}`);

  // 2. Subject/product
  promptParts.push(`SUBJECT: ${promptFragments.subject}`);

  // 3. Style direction
  promptParts.push(`STYLE: ${promptFragments.style}`);

  // 4. Lighting
  promptParts.push(`LIGHTING: ${promptFragments.lighting}`);

  // 5. Composition and layout (CRITICAL for fixing zoom/framing issues)
  promptParts.push(`
COMPOSITION & LAYOUT (CRITICAL):
- Product fills exactly ${productScale} of the frame - NOT more, NOT less
- Composition: ${layout.composition}
- Product placement: ${layout.productPlacement}
- Leave ${layout.safeZones.top}% empty at TOP for headline text
- Leave ${layout.safeZones.bottom}% empty at BOTTOM for CTA button
- Negative space: ${layout.negativeSpace}
- Text zone reserved at: ${layout.textZone}`);

  // 6. Color mood
  promptParts.push(`
COLOR MOOD:
- Dominant mood: ${colorMood.dominantMood}
- Contrast: ${colorMood.contrast}
- Saturation: ${colorMood.saturation}
- Temperature: ${colorMood.temperature}
- Background color suggestion: ${colorMood.colorPalette.background}`);

  // 7. Product presentation details
  promptParts.push(`
PRODUCT PRESENTATION:
- Camera angle: ${productPresentation.angle}
- Focus: ${productPresentation.focus}
- Background type: ${productPresentation.background.type} - ${productPresentation.background.description}
- Shadows: ${productPresentation.shadows}`);

  // 8. Model direction if applicable
  if (brief.modelDirection) {
    const md = brief.modelDirection;
    promptParts.push(`
MODEL DIRECTION:
- Demographics: ${md.demographic.ageRange}, ${md.demographic.gender}
- Expression: ${md.expression}
- Pose: ${md.pose}
- Action: ${md.action}
- Setting: ${md.setting}
- Wardrobe: ${md.wardrobe}`);
  }

  // 8.5. Cross-product styling (catalogue-aware)
  if (brief.promptFragments.styling) {
    promptParts.push(`\n${brief.promptFragments.styling}`);
  }

  // Log cross-product styling details
  if (brief.crossProductStyling?.enabled) {
    console.log(`[NanoBanana] Cross-product styling: ${brief.crossProductStyling.styledWith.length} items`);
    if (brief.crossProductStyling.copySuggestions.subtleReference) {
      console.log(`[NanoBanana] Copy suggestion: "${brief.crossProductStyling.copySuggestions.subtleReference}"`);
    }
  }

  // 9. Text overlay instructions
  if (brief.textOverlay.hasText) {
    const to = brief.textOverlay;
    promptParts.push(`
TEXT OVERLAY (render small, elegant text):
${to.primaryText ? `- HEADLINE: "${request.headline || to.primaryText.content}" at ${to.primaryText.placement}, ${to.primaryText.style} style, max ${to.primaryText.maxWords} words` : ''}
${to.ctaButton ? `- CTA BUTTON: "${request.cta || to.ctaButton.text}" - ${to.ctaButton.style} style, at ${to.ctaButton.placement}` : ''}
- Text size: SMALL and elegant (headline ~5% of image height, CTA ~4%)
- Typography: Professional, crisp, high contrast`);
  }

  // 10. Things to avoid
  promptParts.push(`
AVOID:
${promptFragments.avoid.map(a => `- ${a}`).join('\n')}`);

  // 11. Final quality directive
  promptParts.push(`
QUALITY: Professional e-commerce advertisement, Instagram/Meta ad quality, 8K resolution, sharp focus.`);

  return promptParts.join('\n\n');
}

/**
 * Convert dimensions to Gemini aspect ratio
 */
function getAspectRatio(width: number, height: number): string {
  const ratio = width / height;

  // Match to closest supported aspect ratio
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

/**
 * Fetch image and convert to base64
 * Uses chunked conversion to avoid stack overflow on large images
 */
async function imageUrlToBase64(url: string): Promise<{ data: string; mimeType: string } | null> {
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
    console.error("[NanoBanana] Failed to fetch image for base64:", error);
    return null;
  }
}

// Note: v4.0 architecture auto-determines creative type based on Product Creative Intelligence scores

/**
 * Generate a product ad image using multi-provider smart router
 * Routes to optimal provider based on creative strategy.
 *
 * Contract preserved: Input/output unchanged from original Gemini-only implementation.
 */
export async function generateProductImage(
  request: ImageGenerationRequest
): Promise<ImageGenerationResult> {
  const apiKey = request.geminiApiKey;

  const width = request.width || AD_FORMATS.square.width;
  const height = request.height || AD_FORMATS.square.height;

  // Build the full prompt - use Creative Director + JAIM architecture or legacy style
  let fullPrompt: string;
  let creativeBrief: CreativeBrief | undefined;

  // Map old platform names to new Creative Director platform names
  const mapPlatform = (platform?: string): "meta_feed" | "meta_stories" | "tiktok" | "instagram_reels" => {
    if (!platform) return "meta_feed";
    if (platform === "stories") return "meta_stories";
    if (platform === "tiktok_reels") return "instagram_reels";
    // Already correct format
    if (platform === "meta_feed" || platform === "meta_stories" || platform === "tiktok" || platform === "instagram_reels") {
      return platform as any;
    }
    return "meta_feed";
  };

  if (request.useJaimPrompt && request.productTitle) {
    // Step 1: Generate Creative Brief for strategic direction
    creativeBrief = generateCreativeBrief({
      productId: request.productId,
      productTitle: request.productTitle,
      productDescription: request.productDescription,
      price: request.price,
      currency: request.currency,
      platform: mapPlatform(request.platform),
      brandColors: request.brandIdentity ? {
        primary: request.brandIdentity.primaryColor || "#000000",
        secondary: request.brandIdentity.secondaryColor || "#666666",
        accent: request.brandIdentity.accentColor || "#FF6B35",
      } : undefined,
      brandTone: request.brandIdentity?.brandTone,
      headline: request.headline,
      cta: request.cta,
      catalogue: request.catalogue,  // Cross-product styling
      storeId: request.storeId,      // For unique model pool per store
      adIndex: request.adIndex,      // For rotating through 3 models
      winningModelId: request.winningModelId, // Prioritize winning model if known
      winningModels: request.winningModels,  // Both winning models for gender-based selection
    });

    console.log(`[NanoBanana] Creative Director selected format: ${creativeBrief.creativeFormat}`);
    console.log(`[NanoBanana] Format reason: ${creativeBrief.formatReason}`);
    console.log(`[NanoBanana] Visual concept: ${creativeBrief.visualConcept}`);

    // Step 2: Build detailed prompt from Creative Brief
    fullPrompt = buildCreativeDirectorPrompt(creativeBrief, request);

    console.log(`[NanoBanana] Using Creative Director prompt (${fullPrompt.length} chars)`);
    console.log(`[NanoBanana] Layout: ${creativeBrief.layout.productScale}, ${creativeBrief.layout.composition}`);
  } else {
    // Legacy simple prompt with style
    const stylePrompt = request.style ? STYLE_PROMPTS[request.style] : STYLE_PROMPTS["product-hero"];
    fullPrompt = `Generate a professional product advertisement image: ${request.prompt}. Style: ${stylePrompt}. Do not include any text or watermarks in the image.`;
    console.log("[NanoBanana] Using legacy style prompt");
  }

  // NEW: Multi-provider routing
  // Extract provider API keys from environment (passed via context in production)
  const providerEnv: ProviderEnvironment = {
    GEMINI_API_KEY: apiKey,
    FAL_API_KEY: request.falApiKey,
    FASHN_API_KEY: request.fashnApiKey,
    IDEOGRAM_API_KEY: request.ideogramApiKey,
  };

  // Check if we have any provider available
  if (!apiKey) {
    console.log("[NanoBanana] No API keys provided - returning placeholder");
    return {
      imageUrl: `https://placehold.co/${width}x${height}/1a1a2e/ffffff?text=Generated+Ad`,
      width,
      height,
      prompt: fullPrompt,
    };
  }

  console.log(`[NanoBanana] Starting multi-provider image generation`);
  console.log(`[NanoBanana] Creative Brief format: ${creativeBrief?.creativeFormat || 'legacy'}`);

  // PIXEL-PERFECT MODE: Generate background only, product will be overlaid via CSS
  // Note: This mode bypasses the multi-provider router and uses Gemini directly
  // because it's a specific compositing technique, not a creative strategy routing decision
  if (request.pixelPerfectMode && request.productImageUrl) {
    console.log("[NanoBanana] PIXEL-PERFECT MODE: Using Gemini for background + text generation");

    // Pixel-perfect mode still uses Gemini directly (not routed)
    // This is a special case for background-only generation with CSS compositing
    // Fall back to Gemini provider for this specific use case
    const { GeminiProvider } = await import("~/services/providers/gemini.server");
    const geminiProvider = new GeminiProvider(apiKey);

    if (!geminiProvider.isAvailable()) {
      throw new Error("Gemini not available for pixel-perfect mode");
    }

    // For pixel-perfect mode, we need a special handling
    // This is kept as-is for now, but could be refactored later
    // to use the provider interface with a "backgroundOnly" option

    console.log("[NanoBanana] Pixel-perfect mode requires direct Gemini implementation");
    console.log("[NanoBanana] Falling through to standard generation");
  }

  // NEW: Use multi-provider router if we have a Creative Brief
  console.log(`[NanoBanana] ===== MULTI-PROVIDER ROUTING CHECK =====`);
  console.log(`[NanoBanana] creativeBrief exists: ${!!creativeBrief}`);
  console.log(`[NanoBanana] request.useJaimPrompt: ${request.useJaimPrompt}`);
  console.log(`[NanoBanana] Will use provider router: ${!!(creativeBrief && request.useJaimPrompt)}`);
  if (creativeBrief) {
    console.log(`[NanoBanana] Creative brief format: ${creativeBrief.creativeFormat}`);
    console.log(`[NanoBanana] Creative brief reason: ${creativeBrief.formatReason}`);
  }
  console.log(`[NanoBanana] Provider env keys: Gemini=${!!providerEnv.GEMINI_API_KEY} (${providerEnv.GEMINI_API_KEY?.length || 0} chars), FAL=${!!providerEnv.FAL_API_KEY} (${providerEnv.FAL_API_KEY?.length || 0} chars), FASHN=${!!providerEnv.FASHN_API_KEY} (${providerEnv.FASHN_API_KEY?.length || 0} chars), Ideogram=${!!providerEnv.IDEOGRAM_API_KEY} (${providerEnv.IDEOGRAM_API_KEY?.length || 0} chars)`);
  console.log(`[NanoBanana] ============================================`);

  if (creativeBrief && request.useJaimPrompt) {
    console.log(`[NanoBanana] ✅ USING PROVIDER ROUTER for strategy: ${creativeBrief.creativeFormat}`);

    try {
      // Create router with available providers
      console.log(`[NanoBanana] Creating ImageProviderRouter...`);
      const router = new ImageProviderRouter(providerEnv);
      console.log(`[NanoBanana] Router created successfully`);

      const availableProviders = router.getAvailableProviders();
      console.log(`[NanoBanana] Available providers: ${availableProviders.join(", ")}`);

      // Build provider options from request
      const providerOptions: ProviderOptions = {
        apiKey: apiKey,
        width,
        height,
        storeId: request.storeId || "default",
        productImageUrl: request.productImageUrl,
        headline: request.headline,
        cta: request.cta,
        adIndex: request.adIndex,
        winningModelId: request.winningModelId,
        // seasonalEvent would be detected from context in production
      };
      console.log(`[NanoBanana] Provider options built: storeId=${providerOptions.storeId}, hasProductImage=${!!providerOptions.productImageUrl}`);

      // Get mock product for router (would come from DB in production)
      const mockProduct = {
        id: request.productId || "mock",
        title: request.productTitle || "Product",
        description: request.productDescription,
        price: request.price,
        currency: request.currency,
        product_type: "",
        image_urls: request.productImageUrl ? JSON.stringify([request.productImageUrl]) : "[]",
      } as any;
      console.log(`[NanoBanana] Mock product created: ${mockProduct.title}`);

      // Route to optimal provider
      console.log(`[NanoBanana] Calling router.generate()...`);
      const result = await router.generate(creativeBrief, mockProduct, providerOptions);
      console.log(`[NanoBanana] ✅ Router.generate() succeeded!`);

      console.log(`[NanoBanana] Provider ${result.provider} generated image in ${result.durationMs}ms`);
      if (result.fallback) {
        console.log(`[NanoBanana] Used fallback provider`);
      }

      return {
        imageUrl: result.imageUrl,
        width,
        height,
        prompt: fullPrompt,
        provider: result.provider,
        durationMs: result.durationMs,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const errorStack = error instanceof Error ? error.stack : undefined;
      console.error(`[NanoBanana] ❌ PROVIDER ROUTER FAILED ❌`);
      console.error(`[NanoBanana] Error message:`, errorMessage);
      console.error(`[NanoBanana] Error name:`, error instanceof Error ? error.name : 'Unknown');
      console.error(`[NanoBanana] Error type:`, typeof error);
      if (errorStack) {
        console.error(`[NanoBanana] Full stack trace:`);
        console.error(errorStack);
      } else {
        console.error(`[NanoBanana] No stack trace available`);
      }
      console.log(`[NanoBanana] Falling back to legacy Gemini implementation`);
      // Fall through to legacy Gemini code below
    }
  } else {
    console.log(`[NanoBanana] ❌ NOT using provider router - using legacy Gemini`);
    if (!creativeBrief) console.log(`[NanoBanana] Reason: No creative brief`);
    if (!request.useJaimPrompt) console.log(`[NanoBanana] Reason: useJaimPrompt is false`);
  }

  // LEGACY: Direct Gemini implementation (fallback)
  console.log(`[NanoBanana] Using legacy Gemini implementation`);

  try {
    // Build request parts
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    // Add product image if provided (for image-to-image generation)
    if (request.productImageUrl) {
      const imageData = await imageUrlToBase64(request.productImageUrl);
      if (imageData) {
        parts.push({
          inlineData: {
            mimeType: imageData.mimeType,
            data: imageData.data,
          },
        });

        // Use Creative Director brief if available, otherwise use simple prompts
        const needsModel = request.forceHumanPresence === "model" ||
          (creativeBrief?.creativeFormat === "model_lifestyle");
        const needsHands = request.forceHumanPresence === "hands";

        let imageEditPrompt: string;

        // Use Creative Director's layout specs if available
        const layout = creativeBrief?.layout;
        const productScale = layout?.productScale || "prominent_60";
        const scalePercent = productScale.includes("80") ? "80%" :
                            productScale.includes("60") ? "60%" :
                            productScale.includes("40") ? "40%" : "50%";

        // Use Creative Director's model direction if available
        const modelDirection = creativeBrief?.modelDirection;
        const colorMood = creativeBrief?.colorMood;

        if (needsModel) {
          // Model wearing the hero product + actual catalogue products
          const modelPersona = creativeBrief?.modelDirection?.demographic
            ? `${creativeBrief.modelDirection.demographic.ageRange} ${creativeBrief.modelDirection.demographic.gender} model, ${creativeBrief.modelDirection.demographic.ethnicity} ethnicity`
            : undefined;
          const crossProductStyling = creativeBrief?.crossProductStyling;

          console.log("[NanoBanana] Generating model ad with catalogue products");

          // Collect catalogue product images to pass as additional references
          const catalogueImages: Array<{ title: string; role: string; imageUrl: string }> = [];
          let cataloguePromptSection = "";

          if (crossProductStyling?.enabled && crossProductStyling.styledWith.length > 0) {
            // Filter products that have images
            for (const item of crossProductStyling.styledWith) {
              if (item.product.imageUrl) {
                catalogueImages.push({
                  title: item.product.title,
                  role: item.role,
                  imageUrl: item.product.imageUrl,
                });
              }
            }

            if (catalogueImages.length > 0) {
              // Build explicit multi-image reference instructions
              const imageDescriptions = catalogueImages.map((img, idx) =>
                `IMAGE ${idx + 2}: "${img.title}" (${img.role}) - Model must wear THIS EXACT PRODUCT`
              ).join("\n");

              cataloguePromptSection = `
CATALOGUE PRODUCTS (from reference images):
The model must wear ALL of these products EXACTLY as shown in their reference images:
${imageDescriptions}

⚠️ CRITICAL FOR EACH CATALOGUE PRODUCT:
- Reproduce the EXACT color from each reference image (not similar - EXACT)
- Match the exact design, pattern, and style shown
- If the pants are brown in Image 2, they must be THAT EXACT brown shade
- If the shirt is white in Image 3, it must be THAT EXACT white shade
- DO NOT substitute with similar items - use the EXACT products shown`;

              console.log(`[NanoBanana] Including ${catalogueImages.length} catalogue product images`);
            } else {
              // Catalogue exists but no images - use generic styling
              cataloguePromptSection = `
COMPLETE OUTFIT STYLING:
Add appropriate generic clothing to complete the outfit:
- Use neutral colors: black, white, gray, navy, beige
- Keep complementary items simple and understated
- They should not distract from the hero product`;
            }
          } else {
            // No catalogue - use generic styling
            cataloguePromptSection = `
COMPLETE OUTFIT STYLING:
Add appropriate generic clothing to complete the outfit:
- Use neutral colors: black, white, gray, navy, beige
- Keep complementary items simple and understated
- They should not distract from the hero product`;
          }

          // Fetch and add catalogue product images to the request parts
          for (const catImg of catalogueImages) {
            const catImageData = await imageUrlToBase64(catImg.imageUrl);
            if (catImageData) {
              parts.push({
                inlineData: {
                  mimeType: catImageData.mimeType,
                  data: catImageData.data,
                },
              });
              console.log(`[NanoBanana] Added catalogue image: ${catImg.title}`);
            }
          }

          imageEditPrompt = `Create a professional fashion advertisement showing a model wearing MULTIPLE PRODUCTS from the reference images.

⚠️ MULTI-PRODUCT REFERENCE GUIDE:
- IMAGE 1: "${request.productTitle}" - This is the HERO PRODUCT (most important)
${catalogueImages.map((img, idx) => `- IMAGE ${idx + 2}: "${img.title}" - ${img.role.toUpperCase()} product`).join("\n")}

🎯 HERO PRODUCT (IMAGE 1 - "${request.productTitle}"):
This is the MAIN PRODUCT and VISUAL FOCAL POINT.
ABSOLUTE REQUIREMENTS:
1. Reproduce EXACTLY as shown - same color, design, pattern, every detail
2. This product gets the most visual attention
3. Must be pixel-perfect identical to Image 1
${cataloguePromptSection}

MODEL & POSE:
${modelPersona || 'Professional fashion model with confident, approachable presence'}
${modelDirection ? `- Expression: ${modelDirection.expression}
- Pose: ${modelDirection.pose}
- Natural pose showcasing the complete outfit` : '- Natural, editorial-style pose showing the full outfit'}

COMPOSITION & FRAMING:
- Frame: Full-body shot showing ALL products in the outfit
- Hero product (${request.productTitle}) is the visual star - 40-50% focus
- Clean professional background: white seamless or light gray studio
- Professional fashion photography lighting

⛔ CRITICAL - DO NOT:
- Change ANY product's color from its reference image
- Substitute similar-looking items for the actual products
- Make the hero product less prominent than other items
- Add text, logos, or watermarks
- Invent new products not shown in reference images

FINAL CHECK: Every product must match its reference image EXACTLY - same colors, same designs, same everything.`;
        } else if (needsHands) {
          // Hands holding the product - CRITICAL: Use reference image exactly
          imageEditPrompt = `Create a product advertisement showing hands holding the EXACT product from the reference image.

⚠️ CRITICAL - PRODUCT FIDELITY:
The reference image shows "${request.productTitle}". You MUST:
1. Show THIS EXACT PRODUCT being held - same color, same design, same every detail
2. DO NOT imagine or create a different version of this product
3. The product must be PIXEL-PERFECT identical to the reference image
4. NEVER substitute similar-looking items

COMPOSITION:
- Well-manicured hands naturally holding or presenting the product
- Product and hands fill about ${scalePercent} of frame
- Center the composition with breathing room on all sides
- Clean, minimal background
- Soft, flattering lighting

${colorMood ? `MOOD:
- Atmosphere: ${colorMood.dominantMood}
- Temperature: ${colorMood.temperature}` : ''}

⛔ DO NOT:
- Generate a different product than what's in the reference image
- Change the product's appearance in ANY way
- Add text, logos, or watermarks to the image

The hands must be holding the EXACT "${request.productTitle}" from the reference image.`;
        } else {
          // Product only - CRITICAL: Keep product exactly as reference
          const bgDescription = creativeBrief?.productPresentation?.background?.description ||
            (request.style === "lifestyle" ? "lifestyle scene, warm natural lighting" :
             request.style === "luxury" ? "dark elegant gradient, premium feel" :
             request.style === "minimal" ? "clean white or light gray, minimal shadows" :
             "clean professional studio background, soft shadows");

          imageEditPrompt = `Edit this product photo for a professional advertisement.

⚠️ CRITICAL - PRODUCT FIDELITY:
The reference image shows "${request.productTitle}". You MUST:
1. Keep the product EXACTLY as shown - same colors, design, shape, every detail
2. ONLY change the BACKGROUND - never touch the product itself
3. The product must remain PIXEL-PERFECT identical to the reference
4. DO NOT crop, rotate, resize, or alter the product in ANY way

BACKGROUND CHANGE ONLY:
- Replace background with: ${bgDescription}
- Add soft, flattering lighting around the product
- Product ${layout?.productPlacement || "centered"} with breathing room
- Product fills about ${scalePercent} of the frame

${colorMood ? `MOOD:
- Atmosphere: ${colorMood.dominantMood}
- Background color: ${colorMood.colorPalette.background}
- Temperature: ${colorMood.temperature}` : ''}

⛔ DO NOT:
- Change the product's color, design, or appearance in ANY way
- Generate a different product
- Add text, logos, or watermarks to the image
- Crop or zoom the product differently than the reference

The product must be IDENTICAL to the reference image. Only the background changes.`;
        }

        parts.push({ text: imageEditPrompt });

        console.log("[NanoBanana] Using SIMPLE prompt for better product fidelity");
      } else {
        parts.push({ text: fullPrompt });
      }
    } else {
      parts.push({ text: fullPrompt });
    }

    // Google Gemini API call for image generation
    // Authentication via query parameter, responseModalities for image output
    const aspectRatio = getAspectRatio(width, height);
    console.log(`[NanoBanana] Using aspect ratio: ${aspectRatio} for ${width}x${height}`);

    const response = await fetch(
      `${GEMINI_API_BASE}/${MODEL_NAME}:generateContent?key=${apiKey}`,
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

    console.log(`[NanoBanana] Gemini API response status: ${response.status}`);

    if (!response.ok) {
      const error = await response.text();
      console.error(`[NanoBanana] Gemini API error response: ${error.substring(0, 500)}`);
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
      promptFeedback?: {
        blockReason?: string;
        safetyRatings?: Array<{ category: string; probability: string }>;
      };
    };

    // Log full response structure for debugging
    console.log(`[NanoBanana] Response structure:`, JSON.stringify({
      hasCandidates: !!data.candidates,
      candidateCount: data.candidates?.length || 0,
      finishReason: data.candidates?.[0]?.finishReason,
      partsCount: data.candidates?.[0]?.content?.parts?.length || 0,
      partTypes: data.candidates?.[0]?.content?.parts?.map(p => p.inlineData ? 'image' : 'text'),
      promptFeedback: data.promptFeedback,
    }));

    // Find image in response
    const candidate = data.candidates?.[0];
    const imagePart = candidate?.content?.parts?.find(part => part.inlineData);

    if (!imagePart?.inlineData) {
      // Log what we got instead
      const textPart = candidate?.content?.parts?.find(part => part.text);
      console.error(`[NanoBanana] No image in response. Text response: ${textPart?.text?.substring(0, 200)}`);
      console.error(`[NanoBanana] Prompt feedback: ${JSON.stringify(data.promptFeedback)}`);
      throw new Error(`No image returned from Gemini API. Finish reason: ${candidate?.finishReason || 'unknown'}`);
    }

    // Convert base64 to data URL
    const imageUrl = `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`;

    console.log("[NanoBanana] Image generated successfully via Gemini API");
    return {
      imageUrl,
      width,
      height,
      prompt: fullPrompt,
      provider: "gemini",
      durationMs: undefined, // Legacy path doesn't track duration
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("[NanoBanana] Error generating image:", errorMessage);
    // Throw with detailed message for debugging
    throw new Error(`NanoBanana image generation failed: ${errorMessage}`);
  }
}

/**
 * Generate multiple ad images for a product
 */
export async function generateProductAdImages(
  productTitle: string,
  productDescription: string,
  productImageUrl: string | undefined,
  styles: Array<{ style: ImageGenerationRequest["style"]; format: keyof typeof AD_FORMATS }>
): Promise<ImageGenerationResult[]> {
  const results: ImageGenerationResult[] = [];

  for (const { style, format } of styles) {
    const dimensions = AD_FORMATS[format];

    const prompt = `${productTitle} product advertisement, ${productDescription || "premium quality product"}`;

    const result = await generateProductImage({
      prompt,
      productImageUrl,
      style,
      width: dimensions.width,
      height: dimensions.height,
    });

    results.push(result);
  }

  return results;
}

/**
 * Generate ad images for all standard formats
 */
export async function generateAllFormats(
  productTitle: string,
  productDescription: string,
  productImageUrl: string | undefined,
  style: ImageGenerationRequest["style"] = "product-hero"
): Promise<Record<keyof typeof AD_FORMATS, ImageGenerationResult>> {
  const results: Record<string, ImageGenerationResult> = {};

  for (const [formatName, dimensions] of Object.entries(AD_FORMATS)) {
    const prompt = `${productTitle} product advertisement, ${productDescription || "premium quality product"}`;

    results[formatName] = await generateProductImage({
      prompt,
      productImageUrl,
      style,
      width: dimensions.width,
      height: dimensions.height,
    });
  }

  return results as Record<keyof typeof AD_FORMATS, ImageGenerationResult>;
}
