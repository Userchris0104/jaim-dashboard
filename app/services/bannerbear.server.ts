/**
 * Bannerbear Service
 *
 * Adds text overlays, CTAs, and branding to images.
 * Used to turn AI-generated images into complete ads.
 */

export function isUsingMockBannerbear(): boolean {
  return !process.env.BANNERBEAR_API_KEY;
}

export interface TextOverlayRequest {
  baseImageUrl: string;
  templateId?: string;
  headline: string;
  subheadline?: string;
  cta?: string;
  logoUrl?: string;
  price?: string;
  brandColor?: string;
}

export interface TextOverlayResult {
  imageUrl: string;
  status: "completed" | "pending" | "failed";
  uid?: string;
}

// Bannerbear template IDs
export const TEMPLATES = {
  productHero: "EjJywNMlYKWo1merB8",
  minimal: "EjJywNMlYKWo1merB8",
  bold: "EjJywNMlYKWo1merB8",
  lifestyle: "EjJywNMlYKWo1merB8",
  sale: "EjJywNMlYKWo1merB8",
} as const;

/**
 * Add text overlay to an image using Bannerbear
 */
export async function addTextOverlay(
  request: TextOverlayRequest
): Promise<TextOverlayResult> {
  const apiKey = process.env.BANNERBEAR_API_KEY;

  if (!apiKey) {
    console.log("[Bannerbear] Mock mode - returning original image");
    // In mock mode, return the original image
    // In production, this would return an image with text overlaid
    return {
      imageUrl: request.baseImageUrl,
      status: "completed",
    };
  }

  try {
    const response = await fetch("https://api.bannerbear.com/v2/images", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        template: request.templateId || TEMPLATES.productHero,
        modifications: [
          {
            name: "background",
            image_url: request.baseImageUrl,
          },
          {
            name: "headline",
            text: request.headline,
            color: request.brandColor || "#FFFFFF",
          },
          ...(request.subheadline ? [{
            name: "subheadline",
            text: request.subheadline,
          }] : []),
          ...(request.cta ? [{
            name: "cta",
            text: request.cta,
          }] : []),
          ...(request.logoUrl ? [{
            name: "logo",
            image_url: request.logoUrl,
          }] : []),
          ...(request.price ? [{
            name: "price",
            text: request.price,
          }] : []),
        ],
        webhook_url: null, // We'll poll for completion
        transparent: false,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Bannerbear API error: ${response.status} - ${error}`);
    }

    const data = await response.json() as {
      uid: string;
      status: string;
      image_url?: string;
    };

    // Bannerbear returns immediately with a UID, image generates async
    if (data.status === "completed" && data.image_url) {
      return {
        imageUrl: data.image_url,
        status: "completed",
        uid: data.uid,
      };
    }

    return {
      imageUrl: "",
      status: "pending",
      uid: data.uid,
    };
  } catch (error) {
    console.error("[Bannerbear] Error adding overlay:", error);
    return {
      imageUrl: request.baseImageUrl,
      status: "failed",
    };
  }
}

/**
 * Check status of a Bannerbear image
 */
export async function checkImageStatus(uid: string): Promise<TextOverlayResult> {
  const apiKey = process.env.BANNERBEAR_API_KEY;

  if (!apiKey) {
    return {
      imageUrl: "",
      status: "completed",
    };
  }

  try {
    const response = await fetch(`https://api.bannerbear.com/v2/images/${uid}`, {
      headers: {
        "Authorization": `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) {
      throw new Error(`Status check failed: ${response.status}`);
    }

    const data = await response.json() as {
      uid: string;
      status: string;
      image_url?: string;
    };

    return {
      imageUrl: data.image_url || "",
      status: data.status === "completed" ? "completed" : data.status === "pending" ? "pending" : "failed",
      uid: data.uid,
    };
  } catch (error) {
    console.error("[Bannerbear] Error checking status:", error);
    return {
      imageUrl: "",
      status: "failed",
      uid,
    };
  }
}

/**
 * Create a complete ad image with text overlay
 */
export async function createAdImage(
  baseImageUrl: string,
  copy: {
    headline: string;
    subheadline?: string;
    cta?: string;
    price?: string;
  },
  style: keyof typeof TEMPLATES = "productHero",
  brandColor?: string,
  logoUrl?: string
): Promise<TextOverlayResult> {
  return addTextOverlay({
    baseImageUrl,
    templateId: TEMPLATES[style],
    headline: copy.headline,
    subheadline: copy.subheadline,
    cta: copy.cta,
    price: copy.price,
    brandColor,
    logoUrl,
  });
}

/**
 * Create multiple ad variations with different copy
 */
export async function createAdVariations(
  baseImageUrl: string,
  copyVariations: Array<{
    headline: string;
    subheadline?: string;
    cta?: string;
  }>,
  style: keyof typeof TEMPLATES = "productHero"
): Promise<TextOverlayResult[]> {
  const results: TextOverlayResult[] = [];

  for (const copy of copyVariations) {
    const result = await createAdImage(baseImageUrl, copy, style);
    results.push(result);
  }

  return results;
}

/**
 * Wait for a Bannerbear image to complete (with polling)
 */
export async function waitForImage(
  uid: string,
  maxAttempts: number = 30,
  delayMs: number = 2000
): Promise<TextOverlayResult> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const result = await checkImageStatus(uid);

    if (result.status === "completed" || result.status === "failed") {
      return result;
    }

    // Wait before next poll
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  return {
    imageUrl: "",
    status: "failed",
    uid,
  };
}
