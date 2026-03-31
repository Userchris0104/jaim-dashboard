/**
 * Test Ad Generation Pipeline
 *
 * Runs the exact same code as createAdFromProduct but synchronously.
 * GET /api/test-ad-pipeline - Test with a mock product
 * GET /api/test-ad-pipeline?full=true - Include OpenAI script generation
 * GET /api/test-ad-pipeline?debug=true - Show catalogue debug info for real store
 */

import type { Route } from "./+types/api.test-ad-pipeline";
import { generateProductImage, AD_FORMATS, isUsingMockNanoBanana } from "~/services/nanobanana.server";
import { isUsingMockR2, uploadBase64Image } from "~/services/r2.server";
import { generateAdScript, isUsingMockOpenAI, type ProductInput } from "~/services/openai.server";
import {
  buildCrossProductStyling,
  selectComplementaryProducts,
  type CatalogueProduct
} from "~/marketing/generation/creative-director.server";
import { getDB } from "~/lib/db.server";
import { getStoreFromSession } from "~/lib/session.server";

interface CloudflareEnv {
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  R2?: R2Bucket;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env as CloudflareEnv;
  const geminiApiKey = env.GEMINI_API_KEY;
  const openaiApiKey = env.OPENAI_API_KEY;
  const falApiKey = (env as any).FAL_API_KEY;
  const fashnApiKey = (env as any).FASHN_API_KEY;
  const ideogramApiKey = (env as any).IDEOGRAM_API_KEY;

  const url = new URL(request.url);
  const fullTest = url.searchParams.get("full") === "true";
  const debugMode = url.searchParams.get("debug") === "true";
  const productId = url.searchParams.get("productId");

  // DEBUG MODE: Show catalogue info for real store
  if (debugMode) {
    const db = getDB(context);
    const store = await getStoreFromSession(db, request);

    if (!store) {
      return Response.json({ error: "Not authenticated - visit /dashboard first" }, { status: 401 });
    }

    // Fetch all products
    const productsResult = await db.db
      .prepare(`SELECT id, title, product_type, price FROM products WHERE store_id = ? AND is_active = 1`)
      .bind(store.id)
      .all();

    const products = (productsResult.results || []).map((row: Record<string, unknown>) => {
      const title = (row.title as string) || "";
      const titleLower = title.toLowerCase();
      let subcategory = "UNKNOWN";

      if (titleLower.includes("jean") || titleLower.includes("denim pant")) subcategory = "jeans";
      else if (titleLower.includes("t-shirt") || titleLower.includes("tee")) subcategory = "t-shirt";
      else if (titleLower.includes("shirt") || titleLower.includes("blouse")) subcategory = "shirt";
      else if (titleLower.includes("sweater") || titleLower.includes("knit")) subcategory = "sweater";
      else if (titleLower.includes("hoodie")) subcategory = "hoodie";
      else if (titleLower.includes("jacket") || titleLower.includes("coat")) subcategory = "jacket";
      else if (titleLower.includes("shorts")) subcategory = "shorts";
      else if (titleLower.includes("pants") || titleLower.includes("pant") || titleLower.includes("trouser")) subcategory = "pants";

      return {
        id: (row.id as string).substring(0, 8),
        title,
        subcategory,
      };
    });

    // If productId provided, test cross-product styling
    let crossProductTest = null;
    if (productId) {
      const hero = products.find(p => (p.id as string).startsWith(productId.substring(0, 8)));
      if (hero) {
        const catalogue: CatalogueProduct[] = products
          .filter(p => p.id !== hero.id)
          .map(p => ({
            id: p.id,
            title: p.title,
            category: "fashion" as const,
            subcategory: p.subcategory === "UNKNOWN" ? undefined : p.subcategory,
          }));

        const complementary = selectComplementaryProducts(
          { title: hero.title, category: "fashion", subcategory: hero.subcategory === "UNKNOWN" ? undefined : hero.subcategory },
          catalogue,
          3
        );

        const styling = buildCrossProductStyling(
          { id: hero.id, title: hero.title, category: "fashion" },
          catalogue
        );

        crossProductTest = {
          heroProduct: hero,
          availableCatalogue: catalogue.map(c => ({ title: c.title, subcategory: c.subcategory || "UNKNOWN" })),
          complementaryFound: complementary.map(c => ({ title: c.product.title, role: c.role })),
          stylingEnabled: styling.enabled,
          stylingGaps: styling.catalogueGaps,
        };
      }
    }

    return Response.json({
      mode: "DEBUG",
      storeId: store.id,
      storeName: store.shop_name,
      totalProducts: products.length,
      products,
      crossProductTest,
      usage: "Add ?productId=xxx to test cross-product styling for a specific product",
    });
  }

  const diagnostics = {
    hasGeminiKey: !!geminiApiKey,
    geminiKeyLength: geminiApiKey?.length || 0,
    isMockGemini: isUsingMockNanoBanana(geminiApiKey),
    hasOpenAIKey: !!openaiApiKey,
    openaiKeyLength: openaiApiKey?.length || 0,
    isMockOpenAI: isUsingMockOpenAI(openaiApiKey),
    hasR2: !!env.R2,
    isMockR2: isUsingMockR2(context),
    testMode: fullTest ? "full" : "image_only",
    // Multi-provider keys
    hasFalKey: !!falApiKey,
    falKeyLength: falApiKey?.length || 0,
    hasFashnKey: !!fashnApiKey,
    fashnKeyLength: fashnApiKey?.length || 0,
    hasIdeogramKey: !!ideogramApiKey,
    ideogramKeyLength: ideogramApiKey?.length || 0,
    providersAvailable: [
      geminiApiKey ? "gemini" : null,
      falApiKey ? "flux+bria" : null,
      fashnApiKey ? "fashn" : null,
      ideogramApiKey ? "ideogram" : null,
    ].filter(Boolean),
  };

  console.log("[TestPipeline] Starting...");
  console.log("[TestPipeline] Diagnostics:", diagnostics);

  if (!geminiApiKey) {
    return Response.json({
      success: false,
      error: "GEMINI_API_KEY not configured",
      diagnostics,
    }, { status: 500 });
  }

  const steps: Record<string, { success: boolean; duration?: number; error?: string; result?: unknown }> = {};

  try {
    // Product for testing - Men's 2-Way Zipper Jacket
    const product = {
      title: "Men's 2-Way Zipper Jacket - Structured",
      description: "A modern structured jacket with 2-way zipper functionality. Clean lines and versatile design for everyday wear.",
      price: 199.00,
      currency: "USD",
    };

    let scriptResult: { concept?: string; script?: string; hookLine?: string; callToAction?: string } = {
      concept: "premium denim craftsmanship",
    };

    const selectedImageUrl = "https://cdn.shopify.com/s/files/1/0791/0732/6188/files/Men_s2-WayZipperJacket1.jpg?v=1771943355";

    // Step 0: Generate script with OpenAI (if full test)
    if (fullTest && openaiApiKey) {
      console.log("[TestPipeline] Step 0: Generating script with OpenAI...");
      const scriptStart = Date.now();

      try {
        const productInput: ProductInput = {
          title: product.title,
          description: product.description,
          price: product.price,
          currency: product.currency,
          imageUrls: [selectedImageUrl],
          niche: "fashion",
        };

        const scriptOutput = await generateAdScript(
          productInput,
          openaiApiKey,
          { useTrends: false, niche: "fashion" }
        );

        scriptResult = {
          concept: scriptOutput.concept,
          script: scriptOutput.script,
          hookLine: scriptOutput.hookLine,
          callToAction: scriptOutput.callToAction,
        };

        steps.scriptGeneration = {
          success: true,
          duration: Date.now() - scriptStart,
          result: {
            concept: scriptOutput.concept,
            hookLine: scriptOutput.hookLine,
            callToAction: scriptOutput.callToAction,
          },
        };
      } catch (scriptError) {
        steps.scriptGeneration = {
          success: false,
          duration: Date.now() - scriptStart,
          error: scriptError instanceof Error ? scriptError.message : "Unknown error",
        };
        // Continue with default concept
      }
    } else if (fullTest) {
      steps.scriptGeneration = {
        success: false,
        error: "OPENAI_API_KEY not configured",
      };
    }

    console.log("[TestPipeline] Step 1: Generating image with JAIM prompts...");
    const genStart = Date.now();

    // Check for model parameter
    const withModel = url.searchParams.get("model") === "true";
    const withCatalogue = url.searchParams.get("catalogue") === "true";

    // Cross-product catalogue for styling (when ?catalogue=true)
    // Using real product images from the user's store
    const catalogue: CatalogueProduct[] = withCatalogue ? [
      {
        id: "6b6444dd",
        title: "Twill Suit Pant – Brown",
        category: "fashion",
        subcategory: "pants",
        price: 129.00,
        imageUrl: "https://cdn.shopify.com/s/files/1/0791/0732/6188/files/TwillSuitPant-Brown1.jpg?v=1771943355",
      },
      {
        id: "7f5ffd1f",
        title: "Classic men's Shirt in 100% Organic Washed Oxford",
        category: "fashion",
        subcategory: "shirt",
        price: 89.00,
        imageUrl: "https://cdn.shopify.com/s/files/1/0791/0732/6188/files/Classicmen_sShirtinOrganicWashedOxford1.jpg?v=1771943355",
      },
    ] : undefined;

    if (withCatalogue) {
      console.log("[TestPipeline] Cross-product styling enabled with", catalogue?.length, "items");
    }

    const imageResult = await generateProductImage({
      prompt: `${product.title} - ${scriptResult.concept}`,
      useJaimPrompt: true,
      productId: "test-jacket-001",
      productTitle: product.title,
      productDescription: product.description,
      price: product.price,
      currency: product.currency,
      productImageUrl: selectedImageUrl,
      platform: "meta_feed",
      width: AD_FORMATS.portrait.width,
      height: AD_FORMATS.portrait.height,
      geminiApiKey,
      falApiKey,
      fashnApiKey,
      ideogramApiKey,
      forceHumanPresence: withModel ? "model" : undefined,
      catalogue,
    });

    steps.imageGeneration = {
      success: true,
      duration: Date.now() - genStart,
      result: {
        hasImage: !!imageResult.imageUrl,
        isBase64: imageResult.imageUrl?.startsWith("data:"),
        imageLength: imageResult.imageUrl?.length || 0,
        promptLength: imageResult.prompt?.length || 0,
        catalogueUsed: withCatalogue,
        catalogueItems: catalogue?.map(c => ({ title: c.title, subcategory: c.subcategory })) || [],
      },
    };

    console.log("[TestPipeline] Image generated:", steps.imageGeneration);

    // Step 2: Upload to R2 (if base64)
    let finalImageUrl = imageResult.imageUrl;

    if (finalImageUrl && finalImageUrl.startsWith("data:")) {
      console.log("[TestPipeline] Step 2: Uploading to R2...");
      const uploadStart = Date.now();

      if (!isUsingMockR2(context)) {
        const uploadResult = await uploadBase64Image(
          context,
          "test-store",
          `test-pipeline-${Date.now()}`,
          finalImageUrl
        );

        finalImageUrl = uploadResult.url;
        steps.r2Upload = {
          success: true,
          duration: Date.now() - uploadStart,
          result: {
            key: uploadResult.key,
            url: uploadResult.url,
            size: uploadResult.size,
          },
        };
      } else {
        steps.r2Upload = {
          success: false,
          error: "R2 in mock mode",
        };
      }
    }

    console.log("[TestPipeline] Complete!");

    return Response.json({
      success: true,
      diagnostics,
      steps,
      finalImageUrl: finalImageUrl?.substring(0, 100) + (finalImageUrl && finalImageUrl.length > 100 ? "..." : ""),
      isAiGenerated: finalImageUrl?.startsWith("https://pub-") || finalImageUrl?.startsWith("data:"),
    });

  } catch (error) {
    console.error("[TestPipeline] Error:", error);

    return Response.json({
      success: false,
      diagnostics,
      steps,
      error: error instanceof Error ? error.message : "Unknown error",
      stack: error instanceof Error ? error.stack?.substring(0, 1500) : undefined,
    }, { status: 500 });
  }
}
