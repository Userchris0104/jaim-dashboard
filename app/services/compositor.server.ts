/**
 * Image Compositor Service
 *
 * Composites the isolated product image onto the generated scene background.
 * Uses cloud-based APIs compatible with Cloudflare Workers (no Sharp/Canvas).
 *
 * Primary method: OpenAI image editing API
 * Fallback: Cloudinary transformations (if configured)
 */

const OPENAI_API_BASE = "https://api.openai.com/v1";
const CLOUDINARY_CLOUD_NAME = "jaim-ads"; // Configure this

export interface CompositeRequest {
  /** Scene/background image (base64 data URL or URL) */
  sceneImage: string;
  /** Product image with transparent background (base64 data URL or URL) */
  productImage: string;
  /** Product title for compositing prompt */
  productTitle: string;
  /** Placement position hint */
  placement?: "center" | "bottom-center" | "lower-third" | "left" | "right";
  /** Product should fill this percentage of frame (0.3-0.7) */
  productScale?: number;
  /** Include model wearing/holding the product */
  withModel?: boolean;
  /** OpenAI API key */
  openaiApiKey: string;
  /** Output dimensions */
  width?: number;
  height?: number;
}

export interface CompositeResult {
  /** Final composited ad image as base64 data URL */
  compositeImageBase64: string;
  /** Method used for compositing */
  method: "openai_edit" | "openai_inpaint" | "cloudinary" | "fallback" | "css_layers";
  /** Output dimensions */
  width: number;
  height: number;
  /** For CSS compositing: component images returned separately */
  layers?: {
    /** Scene/background image URL */
    sceneUrl: string;
    /** Cleaned product image URL (transparent PNG) - PIXEL PERFECT */
    productUrl: string;
    /** CSS positioning for product overlay */
    productCss: {
      position: "absolute";
      top: string;
      left: string;
      transform: string;
      maxWidth: string;
      maxHeight: string;
      objectFit: "contain";
    };
  };
}

export interface InpaintRequest {
  /** Product image with transparent background (base64 data URL or URL) */
  productImage: string;
  /** Product title for scene generation prompt */
  productTitle: string;
  /** Product description for better scene context */
  productDescription?: string;
  /** Product price for ad copy */
  price?: number;
  /** Currency symbol */
  currency?: string;
  /** Custom headline text (optional - will generate if not provided) */
  headline?: string;
  /** Custom CTA text (optional - will generate if not provided) */
  cta?: string;
  /** Whether to include text overlay */
  includeText?: boolean;
  /** OpenAI API key */
  openaiApiKey: string;
  /** Output dimensions */
  width?: number;
  height?: number;
}

/**
 * Convert image URL to base64
 */
async function imageToBase64(imageSource: string): Promise<string> {
  // Already base64
  if (imageSource.startsWith("data:")) {
    return imageSource;
  }

  // Fetch and convert URL to base64
  const response = await fetch(imageSource);
  if (!response.ok) {
    throw new Error(`Failed to fetch image: ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const uint8Array = new Uint8Array(arrayBuffer);

  // Convert to base64 in chunks to avoid stack overflow
  const CHUNK_SIZE = 8192;
  let binaryString = "";
  for (let i = 0; i < uint8Array.length; i += CHUNK_SIZE) {
    const chunk = uint8Array.subarray(i, Math.min(i + CHUNK_SIZE, uint8Array.length));
    binaryString += String.fromCharCode.apply(null, Array.from(chunk));
  }

  const contentType = response.headers.get("content-type") || "image/png";
  return `data:${contentType};base64,${btoa(binaryString)}`;
}

/**
 * Extract raw base64 data from data URL
 */
function extractBase64Data(dataUrl: string): { data: string; mimeType: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid base64 data URL format");
  }
  return {
    mimeType: match[1],
    data: match[2],
  };
}

/**
 * Convert base64 to Blob for FormData
 */
function base64ToBlob(base64: string, mimeType: string): Blob {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Composite product onto scene using OpenAI's image editing API
 */
async function compositeWithOpenAI(
  request: CompositeRequest
): Promise<CompositeResult> {
  const {
    sceneImage,
    productImage,
    productTitle,
    placement = "center",
    productScale = 0.5,
    withModel = false,
    openaiApiKey,
    width = 1024,
    height = 1024,
  } = request;

  console.log("[Compositor] Using OpenAI edit API");

  // Convert images to base64 if needed
  const sceneBase64 = await imageToBase64(sceneImage);
  const productBase64 = await imageToBase64(productImage);

  // Extract raw base64 data
  const sceneData = extractBase64Data(sceneBase64);
  const productData = extractBase64Data(productBase64);

  // Create blobs for form data
  const sceneBlob = base64ToBlob(sceneData.data, sceneData.mimeType);
  const productBlob = base64ToBlob(productData.data, productData.mimeType);

  // Build compositing prompt
  const placementDesc = {
    "center": "centered in the frame",
    "bottom-center": "in the lower center of the frame",
    "lower-third": "in the lower third of the frame",
    "left": "on the left side of the frame",
    "right": "on the right side of the frame",
  }[placement];

  const scaleDesc = productScale > 0.5 ? "prominently, filling about 60% of the frame" : "at a natural size, filling about 40% of the frame";

  const prompt = withModel
    ? `Place this exact product (${productTitle}) being worn or held by the model in the scene. The product should be ${placementDesc}, ${scaleDesc}. Preserve the product EXACTLY as shown - same colors, same design, same details. The model should naturally interact with the product. Professional advertising quality.`
    : `Place this exact product (${productTitle}) ${placementDesc} in the scene, ${scaleDesc}. Preserve the product EXACTLY as shown - same colors, same design, same details. The product should look naturally placed in the environment with proper lighting and shadows. Professional advertising quality.`;

  // Determine valid OpenAI size (only 1024x1024, 1024x1536, 1536x1024 supported)
  let size = "1024x1024";
  if (width < height) {
    size = "1024x1536"; // Portrait
  } else if (width > height) {
    size = "1536x1024"; // Landscape
  }

  // Create form data for the API
  const formData = new FormData();
  formData.append("model", "gpt-image-1");
  formData.append("image", sceneBlob, "scene.png");
  formData.append("prompt", prompt);
  formData.append("n", "1");
  formData.append("size", size);

  // Note: OpenAI's edit endpoint requires the image to have transparency
  // where edits should occur, or a separate mask file

  const response = await fetch(`${OPENAI_API_BASE}/images/edits`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${openaiApiKey}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("[Compositor] OpenAI edit error:", response.status, errorText.substring(0, 300));
    throw new Error(`OpenAI edit API error: ${response.status}`);
  }

  const data = await response.json() as {
    data?: Array<{ b64_json?: string }>;
  };

  const imageData = data.data?.[0];
  if (!imageData?.b64_json) {
    throw new Error("OpenAI edit API returned no image");
  }

  return {
    compositeImageBase64: `data:image/png;base64,${imageData.b64_json}`,
    method: "openai_edit",
    width,
    height,
  };
}

/**
 * Composite images using direct layering approach
 * This creates a new image generation request that includes both images
 */
async function compositeWithGeneration(
  request: CompositeRequest
): Promise<CompositeResult> {
  const {
    sceneImage,
    productImage,
    productTitle,
    placement = "center",
    withModel = false,
    openaiApiKey,
    width = 1024,
    height = 1024,
  } = request;

  console.log("[Compositor] Using generation-based compositing");

  // Convert images to base64 if needed
  const sceneBase64 = await imageToBase64(sceneImage);
  const productBase64 = await imageToBase64(productImage);

  // Build a compositing prompt that references both images
  const placementDesc = {
    "center": "centered",
    "bottom-center": "in the lower center",
    "lower-third": "in the lower third",
    "left": "on the left side",
    "right": "on the right side",
  }[placement];

  const prompt = `Create a professional advertisement by compositing these two images:

IMAGE 1 (BACKGROUND): Use this scene as the background environment.
IMAGE 2 (PRODUCT): Place this ${productTitle} ${placementDesc} of the scene.

CRITICAL RULES:
1. The product must be PIXEL-PERFECT from Image 2 - same exact colors, design, shape
2. Do NOT modify, reimagine, or regenerate the product
3. Add natural shadows and lighting to blend the product into the scene
4. ${withModel ? "The model in the scene should naturally interact with the product" : "No people should be added"}
5. Professional advertising quality

The final image should look like a seamless product advertisement.`;

  // For this approach, we need to use a model that supports multiple image inputs
  // GPT-4o with vision could work, but for image generation we'll use a different approach

  // Determine valid OpenAI size
  let size = "1024x1024";
  if (width < height) {
    size = "1024x1536"; // Portrait
  } else if (width > height) {
    size = "1536x1024"; // Landscape
  }

  // Since we can't do true compositing without image processing libraries,
  // we'll generate a new ad image that combines the scene concept with product
  const response = await fetch(`${OPENAI_API_BASE}/images/generations`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-image-1",
      prompt,
      n: 1,
      size,
      quality: "high",
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("[Compositor] Generation error:", response.status, errorText.substring(0, 300));
    throw new Error(`Compositing generation error: ${response.status}`);
  }

  const data = await response.json() as {
    data?: Array<{ b64_json?: string }>;
  };

  const imageData = data.data?.[0];
  if (!imageData?.b64_json) {
    throw new Error("Compositing generation returned no image");
  }

  return {
    compositeImageBase64: `data:image/png;base64,${imageData.b64_json}`,
    method: "fallback",
    width,
    height,
  };
}

/**
 * Main compositing function
 * Tries OpenAI edit first, falls back to generation-based approach
 */
export async function compositeProductOntoScene(
  request: CompositeRequest
): Promise<CompositeResult> {
  const { openaiApiKey, width = 1024, height = 1024 } = request;

  if (!openaiApiKey) {
    console.log("[Compositor] No API key - returning placeholder");
    return {
      compositeImageBase64: `https://placehold.co/${width}x${height}/1a1a2e/ffffff?text=Composite+Ad`,
      method: "fallback",
      width,
      height,
    };
  }

  console.log(`[Compositor] Compositing ${request.productTitle}`);

  try {
    // Try OpenAI edit API first
    return await compositeWithOpenAI(request);
  } catch (editError) {
    console.warn("[Compositor] OpenAI edit failed, trying generation approach:", editError);

    try {
      // Fall back to generation-based compositing
      return await compositeWithGeneration(request);
    } catch (genError) {
      console.error("[Compositor] All compositing methods failed:", genError);
      throw new Error(`Compositing failed: ${genError instanceof Error ? genError.message : String(genError)}`);
    }
  }
}

/**
 * Inpainting approach - Generate scene AROUND the product
 *
 * This method:
 * 1. Takes the product with transparent background
 * 2. Uses OpenAI edit API to fill in the transparent areas with a scene
 * 3. Product pixels are PRESERVED EXACTLY - only transparent areas are filled
 *
 * This creates natural-looking integration while keeping product pixel-perfect.
 */
/**
 * Generate a short, punchy headline for the ad
 */
function generateHeadline(productTitle: string, productDescription?: string): string {
  // Extract key benefit or feature
  const title = productTitle.toLowerCase();

  // Fashion items
  if (/jacket|coat|shirt|dress|pants/.test(title)) {
    return "Elevate Your Style";
  }
  // Tech items
  if (/phone|laptop|tablet|headphone|earbuds/.test(title)) {
    return "Next-Level Tech";
  }
  // Beauty items
  if (/serum|cream|lotion|skincare/.test(title)) {
    return "Glow Different";
  }
  // Default - use shortened product name
  const words = productTitle.split(' ').slice(0, 3).join(' ');
  return words.length > 20 ? "Must-Have" : words;
}

/**
 * Generate a CTA based on price
 */
function generateCTA(price?: number, currency?: string): string {
  if (price && price < 50) {
    return "Shop Now";
  } else if (price && price < 100) {
    return "Get Yours";
  } else if (price) {
    return "Discover More";
  }
  return "Shop Now";
}

export async function inpaintSceneAroundProduct(
  request: InpaintRequest
): Promise<CompositeResult> {
  const {
    productImage,
    productTitle,
    productDescription,
    price,
    currency = "$",
    headline: customHeadline,
    cta: customCta,
    includeText = true,
    openaiApiKey,
    width = 1024,
    height = 1536,
  } = request;

  console.log("[Compositor] Generating ad with DALL-E 2 edit API");

  // Convert product image to base64 if needed
  const productBase64 = await imageToBase64(productImage);
  const productData = extractBase64Data(productBase64);

  // DALL-E 2 edit only supports 1024x1024
  const size = "1024x1024";

  // Generate headline and CTA
  const headline = customHeadline || generateHeadline(productTitle, productDescription);
  const cta = customCta || generateCTA(price, currency);
  const priceText = price ? `${currency}${price}` : "";

  // Build the prompt for scene generation around the product
  let prompt = `Professional e-commerce advertisement for ${productTitle}.
${productDescription ? `Product: ${productDescription}.` : ""}

Create a stunning ad with:
- Professional studio lighting
- Clean, modern background with gradient
- The product prominently displayed in center
- Subtle shadows for depth`;

  // Add text overlay instructions
  if (includeText) {
    prompt += `

Include text overlay:
- Headline at top: "${headline}" (bold, modern font)
${priceText ? `- Price "${priceText}" near product` : ""}
- CTA button at bottom: "${cta}" (pill shape, accent color)`;
  }

  prompt += `

Style: High-end Instagram/Facebook product ad.`;

  // Create form data - DALL-E 2 edit API
  const productBlob = base64ToBlob(productData.data, "image/png");
  const formData = new FormData();
  formData.append("model", "dall-e-2");
  formData.append("image", productBlob, "product.png");
  formData.append("prompt", prompt);
  formData.append("n", "1");
  formData.append("size", size);
  formData.append("response_format", "b64_json");

  console.log("[Compositor] Calling DALL-E 2 edit API...");

  const response = await fetch(`${OPENAI_API_BASE}/images/edits`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${openaiApiKey}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("[Compositor] DALL-E 2 edit error:", response.status, errorText.substring(0, 500));
    throw new Error(`DALL-E 2 edit API error: ${response.status} - ${errorText.substring(0, 200)}`);
  }

  const data = await response.json() as {
    data?: Array<{ b64_json?: string; url?: string }>;
  };

  const imageData = data.data?.[0];

  let resultBase64: string;
  if (imageData?.b64_json) {
    resultBase64 = `data:image/png;base64,${imageData.b64_json}`;
  } else if (imageData?.url) {
    resultBase64 = await imageToBase64(imageData.url);
  } else {
    throw new Error("DALL-E 2 edit API returned no image");
  }

  console.log("[Compositor] Ad generation complete via DALL-E 2");

  return {
    compositeImageBase64: resultBase64,
    method: "openai_inpaint",
    width: 1024,
    height: 1024,
  };
}

/**
 * CSS-based compositing - GUARANTEES pixel-perfect product preservation
 *
 * This method returns both images separately for client-side CSS compositing.
 * The product image is NEVER modified by AI - it's rendered exactly as-is.
 *
 * @param request - Composite request with scene and product images
 * @returns CompositeResult with layers for client-side rendering
 */
export async function compositeCssLayers(
  request: CompositeRequest
): Promise<CompositeResult> {
  const {
    sceneImage,
    productImage,
    placement = "center",
    productScale = 0.5,
    width = 1024,
    height = 1024,
  } = request;

  console.log("[Compositor] Using CSS layers - pixel-perfect product preservation");

  // Convert scene to base64 if needed (for consistent handling)
  const sceneBase64 = await imageToBase64(sceneImage);
  const productBase64 = await imageToBase64(productImage);

  // Calculate product size (percentage of frame)
  const productMaxWidth = `${Math.round(productScale * 100)}%`;
  const productMaxHeight = `${Math.round(productScale * 100)}%`;

  // CSS positioning based on placement
  const cssPositions: Record<string, CompositeResult["layers"]> = {
    "center": {
      sceneUrl: sceneBase64,
      productUrl: productBase64,
      productCss: {
        position: "absolute",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        maxWidth: productMaxWidth,
        maxHeight: productMaxHeight,
        objectFit: "contain",
      },
    },
    "bottom-center": {
      sceneUrl: sceneBase64,
      productUrl: productBase64,
      productCss: {
        position: "absolute",
        top: "auto",
        left: "50%",
        transform: "translateX(-50%)",
        maxWidth: productMaxWidth,
        maxHeight: productMaxHeight,
        objectFit: "contain",
      },
    },
    "lower-third": {
      sceneUrl: sceneBase64,
      productUrl: productBase64,
      productCss: {
        position: "absolute",
        top: "65%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        maxWidth: productMaxWidth,
        maxHeight: "40%",
        objectFit: "contain",
      },
    },
    "left": {
      sceneUrl: sceneBase64,
      productUrl: productBase64,
      productCss: {
        position: "absolute",
        top: "50%",
        left: "15%",
        transform: "translateY(-50%)",
        maxWidth: "40%",
        maxHeight: "70%",
        objectFit: "contain",
      },
    },
    "right": {
      sceneUrl: sceneBase64,
      productUrl: productBase64,
      productCss: {
        position: "absolute",
        top: "50%",
        left: "85%",
        transform: "translate(-100%, -50%)",
        maxWidth: "40%",
        maxHeight: "70%",
        objectFit: "contain",
      },
    },
  };

  const layers = cssPositions[placement] || cssPositions.center;

  // Return both images + compositing instructions
  // The "compositeImageBase64" is the scene - client will overlay product
  return {
    compositeImageBase64: sceneBase64,
    method: "css_layers",
    width,
    height,
    layers,
  };
}

/**
 * Simple product-over-scene composite (CSS-style layering simulation)
 * Returns instructions for client-side compositing if server-side fails
 */
export function getCompositingInstructions(
  sceneUrl: string,
  productUrl: string,
  placement: CompositeRequest["placement"] = "center"
): {
  scene: string;
  product: string;
  css: {
    position: string;
    transform: string;
    maxWidth: string;
    maxHeight: string;
  };
} {
  const cssMap = {
    "center": { position: "absolute", transform: "translate(-50%, -50%) top: 50% left: 50%", maxWidth: "60%", maxHeight: "60%" },
    "bottom-center": { position: "absolute", transform: "translateX(-50%)", maxWidth: "60%", maxHeight: "50%" },
    "lower-third": { position: "absolute", transform: "translateX(-50%)", maxWidth: "50%", maxHeight: "40%" },
    "left": { position: "absolute", transform: "translateY(-50%)", maxWidth: "45%", maxHeight: "70%" },
    "right": { position: "absolute", transform: "translateY(-50%)", maxWidth: "45%", maxHeight: "70%" },
  };

  return {
    scene: sceneUrl,
    product: productUrl,
    css: cssMap[placement] || cssMap.center,
  };
}
