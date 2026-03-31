/**
 * Provider Testing Route
 *
 * Test individual providers with products designed to trigger their routing
 */

import type { Route } from "./+types/api.test-providers";
import { generateProductImage, AD_FORMATS } from "~/services/nanobanana.server";

interface CloudflareEnv {
  GEMINI_API_KEY?: string;
  FAL_API_KEY?: string;
  FASHN_API_KEY?: string;
  IDEOGRAM_API_KEY?: string;
  R2?: R2Bucket;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env as CloudflareEnv;
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider") || "all"; // flux, bria, fashn, ideogram, all

  const geminiApiKey = env.GEMINI_API_KEY;
  const falApiKey = (env as any).FAL_API_KEY;
  const fashnApiKey = (env as any).FASHN_API_KEY;
  const ideogramApiKey = (env as any).IDEOGRAM_API_KEY;

  console.log(`[ProviderTest] Testing provider: ${provider}`);
  console.log(`[ProviderTest] API Keys available: Gemini=${!!geminiApiKey}, FAL=${!!falApiKey}, FASHN=${!!fashnApiKey}, Ideogram=${!!ideogramApiKey}`);

  const tests: Record<string, any> = {};

  try {
    // Test 1: FLUX (UGC Style)
    if (provider === "flux" || provider === "all") {
      console.log("\n[ProviderTest] ===== TESTING FLUX =====");
      const fluxStart = Date.now();

      const fluxProduct = {
        title: "Glow Serum - Viral TikTok Skincare",
        description: "The viral glow serum everyone's talking about! Real results, real people. Perfect for all skin types.",
        price: 29.99,
        currency: "USD",
        imageUrl: "https://cdn.shopify.com/s/files/1/0791/0732/6188/files/Men_s2-WayZipperJacket1.jpg?v=1771943355", // Using available image
      };

      const fluxResult = await generateProductImage({
        prompt: `${fluxProduct.title} - authentic UGC discovery moment`,
        useJaimPrompt: true,
        productId: "test-flux-serum",
        productTitle: fluxProduct.title,
        productDescription: fluxProduct.description,
        price: fluxProduct.price,
        currency: fluxProduct.currency,
        productImageUrl: fluxProduct.imageUrl,
        platform: "tiktok", // TikTok platform favors UGC
        width: AD_FORMATS.tiktok.width,
        height: AD_FORMATS.tiktok.height,
        geminiApiKey,
        falApiKey,
        fashnApiKey,
        ideogramApiKey,
      });

      tests.flux = {
        success: true,
        duration: Date.now() - fluxStart,
        product: fluxProduct.title,
        expectedFormat: "ugc_style",
        expectedProvider: "FLUX Kontext Pro via fal.ai",
        imageGenerated: !!fluxResult.imageUrl,
        imageSize: fluxResult.imageUrl?.length || 0,
      };
    }

    // Test 2: Bria (Product Hero)
    if (provider === "bria" || provider === "all") {
      console.log("\n[ProviderTest] ===== TESTING BRIA =====");
      const briaStart = Date.now();

      const briaProduct = {
        title: "USB-C to Lightning Cable - 6ft",
        description: "Fast charging cable with reinforced connectors. MFi certified. Supports USB Power Delivery up to 100W.",
        price: 19.99,
        currency: "USD",
        imageUrl: "https://cdn.shopify.com/s/files/1/0791/0732/6188/files/Men_s2-WayZipperJacket1.jpg?v=1771943355",
      };

      const briaResult = await generateProductImage({
        prompt: `${briaProduct.title} - clean product shot`,
        useJaimPrompt: true,
        productId: "test-bria-cable",
        productTitle: briaProduct.title,
        productDescription: briaProduct.description,
        price: briaProduct.price,
        currency: briaProduct.currency,
        productImageUrl: briaProduct.imageUrl,
        platform: "meta_feed",
        width: AD_FORMATS.portrait.width,
        height: AD_FORMATS.portrait.height,
        geminiApiKey,
        falApiKey,
        fashnApiKey,
        ideogramApiKey,
        forceHumanPresence: "none", // No humans for tech product
      });

      tests.bria = {
        success: true,
        duration: Date.now() - briaStart,
        product: briaProduct.title,
        expectedFormat: "product_hero",
        expectedProvider: "Bria Product Shot via fal.ai",
        imageGenerated: !!briaResult.imageUrl,
        imageSize: briaResult.imageUrl?.length || 0,
      };
    }

    // Test 3: FASHN (Fashion Model)
    if (provider === "fashn" || provider === "all") {
      console.log("\n[ProviderTest] ===== TESTING FASHN =====");
      const fashnStart = Date.now();

      const fashnProduct = {
        title: "Silk Maxi Dress - Summer Collection",
        description: "Flowing silk maxi dress perfect for summer evenings. Available in coral, navy, and emerald.",
        price: 189.00,
        currency: "USD",
        imageUrl: "https://cdn.shopify.com/s/files/1/0791/0732/6188/files/Men_s2-WayZipperJacket1.jpg?v=1771943355",
      };

      const fashnResult = await generateProductImage({
        prompt: `${fashnProduct.title} - editorial fashion photography`,
        useJaimPrompt: true,
        productId: "test-fashn-dress",
        productTitle: fashnProduct.title,
        productDescription: fashnProduct.description,
        price: fashnProduct.price,
        currency: fashnProduct.currency,
        productImageUrl: fashnProduct.imageUrl,
        platform: "meta_feed",
        width: AD_FORMATS.portrait.width,
        height: AD_FORMATS.portrait.height,
        geminiApiKey,
        falApiKey,
        fashnApiKey,
        ideogramApiKey,
        forceHumanPresence: "model",
      });

      tests.fashn = {
        success: true,
        duration: Date.now() - fashnStart,
        product: fashnProduct.title,
        expectedFormat: "model_lifestyle",
        expectedProvider: "FASHN on-model fashion",
        imageGenerated: !!fashnResult.imageUrl,
        imageSize: fashnResult.imageUrl?.length || 0,
      };
    }

    return Response.json({
      success: true,
      testsRun: Object.keys(tests),
      results: tests,
      summary: {
        totalTests: Object.keys(tests).length,
        successfulTests: Object.values(tests).filter((t: any) => t.success).length,
        totalDuration: Object.values(tests).reduce((sum: number, t: any) => sum + t.duration, 0),
      },
    });

  } catch (error) {
    console.error("[ProviderTest] Error:", error);

    return Response.json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      testsRun: Object.keys(tests),
      partialResults: tests,
    }, { status: 500 });
  }
}
