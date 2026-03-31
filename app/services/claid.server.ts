/**
 * Claid API Service - Background Removal
 *
 * Stage 1 of the two-stage ad generation pipeline.
 * Removes background from product images to isolate the product
 * with pixel-perfect preservation.
 *
 * API Docs: https://docs.claid.ai/
 */

const CLAID_API_BASE = "https://api.claid.ai/v1";

export interface ClaidResult {
  /** URL of the cleaned product image (transparent background) */
  cleanedImageUrl: string;
  /** Base64 of the cleaned image if requested */
  cleanedImageBase64?: string;
  /** Original dimensions */
  width: number;
  height: number;
}

export interface ClaidOptions {
  /** Claid API key */
  apiKey: string;
  /** Return base64 instead of URL */
  returnBase64?: boolean;
  /** Output format */
  outputFormat?: "png" | "webp";
}

/**
 * Check if Claid is in mock mode (no API key)
 */
export function isUsingMockClaid(apiKey?: string): boolean {
  return !apiKey;
}

/**
 * Remove background from a product image using Claid API
 *
 * @param imageUrl - URL of the product image
 * @param options - Claid API options
 * @returns Cleaned product image with transparent background
 */
export async function removeBackground(
  imageUrl: string,
  options: ClaidOptions
): Promise<ClaidResult> {
  const { apiKey, returnBase64 = false, outputFormat = "png" } = options;

  if (!apiKey) {
    console.log("[Claid] No API key - returning mock result");
    return {
      cleanedImageUrl: imageUrl, // Return original in mock mode
      width: 1024,
      height: 1024,
    };
  }

  console.log("[Claid] Removing background from:", imageUrl.substring(0, 80));

  try {
    // Claid API request for background removal
    // Using "products" category for best results with product images
    const response = await fetch(`${CLAID_API_BASE}/image/edit`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input: imageUrl,
        operations: {
          background: {
            remove: {
              category: "products",
            },
          },
        },
        output: {
          format: outputFormat,
        },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("[Claid] API error:", response.status);
      console.error("[Claid] Error body:", errorText);
      console.error("[Claid] Request was:", JSON.stringify({
        input: imageUrl.substring(0, 100),
        operations: { background: { remove: { category: "products" } } },
      }));
      throw new Error(`Claid API error: ${response.status} - ${errorText.substring(0, 200)}`);
    }

    const data = await response.json() as {
      data?: {
        output?: {
          url?: string;
          tmp_url?: string;
        };
        attributes?: {
          width?: number;
          height?: number;
        };
      };
    };

    const outputUrl = data.data?.output?.url || data.data?.output?.tmp_url;

    if (!outputUrl) {
      console.error("[Claid] No output URL in response:", JSON.stringify(data).substring(0, 500));
      throw new Error("Claid API returned no output URL");
    }

    console.log("[Claid] Background removed successfully");

    const result: ClaidResult = {
      cleanedImageUrl: outputUrl,
      width: data.data?.attributes?.width || 1024,
      height: data.data?.attributes?.height || 1024,
    };

    // Optionally fetch and convert to base64
    if (returnBase64) {
      const imageResponse = await fetch(outputUrl);
      const arrayBuffer = await imageResponse.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      // Convert to base64 in chunks to avoid stack overflow
      const CHUNK_SIZE = 8192;
      let binaryString = "";
      for (let i = 0; i < uint8Array.length; i += CHUNK_SIZE) {
        const chunk = uint8Array.subarray(i, Math.min(i + CHUNK_SIZE, uint8Array.length));
        binaryString += String.fromCharCode.apply(null, Array.from(chunk));
      }

      result.cleanedImageBase64 = `data:image/${outputFormat};base64,${btoa(binaryString)}`;
    }

    return result;

  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[Claid] Error:", message);
    throw new Error(`Background removal failed: ${message}`);
  }
}

/**
 * Remove background and upload to R2 for caching
 * Returns the R2 key for future use
 */
export async function removeBackgroundAndCache(
  imageUrl: string,
  storeId: string,
  productId: string,
  options: ClaidOptions,
  uploadToR2: (base64: string, key: string) => Promise<string>
): Promise<{ cleanedImageUrl: string; r2Key: string }> {

  // Remove background with base64 output
  const result = await removeBackground(imageUrl, {
    ...options,
    returnBase64: true,
  });

  if (!result.cleanedImageBase64) {
    throw new Error("No base64 output from background removal");
  }

  // Upload to R2 for caching
  const r2Key = `stores/${storeId}/products/${productId}/cleaned.png`;
  const publicUrl = await uploadToR2(result.cleanedImageBase64, r2Key);

  console.log("[Claid] Cached cleaned image to R2:", r2Key);

  return {
    cleanedImageUrl: publicUrl,
    r2Key,
  };
}
