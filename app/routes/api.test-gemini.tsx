/**
 * Test Gemini API Route
 *
 * Tests the Gemini image generation API directly.
 * GET /api/test-gemini - Run a quick test
 * GET /api/test-gemini?full=true - Run full JAIM prompt test
 * GET /api/test-gemini?r2=true - Test R2 storage
 */

import type { Route } from "./+types/api.test-gemini";
import { generateProductImage, isUsingMockNanoBanana, AD_FORMATS } from "~/services/nanobanana.server";
import { isUsingMockR2, uploadBase64Image } from "~/services/r2.server";

interface CloudflareEnv {
  GEMINI_API_KEY?: string;
  R2?: R2Bucket;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env as CloudflareEnv;
  const apiKey = env.GEMINI_API_KEY;
  const url = new URL(request.url);
  const fullTest = url.searchParams.get("full") === "true";
  const r2Test = url.searchParams.get("r2") === "true";

  const diagnostics = {
    hasApiKey: !!apiKey,
    apiKeyLength: apiKey?.length || 0,
    apiKeyPrefix: apiKey?.substring(0, 10) || "N/A",
    isMockMode: isUsingMockNanoBanana(apiKey),
    hasR2: !!env.R2,
    isR2MockMode: isUsingMockR2(context),
    testMode: r2Test ? "r2_upload" : fullTest ? "full_jaim" : "simple",
  };

  console.log("[TestGemini] Diagnostics:", diagnostics);

  // R2 test mode - generate image and upload to R2
  if (r2Test) {
    if (!apiKey) {
      return Response.json({
        success: false,
        error: "GEMINI_API_KEY not configured",
        diagnostics,
      }, { status: 500 });
    }

    try {
      console.log("[TestGemini] R2 Test - Generating image...");

      const result = await generateProductImage({
        prompt: "A simple product photo of a white coffee mug",
        productTitle: "Test Coffee Mug",
        productDescription: "A simple white ceramic coffee mug",
        useJaimPrompt: false,
        style: "product-hero",
        width: 512,
        height: 512,
        geminiApiKey: apiKey,
      });

      console.log("[TestGemini] Image generated, checking R2...");

      if (!result.imageUrl?.startsWith("data:")) {
        return Response.json({
          success: false,
          error: "Image generation did not return base64 data",
          diagnostics,
          imageUrlPrefix: result.imageUrl?.substring(0, 50),
        }, { status: 500 });
      }

      // Try R2 upload
      const uploadResult = await uploadBase64Image(
        context,
        "test-store",
        `test-ad-${Date.now()}`,
        result.imageUrl
      );

      console.log("[TestGemini] R2 upload result:", uploadResult);

      return Response.json({
        success: true,
        diagnostics,
        generation: {
          imageLength: result.imageUrl.length,
          promptLength: result.prompt?.length || 0,
        },
        r2Upload: {
          success: true,
          key: uploadResult.key,
          url: uploadResult.url,
          size: uploadResult.size,
          contentType: uploadResult.contentType,
        },
      });
    } catch (error) {
      console.error("[TestGemini] R2 Test Error:", error);

      return Response.json({
        success: false,
        diagnostics,
        error: error instanceof Error ? error.message : "Unknown error",
        stack: error instanceof Error ? error.stack?.substring(0, 1000) : undefined,
      }, { status: 500 });
    }
  }

  if (!apiKey) {
    return Response.json({
      success: false,
      error: "GEMINI_API_KEY not configured",
      diagnostics,
    }, { status: 500 });
  }

  try {
    console.log("[TestGemini] Starting image generation...");
    console.log("[TestGemini] Full JAIM test:", fullTest);

    let result;

    if (fullTest) {
      // Full JAIM prompt test - exactly like ad generation pipeline
      console.log("[TestGemini] Using JAIM v5.0 prompt architecture");
      result = await generateProductImage({
        prompt: "Silk Evening Dress - elegant fashion",
        useJaimPrompt: true,
        productTitle: "Elegant Silk Evening Dress",
        productDescription: "A stunning black silk evening dress with delicate lace details. Perfect for formal occasions and special events. Made from 100% mulberry silk with a flattering A-line silhouette.",
        price: 299.00,
        currency: "USD",
        platform: "meta_feed",
        width: AD_FORMATS.portrait.width,  // 1080
        height: AD_FORMATS.portrait.height, // 1350
        geminiApiKey: apiKey,
      });
    } else {
      // Simple test
      result = await generateProductImage({
        prompt: "A professional product photo of a coffee mug on a clean white background",
        productTitle: "Premium Coffee Mug",
        productDescription: "A simple ceramic coffee mug",
        useJaimPrompt: false,
        style: "product-hero",
        width: 1080,
        height: 1080,
        geminiApiKey: apiKey,
      });
    }

    console.log("[TestGemini] Generation complete!");
    console.log("[TestGemini] Result URL prefix:", result.imageUrl?.substring(0, 50));

    const isBase64Image = result.imageUrl?.startsWith("data:image");
    const isPlaceholder = result.imageUrl?.includes("placehold");
    const isProductImage = result.imageUrl?.includes("shopify") || result.imageUrl?.includes("cdn.shopify");

    return Response.json({
      success: true,
      diagnostics,
      result: {
        hasImage: !!result.imageUrl,
        imageType: isBase64Image ? "base64" : isPlaceholder ? "placeholder" : isProductImage ? "shopify" : "other",
        imageUrlPrefix: result.imageUrl?.substring(0, 100),
        imageUrlLength: result.imageUrl?.length || 0,
        width: result.width,
        height: result.height,
        promptLength: result.prompt?.length || 0,
        promptPreview: result.prompt?.substring(0, 300) + "...",
      },
    });
  } catch (error) {
    console.error("[TestGemini] Error:", error);

    return Response.json({
      success: false,
      diagnostics,
      error: error instanceof Error ? error.message : "Unknown error",
      stack: error instanceof Error ? error.stack?.substring(0, 800) : undefined,
    }, { status: 500 });
  }
}
