/**
 * Test Pipeline Route
 *
 * Tests the ad generation pipeline with a sample product.
 * GET /api/test-pipeline - Run a quick test (1 of each ad type)
 */

import type { Route } from "./+types/api.test-pipeline";
import { generatePreviewAds } from "~/services/adpipeline.server";
import type { ProductInput } from "~/services/claude.server";

// Sample product for testing - Green Shirt from Fashion Store
const SAMPLE_PRODUCT: ProductInput = {
  title: "Emerald Green Cotton Shirt",
  description: "A stylish emerald green cotton shirt with a relaxed fit. Perfect for casual outings or smart-casual occasions. Made from 100% organic cotton for ultimate comfort.",
  price: 89.00,
  currency: "USD",
  imageUrls: ["/fashion-1.jpg"],
  category: "Fashion",
  vendor: "Urban Style Co",
};

export async function loader({ context }: Route.LoaderArgs) {
  // Only allow in development
  if (process.env.NODE_ENV === "production") {
    return Response.json(
      { error: "Not available in production" },
      { status: 403 }
    );
  }

  console.log("===========================================");
  console.log("[Test Pipeline] Starting pipeline test...");
  console.log("===========================================");

  const startTime = Date.now();

  try {
    // Run preview (1 of each type: 1 image, 1 video, 1 UGC)
    const result = await generatePreviewAds(
      SAMPLE_PRODUCT,
      "test-store-123",
      context
    );

    const duration = Date.now() - startTime;

    console.log("===========================================");
    console.log(`[Test Pipeline] Complete in ${duration}ms`);
    console.log(`[Test Pipeline] Generated ${result.ads.length} ads`);
    console.log("===========================================");

    return Response.json({
      success: true,
      message: "Pipeline test complete!",
      duration: `${duration}ms`,
      product: SAMPLE_PRODUCT.title,
      creativeBrief: {
        productSummary: result.creativeBrief.productSummary,
        tone: result.creativeBrief.tone,
        targetAudience: result.creativeBrief.targetAudience.primary,
        anglesCount: result.creativeBrief.angles.length,
        headlinesCount: result.creativeBrief.headlines.length,
      },
      ads: result.ads.map((ad) => ({
        id: ad.id,
        type: ad.type,
        format: ad.format,
        status: ad.status,
        headline: ad.copy.headline,
        cta: ad.copy.cta,
        assetUrl: ad.assetUrl || "(pending)",
        style: ad.style,
        angle: ad.angle,
      })),
      stats: {
        total: result.ads.length,
        completed: result.ads.filter((a) => a.status === "completed").length,
        processing: result.ads.filter((a) => a.status === "processing").length,
        failed: result.ads.filter((a) => a.status === "failed").length,
      },
    });
  } catch (error) {
    console.error("[Test Pipeline] Error:", error);

    return Response.json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      stack: error instanceof Error ? error.stack : undefined,
    }, { status: 500 });
  }
}
