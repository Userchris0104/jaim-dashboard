/**
 * Remove.bg API Integration
 *
 * Removes background from product images for clean cutouts.
 * Returns a transparent PNG that can be composited onto backgrounds.
 */

const REMOVEBG_API_URL = "https://api.remove.bg/v1.0/removebg";

export interface RemoveBgResult {
  imageBase64: string; // data:image/png;base64,...
  success: boolean;
}

/**
 * Remove background from an image using remove.bg API
 */
export async function removeBackground(
  imageUrl: string,
  apiKey: string
): Promise<RemoveBgResult> {
  console.log("[RemoveBg] Removing background from:", imageUrl.substring(0, 60));

  const formData = new FormData();
  formData.append("image_url", imageUrl);
  formData.append("size", "auto"); // auto, preview, small, regular, medium, hd, 4k
  formData.append("format", "png"); // PNG for transparency

  const response = await fetch(REMOVEBG_API_URL, {
    method: "POST",
    headers: {
      "X-Api-Key": apiKey,
    },
    body: formData,
  });

  if (!response.ok) {
    const error = await response.text();
    console.error("[RemoveBg] API error:", response.status, error);
    throw new Error(`Remove.bg API error: ${response.status} - ${error.substring(0, 100)}`);
  }

  // Response is the image binary directly
  const imageBuffer = await response.arrayBuffer();
  const base64 = btoa(
    new Uint8Array(imageBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
  );

  console.log("[RemoveBg] Background removed successfully");

  return {
    imageBase64: `data:image/png;base64,${base64}`,
    success: true,
  };
}

/**
 * Check if remove.bg API key is configured
 */
export function isRemoveBgConfigured(apiKey?: string): boolean {
  return !!apiKey && apiKey.length > 10;
}
