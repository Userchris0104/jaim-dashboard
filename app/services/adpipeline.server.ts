/**
 * Ad Generation Pipeline
 *
 * The unified orchestrator that ties all services together:
 * - Claude: Creative Brief + UGC Scripts
 * - Nano Banana Pro (Gemini 3 Pro Image): AI Image Generation
 * - Bannerbear: Text Overlays
 * - Google Veo 3.1: Short Video Generation
 * - Higgsfield: UGC/Cinematic Videos
 * - Cloudflare R2: Asset Storage
 *
 * Generates 10 ads per product:
 * - 5 Static Images
 * - 3 Short Videos
 * - 2 UGC Videos
 */

import type { ProductInput, CreativeBrief } from "./claude.server";
import { generateCreativeBrief, generateUGCScript } from "./claude.server";
import { generateProductImage, AD_FORMATS } from "./imagen.server";
// import { addTextOverlay, TEMPLATES } from "./bannerbear.server"; // Skipped for now
import { generateProductVideo, VIDEO_FORMATS } from "./veo.server";
import { createProductVideo, waitForVideoCompletion, type CameraMotion } from "./higgsfield.server";
import { uploadFromUrl, uploadBase64Image } from "./r2.server";

// ============================================
// TYPES
// ============================================

export interface AdGenerationRequest {
  product: ProductInput;
  storeId: string;
  context: unknown; // Cloudflare context for R2
  options?: {
    staticImageCount?: number; // default 5
    shortVideoCount?: number; // default 3
    ugcVideoCount?: number; // default 2
    formats?: Array<"square" | "portrait" | "story">;
  };
}

export interface GeneratedAd {
  id: string;
  type: "static_image" | "short_video" | "ugc_video";
  format: string;
  assetUrl: string;
  thumbnailUrl?: string;
  duration?: number;
  copy: {
    headline: string;
    subheadline?: string;
    cta?: string;
  };
  style: string;
  angle: string;
  status: "completed" | "processing" | "failed";
  createdAt: string;
}

export interface AdGenerationResult {
  productId: string;
  storeId: string;
  creativeBrief: CreativeBrief;
  ads: GeneratedAd[];
  totalGenerated: number;
  totalFailed: number;
  processingTime: number;
}

// ============================================
// HELPER FUNCTIONS
// ============================================

function generateId(): string {
  return `ad_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

// Image styles to use for variety
const IMAGE_STYLES = ["product-hero", "lifestyle", "minimal", "luxury", "playful"] as const;

// Video styles to use for variety
const VIDEO_STYLES = ["cinematic", "dynamic", "smooth"] as const;

// ============================================
// STATIC IMAGE GENERATION
// ============================================

async function generateStaticImages(
  product: ProductInput,
  brief: CreativeBrief,
  storeId: string,
  context: unknown,
  count: number = 5
): Promise<GeneratedAd[]> {
  const ads: GeneratedAd[] = [];
  const formats: Array<keyof typeof AD_FORMATS> = ["square", "portrait", "story", "square", "portrait"];

  console.log(`[Pipeline] Generating ${count} static images...`);

  for (let i = 0; i < count; i++) {
    const angle = brief.angles[i % brief.angles.length];
    const style = IMAGE_STYLES[i % IMAGE_STYLES.length];
    const format = formats[i % formats.length];
    const dimensions = AD_FORMATS[format];

    try {
      // 1. Generate base image with Nano Banana Pro
      const prompt = `${product.title} advertisement, ${angle.hook}, ${brief.visualStyle}`;
      const imageResult = await generateProductImage({
        prompt,
        style,
        width: dimensions.width,
        height: dimensions.height,
        aspectRatio: dimensions.aspectRatio,
      });

      // 2. Upload to R2 (or keep base64 if R2 not available)
      const adId = generateId();
      let finalUrl = imageResult.imageUrl;

      if (imageResult.imageUrl.startsWith("data:")) {
        try {
          const uploadResult = await uploadBase64Image(
            context,
            storeId,
            adId,
            imageResult.imageUrl
          );
          // Only use R2 URL if it's a real URL (not mock)
          if (uploadResult.url.startsWith("http")) {
            finalUrl = uploadResult.url;
            console.log(`[Pipeline] Image uploaded to R2: ${finalUrl}`);
          } else {
            // Keep base64 for display when R2 is in mock mode
            console.log(`[Pipeline] R2 mock mode - keeping base64 image for display`);
          }
        } catch (uploadError) {
          console.warn(`[Pipeline] R2 upload failed, using base64 URL:`, uploadError);
        }
      }

      // Note: Bannerbear text overlay skipped for now - using AI images directly
      const headline = brief.headlines[i % brief.headlines.length];
      const subheadline = brief.subheadlines[i % brief.subheadlines.length];
      const cta = angle.callToAction;

      ads.push({
        id: adId,
        type: "static_image",
        format,
        assetUrl: finalUrl,
        copy: { headline, subheadline, cta },
        style,
        angle: angle.name,
        status: "completed",
        createdAt: new Date().toISOString(),
      });

      console.log(`[Pipeline] Static image ${i + 1}/${count} completed`);
    } catch (error) {
      console.error(`[Pipeline] Static image ${i + 1} failed:`, error);
      ads.push({
        id: generateId(),
        type: "static_image",
        format,
        assetUrl: "",
        copy: {
          headline: brief.headlines[i % brief.headlines.length],
          cta: brief.ctaOptions[i % brief.ctaOptions.length],
        },
        style,
        angle: angle.name,
        status: "failed",
        createdAt: new Date().toISOString(),
      });
    }
  }

  return ads;
}

// ============================================
// SHORT VIDEO GENERATION
// ============================================

async function generateShortVideos(
  product: ProductInput,
  brief: CreativeBrief,
  storeId: string,
  context: unknown,
  count: number = 3
): Promise<GeneratedAd[]> {
  const ads: GeneratedAd[] = [];

  console.log(`[Pipeline] Generating ${count} short videos...`);

  for (let i = 0; i < count; i++) {
    const angle = brief.angles[i % brief.angles.length];
    const style = VIDEO_STYLES[i % VIDEO_STYLES.length];

    try {
      // Generate video with Veo 3.1
      const videoResult = await generateProductVideo(
        product.title,
        product.imageUrls?.[0] || "",
        style,
        "9:16" // Portrait for social
      );

      const adId = generateId();
      let finalUrl = videoResult.videoUrl;
      let thumbnailUrl = videoResult.thumbnailUrl;

      // Upload to R2 if we have a URL
      if (videoResult.status === "completed" && videoResult.videoUrl) {
        try {
          const uploadResult = await uploadFromUrl(
            context,
            storeId,
            adId,
            videoResult.videoUrl,
            "video"
          );
          finalUrl = uploadResult.url;

          if (videoResult.thumbnailUrl) {
            const thumbResult = await uploadFromUrl(
              context,
              storeId,
              adId,
              videoResult.thumbnailUrl,
              "thumbnail"
            );
            thumbnailUrl = thumbResult.url;
          }
        } catch (uploadError) {
          console.warn(`[Pipeline] R2 upload failed for video:`, uploadError);
        }
      }

      ads.push({
        id: adId,
        type: "short_video",
        format: "9:16",
        assetUrl: finalUrl,
        thumbnailUrl,
        duration: videoResult.duration,
        copy: {
          headline: brief.headlines[i % brief.headlines.length],
          cta: angle.callToAction,
        },
        style,
        angle: angle.name,
        status: videoResult.status === "processing" ? "processing" : videoResult.status === "completed" ? "completed" : "failed",
        createdAt: new Date().toISOString(),
      });

      console.log(`[Pipeline] Short video ${i + 1}/${count} ${videoResult.status}`);
    } catch (error) {
      console.error(`[Pipeline] Short video ${i + 1} failed:`, error);
      ads.push({
        id: generateId(),
        type: "short_video",
        format: "9:16",
        assetUrl: "",
        copy: {
          headline: brief.headlines[i % brief.headlines.length],
          cta: brief.ctaOptions[i % brief.ctaOptions.length],
        },
        style,
        angle: angle.name,
        status: "failed",
        createdAt: new Date().toISOString(),
      });
    }
  }

  return ads;
}

// ============================================
// UGC VIDEO GENERATION
// ============================================

async function generateUGCVideos(
  product: ProductInput,
  brief: CreativeBrief,
  storeId: string,
  context: unknown,
  count: number = 2
): Promise<GeneratedAd[]> {
  const ads: GeneratedAd[] = [];
  const cameraMotions: CameraMotion[] = ["push_in", "orbit"];

  console.log(`[Pipeline] Generating ${count} UGC videos...`);

  for (let i = 0; i < count; i++) {
    const angle = brief.angles[i % brief.angles.length];
    const ugcBrief = brief.ugcScripts[i % brief.ugcScripts.length];

    try {
      // 1. Generate UGC script with Claude
      const script = await generateUGCScript(
        product,
        angle.name,
        ugcBrief.duration
      );

      // 2. Generate video with Higgsfield
      const fullScript = `${script.hook}\n\n${script.body}\n\n${script.cta}`;
      const duration = ugcBrief.duration === "15s" ? 5 : 10; // Higgsfield supports 5 or 10 seconds

      const videoJob = await createProductVideo({
        prompt: `${product.title} product showcase: ${fullScript}`,
        imageUrl: product.imageUrls?.[0],
        duration,
        aspectRatio: "9:16",
        style: "social_media",
        cameraMotion: cameraMotions[i % cameraMotions.length],
      });

      // Wait for video to complete
      const videoResult = await waitForVideoCompletion(videoJob.videoId, 60000, 2000);

      const adId = generateId();
      let finalUrl = videoResult.videoUrl || "";
      let thumbnailUrl = videoResult.thumbnailUrl;

      // Upload to R2
      if (videoResult.status === "completed" && videoResult.videoUrl) {
        try {
          const uploadResult = await uploadFromUrl(
            context,
            storeId,
            adId,
            videoResult.videoUrl,
            "video"
          );
          finalUrl = uploadResult.url;

          if (videoResult.thumbnailUrl) {
            const thumbResult = await uploadFromUrl(
              context,
              storeId,
              adId,
              videoResult.thumbnailUrl,
              "thumbnail"
            );
            thumbnailUrl = thumbResult.url;
          }
        } catch (uploadError) {
          console.warn(`[Pipeline] R2 upload failed for UGC video:`, uploadError);
        }
      }

      ads.push({
        id: adId,
        type: "ugc_video",
        format: "9:16",
        assetUrl: finalUrl,
        thumbnailUrl,
        duration: videoResult.duration || duration,
        copy: {
          headline: script.hook,
          subheadline: script.body.slice(0, 100),
          cta: script.cta,
        },
        style: script.tone,
        angle: angle.name,
        status: videoResult.status === "processing" ? "processing" : videoResult.status === "completed" ? "completed" : "failed",
        createdAt: new Date().toISOString(),
      });

      console.log(`[Pipeline] UGC video ${i + 1}/${count} ${videoResult.status}`);
    } catch (error) {
      console.error(`[Pipeline] UGC video ${i + 1} failed:`, error);
      ads.push({
        id: generateId(),
        type: "ugc_video",
        format: "9:16",
        assetUrl: "",
        copy: {
          headline: ugcBrief.hook,
          cta: ugcBrief.cta,
        },
        style: "authentic",
        angle: angle.name,
        status: "failed",
        createdAt: new Date().toISOString(),
      });
    }
  }

  return ads;
}

// ============================================
// MAIN PIPELINE
// ============================================

/**
 * Generate all ads for a product (10 total by default)
 */
export async function generateAdsForProduct(
  request: AdGenerationRequest
): Promise<AdGenerationResult> {
  const startTime = Date.now();
  const { product, storeId, context, options = {} } = request;

  const staticImageCount = options.staticImageCount ?? 5;
  const shortVideoCount = options.shortVideoCount ?? 3;
  const ugcVideoCount = options.ugcVideoCount ?? 2;

  console.log(`[Pipeline] Starting ad generation for: ${product.title}`);
  console.log(`[Pipeline] Generating ${staticImageCount} images, ${shortVideoCount} videos, ${ugcVideoCount} UGC`);

  // 1. Generate Creative Brief with Claude
  console.log("[Pipeline] Generating Creative Brief...");
  const creativeBrief = await generateCreativeBrief(product);
  console.log("[Pipeline] Creative Brief complete");

  // 2. Generate all ad types in parallel for speed
  const [staticImages, shortVideos, ugcVideos] = await Promise.all([
    generateStaticImages(product, creativeBrief, storeId, context, staticImageCount),
    generateShortVideos(product, creativeBrief, storeId, context, shortVideoCount),
    generateUGCVideos(product, creativeBrief, storeId, context, ugcVideoCount),
  ]);

  const allAds = [...staticImages, ...shortVideos, ...ugcVideos];
  const totalFailed = allAds.filter((ad) => ad.status === "failed").length;
  const processingTime = Date.now() - startTime;

  console.log(`[Pipeline] Complete! Generated ${allAds.length} ads (${totalFailed} failed) in ${processingTime}ms`);

  return {
    productId: product.title.replace(/\s+/g, "_").toLowerCase(),
    storeId,
    creativeBrief,
    ads: allAds,
    totalGenerated: allAds.length - totalFailed,
    totalFailed,
    processingTime,
  };
}

/**
 * Generate ads for a single format (useful for A/B testing)
 */
export async function generateAdsForFormat(
  product: ProductInput,
  storeId: string,
  context: unknown,
  adType: "static_image" | "short_video" | "ugc_video",
  count: number = 3
): Promise<GeneratedAd[]> {
  console.log(`[Pipeline] Generating ${count} ${adType} ads for: ${product.title}`);

  const creativeBrief = await generateCreativeBrief(product);

  switch (adType) {
    case "static_image":
      return generateStaticImages(product, creativeBrief, storeId, context, count);
    case "short_video":
      return generateShortVideos(product, creativeBrief, storeId, context, count);
    case "ugc_video":
      return generateUGCVideos(product, creativeBrief, storeId, context, count);
    default:
      throw new Error(`Unknown ad type: ${adType}`);
  }
}

/**
 * Quick preview - generate just one of each type
 */
export async function generatePreviewAds(
  product: ProductInput,
  storeId: string,
  context: unknown
): Promise<AdGenerationResult> {
  return generateAdsForProduct({
    product,
    storeId,
    context,
    options: {
      staticImageCount: 1,
      shortVideoCount: 1,
      ugcVideoCount: 1,
    },
  });
}
