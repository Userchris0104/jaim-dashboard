/**
 * API Route: Generate Ad
 *
 * POST /api/generate-ad
 * Creates a new video ad from a product.
 */

import type { Route } from "./+types/api.generate-ad";
import { data } from "react-router";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";
import { createAdFromProduct, createThreeVariantAds } from "~/models/ad.server";
import { isUsingMockOpenAI } from "~/services/openai.server";
import { isUsingMockHeyGen } from "~/services/heygen.server";
import { isUsingMockS3 } from "~/services/s3.server";
import { isUsingMockNanoBanana } from "~/services/nanobanana.server";

interface CloudflareEnv {
  DB: D1Database;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  CLAID_API_KEY?: string;  // For background removal (two-stage pipeline)
  HEYGEN_API_KEY?: string;
  HIGGSFIELD_API_KEY?: string;
  FAL_API_KEY?: string;       // FAL.AI (for FLUX + Bria)
  FASHN_API_KEY?: string;     // FASHN.AI (for fashion models)
  IDEOGRAM_API_KEY?: string;  // Ideogram (for text overlays)
}

export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return data({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const db = getDB(context);

    // Require authentication
    const store = await requireAuth(db, request);
    const storeId = store.id;

    // Support both JSON and form data
    let productId: string | null = null;
    let variants: number = 1; // Default to single ad
    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const body = await request.json();
      productId = body.productId;
      variants = body.variants || 1;
    } else {
      const formData = await request.formData();
      productId = formData.get("productId") as string;
      variants = parseInt(formData.get("variants") as string) || 1;
    }

    if (!productId) {
      return data({ error: "productId is required" }, { status: 400 });
    }

    // Validate variants (1 or 3)
    if (variants !== 1 && variants !== 3) {
      variants = 1;
    }

    // Verify the product exists and belongs to the authenticated store
    const product = await db.getProductById(productId);

    if (!product) {
      return data({ error: "Product not found" }, { status: 404 });
    }

    if (product.store_id !== storeId) {
      return data({ error: "Product does not belong to this store" }, { status: 403 });
    }

    // Get API keys from environment
    const env = context.cloudflare.env as CloudflareEnv;
    const openaiApiKey = env.OPENAI_API_KEY;
    const geminiApiKey = env.GEMINI_API_KEY;
    const claidApiKey = env.CLAID_API_KEY;
    const falApiKey = env.FAL_API_KEY;       // Multi-provider: FLUX + Bria
    const fashnApiKey = env.FASHN_API_KEY;   // Multi-provider: Fashion models
    const ideogramApiKey = env.IDEOGRAM_API_KEY; // Multi-provider: Text overlays

    // Log which pipeline will be used
    const useTwoStage = !!claidApiKey && !!openaiApiKey;
    console.log(`[API] Pipeline mode:`, useTwoStage ? 'TWO-STAGE (Claid + GPT Image)' : 'GEMINI (legacy)');
    console.log(`[API] API keys: Claid=${!!claidApiKey}, OpenAI=${!!openaiApiKey}, Gemini=${!!geminiApiKey}`);

    // Use 3-Variant strategy for A/B testing
    if (variants === 3) {
      console.log(`[API] Starting 3-VARIANT ad generation for product ${productId}`);

      const result = await createThreeVariantAds(db, productId, storeId, {
        runAsync: false,
        openaiApiKey,
        geminiApiKey,
        claidApiKey,
        falApiKey,       // Multi-provider support
        fashnApiKey,     // Multi-provider support
        ideogramApiKey,  // Multi-provider support
        context,
      });

      console.log(`[API] 3-Variant generation complete: ${result.adIds.length} ads created`);
      console.log(`[API] Suggested test order: ${result.suggestedOrder.join(" → ")}`);

      return data({
        success: true,
        mode: "three-variant",
        adIds: result.adIds,
        variants: result.variants,
        suggestedOrder: result.suggestedOrder,
        message: `Generated 3 ad variants: ${result.suggestedOrder.join(" → ")}`,
        pipeline: useTwoStage ? "two-stage" : "gemini",
        mockMode: {
          openai: isUsingMockOpenAI(openaiApiKey),
          gemini: isUsingMockNanoBanana(geminiApiKey),
          claid: !claidApiKey,
          heygen: isUsingMockHeyGen(),
          s3: isUsingMockS3(),
        },
      });
    }

    // Standard single ad generation
    console.log(`[API] Starting SYNC ad generation for product ${productId}`);

    const result = await createAdFromProduct(db, productId, storeId, {
      runAsync: false, // Run synchronously to see errors
      openaiApiKey,
      geminiApiKey,
      claidApiKey, // For two-stage pipeline
      falApiKey,       // Multi-provider: FLUX + Bria
      fashnApiKey,     // Multi-provider: Fashion models
      ideogramApiKey,  // Multi-provider: Text overlays
      context, // Pass context for R2 access
    });

    console.log(`[API] Ad generation complete, status: ${result.status}`);

    return data({
      success: result.status !== "FAILED",
      mode: "single",
      adId: result.adId,
      status: result.status,
      error: result.error,
      message: result.status === "FAILED" ? result.error : "Ad generation started",
      pipeline: useTwoStage ? "two-stage" : "gemini",
      mockMode: {
        openai: isUsingMockOpenAI(openaiApiKey),
        gemini: isUsingMockNanoBanana(geminiApiKey),
        claid: !claidApiKey,
        heygen: isUsingMockHeyGen(),
        s3: isUsingMockS3(),
      },
      debug: {
        pipelineMode: useTwoStage ? "two-stage" : "gemini",
        claidKeyPresent: !!claidApiKey,
        openaiKeyPresent: !!openaiApiKey,
        geminiKeyPresent: !!geminiApiKey,
      },
    });
  } catch (error) {
    console.error("Error starting ad generation:", error);
    return data(
      {
        error: error instanceof Error ? error.message : "Failed to start ad generation",
      },
      { status: 500 }
    );
  }
}

// Loader to check API status
export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env as CloudflareEnv;
  return data({
    service: "generate-ad",
    status: "ready",
    mockMode: {
      openai: isUsingMockOpenAI(env.OPENAI_API_KEY),
      heygen: isUsingMockHeyGen(),
      s3: isUsingMockS3(),
    },
  });
}
