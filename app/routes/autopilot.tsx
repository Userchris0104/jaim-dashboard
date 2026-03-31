/**
 * Autopilot Dashboard
 *
 * This is the main view for merchants - shows only OUTPUTS:
 * - Finished video ads
 * - Performance metrics
 * - Winners and recommendations
 *
 * No prompts, scripts, or AI complexity exposed.
 * JAIM thinks for the merchant.
 */

import type { Route } from "./+types/autopilot";
import { useLoaderData, Link, useRevalidator } from "react-router";
import { getDB, type GeneratedAd, type Product } from "~/lib/db.server";
import { getStoreFromSession } from "~/lib/session.server";
import { getAutopilotStatus } from "~/services/autopilot.server";
import { generatePerformanceInsights } from "~/services/performance.server";
import { useState, useEffect } from "react";

// Demo data for showcasing the autopilot
const DEMO_ADS = [
  { id: "ad1", title: "Diamond Ring - Summer Sale", status: "VIDEO_READY", videoUrl: "/ad-jewelry-video.mp4", thumbnailUrl: "/ad-jewelry-1.png", product: { title: "Diamond Eternity Ring", imageUrls: ["/jewelry-1.png"], price: 299, currency: "USD" } },
  { id: "ad2", title: "Pearl Necklace - Elegance", status: "VIDEO_READY", videoUrl: "/ad-jewelry-video.mp4", thumbnailUrl: "/ad-jewelry-2.png", product: { title: "Gold Pearl Necklace", imageUrls: ["/jewelry-2.png"], price: 189, currency: "USD" } },
  { id: "ad3", title: "Sapphire Earrings - Gift", status: "VIDEO_READY", videoUrl: "/ad-jewelry-video.mp4", thumbnailUrl: "/ad-jewelry-3.png", product: { title: "Sapphire Drop Earrings", imageUrls: ["/jewelry-3.png"], price: 159, currency: "USD" } },
  { id: "ad4", title: "Rose Gold Bracelet", status: "VIDEO_READY", videoUrl: "/ad-jewelry-video.mp4", thumbnailUrl: "/ad-jewelry-4.png", product: { title: "Rose Gold Bracelet", imageUrls: ["/ad-jewelry-4.png"], price: 129, currency: "USD" } },
  { id: "ad5", title: "Diamond Pendant", status: "VIDEO_READY", videoUrl: "/ad-jewelry-video.mp4", thumbnailUrl: "/ad-jewelry-5.png", product: { title: "Vintage Diamond Pendant", imageUrls: ["/ad-jewelry-5.png"], price: 249, currency: "USD" } },
];

const DEMO_PROCESSING_ADS = [
  { id: "proc1", status: "GENERATING_VIDEO", product: { title: "Crystal Tennis Bracelet" } },
];

const DEMO_AUTOPILOT_STATUS = {
  isActive: true,
  pendingAds: 0,
  processingAds: 1,
  completedAds: 5,
  failedAds: 0,
  eligibleProducts: 3,
};

const DEMO_INSIGHTS = {
  topPerformers: [
    { adId: "ad1", productTitle: "Diamond Eternity Ring", roas: 4.2 },
    { adId: "ad2", productTitle: "Gold Pearl Necklace", roas: 3.8 },
    { adId: "ad4", productTitle: "Rose Gold Bracelet", roas: 3.1 },
  ],
  needsAttention: [],
  suggestions: [
    "5 ads ready for publishing",
    "1 ad currently generating",
    "Consider adding more product images for better ad variations",
  ],
  overallHealth: "excellent" as const,
};

export async function loader({ request, context }: Route.LoaderArgs) {
  // Check for demo mode
  const url = new URL(request.url);
  const isDemo = url.searchParams.get("demo") === "true";

  if (isDemo) {
    return {
      store: {
        id: "demo-store",
        shopifyDomain: "luxe-jewelry.myshopify.com",
      },
      autopilotStatus: DEMO_AUTOPILOT_STATUS,
      recentAds: DEMO_ADS,
      processingAds: DEMO_PROCESSING_ADS,
      insights: DEMO_INSIGHTS,
    };
  }

  const db = getDB(context);
  const store = await getStoreFromSession(db, request);

  if (!store) {
    return {
      store: null,
      autopilotStatus: null,
      recentAds: [],
      processingAds: [],
      insights: null,
    };
  }

  const [autopilotStatus, allAds, insights] = await Promise.all([
    getAutopilotStatus(db, store.id),
    db.getAdsWithProducts(store.id, 20),
    generatePerformanceInsights(db, store.id),
  ]);

  // Filter ads by status
  const recentAds = allAds
    .filter((ad) => ad.status === "VIDEO_READY" || ad.status === "PUBLISHED")
    .slice(0, 12)
    .map((ad) => ({
      id: ad.id,
      title: ad.title,
      status: ad.status,
      videoUrl: ad.video_url,
      thumbnailUrl: ad.thumbnail_url,
      product: ad.product
        ? {
            title: ad.product.title,
            imageUrls: ad.product.image_urls ? JSON.parse(ad.product.image_urls) : [],
            price: ad.product.price,
            currency: ad.product.currency,
          }
        : null,
    }));

  const processingAds = allAds
    .filter((ad) => ["DRAFT", "GENERATING_SCRIPT", "SCRIPT_READY", "GENERATING_VIDEO"].includes(ad.status))
    .slice(0, 5)
    .map((ad) => ({
      id: ad.id,
      status: ad.status,
      product: ad.product ? { title: ad.product.title } : null,
    }));

  return {
    store: {
      id: store.id,
      shopifyDomain: store.shopify_domain,
    },
    autopilotStatus,
    recentAds,
    processingAds,
    insights,
  };
}

export default function Autopilot() {
  const { store, autopilotStatus, recentAds, processingAds, insights } =
    useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const [selectedAd, setSelectedAd] = useState<string | null>(null);

  // Auto-refresh when ads are processing
  useEffect(() => {
    if (autopilotStatus?.isActive) {
      const interval = setInterval(() => {
        revalidator.revalidate();
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [autopilotStatus?.isActive, revalidator]);

  if (!store) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-900 via-purple-900 to-slate-900 flex items-center justify-center px-6">
        <div className="max-w-2xl w-full bg-white/5 backdrop-blur-sm rounded-2xl p-12 border border-white/10 text-center">
          <div className="w-24 h-24 bg-gradient-to-r from-purple-500 to-pink-500 rounded-full mx-auto flex items-center justify-center text-5xl font-bold text-white mb-8">
            J
          </div>
          <h1 className="text-4xl font-bold text-white mb-4">Connect Your Store</h1>
          <p className="text-xl text-purple-200 mb-8">
            Link your Shopify store and JAIM will automatically create winning ads for you.
          </p>
          <Link
            to="/dashboard"
            className="inline-block bg-gradient-to-r from-purple-500 to-pink-500 text-white px-8 py-4 rounded-lg font-bold text-lg"
          >
            Get Started
          </Link>
        </div>
      </div>
    );
  }

  const selectedAdData = recentAds.find((ad) => ad.id === selectedAd);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-900 via-purple-900 to-slate-900">
      {/* Header */}
      <header className="border-b border-white/10 bg-white/5 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 bg-gradient-to-r from-purple-500 to-pink-500 rounded-lg flex items-center justify-center text-xl font-bold text-white">
              J
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">JAIM Autopilot</h1>
              <p className="text-sm text-purple-300">{store.shopifyDomain}</p>
            </div>
          </div>

          {/* Navigation and Status */}
          <div className="flex items-center gap-4">
            <Link to="/dashboard" className="text-purple-300 hover:text-white transition text-sm">
              ← Back to Dashboard
            </Link>
            <Link to="/dashboard?demo=true" className="text-purple-200 hover:text-white transition">
              Dashboard
            </Link>
            <div
              className={`flex items-center gap-2 px-4 py-2 rounded-full ${
                autopilotStatus?.isActive
                  ? "bg-green-500/20 border border-green-500/40"
                  : "bg-white/10 border border-white/20"
              }`}
            >
              <div
                className={`w-2 h-2 rounded-full ${
                  autopilotStatus?.isActive ? "bg-green-400 animate-pulse" : "bg-gray-400"
                }`}
              />
              <span className={autopilotStatus?.isActive ? "text-green-300" : "text-gray-300"}>
                {autopilotStatus?.isActive ? "Creating Ads..." : "Autopilot Ready"}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Processing Status Bar */}
      {processingAds && processingAds.length > 0 && (
        <div className="bg-purple-500/20 border-b border-purple-500/40 px-6 py-3">
          <div className="max-w-7xl mx-auto flex items-center gap-4">
            <div className="animate-spin w-5 h-5 border-2 border-purple-400 border-t-transparent rounded-full" />
            <span className="text-purple-200">
              Creating {processingAds.length} ad{processingAds.length !== 1 ? "s" : ""}:
              {processingAds.slice(0, 3).map((ad, i) => (
                <span key={ad.id} className="text-white font-medium ml-1">
                  {ad.product?.title || "Product"}
                  {i < Math.min(processingAds.length - 1, 2) ? "," : ""}
                </span>
              ))}
              {processingAds.length > 3 && <span className="text-purple-300"> +{processingAds.length - 3} more</span>}
            </span>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-6 py-8">
        {/* Health Overview */}
        {insights && (
          <div className="mb-8">
            <div
              className={`rounded-2xl p-6 border ${
                insights.overallHealth === "excellent"
                  ? "bg-green-500/10 border-green-500/30"
                  : insights.overallHealth === "good"
                    ? "bg-blue-500/10 border-blue-500/30"
                    : insights.overallHealth === "fair"
                      ? "bg-yellow-500/10 border-yellow-500/30"
                      : "bg-red-500/10 border-red-500/30"
              }`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-2xl font-bold text-white mb-2">
                    {insights.overallHealth === "excellent"
                      ? "Your ads are crushing it!"
                      : insights.overallHealth === "good"
                        ? "Ads performing well"
                        : insights.overallHealth === "fair"
                          ? "Ads getting started"
                          : "Needs attention"}
                  </h2>
                  {insights.suggestions[0] && <p className="text-purple-200">{insights.suggestions[0]}</p>}
                </div>
                <div
                  className={`text-6xl font-black ${
                    insights.overallHealth === "excellent"
                      ? "text-green-400"
                      : insights.overallHealth === "good"
                        ? "text-blue-400"
                        : insights.overallHealth === "fair"
                          ? "text-yellow-400"
                          : "text-red-400"
                  }`}
                >
                  {insights.overallHealth === "excellent"
                    ? "A+"
                    : insights.overallHealth === "good"
                      ? "A"
                      : insights.overallHealth === "fair"
                        ? "B"
                        : "C"}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Stats Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-5 border border-white/10">
            <div className="text-3xl font-bold text-purple-400 mb-1">{autopilotStatus?.completedAds || 0}</div>
            <div className="text-purple-200 text-sm">Ads Ready</div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-5 border border-white/10">
            <div className="text-3xl font-bold text-green-400 mb-1">{insights?.topPerformers.length || 0}</div>
            <div className="text-purple-200 text-sm">Winners</div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-5 border border-white/10">
            <div className="text-3xl font-bold text-yellow-400 mb-1">{autopilotStatus?.processingAds || 0}</div>
            <div className="text-purple-200 text-sm">In Progress</div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-5 border border-white/10">
            <div className="text-3xl font-bold text-pink-400 mb-1">{autopilotStatus?.eligibleProducts || 0}</div>
            <div className="text-purple-200 text-sm">Products Queued</div>
          </div>
        </div>

        {/* Top Performers */}
        {insights && insights.topPerformers.length > 0 && (
          <div className="mb-8">
            <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <span className="text-2xl">🏆</span> Top Performing Ads
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {insights.topPerformers.map((performer, index) => (
                <div
                  key={performer.adId}
                  className="bg-gradient-to-br from-yellow-500/10 to-orange-500/10 rounded-xl p-5 border border-yellow-500/30"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-8 h-8 bg-yellow-500/20 rounded-full flex items-center justify-center text-yellow-400 font-bold">
                      #{index + 1}
                    </div>
                    <div className="text-white font-semibold truncate">{performer.productTitle}</div>
                  </div>
                  <div className="text-3xl font-bold text-green-400">{performer.roas.toFixed(1)}x</div>
                  <div className="text-sm text-purple-200">ROAS</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Your Ads */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xl font-bold text-white">Your Video Ads</h3>
            {recentAds.length > 0 && (
              <span className="text-purple-300 text-sm">{recentAds.length} ads ready</span>
            )}
          </div>

          {recentAds.length === 0 ? (
            <div className="bg-white/5 rounded-2xl p-12 text-center border border-white/10">
              <div className="text-6xl mb-4">🎬</div>
              <h4 className="text-xl font-bold text-white mb-2">No Ads Yet</h4>
              <p className="text-purple-200 mb-6">
                JAIM is working on your ads. They&apos;ll appear here when ready.
              </p>
              {autopilotStatus?.processingAds === 0 && (
                <Link
                  to="/dashboard"
                  className="inline-block bg-gradient-to-r from-purple-500 to-pink-500 text-white px-6 py-3 rounded-lg font-semibold"
                >
                  Sync Products to Start
                </Link>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {recentAds.map((ad) => (
                <button
                  key={ad.id}
                  onClick={() => setSelectedAd(ad.id)}
                  className={`text-left bg-white/5 rounded-xl overflow-hidden border transition hover:bg-white/10 ${
                    selectedAd === ad.id ? "border-purple-500 ring-2 ring-purple-500/50" : "border-white/10"
                  }`}
                >
                  {/* Video Thumbnail */}
                  <div className="aspect-[9/16] bg-white/10 relative">
                    {ad.thumbnailUrl ? (
                      <img
                        src={ad.thumbnailUrl}
                        alt={ad.title || "Ad thumbnail"}
                        className="w-full h-full object-cover"
                      />
                    ) : ad.product?.imageUrls?.[0] ? (
                      <img
                        src={ad.product.imageUrls[0]}
                        alt={ad.product.title}
                        className="w-full h-full object-cover opacity-50"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-4xl">🎬</div>
                    )}

                    {/* Play icon overlay */}
                    <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 hover:opacity-100 transition">
                      <div className="w-12 h-12 bg-white/90 rounded-full flex items-center justify-center">
                        <div className="w-0 h-0 border-t-6 border-b-6 border-l-10 border-transparent border-l-purple-600 ml-1" />
                      </div>
                    </div>
                  </div>

                  <div className="p-3">
                    <h4 className="text-white font-medium text-sm truncate">
                      {ad.product?.title || "Untitled"}
                    </h4>
                    {ad.product?.price && (
                      <p className="text-purple-300 text-xs">
                        {ad.product.currency} {Number(ad.product.price).toFixed(0)}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Video Preview Modal */}
        {selectedAd && selectedAdData && (
          <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-6">
            <div className="bg-slate-900 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden">
              <div className="p-4 border-b border-white/10 flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">{selectedAdData.product?.title || "Video Ad"}</h3>
                <button
                  onClick={() => setSelectedAd(null)}
                  className="text-purple-300 hover:text-white text-2xl"
                >
                  &times;
                </button>
              </div>

              <div className="p-6">
                {selectedAdData.videoUrl ? (
                  <video
                    src={selectedAdData.videoUrl}
                    controls
                    autoPlay
                    className="w-full rounded-lg"
                    poster={selectedAdData.thumbnailUrl || undefined}
                  >
                    Your browser does not support video.
                  </video>
                ) : (
                  <div className="aspect-video bg-white/10 rounded-lg flex items-center justify-center">
                    <p className="text-purple-300">Video not available</p>
                  </div>
                )}

                <div className="mt-4 flex gap-3">
                  <a
                    href={selectedAdData.videoUrl || "#"}
                    download
                    className="flex-1 bg-gradient-to-r from-purple-500 to-pink-500 text-white px-4 py-3 rounded-lg font-semibold text-center"
                  >
                    Download Video
                  </a>
                  <button
                    onClick={() => setSelectedAd(null)}
                    className="flex-1 bg-white/10 border border-white/20 text-white px-4 py-3 rounded-lg font-semibold"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Suggestions */}
        {insights && insights.suggestions.length > 1 && (
          <div className="bg-white/5 rounded-xl p-6 border border-white/10">
            <h3 className="text-lg font-bold text-white mb-4">JAIM Suggestions</h3>
            <ul className="space-y-3">
              {insights.suggestions.map((suggestion, index) => (
                <li key={index} className="flex items-start gap-3">
                  <span className="text-purple-400">•</span>
                  <span className="text-purple-200">{suggestion}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </main>
    </div>
  );
}
