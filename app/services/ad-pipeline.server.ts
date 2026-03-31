/**
 * Ad Pipeline Service - Pixel-Perfect Ad Generation
 *
 * Stage 1: Remove.bg - Remove product background → transparent PNG
 * Stage 2: Gemini - Generate background + text overlay (NO product)
 * Stage 3: Cloudinary - Composite transparent product on background (PIXEL PERFECT)
 *
 * The product is NEVER modified by AI - guaranteed pixel-perfect.
 * Uses Remove.bg for reliable background removal.
 */

import { removeBackground as removeBgBackground, isRemoveBgConfigured } from "./removebg.server";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_MODEL = "gemini-3.1-flash-image-preview";
const CLOUDINARY_CLOUD_NAME = "dygob2vm2";

export interface AdPipelineRequest {
  product: {
    id: string;
    title: string;
    description?: string;
    price?: number;
    currency?: string;
    imageUrl: string;
  };
  adCopy?: {
    headline?: string;
    cta?: string;
  };
  width?: number;
  height?: number;
  geminiApiKey: string;
  removeBgApiKey?: string; // For background removal
  r2Context?: {
    bucket: R2Bucket;
    publicUrlBase: string;
  };
}

export interface AdPipelineResult {
  imageUrl: string;
  stages: {
    removeBg: { success: boolean; cleanedImageUrl?: string; duration: number };
    gemini: { success: boolean; backgroundUrl?: string; duration: number };
    composite: { success: boolean; duration: number };
  };
  totalDuration: number;
}

/**
 * Stage 1: Generate background + text with Gemini (NO product)
 */
async function generateBackground(
  productTitle: string,
  headline: string,
  price: string,
  cta: string,
  geminiApiKey: string
): Promise<string> {
  console.log("[Pipeline] Stage 1: Generating background + text with Gemini...");

  const prompt = `Generate an advertisement BACKGROUND image with text overlays.

CRITICAL: DO NOT include any product in this image. Generate ONLY a background and text.

BACKGROUND:
- Clean, elegant gradient background
- Colors: dark charcoal (#1a1a2e) to deep navy (#16213e), or warm beige tones
- Professional studio lighting feel
- Leave the CENTER area empty/clear for product placement
- Subtle ambient light effects

TEXT TO RENDER (crisp, readable):

1. TOP - HEADLINE: "${headline}"
   - Large, bold, WHITE text
   - Modern sans-serif font (Helvetica Bold style)
   - Centered horizontally
   - About 8% from top edge

${price ? `2. UPPER-RIGHT - PRICE: "${price}"
   - Bold WHITE or GOLD text
   - Medium-large size
   - Positioned upper-right area` : ''}

3. BOTTOM - CTA BUTTON: "${cta}"
   - Pill-shaped button (rounded rectangle)
   - CORAL/ORANGE (#FF6B35) background
   - WHITE bold text inside
   - Centered, about 8% from bottom edge
   - Add subtle shadow for depth

Style: Premium Instagram/Facebook ad background.
Aspect ratio: 4:5 portrait (1080x1350)

Remember: NO PRODUCT in this image - just background and text!`;

  const response = await fetch(
    `${GEMINI_API_BASE}/${GEMINI_MODEL}:generateContent?key=${geminiApiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ["IMAGE"],
        },
      }),
    }
  );

  if (!response.ok) {
    const error = await response.text();
    console.error("[Pipeline] Gemini error:", error);
    throw new Error(`Gemini API error: ${response.status} - ${error.substring(0, 200)}`);
  }

  const data = await response.json() as {
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { mimeType: string; data: string } }> };
    }>;
  };

  const imagePart = data.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
  if (!imagePart?.inlineData) {
    console.error("[Pipeline] No image in response:", JSON.stringify(data).substring(0, 500));
    throw new Error("No image returned from Gemini");
  }

  return `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`;
}

/**
 * Upload base64 image to R2
 */
async function uploadToR2(
  base64Data: string,
  key: string,
  r2Context: NonNullable<AdPipelineRequest["r2Context"]>
): Promise<string> {
  const match = base64Data.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error("Invalid base64 format");

  const [, mimeType, data] = match;
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));

  await r2Context.bucket.put(key, bytes, {
    httpMetadata: { contentType: mimeType },
  });

  return `${r2Context.publicUrlBase}/${key}`;
}

/**
 * Upload image to Cloudinary via unsigned upload
 * Returns the public_id for use in transformations
 */
async function uploadToCloudinary(
  imageUrl: string,
  folder: string
): Promise<{ publicId: string; url: string }> {
  console.log("[Pipeline] Uploading to Cloudinary...");

  const formData = new FormData();
  formData.append("file", imageUrl);
  formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  formData.append("folder", folder);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    {
      method: "POST",
      body: formData,
    }
  );

  if (!response.ok) {
    const error = await response.text();
    console.error("[Pipeline] Cloudinary upload error:", error);
    // Return null to indicate upload failed - will use fallback
    throw new Error(`Cloudinary upload failed: ${response.status} - ${error.substring(0, 100)}`);
  }

  const result = await response.json() as {
    secure_url: string;
    public_id: string;
  };

  console.log("[Pipeline] Uploaded to Cloudinary:", result.public_id);
  return {
    publicId: result.public_id,
    url: result.secure_url,
  };
}

/**
 * Stage 2: Build Cloudinary composite URL
 * Uses fetch-based overlay (no upload needed, works without preset)
 */
function buildCloudinaryFetchComposite(
  backgroundUrl: string,
  productUrl: string,
  width: number,
  height: number
): string {
  console.log("[Pipeline] Stage 2: Building Cloudinary fetch composite...");

  // For Cloudinary fetch layers, use base64 URL-safe encoding
  const base64Encode = (url: string) =>
    btoa(url).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  // For the main fetch URL, use standard URL encoding
  const urlEncode = (url: string) => encodeURIComponent(url);

  const productEncoded = base64Encode(productUrl);

  // Product size (50% of frame width, fits well centered)
  const productWidth = Math.round(width * 0.50);
  const productHeight = Math.round(height * 0.45);

  // Cloudinary transformation chain:
  // 1. Fetch background, resize to exact dimensions
  // 2. Overlay the product image, centered
  const transforms = [
    `c_fill,w_${width},h_${height}`,                         // Resize background
    `l_fetch:${productEncoded}`,                              // Add product overlay
    `c_fit,w_${productWidth},h_${productHeight}`,             // Scale product to fit
    `g_center,y_30`,                                          // Center with slight offset down
    `fl_layer_apply`,                                         // Apply the overlay
  ].join('/');

  // Background URL needs to be URL-encoded at the end
  const url = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/fetch/${transforms}/${urlEncode(backgroundUrl)}`;

  console.log("[Pipeline] Cloudinary composite URL built - product is PIXEL PERFECT");
  console.log("[Pipeline] URL:", url.substring(0, 120) + "...");
  return url;
}

/**
 * Stage 2: Try upload-based composite with bg removal, fall back to fetch-based
 */
async function buildCloudinaryComposite(
  backgroundUrl: string,
  productUrl: string,
  width: number,
  height: number
): Promise<string> {
  // Try upload-based approach with background removal first
  try {
    console.log("[Pipeline] Trying upload-based composite with background removal...");

    // First, upload the product image to Cloudinary
    const productUpload = await uploadToCloudinary(productUrl, "jaim/products");

    // Also upload the background
    const bgUpload = await uploadToCloudinary(backgroundUrl, "jaim/backgrounds");

    // Product size (50% of frame width, fits well centered)
    const productWidth = Math.round(width * 0.50);
    const productHeight = Math.round(height * 0.45);

    // Escape public_id for URL (replace / with :)
    const escapedProductId = productUpload.publicId.replace(/\//g, ':');

    // Cloudinary transformation chain with background removal
    const transforms = [
      `c_fill,w_${width},h_${height}`,
      `l_${escapedProductId}`,
      `e_background_removal`,
      `c_fit,w_${productWidth},h_${productHeight}`,
      `g_center,y_30`,
      `fl_layer_apply`,
    ].join('/');

    const url = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/${transforms}/${bgUpload.publicId}`;

    console.log("[Pipeline] Upload-based composite with background removal successful");
    return url;
  } catch (error) {
    console.log("[Pipeline] Upload-based approach failed, using fetch-based fallback:", error);
    // Fall back to fetch-based approach (no background removal, but still pixel-perfect)
    return buildCloudinaryFetchComposite(backgroundUrl, productUrl, width, height);
  }
}

/**
 * Run the full pipeline
 */
export async function runAdPipeline(
  request: AdPipelineRequest
): Promise<AdPipelineResult> {
  const startTime = Date.now();
  const { product, adCopy, width = 1080, height = 1350, geminiApiKey, removeBgApiKey, r2Context } = request;

  const stages: AdPipelineResult["stages"] = {
    removeBg: { success: false, duration: 0 },
    gemini: { success: false, duration: 0 },
    composite: { success: false, duration: 0 },
  };

  const headline = adCopy?.headline || product.title;
  const price = product.price ? `${product.currency || '$'}${product.price}` : '';
  const cta = adCopy?.cta || 'Shop Now';

  if (!r2Context) {
    throw new Error("R2 context required for Cloudinary compositing");
  }

  try {
    // Stage 1: Remove background from product using Remove.bg
    let cleanedProductUrl = product.imageUrl; // Fallback to original if no API key

    if (removeBgApiKey && isRemoveBgConfigured(removeBgApiKey)) {
      const stage1Start = Date.now();
      console.log("[Pipeline] Stage 1: Removing background with Remove.bg...");

      try {
        // Check R2 cache first
        const cacheKey = `products/${product.id}/cleaned.png`;
        const cached = await r2Context.bucket.head(cacheKey);

        if (cached) {
          console.log("[Pipeline] Using cached cleaned product image");
          cleanedProductUrl = `${r2Context.publicUrlBase}/${cacheKey}`;
          stages.removeBg = {
            success: true,
            cleanedImageUrl: cleanedProductUrl,
            duration: Date.now() - stage1Start,
          };
        } else {
          // Remove background
          const result = await removeBgBackground(product.imageUrl, removeBgApiKey);

          // Upload cleaned image to R2
          const match = result.imageBase64.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            const [, mimeType, data] = match;
            const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
            await r2Context.bucket.put(cacheKey, bytes, {
              httpMetadata: { contentType: mimeType },
            });
            cleanedProductUrl = `${r2Context.publicUrlBase}/${cacheKey}`;
            console.log("[Pipeline] Cleaned product cached to R2");
          }

          stages.removeBg = {
            success: true,
            cleanedImageUrl: cleanedProductUrl,
            duration: Date.now() - stage1Start,
          };
        }
      } catch (bgError) {
        console.error("[Pipeline] Remove.bg failed, using original image:", bgError);
        stages.removeBg = {
          success: false,
          duration: Date.now() - stage1Start,
        };
      }
    } else {
      console.log("[Pipeline] Remove.bg API key not configured, using original product image");
      stages.removeBg = { success: false, duration: 0 };
    }

    // Stage 2: Generate background + text (NO product)
    const stage2Start = Date.now();
    console.log("[Pipeline] Stage 2: Generating background with Gemini...");

    const backgroundBase64 = await generateBackground(
      product.title,
      headline,
      price,
      cta,
      geminiApiKey
    );

    const bgKey = `temp/backgrounds/bg_${Date.now()}.png`;
    const backgroundUrl = await uploadToR2(backgroundBase64, bgKey, r2Context);

    stages.gemini = {
      success: true,
      backgroundUrl,
      duration: Date.now() - stage2Start,
    };
    console.log("[Pipeline] Background URL:", backgroundUrl.substring(0, 60) + "...");

    // Stage 3: Build Cloudinary composite
    const stage3Start = Date.now();
    console.log("[Pipeline] Stage 3: Building Cloudinary composite...");

    const compositeUrl = buildCloudinaryFetchComposite(
      backgroundUrl,
      cleanedProductUrl,
      width,
      height
    );

    stages.composite = {
      success: true,
      duration: Date.now() - stage3Start,
    };

    console.log("[Pipeline] ✅ Complete! Product preserved PIXEL-PERFECT");
    console.log("[Pipeline] Total time:", Date.now() - startTime, "ms");

    return {
      imageUrl: compositeUrl,
      stages,
      totalDuration: Date.now() - startTime,
    };

  } catch (error) {
    console.error("[Pipeline] Error:", error);
    throw error;
  }
}
