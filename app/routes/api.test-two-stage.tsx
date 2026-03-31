/**
 * Test Two-Stage Ad Generation Pipeline
 *
 * GET /api/test-two-stage - Test the new Claid + GPT Image pipeline
 * GET /api/test-two-stage?stage=1 - Test only background removal (Claid)
 * GET /api/test-two-stage?stage=2 - Test only scene generation (GPT Image)
 * GET /api/test-two-stage?stage=3 - Test only compositing
 * GET /api/test-two-stage?full=true - Run full pipeline
 */

import type { Route } from "./+types/api.test-two-stage";
import { removeBackground, isUsingMockClaid } from "~/services/claid.server";
import { generateAdScene, isUsingMockGPTImage, AD_FORMATS } from "~/services/gpt-image.server";
import { compositeProductOntoScene } from "~/services/compositor.server";
import { generateAdImage, isUsingMockAdGenerator } from "~/services/ad-generator.server";

interface CloudflareEnv {
  CLAID_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  R2?: R2Bucket;
}

// Test product - Women's Dark Denim Jacket
const TEST_PRODUCT = {
  id: "test-product-001",
  title: "Women's Dark Denim Jacket",
  description: "Crafted from Egyptian-woven indigo denim with a cool slub effect and deep, rich tone. Designed with a slightly larger collar and refined internal details.",
  price: 189.00,
  currency: "USD",
  imageUrl: "https://cdn.shopify.com/s/files/1/0791/0732/6188/files/Women_sDarkDenimJacket1.jpg?v=1773768959",
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = (context as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;
  const claidApiKey = env.CLAID_API_KEY;
  const openaiApiKey = env.OPENAI_API_KEY;
  const geminiApiKey = env.GEMINI_API_KEY;

  const url = new URL(request.url);
  const stage = url.searchParams.get("stage");
  const fullTest = url.searchParams.get("full") === "true";

  const diagnostics = {
    hasClaidKey: !!claidApiKey,
    claidKeyLength: claidApiKey?.length || 0,
    isMockClaid: isUsingMockClaid(claidApiKey),
    hasOpenAIKey: !!openaiApiKey,
    openaiKeyLength: openaiApiKey?.length || 0,
    isMockGPTImage: isUsingMockGPTImage(openaiApiKey),
    hasGeminiKey: !!geminiApiKey,
    isMockAdGenerator: isUsingMockAdGenerator({ claid: claidApiKey, openai: openaiApiKey }),
    testMode: fullTest ? "full_pipeline" : stage ? `stage_${stage}` : "diagnostics_only",
  };

  console.log("[TestTwoStage] Starting...");
  console.log("[TestTwoStage] Diagnostics:", diagnostics);

  // Diagnostics only
  if (!fullTest && !stage) {
    return Response.json({
      success: true,
      diagnostics,
      usage: {
        "?stage=1": "Test background removal (Claid)",
        "?stage=2": "Test scene generation (GPT Image)",
        "?stage=3": "Test compositing",
        "?full=true": "Run full pipeline",
      },
    });
  }

  const steps: Record<string, { success: boolean; duration?: number; error?: string; result?: unknown }> = {};

  try {
    // Stage 1: Background Removal (Claid)
    if (stage === "1" || fullTest) {
      console.log("[TestTwoStage] Stage 1: Background removal via Claid...");
      const stage1Start = Date.now();

      if (!claidApiKey) {
        steps.backgroundRemoval = {
          success: false,
          error: "CLAID_API_KEY not configured",
        };
      } else {
        try {
          const claidResult = await removeBackground(TEST_PRODUCT.imageUrl, {
            apiKey: claidApiKey,
            returnBase64: false,
          });

          steps.backgroundRemoval = {
            success: true,
            duration: Date.now() - stage1Start,
            result: {
              cleanedImageUrl: claidResult.cleanedImageUrl.substring(0, 100) + "...",
              width: claidResult.width,
              height: claidResult.height,
            },
          };
        } catch (error) {
          steps.backgroundRemoval = {
            success: false,
            duration: Date.now() - stage1Start,
            error: error instanceof Error ? error.message : "Unknown error",
          };
        }
      }

      if (stage === "1") {
        return Response.json({ success: steps.backgroundRemoval?.success, diagnostics, steps });
      }
    }

    // Stage 2: Scene Generation (GPT Image)
    if (stage === "2" || fullTest) {
      console.log("[TestTwoStage] Stage 2: Scene generation via GPT Image...");
      const stage2Start = Date.now();

      if (!openaiApiKey) {
        steps.sceneGeneration = {
          success: false,
          error: "OPENAI_API_KEY not configured",
        };
      } else {
        try {
          const sceneResult = await generateAdScene({
            productTitle: TEST_PRODUCT.title,
            productDescription: TEST_PRODUCT.description,
            price: TEST_PRODUCT.price,
            currency: TEST_PRODUCT.currency,
            platform: "meta_feed",
            forceHumanPresence: "model", // Fashion product
            width: AD_FORMATS.portrait.width,
            height: AD_FORMATS.portrait.height,
            openaiApiKey,
          });

          steps.sceneGeneration = {
            success: true,
            duration: Date.now() - stage2Start,
            result: {
              hasImage: !!sceneResult.sceneImageBase64,
              isBase64: sceneResult.sceneImageBase64?.startsWith("data:"),
              imageLength: sceneResult.sceneImageBase64?.length || 0,
              promptLength: sceneResult.prompt?.length || 0,
              dimensions: `${sceneResult.width}x${sceneResult.height}`,
            },
          };
        } catch (error) {
          steps.sceneGeneration = {
            success: false,
            duration: Date.now() - stage2Start,
            error: error instanceof Error ? error.message : "Unknown error",
          };
        }
      }

      if (stage === "2") {
        return Response.json({ success: steps.sceneGeneration?.success, diagnostics, steps });
      }
    }

    // Stage 3: Compositing
    if (stage === "3") {
      console.log("[TestTwoStage] Stage 3: Compositing test...");
      const stage3Start = Date.now();

      if (!openaiApiKey) {
        steps.compositing = {
          success: false,
          error: "OPENAI_API_KEY not configured (needed for compositing)",
        };
      } else {
        // For stage 3 test, we'll use placeholder images
        try {
          const compositeResult = await compositeProductOntoScene({
            sceneImage: `https://placehold.co/1024x1536/1a1a2e/ffffff?text=Scene`,
            productImage: TEST_PRODUCT.imageUrl,
            productTitle: TEST_PRODUCT.title,
            placement: "center",
            productScale: 0.5,
            withModel: true,
            openaiApiKey,
            width: 1024,
            height: 1536,
          });

          steps.compositing = {
            success: true,
            duration: Date.now() - stage3Start,
            result: {
              hasImage: !!compositeResult.compositeImageBase64,
              method: compositeResult.method,
              dimensions: `${compositeResult.width}x${compositeResult.height}`,
            },
          };
        } catch (error) {
          steps.compositing = {
            success: false,
            duration: Date.now() - stage3Start,
            error: error instanceof Error ? error.message : "Unknown error",
          };
        }
      }

      return Response.json({ success: steps.compositing?.success, diagnostics, steps });
    }

    // Full Pipeline Test
    if (fullTest) {
      console.log("[TestTwoStage] Running full pipeline...");
      const fullStart = Date.now();

      try {
        const result = await generateAdImage({
          product: {
            id: TEST_PRODUCT.id,
            title: TEST_PRODUCT.title,
            description: TEST_PRODUCT.description,
            price: TEST_PRODUCT.price,
            currency: TEST_PRODUCT.currency,
            imageUrl: TEST_PRODUCT.imageUrl,
          },
          storeId: "test-store",
          platform: "meta_feed",
          forceHumanPresence: "model",
          format: "portrait",
          apiKeys: {
            claid: claidApiKey,
            openai: openaiApiKey,
            gemini: geminiApiKey,
          },
        });

        steps.fullPipeline = {
          success: true,
          duration: result.totalDuration,
          result: {
            hasImage: !!result.imageUrl,
            isBase64: result.isBase64,
            imageLength: result.imageUrl?.length || 0,
            cleanedProductUrl: result.cleanedProductUrl?.substring(0, 100),
            stages: result.stages,
            dimensions: `${result.width}x${result.height}`,
          },
        };

        return Response.json({
          success: true,
          diagnostics,
          steps,
          totalDuration: Date.now() - fullStart,
          finalImageUrl: result.imageUrl?.substring(0, 100) + (result.imageUrl && result.imageUrl.length > 100 ? "..." : ""),
        });
      } catch (error) {
        steps.fullPipeline = {
          success: false,
          duration: Date.now() - fullStart,
          error: error instanceof Error ? error.message : "Unknown error",
        };

        return Response.json({
          success: false,
          diagnostics,
          steps,
          error: error instanceof Error ? error.message : "Unknown error",
        }, { status: 500 });
      }
    }

    return Response.json({ success: true, diagnostics, steps });

  } catch (error) {
    console.error("[TestTwoStage] Error:", error);

    return Response.json({
      success: false,
      diagnostics,
      steps,
      error: error instanceof Error ? error.message : "Unknown error",
      stack: error instanceof Error ? error.stack?.substring(0, 1500) : undefined,
    }, { status: 500 });
  }
}
