/**
 * Cloudinary Composite Service
 *
 * Uses Cloudinary's URL-based transformations to composite:
 * 1. AI-generated background (uploaded to Cloudinary)
 * 2. Original product image overlaid on top (PIXEL PERFECT)
 * 3. Text overlay for headline, price, CTA
 *
 * This guarantees the product is NEVER modified by AI.
 */

const CLOUDINARY_CLOUD_NAME = "jaim-ads";
const CLOUDINARY_UPLOAD_PRESET = "jaim_unsigned"; // For unsigned uploads

export interface CompositeAdRequest {
  /** Background image (base64 or URL) */
  backgroundImage: string;
  /** Product image URL (will be overlaid pixel-perfect) */
  productImageUrl: string;
  /** Product positioning */
  productPosition?: {
    gravity?: "center" | "south" | "north";
    y?: number; // Offset from gravity point
    scale?: number; // 0.3-0.8 of frame width
  };
  /** Text overlay */
  text?: {
    headline?: string;
    price?: string;
    cta?: string;
  };
  /** Output dimensions */
  width?: number;
  height?: number;
}

export interface CompositeAdResult {
  /** Final composited image URL */
  imageUrl: string;
  /** Cloudinary public ID */
  publicId?: string;
  /** Method used */
  method: "cloudinary";
}

/**
 * Upload image to Cloudinary
 */
async function uploadToCloudinary(
  imageData: string,
  folder: string
): Promise<{ url: string; publicId: string }> {
  const formData = new FormData();

  // Handle base64 or URL
  if (imageData.startsWith("data:")) {
    formData.append("file", imageData);
  } else {
    formData.append("file", imageData);
  }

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
    throw new Error(`Cloudinary upload failed: ${error}`);
  }

  const result = await response.json() as {
    secure_url: string;
    public_id: string;
  };

  return {
    url: result.secure_url,
    publicId: result.public_id,
  };
}

/**
 * Build Cloudinary transformation URL for compositing
 */
function buildCompositeUrl(
  backgroundPublicId: string,
  productImageUrl: string,
  request: CompositeAdRequest
): string {
  const { width = 1080, height = 1350, productPosition, text } = request;

  // Encode product URL for overlay
  const encodedProductUrl = encodeURIComponent(productImageUrl);

  // Build transformation chain
  const transforms: string[] = [];

  // 1. Resize background
  transforms.push(`c_fill,w_${width},h_${height}`);

  // 2. Overlay product image
  const productScale = productPosition?.scale || 0.6;
  const productWidth = Math.round(width * productScale);
  const gravity = productPosition?.gravity || "center";
  const yOffset = productPosition?.y || 0;

  transforms.push(
    `l_fetch:${btoa(productImageUrl).replace(/=/g, '')},` +
    `w_${productWidth},` +
    `c_fit,` +
    `g_${gravity},` +
    `y_${yOffset},` +
    `fl_layer_apply`
  );

  // 3. Add text overlays
  if (text?.headline) {
    const encodedHeadline = encodeURIComponent(text.headline);
    transforms.push(
      `l_text:Arial_48_bold:${encodedHeadline},` +
      `co_white,` +
      `g_north,` +
      `y_60,` +
      `fl_layer_apply`
    );
  }

  if (text?.price) {
    const encodedPrice = encodeURIComponent(text.price);
    transforms.push(
      `l_text:Arial_36_bold:${encodedPrice},` +
      `co_white,` +
      `g_center,` +
      `y_200,` +
      `fl_layer_apply`
    );
  }

  if (text?.cta) {
    // CTA with background pill
    const encodedCta = encodeURIComponent(text.cta);
    transforms.push(
      // Background pill
      `l_text:Arial_32_bold:${encodedCta},` +
      `co_white,` +
      `b_rgb:FF6B35,` +
      `bo_20px_solid_rgb:FF6B35,` +
      `r_30,` +
      `g_south,` +
      `y_80,` +
      `fl_layer_apply`
    );
  }

  const transformString = transforms.join("/");

  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/${transformString}/${backgroundPublicId}`;
}

/**
 * Create a composited ad image
 *
 * 1. Upload background to Cloudinary
 * 2. Build composite URL with product overlay
 * 3. Return final URL (product is PIXEL PERFECT)
 */
export async function createCompositeAd(
  request: CompositeAdRequest
): Promise<CompositeAdResult> {
  console.log("[Cloudinary] Creating composite ad");

  // Upload background to Cloudinary
  const { publicId } = await uploadToCloudinary(
    request.backgroundImage,
    "jaim/backgrounds"
  );

  console.log("[Cloudinary] Background uploaded:", publicId);

  // Build composite URL
  const imageUrl = buildCompositeUrl(publicId, request.productImageUrl, request);

  console.log("[Cloudinary] Composite URL built");

  return {
    imageUrl,
    publicId,
    method: "cloudinary",
  };
}

/**
 * Generate background-only prompt (no product)
 */
export function generateBackgroundPrompt(
  productTitle: string,
  productDescription?: string,
  style?: "studio" | "lifestyle" | "minimal" | "luxury"
): string {
  const styleDescriptions = {
    studio: "professional studio setting with soft gradient background, subtle shadows, clean and modern",
    lifestyle: "cozy lifestyle scene, warm natural lighting, wood textures, plants, lifestyle aesthetic",
    minimal: "pure white or light gray background, minimalist, clean, lots of negative space",
    luxury: "dark elegant gradient, premium feel, subtle gold accents, sophisticated lighting",
  };

  const styleDesc = styleDescriptions[style || "studio"];

  return `Generate a BACKGROUND ONLY for a product advertisement.

Product context: ${productTitle}${productDescription ? ` - ${productDescription}` : ''}

IMPORTANT: DO NOT include any product in this image. Generate ONLY the background/scene.

Background requirements:
- ${styleDesc}
- Professional advertising quality
- Soft, flattering lighting
- Leave the CENTER AREA empty for product placement
- No text, no watermarks

This background will have a product composited on top, so ensure good contrast and visual balance.`;
}
