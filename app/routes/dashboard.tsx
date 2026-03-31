import { useState, useEffect, useRef } from "react";
import type { Route } from "./+types/dashboard";
import { useLoaderData, Link, useFetcher, useRevalidator, useSearchParams, useNavigate } from "react-router";
import { getDB, type Product, type GeneratedAd, type UserRole } from "~/lib/db.server";
import { getSessionContext, getStoreFromSession } from "~/lib/session.server";
import { fetchProducts } from "~/services/shopify.server";

/**
 * Dashboard - New design with sidebar, store switcher, platform performance
 */

export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const db = getDB(context);

  // Dev mode bypass - auto-login to first store (for testing)
  const isDev = url.searchParams.get("dev") === "true";

  // Try to get full session context (multi-store support)
  let sessionContext = await getSessionContext(db, request);
  let store = sessionContext?.store || null;
  let stores: Array<{ id: string; shopName: string; shopifyDomain: string; role: UserRole; isDefault: boolean }> = [];

  if (sessionContext) {
    stores = sessionContext.stores.map(s => ({
      id: s.id,
      shopName: s.shop_name || s.shopify_domain.split('.')[0],
      shopifyDomain: s.shopify_domain,
      role: s.role,
      isDefault: s.is_default === 1,
    }));
  }

  // Fallback to legacy session
  if (!store) {
    store = await getStoreFromSession(db, request);
  }

  if (!store && isDev) {
    const result = await db.db
      .prepare("SELECT * FROM stores LIMIT 1")
      .first();
    if (result) {
      store = result as any;
      stores = [{
        id: store!.id,
        shopName: store!.shop_name || store!.shopify_domain.split('.')[0],
        shopifyDomain: store!.shopify_domain,
        role: 'owner' as UserRole,
        isDefault: true,
      }];
    }
  }

  if (!store) {
    return { store: null, stores: [], products: [], ads: [], adCounts: null, metaConnection: null, needsStyleTraining: false, stylePreferences: null, user: null };
  }

  // Fetch products and ads
  const products = await db.getProductsByStore(store.id);
  const ads = await db.getAdsWithProducts(store.id, 20);
  const adCounts = await db.getAdCountsByStatus(store.id);

  // Check Meta connection status
  let metaConnection = null;
  try {
    const metaResult = await db.db
      .prepare("SELECT id, ad_account_name, page_name, token_expires_at, is_active FROM meta_connections WHERE store_id = ?")
      .bind(store.id)
      .first();
    if (metaResult) {
      metaConnection = {
        id: metaResult.id as string,
        adAccountName: metaResult.ad_account_name as string,
        pageName: metaResult.page_name as string,
        tokenExpiresAt: metaResult.token_expires_at as string,
        isActive: metaResult.is_active as number === 1,
      };
    }
  } catch {
    // Table might not exist yet
  }

  // Check if style training is needed (new user or no signals)
  let needsStyleTraining = true;
  let stylePreferences = null;
  try {
    const prefResult = await db.db
      .prepare("SELECT * FROM store_preferences WHERE store_id = ?")
      .bind(store.id)
      .first();
    if (prefResult && (prefResult.signal_count as number) >= 8) {
      needsStyleTraining = false;
      stylePreferences = {
        confidence: prefResult.confidence as number,
        signalCount: prefResult.signal_count as number,
        preferredStrategies: JSON.parse(prefResult.preferred_strategies as string || "[]"),
      };
    }
  } catch {
    // Table might not exist yet - training needed
  }

  return {
    store: {
      id: store.id,
      shopifyDomain: store.shopify_domain,
      shopName: store.shop_name || store.shopify_domain.split('.')[0],
      seasonalDays: store.seasonal_days === 1,
    },
    stores, // All stores user has access to (for store switcher)
    user: sessionContext?.user ? {
      id: sessionContext.user.id,
      email: sessionContext.user.email,
      name: sessionContext.user.name,
    } : null,
    needsStyleTraining,
    stylePreferences,
    products: products.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      imageUrls: p.image_urls ? JSON.parse(p.image_urls) : [],
      price: p.price,
      currency: p.currency,
      productType: p.product_type,
    })),
    ads: ads.map((ad) => ({
      id: ad.id,
      title: ad.title,
      status: ad.status,
      concept: ad.concept,
      script: ad.script,
      tone: ad.tone,
      videoUrl: ad.video_url,
      thumbnailUrl: ad.thumbnail_url,
      videoStyle: ad.video_style,
      provider: ad.provider,
      generation_duration_ms: ad.generation_duration_ms,
      error_message: ad.error_message,
      adCopy: {
        primaryText: ad.ad_primary_text,
        headline: ad.ad_headline,
        description: ad.ad_description,
        ctaButton: ad.ad_cta_button,
      },
      product: ad.product
        ? {
            id: ad.product.id,
            title: ad.product.title,
            imageUrls: ad.product.image_urls ? JSON.parse(ad.product.image_urls) : [],
            price: ad.product.price,
            currency: ad.product.currency,
          }
        : null,
    })),
    adCounts,
    metaConnection,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const db = getDB(context);
  const url = new URL(request.url);
  const isDev = url.searchParams.get("dev") === "true";

  let store = await getStoreFromSession(db, request);

  if (!store && isDev) {
    const result = await db.db.prepare("SELECT * FROM stores LIMIT 1").first();
    if (result) {
      store = result as any;
    }
  }

  if (!store) {
    return { success: false, error: "Not authenticated" };
  }

  const formData = await request.formData();
  const actionType = formData.get("action");

  if (actionType === "sync-products") {
    try {
      const shopifyProducts = await fetchProducts(
        store.shopify_domain,
        store.shopify_access_token
      );

      let synced = 0;
      for (const product of shopifyProducts) {
        await db.upsertProduct({
          store_id: store.id,
          shopify_product_id: String(product.id),
          title: product.title,
          description: product.body_html,
          image_urls: product.images?.map((img: { src: string }) => img.src) || [],
          price: product.variants?.[0]?.price
            ? parseFloat(product.variants[0].price)
            : null,
          currency: "USD",
          product_url: `https://${store.shopify_domain}/products/${product.handle}`,
          product_type: product.product_type,
          vendor: product.vendor,
        });
        synced++;
      }

      return { success: true, synced };
    } catch (error) {
      console.error("Product sync error:", error);
      return { success: false, error: (error as Error).message };
    }
  }

  if (actionType === "generate-ads") {
    try {
      const products = await db.getProductsByStore(store.id);

      if (products.length === 0) {
        return { success: false, error: "No products to generate ads for" };
      }

      const { createAdFromProduct } = await import("~/models/ad.server");
      const env = context.cloudflare.env as {
        OPENAI_API_KEY?: string;
        GEMINI_API_KEY?: string;
        FAL_API_KEY?: string;
        FASHN_API_KEY?: string;
        IDEOGRAM_API_KEY?: string;
      };
      const openaiApiKey = env.OPENAI_API_KEY;
      const geminiApiKey = env.GEMINI_API_KEY;
      const falApiKey = env.FAL_API_KEY;
      const fashnApiKey = env.FASHN_API_KEY;
      const ideogramApiKey = env.IDEOGRAM_API_KEY;

      console.log("[Dashboard] Generate ads - Provider keys:", {
        gemini: !!geminiApiKey,
        fal: !!falApiKey,
        fashn: !!fashnApiKey,
        ideogram: !!ideogramApiKey,
      });

      const productsToGenerate = products.slice(0, 5);
      let generated = 0;

      for (const product of productsToGenerate) {
        await createAdFromProduct(db, product.id, store.id, {
          runAsync: true,
          openaiApiKey,
          geminiApiKey,
          falApiKey,       // Multi-provider: FLUX + Bria via fal.ai
          fashnApiKey,     // Multi-provider: FASHN.ai for fashion models
          ideogramApiKey,  // Multi-provider: Ideogram for text overlays
          context,         // For R2 storage access
        });
        generated++;
      }

      return {
        success: true,
        generated,
        message: `Started generating ads for ${generated} products`,
      };
    } catch (error) {
      console.error("Ad generation error:", error);
      return { success: false, error: (error as Error).message };
    }
  }

  return { success: false, error: "Unknown action" };
}

type Section = "dashboard" | "products" | "ads" | "campaigns" | "analytics" | "autopilot" | "settings";

export default function Dashboard() {
  const { store, stores, products, ads, adCounts, metaConnection, needsStyleTraining, stylePreferences } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();
  const styleFetcher = useFetcher();
  const switchFetcher = useFetcher();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Get active section from URL, default to "dashboard"
  const activeSection = (searchParams.get("view") as Section) || "dashboard";

  // Helper function to navigate to a section
  const navigateToSection = (section: Section) => {
    navigate(section === "dashboard" ? "/dashboard" : `/dashboard?view=${section}`);
  };

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showStyleTraining, setShowStyleTraining] = useState(needsStyleTraining);
  const [styleTrainingComplete, setStyleTrainingComplete] = useState(false);
  const [showStoreSwitcher, setShowStoreSwitcher] = useState(false);

  const isSyncing = fetcher.state !== "idle";
  const actionResult = fetcher.data as {
    success?: boolean;
    synced?: number;
    generated?: number;
    message?: string;
    error?: string;
  } | undefined;

  // Icons
  const navIcons = {
    dashboard: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 5a1 1 0 011-1h4a1 1 0 011 1v5a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM14 5a1 1 0 011-1h4a1 1 0 011 1v2a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 16a1 1 0 011-1h4a1 1 0 011 1v3a1 1 0 01-1 1H5a1 1 0 01-1-1v-3zM14 13a1 1 0 011-1h4a1 1 0 011 1v6a1 1 0 01-1 1h-4a1 1 0 01-1-1v-6z" />
      </svg>
    ),
    products: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
      </svg>
    ),
    ads: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
      </svg>
    ),
    campaigns: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z" />
      </svg>
    ),
    analytics: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      </svg>
    ),
    autopilot: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
      </svg>
    ),
    settings: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  };

  const navItems = [
    { id: "dashboard" as Section, label: "Dashboard" },
    { id: "products" as Section, label: "Products" },
    { id: "ads" as Section, label: "Ads" },
    { id: "campaigns" as Section, label: "Campaigns" },
    { id: "analytics" as Section, label: "Analytics" },
    { id: "autopilot" as Section, label: "Autopilot" },
    { id: "settings" as Section, label: "Settings" },
  ];

  // Not authenticated - show connect page with modern design
  if (!store) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/30 to-violet-50/30 flex items-center justify-center px-6 relative overflow-hidden">
        {/* Animated background elements */}
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-indigo-200/40 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '6s' }} />
          <div className="absolute bottom-1/4 right-1/4 w-80 h-80 bg-violet-200/40 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '8s', animationDelay: '2s' }} />
          <div className="absolute top-1/2 left-1/2 w-64 h-64 bg-violet-200/30 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '7s', animationDelay: '1s' }} />
        </div>

        <div className="relative z-10 max-w-lg w-full">
          <div className="bg-white/80 backdrop-blur-xl rounded-3xl p-10 border border-white/50 shadow-2xl shadow-indigo-500/10 text-center">
            <div className="mb-8">
              <img
                src="/jaim-logo-256.png"
                alt="JAIM"
                className="w-20 h-20 mx-auto hover:scale-105 transition-transform cursor-pointer"
              />
            </div>

            <h1 className="text-3xl font-bold text-gray-900 mb-3">Welcome to JAIM</h1>
            <p className="text-gray-500 mb-8 text-lg">
              AI-powered ads that actually convert
            </p>

            <form method="get" action="/auth/shopify" className="text-left">
              <div className="mb-6">
                <label htmlFor="shop" className="block text-gray-700 font-semibold mb-2 text-sm">
                  Your Shopify Store URL
                </label>
                <input
                  type="text"
                  id="shop"
                  name="shop"
                  required
                  placeholder="your-store.myshopify.com"
                  className="w-full px-5 py-4 rounded-2xl bg-gray-50/80 border border-gray-200 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all hover:border-gray-300"
                />
                <p className="text-sm text-gray-400 mt-2">
                  Enter your store's .myshopify.com domain
                </p>
              </div>

              <button
                type="submit"
                className="w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white px-8 py-4 rounded-2xl font-bold text-lg hover:from-indigo-600 hover:via-violet-600 hover:to-purple-600 transition-all shadow-xl shadow-indigo-500/25 hover:shadow-indigo-500/40 hover:scale-[1.02] flex items-center justify-center gap-3"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M15.337 3.415c-.193-.017-.39-.017-.584-.017-2.18 0-3.89 1.695-4.493 3.322H8.185c-.228 0-.426.16-.474.386l-.277 1.358a.488.488 0 00.474.588h1.747l-1.747 8.73a.488.488 0 00.474.588h1.84a.488.488 0 00.474-.386l1.747-8.932h2.343a.488.488 0 00.474-.588l-.277-1.358a.488.488 0 00-.474-.386h-2.059c.339-.965.976-1.626 1.777-1.626.193 0 .39.017.584.051a.488.488 0 00.537-.353l.277-1.358a.488.488 0 00-.29-.558 3.78 3.78 0 00-.943-.137z"/>
                </svg>
                Connect Shopify Store
              </button>
            </form>

            {/* Trust indicators */}
            <div className="mt-8 pt-6 border-t border-gray-100">
              <div className="flex items-center justify-center gap-6 text-xs text-gray-400">
                <span className="flex items-center gap-1.5">
                  <svg className="w-4 h-4 text-violet-500" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  Secure OAuth
                </span>
                <span className="flex items-center gap-1.5">
                  <svg className="w-4 h-4 text-violet-500" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  No credit card
                </span>
                <span className="flex items-center gap-1.5">
                  <svg className="w-4 h-4 text-violet-500" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  Free trial
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Calculate stats
  const totalAds = adCounts ? Object.values(adCounts).reduce((sum, count) => sum + count, 0) : 0;
  const completedAds = adCounts ? (adCounts.VIDEO_READY || 0) + (adCounts.PUBLISHED || 0) : 0;
  const processingAds = adCounts
    ? (adCounts.DRAFT || 0) + (adCounts.GENERATING_SCRIPT || 0) + (adCounts.SCRIPT_READY || 0) + (adCounts.GENERATING_VIDEO || 0)
    : 0;

  // Get store initials
  const storeInitials = store.shopName
    ? store.shopName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
    : store.shopifyDomain.slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 flex">
      {/* Sidebar - Modern design with subtle gradient */}
      <aside className={`${sidebarOpen ? 'w-64' : 'w-20'} bg-gradient-to-b from-white to-slate-50/50 border-r border-gray-100 flex flex-col transition-all duration-300`}>
        {/* Logo */}
        <div className="p-5 border-b border-gray-100/50">
          <div className="flex items-center gap-3">
            <img
              src="/jaim-logo.png"
              alt="JAIM"
              className="w-11 h-11 object-contain hover:scale-105 transition-transform cursor-pointer"
            />
            {sidebarOpen && (
              <span className="font-bold text-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 bg-clip-text text-transparent">
                JAIM
              </span>
            )}
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-4">
          <ul className="space-y-1">
            {navItems.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() => navigateToSection(item.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 ${
                    activeSection === item.id
                      ? "bg-gradient-to-r from-indigo-50 via-violet-50 to-purple-50 text-indigo-700 shadow-sm border border-indigo-100/50"
                      : "hover:bg-gray-50/80 text-gray-500 hover:text-gray-900"
                  }`}
                >
                  <span className={`transition-colors ${activeSection === item.id ? "text-indigo-600" : "text-gray-400"}`}>
                    {navIcons[item.id]}
                  </span>
                  {sidebarOpen && (
                    <span className={`font-medium ${activeSection === item.id ? "text-indigo-700" : ""}`}>
                      {item.label}
                    </span>
                  )}
                  {activeSection === item.id && sidebarOpen && (
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-indigo-500 shadow-lg shadow-indigo-500/50"></span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* Upgrade CTA */}
        {sidebarOpen && (
          <div className="px-4 pt-4">
            <Link
              to="/pricing"
              className="block w-full p-4 rounded-2xl bg-gradient-to-br from-violet-600 via-indigo-600 to-purple-700 text-white text-center hover:shadow-xl hover:shadow-violet-500/25 transition-all duration-300 group"
            >
              <div className="flex items-center justify-center gap-2 mb-1">
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M5 2a2 2 0 00-2 2v14l3.5-2 3.5 2 3.5-2 3.5 2V4a2 2 0 00-2-2H5zm4.707 5.707a1 1 0 00-1.414-1.414l-3 3a1 1 0 000 1.414l3 3a1 1 0 001.414-1.414L8.414 11H12a1 1 0 100-2H8.414l1.293-1.293z" clipRule="evenodd" />
                </svg>
                <span className="font-bold text-sm">Upgrade Plan</span>
              </div>
              <span className="text-xs text-violet-200 group-hover:text-white transition-colors">Get unlimited ads & A/B testing</span>
            </Link>
          </div>
        )}

        {/* Store Info */}
        {sidebarOpen && (
          <div className="p-4 border-t border-gray-100/50 mt-2">
            <div className="bg-gradient-to-br from-slate-50 via-white to-indigo-50/30 rounded-2xl p-4 border border-gray-100 hover:border-indigo-100 transition-all hover:shadow-md">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center text-sm font-bold text-white shadow-lg shadow-indigo-500/30">
                  {storeInitials}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm text-gray-900 truncate">{store.shopName}</div>
                  <div className="text-xs text-gray-400 truncate">{store.shopifyDomain}</div>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs text-emerald-600 font-medium">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse shadow-lg shadow-emerald-500/50"></span>
                  Connected
                </div>
                <Link to="/pricing" className="px-2 py-1 bg-gradient-to-r from-indigo-100 to-violet-100 text-indigo-700 rounded-lg text-xs font-semibold hover:from-indigo-200 hover:to-violet-200 transition-all">
                  Starter
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Toggle Sidebar */}
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="p-4 border-t border-gray-100 text-gray-400 hover:text-gray-600 transition flex items-center justify-center gap-2 group"
        >
          <svg className={`w-5 h-5 transition-transform duration-300 ${sidebarOpen ? '' : 'rotate-180'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
          </svg>
          {sidebarOpen && <span className="text-sm font-medium group-hover:text-indigo-600 transition-colors">Collapse</span>}
        </button>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto bg-gradient-to-br from-slate-50 via-gray-50 to-zinc-50">
        {/* Top Bar - Modern glass effect with gradient border */}
        <header className="sticky top-0 z-10 bg-white/80 backdrop-blur-xl border-b border-gray-100 px-8 py-5">
          <div className="flex items-center justify-between">
            <div>
              {activeSection === "dashboard" ? (
                <>
                  <h1 className="text-2xl font-bold text-gray-900">
                    {new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening'} 👋
                  </h1>
                  <p className="text-gray-500 text-sm mt-1">Here's how your ads are performing today</p>
                </>
              ) : (
                <>
                  <h1 className="text-2xl font-bold capitalize text-gray-900">{activeSection}</h1>
                  <p className="text-gray-500 text-sm mt-1">
                    {activeSection === "products" && "Manage your imported products"}
                    {activeSection === "ads" && "View and manage generated ads"}
                    {activeSection === "campaigns" && "Connect Meta and manage ad campaigns"}
                    {activeSection === "analytics" && "Detailed performance analytics"}
                    {activeSection === "autopilot" && "Configure AI ad generation"}
                    {activeSection === "settings" && "Account and store settings"}
                  </p>
                </>
              )}
            </div>
            <div className="flex items-center gap-3">
              {/* Today's stats pill */}
              <div className="hidden lg:flex items-center gap-4 px-4 py-2 rounded-2xl bg-gradient-to-r from-violet-50 to-indigo-50 border border-violet-100/50">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-violet-500 rounded-full animate-pulse"></span>
                  <span className="text-xs font-semibold text-violet-700">12 ads live</span>
                </div>
                <div className="w-px h-4 bg-violet-200"></div>
                <span className="text-xs font-medium text-violet-600">+$847 today</span>
              </div>
              {/* Notifications */}
              <button className="relative p-2.5 rounded-xl bg-white border border-gray-200 hover:border-gray-300 hover:shadow-md transition-all">
                <svg className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 rounded-full text-[10px] font-bold text-white flex items-center justify-center">3</span>
              </button>
              {/* Store Switcher Dropdown */}
              <div className="relative">
                <button
                  onClick={() => setShowStoreSwitcher(!showStoreSwitcher)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-gray-200 shadow-sm hover:shadow-md hover:border-violet-200 transition-all cursor-pointer group"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center text-xs font-bold text-white shadow-lg shadow-indigo-500/25 group-hover:scale-105 transition-transform">
                    {storeInitials}
                  </div>
                  <span className="text-sm font-medium text-gray-700">{store.shopName}</span>
                  <svg className={`w-4 h-4 text-gray-400 transition-transform ${showStoreSwitcher ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {/* Dropdown */}
                {showStoreSwitcher && (
                  <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl border border-gray-200 shadow-xl z-50 overflow-hidden">
                    <div className="p-3 border-b border-gray-100">
                      <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Switch Store</p>
                    </div>
                    <div className="max-h-64 overflow-y-auto">
                      {stores && stores.map((s) => {
                        const initials = s.shopName
                          ? s.shopName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
                          : s.shopifyDomain.slice(0, 2).toUpperCase();
                        const isActive = s.id === store.id;
                        return (
                          <button
                            key={s.id}
                            onClick={() => {
                              if (!isActive) {
                                switchFetcher.submit(
                                  { storeId: s.id },
                                  { method: "POST", action: "/api/switch-store" }
                                );
                              }
                              setShowStoreSwitcher(false);
                            }}
                            disabled={switchFetcher.state === 'submitting'}
                            className={`w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors ${isActive ? 'bg-violet-50' : ''}`}
                          >
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-bold text-white ${isActive ? 'bg-gradient-to-br from-indigo-500 to-violet-500' : 'bg-gray-400'}`}>
                              {initials}
                            </div>
                            <div className="flex-1 text-left">
                              <div className="font-medium text-gray-900 text-sm">{s.shopName}</div>
                              <div className="text-xs text-gray-500">{s.shopifyDomain}</div>
                            </div>
                            {isActive && (
                              <span className="px-2 py-0.5 text-xs font-medium text-violet-600 bg-violet-100 rounded-full">
                                Active
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="p-3 border-t border-gray-100">
                      <button
                        onClick={() => {
                          setShowStoreSwitcher(false);
                          navigateToSection('settings');
                        }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-violet-600 hover:bg-violet-50 rounded-lg transition-colors"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        Add Another Store
                      </button>
                    </div>
                  </div>
                )}

                {/* Click outside to close */}
                {showStoreSwitcher && (
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowStoreSwitcher(false)}
                  />
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Action Result Message */}
        {actionResult && (
          <div className={`px-8 py-3 ${actionResult.error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
            {actionResult.error
              ? `Error: ${actionResult.error}`
              : actionResult.synced
                ? `Synced ${actionResult.synced} products!`
                : actionResult.generated
                  ? `Started generating ads for ${actionResult.generated} products! Check back soon.`
                  : actionResult.message || "Action completed"}
          </div>
        )}

        {/* Content Area */}
        <div className="p-8">
          {activeSection === "dashboard" && (
            <DashboardSection
              products={products}
              ads={ads}
              totalAds={totalAds}
              completedAds={completedAds}
              processingAds={processingAds}
              fetcher={fetcher}
              isSyncing={isSyncing}
              onNavigate={navigateToSection}
            />
          )}
          {activeSection === "products" && (
            <ProductsSection products={products} ads={ads} fetcher={fetcher} isSyncing={isSyncing} />
          )}
          {activeSection === "ads" && <AdsSection ads={ads} />}
          {activeSection === "campaigns" && <CampaignsSection metaConnection={metaConnection} storeId={store.id} />}
          {activeSection === "analytics" && <AnalyticsSection totalAds={totalAds} completedAds={completedAds} />}
          {activeSection === "autopilot" && <AutopilotSection ads={ads} products={products} fetcher={fetcher} />}
          {activeSection === "settings" && <SettingsSection store={store} metaConnection={metaConnection} />}
        </div>
      </main>

      {/* Style Training Modal - shown for new users */}
      {showStyleTraining && store && (
        <StyleTrainingModal
          storeId={store.id}
          onComplete={() => {
            setShowStyleTraining(false);
            setStyleTrainingComplete(true);
          }}
          onSkip={() => setShowStyleTraining(false)}
        />
      )}
    </div>
  );
}

// Demo metrics for display
const DEMO_METRICS = {
  totalSpend: 4200,
  totalRevenue: 21840,
  roas: 5.2,
  ctr: 4.1,
  conversions: 428,
  cac: 9.80,
};

// Revenue Over Time Chart - Interactive 2026 Design
function RevenueOverTimeChart() {
  const [activeRange, setActiveRange] = useState<'7d' | '14d' | '30d'>('14d');
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);
  const [showRevenue, setShowRevenue] = useState(true);
  const [showSpend, setShowSpend] = useState(true);

  // Generate realistic data based on range
  const chartData = {
    '7d': [
      { date: 'Mon', revenue: 1840, spend: 380, profit: 1460 },
      { date: 'Tue', revenue: 2210, spend: 420, profit: 1790 },
      { date: 'Wed', revenue: 1980, spend: 390, profit: 1590 },
      { date: 'Thu', revenue: 2650, spend: 480, profit: 2170 },
      { date: 'Fri', revenue: 3120, spend: 540, profit: 2580 },
      { date: 'Sat', revenue: 2890, spend: 510, profit: 2380 },
      { date: 'Sun', revenue: 2420, spend: 460, profit: 1960 },
    ],
    '14d': [
      { date: 'Jan 7', revenue: 1620, spend: 340, profit: 1280 },
      { date: 'Jan 8', revenue: 1840, spend: 380, profit: 1460 },
      { date: 'Jan 9', revenue: 2100, spend: 400, profit: 1700 },
      { date: 'Jan 10', revenue: 1950, spend: 390, profit: 1560 },
      { date: 'Jan 11', revenue: 2340, spend: 440, profit: 1900 },
      { date: 'Jan 12', revenue: 2580, spend: 470, profit: 2110 },
      { date: 'Jan 13', revenue: 2210, spend: 420, profit: 1790 },
      { date: 'Jan 14', revenue: 2450, spend: 450, profit: 2000 },
      { date: 'Jan 15', revenue: 2780, spend: 490, profit: 2290 },
      { date: 'Jan 16', revenue: 2650, spend: 480, profit: 2170 },
      { date: 'Jan 17', revenue: 3120, spend: 540, profit: 2580 },
      { date: 'Jan 18', revenue: 2890, spend: 510, profit: 2380 },
      { date: 'Jan 19', revenue: 3340, spend: 580, profit: 2760 },
      { date: 'Jan 20', revenue: 3580, spend: 620, profit: 2960 },
    ],
    '30d': Array.from({ length: 30 }, (_, i) => ({
      date: `Day ${i + 1}`,
      revenue: 1500 + Math.random() * 2500,
      spend: 300 + Math.random() * 400,
      profit: 0,
    })).map(d => ({ ...d, profit: d.revenue - d.spend })),
  };

  const data = chartData[activeRange];
  const maxValue = Math.max(...data.map(d => d.revenue));
  const totalRevenue = data.reduce((sum, d) => sum + d.revenue, 0);
  const totalSpend = data.reduce((sum, d) => sum + d.spend, 0);
  const avgROAS = totalRevenue / totalSpend;

  // Calculate SVG path
  const getPath = (key: 'revenue' | 'spend') => {
    const points = data.map((d, i) => {
      const x = (i / (data.length - 1)) * 380 + 10;
      const y = 140 - (d[key] / maxValue) * 120;
      return `${x},${y}`;
    });
    return `M${points.join(' L')}`;
  };

  const getAreaPath = (key: 'revenue' | 'spend') => {
    const linePath = getPath(key);
    return `${linePath} L390,140 L10,140 Z`;
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden hover:shadow-xl transition-all duration-500">
      {/* Header */}
      <div className="p-5 border-b border-gray-100">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-500/25">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
            </div>
            <div>
              <h3 className="font-semibold text-gray-900">Revenue Over Time</h3>
              <p className="text-xs text-gray-500">Track your ad performance trends</p>
            </div>
          </div>
          {/* Time range selector */}
          <div className="flex bg-gray-100 rounded-lg p-1">
            {(['7d', '14d', '30d'] as const).map((range) => (
              <button
                key={range}
                onClick={() => setActiveRange(range)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                  activeRange === range
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {range === '7d' ? '7 Days' : range === '14d' ? '14 Days' : '30 Days'}
              </button>
            ))}
          </div>
        </div>

        {/* Summary stats */}
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-gradient-to-br from-violet-50 to-indigo-50 rounded-xl p-3 border border-violet-100">
            <div className="text-xs text-violet-600 font-medium mb-1">Total Revenue</div>
            <div className="text-xl font-bold text-gray-900">${Math.round(totalRevenue).toLocaleString()}</div>
          </div>
          <div className="bg-gradient-to-br from-gray-50 to-slate-50 rounded-xl p-3 border border-gray-200">
            <div className="text-xs text-gray-500 font-medium mb-1">Total Spend</div>
            <div className="text-xl font-bold text-gray-900">${Math.round(totalSpend).toLocaleString()}</div>
          </div>
          <div className="bg-gradient-to-br from-violet-50 to-purple-50 rounded-xl p-3 border border-violet-100">
            <div className="text-xs text-violet-600 font-medium mb-1">Avg ROAS</div>
            <div className="text-xl font-bold text-gray-900">{avgROAS.toFixed(1)}x</div>
          </div>
        </div>
      </div>

      {/* Chart */}
      <div className="p-5">
        {/* Legend */}
        <div className="flex items-center gap-4 mb-4">
          <button
            onClick={() => setShowRevenue(!showRevenue)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
              showRevenue ? 'bg-violet-100 text-violet-700' : 'bg-gray-100 text-gray-400'
            }`}
          >
            <div className={`w-3 h-3 rounded-full ${showRevenue ? 'bg-violet-500' : 'bg-gray-300'}`} />
            Revenue
          </button>
          <button
            onClick={() => setShowSpend(!showSpend)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
              showSpend ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-100 text-gray-400'
            }`}
          >
            <div className={`w-3 h-3 rounded-full ${showSpend ? 'bg-indigo-400' : 'bg-gray-300'}`} />
            Ad Spend
          </button>
        </div>

        {/* SVG Chart */}
        <div className="relative h-44">
          <svg className="w-full h-full" viewBox="0 0 400 150" preserveAspectRatio="none">
            {/* Grid lines */}
            {[0, 1, 2, 3].map((i) => (
              <line key={i} x1="10" y1={20 + i * 40} x2="390" y2={20 + i * 40} stroke="rgba(0,0,0,0.05)" strokeWidth="1" />
            ))}

            <defs>
              <linearGradient id="revenueGrad2026" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="rgb(139, 92, 246)" stopOpacity="0.3" />
                <stop offset="100%" stopColor="rgb(139, 92, 246)" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="spendGrad2026" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="rgb(99, 102, 241)" stopOpacity="0.2" />
                <stop offset="100%" stopColor="rgb(99, 102, 241)" stopOpacity="0" />
              </linearGradient>
              <filter id="glow">
                <feGaussianBlur stdDeviation="2" result="coloredBlur"/>
                <feMerge>
                  <feMergeNode in="coloredBlur"/>
                  <feMergeNode in="SourceGraphic"/>
                </feMerge>
              </filter>
            </defs>

            {/* Spend area and line */}
            {showSpend && (
              <>
                <path d={getAreaPath('spend')} fill="url(#spendGrad2026)" />
                <path d={getPath('spend')} fill="none" stroke="rgb(99, 102, 241)" strokeWidth="2" strokeLinecap="round" />
              </>
            )}

            {/* Revenue area and line */}
            {showRevenue && (
              <>
                <path d={getAreaPath('revenue')} fill="url(#revenueGrad2026)" />
                <path d={getPath('revenue')} fill="none" stroke="rgb(139, 92, 246)" strokeWidth="2.5" strokeLinecap="round" filter="url(#glow)" />
              </>
            )}

            {/* Interactive points */}
            {showRevenue && data.map((d, i) => {
              const x = (i / (data.length - 1)) * 380 + 10;
              const y = 140 - (d.revenue / maxValue) * 120;
              const isHovered = hoveredPoint === i;
              return (
                <g key={i}>
                  {/* Hover area */}
                  <rect
                    x={x - 15}
                    y={0}
                    width={30}
                    height={150}
                    fill="transparent"
                    onMouseEnter={() => setHoveredPoint(i)}
                    onMouseLeave={() => setHoveredPoint(null)}
                    className="cursor-pointer"
                  />
                  {/* Vertical line on hover */}
                  {isHovered && (
                    <line x1={x} y1={20} x2={x} y2={140} stroke="rgba(139, 92, 246, 0.3)" strokeWidth="1" strokeDasharray="4,4" />
                  )}
                  {/* Point */}
                  <circle
                    cx={x}
                    cy={y}
                    r={isHovered ? 6 : 4}
                    fill="white"
                    stroke="rgb(139, 92, 246)"
                    strokeWidth={isHovered ? 3 : 2}
                    className="transition-all duration-200"
                  />
                  {isHovered && (
                    <circle cx={x} cy={y} r={10} fill="rgba(139, 92, 246, 0.2)" />
                  )}
                </g>
              );
            })}
          </svg>

          {/* Tooltip */}
          {hoveredPoint !== null && (
            <div
              className="absolute bg-gray-900 text-white px-3 py-2 rounded-lg text-xs shadow-xl z-10 pointer-events-none"
              style={{
                left: `${(hoveredPoint / (data.length - 1)) * 100}%`,
                top: '10px',
                transform: 'translateX(-50%)',
              }}
            >
              <div className="font-bold mb-1">{data[hoveredPoint].date}</div>
              <div className="flex items-center gap-2 text-violet-300">
                <span className="w-2 h-2 rounded-full bg-violet-400" />
                Revenue: ${data[hoveredPoint].revenue.toLocaleString()}
              </div>
              <div className="flex items-center gap-2 text-indigo-300">
                <span className="w-2 h-2 rounded-full bg-indigo-400" />
                Spend: ${data[hoveredPoint].spend.toLocaleString()}
              </div>
              <div className="mt-1 pt-1 border-t border-gray-700 text-violet-200">
                Profit: ${data[hoveredPoint].profit.toLocaleString()}
              </div>
            </div>
          )}
        </div>

        {/* X-axis labels */}
        <div className="flex justify-between mt-2 px-2">
          {data.filter((_, i) => i % Math.ceil(data.length / 5) === 0 || i === data.length - 1).map((d, i) => (
            <span key={i} className="text-[10px] text-gray-400">{d.date}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// Platform Performance Card - Visual 2026 Design
function PlatformPerformanceCard() {
  const [expandedPlatform, setExpandedPlatform] = useState<string | null>(null);

  const platforms = [
    {
      name: "TikTok",
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
          <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-5.2 1.74 2.89 2.89 0 012.31-4.64 2.93 2.93 0 01.88.13V9.4a6.84 6.84 0 00-1-.05A6.33 6.33 0 005 20.1a6.34 6.34 0 0010.86-4.43v-7a8.16 8.16 0 004.77 1.52v-3.4a4.85 4.85 0 01-1-.1z"/>
        </svg>
      ),
      color: "from-gray-900 via-gray-800 to-black",
      roas: 5.4,
      spend: 1200,
      revenue: 6480,
      clicks: 12400,
      conversions: 156,
      ctr: 4.8,
      trend: +12,
    },
    {
      name: "Instagram",
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zM12 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/>
        </svg>
      ),
      color: "from-purple-600 via-pink-500 to-orange-400",
      roas: 4.8,
      spend: 980,
      revenue: 4704,
      clicks: 9800,
      conversions: 118,
      ctr: 3.9,
      trend: +8,
    },
    {
      name: "Facebook",
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
        </svg>
      ),
      color: "from-blue-600 to-blue-700",
      roas: 4.2,
      spend: 1520,
      revenue: 6384,
      clicks: 15200,
      conversions: 142,
      ctr: 3.2,
      trend: +5,
    },
  ];

  const maxROAS = Math.max(...platforms.map(p => p.roas));

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden hover:shadow-xl transition-all duration-500">
      {/* Header */}
      <div className="p-5 border-b border-gray-100">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/25">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
              </svg>
            </div>
            <div>
              <h3 className="font-semibold text-gray-900">Platform Performance</h3>
              <p className="text-xs text-gray-500">Compare your ad channels</p>
            </div>
          </div>
          <div className="flex items-center gap-1 px-2.5 py-1 bg-violet-50 rounded-lg">
            <svg className="w-3.5 h-3.5 text-violet-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
            </svg>
            <span className="text-xs font-medium text-violet-700">All Profitable</span>
          </div>
        </div>
      </div>

      {/* Platform Cards */}
      <div className="p-4 space-y-3">
        {platforms.map((platform) => {
          const isExpanded = expandedPlatform === platform.name;
          const roasPercent = (platform.roas / maxROAS) * 100;

          return (
            <div
              key={platform.name}
              className={`rounded-xl border transition-all duration-300 cursor-pointer ${
                isExpanded
                  ? 'border-violet-200 bg-gradient-to-br from-violet-50/50 to-indigo-50/50 shadow-lg'
                  : 'border-gray-100 hover:border-gray-200 hover:bg-gray-50/50'
              }`}
              onClick={() => setExpandedPlatform(isExpanded ? null : platform.name)}
            >
              {/* Main row */}
              <div className="p-4 flex items-center gap-4">
                {/* Platform icon */}
                <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${platform.color} flex items-center justify-center text-white shadow-lg transition-transform duration-300 ${isExpanded ? 'scale-110' : ''}`}>
                  {platform.icon}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-gray-900">{platform.name}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        platform.trend > 10 ? 'bg-violet-100 text-violet-700' : 'bg-gray-100 text-gray-600'
                      }`}>
                        +{platform.trend}%
                      </span>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-bold text-gray-900">{platform.roas}x</div>
                      <div className="text-[10px] text-gray-400">ROAS</div>
                    </div>
                  </div>

                  {/* ROAS bar */}
                  <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 bg-gradient-to-r ${platform.color}`}
                      style={{ width: `${roasPercent}%` }}
                    />
                  </div>

                  {/* Quick stats */}
                  <div className="flex items-center gap-4 mt-2 text-xs text-gray-500">
                    <span>${platform.spend.toLocaleString()} spent</span>
                    <span className="text-gray-300">•</span>
                    <span>${platform.revenue.toLocaleString()} revenue</span>
                  </div>
                </div>

                {/* Expand indicator */}
                <svg
                  className={`w-5 h-5 text-gray-400 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </div>

              {/* Expanded details */}
              {isExpanded && (
                <div className="px-4 pb-4 pt-0">
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-gray-100">
                    <div className="text-center p-3 bg-white rounded-lg border border-gray-100">
                      <div className="text-lg font-bold text-gray-900">{platform.clicks.toLocaleString()}</div>
                      <div className="text-[10px] text-gray-500 uppercase tracking-wide">Clicks</div>
                    </div>
                    <div className="text-center p-3 bg-white rounded-lg border border-gray-100">
                      <div className="text-lg font-bold text-gray-900">{platform.conversions}</div>
                      <div className="text-[10px] text-gray-500 uppercase tracking-wide">Sales</div>
                    </div>
                    <div className="text-center p-3 bg-white rounded-lg border border-gray-100">
                      <div className="text-lg font-bold text-gray-900">{platform.ctr}%</div>
                      <div className="text-[10px] text-gray-500 uppercase tracking-wide">CTR</div>
                    </div>
                  </div>

                  <button className="w-full mt-3 py-2 text-sm font-medium text-violet-600 hover:text-violet-700 hover:bg-violet-50 rounded-lg transition-colors flex items-center justify-center gap-2">
                    View Full Report
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer comparison */}
      <div className="px-5 py-4 bg-gradient-to-r from-gray-50 to-slate-50 border-t border-gray-100">
        <div className="flex items-center justify-between text-sm">
          <span className="text-gray-500">Best performing:</span>
          <span className="font-semibold text-gray-900 flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-gray-900 to-gray-700 flex items-center justify-center">
              <svg className="w-3 h-3 text-white" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-5.2 1.74 2.89 2.89 0 012.31-4.64 2.93 2.93 0 01.88.13V9.4a6.84 6.84 0 00-1-.05A6.33 6.33 0 005 20.1a6.34 6.34 0 0010.86-4.43v-7a8.16 8.16 0 004.77 1.52v-3.4a4.85 4.85 0 01-1-.1z"/>
              </svg>
            </span>
            TikTok at 5.4x ROAS
          </span>
        </div>
      </div>
    </div>
  );
}

// Dashboard Section - Modern 2026 Design
function DashboardSection({
  products,
  ads,
  totalAds,
  completedAds,
  processingAds,
  fetcher,
  isSyncing,
  onNavigate,
}: {
  products: any[];
  ads: any[];
  totalAds: number;
  completedAds: number;
  processingAds: number;
  fetcher: any;
  isSyncing: boolean;
  onNavigate: (section: Section) => void;
}) {
  return (
    <div className="space-y-8">
      {/* Metrics Grid - ROAS emphasized at 1.5x size */}
      <div className="grid grid-cols-12 gap-4">
        {/* ROAS Card - Spans 5 columns (1.5x larger), JAIM violet with glow */}
        <div className="col-span-12 md:col-span-5 bg-gradient-to-br from-violet-600 via-indigo-600 to-purple-700 rounded-3xl p-8 shadow-xl shadow-violet-500/30 relative overflow-hidden group hover:shadow-violet-500/50 hover:scale-[1.01] transition-all duration-500 glow-violet">
          {/* Animated background pattern */}
          <div className="absolute inset-0 opacity-10">
            <div className="absolute top-0 right-0 w-40 h-40 bg-white rounded-full blur-3xl transform translate-x-10 -translate-y-10 group-hover:scale-110 transition-transform duration-700" />
            <div className="absolute bottom-0 left-0 w-32 h-32 bg-white rounded-full blur-2xl transform -translate-x-5 translate-y-5 group-hover:scale-110 transition-transform duration-700" />
          </div>

          <div className="relative z-10">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                </svg>
              </div>
              <span className="text-white/90 text-sm font-semibold uppercase tracking-wide">Return on Ad Spend</span>
            </div>

            <div className="flex items-baseline gap-2 mb-2">
              <span className="text-6xl font-black text-white tracking-tight">{DEMO_METRICS.roas}</span>
              <span className="text-3xl font-bold text-white/80">x</span>
            </div>

            <div className="flex items-center gap-3 mb-4">
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/20 backdrop-blur-sm text-white text-sm font-semibold">
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M5.293 9.707a1 1 0 010-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 01-1.414 1.414L11 7.414V15a1 1 0 11-2 0V7.414L6.707 9.707a1 1 0 01-1.414 0z" clipRule="evenodd" />
                </svg>
                +18%
              </span>
              <span className="text-white/70 text-sm">vs last week</span>
            </div>

            <div className="pt-4 border-t border-white/20">
              <p className="text-white/90 text-base font-medium">
                In plain English: <span className="text-white font-bold">1€ spent generates {DEMO_METRICS.roas}€</span>
              </p>
            </div>
          </div>
        </div>

        {/* Other metrics - 3 cards spanning remaining 7 columns */}
        <div className="col-span-12 md:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Revenue Card with mini sparkline */}
          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm hover:shadow-lg hover:border-indigo-100 transition-all duration-300 group relative overflow-hidden">
            <div className="absolute bottom-0 left-0 right-0 h-12 opacity-20">
              <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-full">
                <path d="M0,25 Q10,20 20,22 T40,18 T60,15 T80,10 T100,5" fill="none" stroke="rgb(99, 102, 241)" strokeWidth="2"/>
                <path d="M0,25 Q10,20 20,22 T40,18 T60,15 T80,10 T100,5 L100,30 L0,30 Z" fill="url(#revenueGrad)" />
                <defs>
                  <linearGradient id="revenueGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="rgb(99, 102, 241)" stopOpacity="0.3"/>
                    <stop offset="100%" stopColor="rgb(99, 102, 241)" stopOpacity="0"/>
                  </linearGradient>
                </defs>
              </svg>
            </div>
            <div className="relative z-10">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <svg className="w-4 h-4 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <span className="text-gray-500 text-xs font-medium uppercase tracking-wide">Revenue</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 text-xs font-bold">+24%</span>
              </div>
              <div className="text-3xl font-bold text-gray-900 mb-1">${DEMO_METRICS.totalRevenue.toLocaleString()}</div>
              <div className="text-gray-400 text-xs">${DEMO_METRICS.totalSpend.toLocaleString()} ad spend</div>
            </div>
          </div>

          {/* Conversions Card with mini sparkline */}
          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm hover:shadow-lg hover:border-amber-100 transition-all duration-300 group relative overflow-hidden">
            <div className="absolute bottom-0 left-0 right-0 h-12 opacity-20">
              <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-full">
                <path d="M0,20 Q15,25 30,20 T50,15 T70,18 T100,10" fill="none" stroke="rgb(245, 158, 11)" strokeWidth="2"/>
                <path d="M0,20 Q15,25 30,20 T50,15 T70,18 T100,10 L100,30 L0,30 Z" fill="url(#convGrad)" />
                <defs>
                  <linearGradient id="convGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="rgb(245, 158, 11)" stopOpacity="0.3"/>
                    <stop offset="100%" stopColor="rgb(245, 158, 11)" stopOpacity="0"/>
                  </linearGradient>
                </defs>
              </svg>
            </div>
            <div className="relative z-10">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <svg className="w-4 h-4 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <span className="text-gray-500 text-xs font-medium uppercase tracking-wide">Conversions</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 text-xs font-bold">+12%</span>
              </div>
              <div className="text-3xl font-bold text-gray-900 mb-1">{DEMO_METRICS.conversions}</div>
              <div className="text-gray-400 text-xs">${DEMO_METRICS.cac} cost per acquisition</div>
            </div>
          </div>

          {/* Active Ads Card */}
          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm hover:shadow-lg hover:border-indigo-100 transition-all duration-300 group relative overflow-hidden">
            {/* Animated background dots */}
            <div className="absolute top-3 right-3 flex gap-1">
              <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse"></span>
              <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" style={{ animationDelay: '0.2s' }}></span>
              <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" style={{ animationDelay: '0.4s' }}></span>
            </div>
            <div className="relative z-10">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <svg className="w-4 h-4 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                </div>
                <span className="text-gray-500 text-xs font-medium uppercase tracking-wide">Active Ads</span>
              </div>
              <div className="text-3xl font-bold text-gray-900 mb-1">{totalAds || 12}</div>
              <div className="flex items-center gap-2">
                <span className="text-gray-400 text-xs">{completedAds || 24} total • </span>
                <span className="text-emerald-600 text-xs font-medium">All performing</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row - 2026 Interactive Design */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Revenue Chart - Interactive with hover states */}
        <RevenueOverTimeChart />

        {/* Platform Performance - Visual comparison cards */}
        <PlatformPerformanceCard />
      </div>

      {/* Top Performing Ads */}
      <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm hover:shadow-lg transition-shadow duration-300">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow-lg shadow-orange-500/25">
              <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 20 20">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
            </div>
            <div>
              <h3 className="font-semibold text-gray-900">Top Performing Ads</h3>
              <p className="text-gray-500 text-sm">Your best performers this week</p>
            </div>
          </div>
          <button className="px-4 py-2 text-sm text-indigo-600 hover:text-indigo-700 font-medium hover:bg-indigo-50 rounded-xl transition-colors flex items-center gap-2">
            View All
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(ads.length > 0 ? ads.slice(0, 3) : [
            { id: 1, product: { title: "Product 1", imageUrls: ["/skincare-1.png"] }, videoStyle: "UGC" },
            { id: 2, product: { title: "Product 2", imageUrls: ["/skincare-2.png"] }, videoStyle: "SPOTLIGHT" },
            { id: 3, product: { title: "Product 3", imageUrls: ["/skincare-3.png"] }, videoStyle: "PHOTO" },
          ]).map((ad, i) => (
            <div key={ad.id} className="bg-gray-50 rounded-2xl overflow-hidden border border-gray-100 hover:border-gray-200 hover:shadow-md transition-all duration-300 group cursor-pointer">
              <div className="aspect-video bg-gray-100 relative overflow-hidden">
                <img
                  src={ad.product?.imageUrls?.[0] || ad.thumbnailUrl || `/skincare-${i+1}.png`}
                  alt={ad.product?.title || "Ad"}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="absolute top-3 left-3">
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold text-white shadow-lg ${
                    i === 0 ? 'bg-violet-500' : i === 1 ? 'bg-fuchsia-500' : 'bg-indigo-500'
                  }`}>
                    {ad.videoStyle === 'AVATAR_SPOKESPERSON' ? 'UGC' :
                     ad.videoStyle === 'PRODUCT_SHOWCASE' ? 'SPOTLIGHT' :
                     ad.videoStyle || (i === 0 ? 'UGC' : i === 1 ? 'SPOTLIGHT' : 'PHOTO')}
                  </span>
                </div>
                <div className="absolute top-3 right-3">
                  <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500 text-white text-xs font-semibold shadow-lg">
                    <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></span>
                    LIVE
                  </span>
                </div>
              </div>
              <div className="p-4">
                <div className="font-semibold text-sm text-gray-900 mb-2 truncate">{ad.product?.title || `Product ${i+1}`}</div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-emerald-600 font-bold text-sm">
                    <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M5.293 9.707a1 1 0 010-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 01-1.414 1.414L11 7.414V15a1 1 0 11-2 0V7.414L6.707 9.707a1 1 0 01-1.414 0z" clipRule="evenodd" />
                    </svg>
                    {(4.2 + i * 0.5).toFixed(1)}x
                  </span>
                  <span className="text-gray-500 text-sm font-medium">${(983 + i * 200).toLocaleString()}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* UGC Creator Match */}
      <div className="bg-gradient-to-br from-indigo-50 via-violet-50 to-purple-50 rounded-3xl p-6 border border-indigo-100/50 relative overflow-hidden">
        {/* Decorative background elements */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-200/30 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-48 h-48 bg-violet-200/30 rounded-full blur-3xl" />

        <div className="relative z-10 flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            </div>
            <div>
              <h3 className="font-bold text-lg text-gray-900">Find Your Perfect UGC Creator</h3>
              <p className="text-gray-500 text-sm">AI-matched creators based on your brand</p>
            </div>
          </div>
          <button className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-xl font-semibold hover:from-indigo-700 hover:to-violet-700 transition-all shadow-lg shadow-indigo-500/25 hover:shadow-indigo-500/40">
            Browse All Creators
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { name: "Sarah Chen", niche: "Skincare & Beauty", followers: "245K", matchScore: 98, initials: "SC", style: "Authentic reviews", rate: "$350" },
            { name: "Emma Rose", niche: "Clean Beauty", followers: "189K", matchScore: 94, initials: "ER", style: "Tutorial style", rate: "$280" },
            { name: "Mia Johnson", niche: "Wellness", followers: "312K", matchScore: 91, initials: "MJ", style: "Lifestyle content", rate: "$420" },
          ].map((creator) => (
            <div key={creator.name} className="bg-white rounded-2xl p-5 border border-gray-100 hover:border-indigo-200 hover:shadow-lg transition-all duration-300 cursor-pointer group">
              <div className="flex items-start gap-3 mb-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center font-bold text-sm text-white shadow-lg group-hover:scale-105 transition-transform">
                  {creator.initials}
                </div>
                <div className="flex-1">
                  <div className="font-semibold text-gray-900">{creator.name}</div>
                  <div className="text-gray-500 text-xs mt-0.5">{creator.niche}</div>
                </div>
                <div className="px-2.5 py-1 rounded-full bg-violet-100 text-violet-700 text-xs font-bold">
                  {creator.matchScore}%
                </div>
              </div>
              <div className="flex items-center justify-between text-sm mb-4">
                <span className="text-gray-500">{creator.followers}</span>
                <span className="text-gray-400">•</span>
                <span className="text-gray-500">{creator.style}</span>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                <span className="font-semibold text-indigo-600">{creator.rate}/video</span>
                <button className="px-3 py-1.5 bg-indigo-50 text-indigo-600 rounded-lg text-xs font-medium group-hover:bg-indigo-600 group-hover:text-white transition border border-indigo-100 group-hover:border-indigo-600">
                  View Profile
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Smart Ad Suggestions - AI-powered section */}
      <div className="relative bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-8 overflow-hidden">
        {/* Animated background elements */}
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute top-0 left-1/4 w-96 h-96 bg-indigo-500/20 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '4s' }} />
          <div className="absolute bottom-0 right-1/4 w-80 h-80 bg-violet-500/20 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '6s', animationDelay: '2s' }} />
          <div className="absolute top-1/2 left-1/2 w-64 h-64 bg-violet-500/10 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '5s', animationDelay: '1s' }} />
        </div>

        <div className="relative z-10">
          <div className="flex items-center justify-between mb-6">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center">
                  <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                  </svg>
                </div>
                <h3 className="font-bold text-xl text-white">AI Ad Ideas</h3>
                <span className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-400 text-xs font-semibold border border-violet-500/30">
                  4 new suggestions
                </span>
              </div>
              <p className="text-gray-400 text-sm">Personalized recommendations based on your performance data</p>
            </div>
            <button className="px-4 py-2 bg-white/10 backdrop-blur-sm text-white rounded-xl text-sm font-medium hover:bg-white/20 transition-all border border-white/10 flex items-center gap-2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              Refresh
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { product: products[0]?.title || "Radiance Facial Oil", image: products[0]?.imageUrls?.[0] || "/skincare-1.png", suggestion: "Create 'morning routine' UGC", reason: "Morning content +34% engagement", priority: "high", type: "UGC", estRoas: "4.2x - 5.1x", confidence: 94 },
              { product: products[1]?.title || "Soft Clean Cleanser", image: products[1]?.imageUrls?.[0] || "/skincare-2.png", suggestion: "Before/after comparison", reason: "2.1x higher CTR potential", priority: "high", type: "Photo", estRoas: "3.8x - 4.5x", confidence: 89 },
              { product: products[2]?.title || "Hydra-Glow Moisturizer", image: products[2]?.imageUrls?.[0] || "/skincare-3.png", suggestion: "Texture closeup spotlight", reason: "Trending format this week", priority: "medium", type: "Spotlight", estRoas: "3.5x - 4.2x", confidence: 82 },
              { product: "Bundle: Full Set", image: products[0]?.imageUrls?.[0] || "/skincare-1.png", suggestion: "Multi-product showcase", reason: "Bundles +45% AOV", priority: "medium", type: "UGC", estRoas: "4.8x - 5.6x", confidence: 87 },
            ].map((idea, i) => (
              <div key={i} className="bg-white/5 backdrop-blur-sm rounded-2xl overflow-hidden border border-white/10 hover:border-violet-500/50 hover:bg-white/10 transition-all duration-300 group">
                <div className="aspect-[4/3] relative overflow-hidden">
                  <img
                    src={idea.image}
                    alt={idea.product}
                    className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
                    <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold text-white backdrop-blur-sm ${
                      idea.type === 'UGC' ? 'bg-violet-500/80' :
                      idea.type === 'Spotlight' ? 'bg-fuchsia-500/80' :
                      'bg-emerald-500/80'
                    }`}>
                      {idea.type}
                    </span>
                    <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold backdrop-blur-sm ${
                      idea.priority === 'high' ? 'bg-orange-500/80 text-white' : 'bg-white/20 text-white/80'
                    }`}>
                      {idea.priority === 'high' ? '🔥 High' : 'Medium'}
                    </span>
                  </div>
                  <div className="absolute bottom-3 left-3 right-3">
                    <div className="font-semibold text-white truncate mb-1">{idea.product}</div>
                    <div className="text-white/70 text-xs">{idea.suggestion}</div>
                  </div>
                </div>
                <div className="p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-violet-400 to-indigo-500 rounded-full transition-all duration-1000"
                        style={{ width: `${idea.confidence}%` }}
                      />
                    </div>
                    <span className="text-violet-400 text-xs font-bold">{idea.confidence}%</span>
                  </div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-gray-400 text-xs">{idea.reason}</span>
                  </div>
                  <div className="flex items-center justify-between p-2 bg-violet-500/10 rounded-lg border border-violet-500/20 mb-3">
                    <span className="text-violet-400/70 text-xs">Est. ROAS</span>
                    <span className="text-violet-400 font-bold text-sm">{idea.estRoas}</span>
                  </div>
                  <button className="w-full py-2.5 bg-gradient-to-r from-indigo-500 to-violet-500 text-white rounded-xl text-xs font-semibold hover:from-indigo-600 hover:to-violet-600 transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/25 group-hover:shadow-indigo-500/40">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Generate Ad
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Quick Actions - Modern action cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          onClick={() => onNavigate('autopilot')}
          className="relative group bg-gradient-to-br from-indigo-500 via-violet-500 to-purple-500 text-white px-6 py-6 rounded-2xl font-semibold transition-all text-left shadow-xl shadow-indigo-500/25 hover:shadow-indigo-500/40 hover:scale-[1.02] overflow-hidden"
        >
          <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl transform translate-x-10 -translate-y-10 group-hover:scale-150 transition-transform duration-500" />
          <div className="absolute bottom-0 left-0 w-24 h-24 bg-white/5 rounded-full blur-xl transform -translate-x-5 translate-y-5" />
          <div className="relative z-10">
            <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
            </div>
            <div className="text-lg font-bold mb-1">Autopilot Dashboard</div>
            <div className="text-sm text-white/80">View your AI-generated ads</div>
          </div>
        </button>

        <fetcher.Form method="post" className="h-full">
          <input type="hidden" name="action" value="sync-products" />
          <button
            type="submit"
            disabled={isSyncing}
            className="w-full h-full bg-white border border-gray-100 text-gray-900 px-6 py-6 rounded-2xl font-semibold hover:border-emerald-200 hover:shadow-lg transition-all text-left disabled:opacity-50 group hover:scale-[1.02]"
          >
            <div className="w-10 h-10 rounded-xl bg-violet-100 flex items-center justify-center mb-4 group-hover:scale-110 group-hover:bg-violet-200 transition-all">
              <svg className="w-5 h-5 text-violet-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </div>
            <div className="text-lg font-bold mb-1">
              {isSyncing ? "Syncing..." : "Sync Products"}
            </div>
            <div className="text-sm text-gray-500">Import from Shopify</div>
          </button>
        </fetcher.Form>

        <fetcher.Form method="post" className="h-full">
          <input type="hidden" name="action" value="generate-ads" />
          <button
            type="submit"
            disabled={isSyncing || products.length === 0}
            className="w-full h-full bg-white border border-gray-100 text-gray-900 px-6 py-6 rounded-2xl font-semibold hover:border-indigo-200 hover:shadow-lg transition-all text-left disabled:opacity-50 disabled:cursor-not-allowed group hover:scale-[1.02]"
          >
            <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center mb-4 group-hover:scale-110 group-hover:bg-indigo-200 transition-all">
              <svg className="w-5 h-5 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
              </svg>
            </div>
            <div className="text-lg font-bold mb-1">
              {isSyncing ? "Generating..." : "Generate Ads"}
            </div>
            <div className="text-sm text-gray-500">
              {products.length === 0 ? "Sync products first" : `For ${products.length} products`}
            </div>
          </button>
        </fetcher.Form>
      </div>

      {/* Your Products - Modern grid with hover effects */}
      <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="font-semibold text-gray-900">Your Products</h3>
            <p className="text-gray-500 text-sm mt-0.5">Quick overview of your catalog</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="px-3 py-1.5 rounded-full bg-gray-100 text-gray-600 text-sm font-medium">
              {products.length || 0} synced
            </span>
            <button className="px-4 py-2 text-sm text-indigo-600 hover:text-indigo-700 font-medium hover:bg-indigo-50 rounded-lg transition-colors">
              View All →
            </button>
          </div>
        </div>
        {products.length > 0 ? (
          <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {products.slice(0, 12).map((product, i) => (
              <div key={product.id} className="group cursor-pointer">
                <div className="relative aspect-square rounded-xl overflow-hidden border border-gray-100 group-hover:border-violet-200 group-hover:shadow-lg transition-all duration-300">
                  {product.imageUrls?.[0] ? (
                    <img
                      src={product.imageUrls[0]}
                      alt={product.title}
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-gray-100 to-gray-50 flex items-center justify-center text-2xl">📦</div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                  <div className="absolute bottom-0 left-0 right-0 p-2 transform translate-y-full group-hover:translate-y-0 transition-transform">
                    <p className="text-white text-xs font-semibold truncate">{product.title}</p>
                    <p className="text-white/80 text-xs">${product.price?.toFixed(2) || "N/A"}</p>
                  </div>
                  {/* Performance indicator dot */}
                  {i < 3 && (
                    <div className="absolute top-2 right-2 w-2 h-2 bg-emerald-500 rounded-full shadow-lg shadow-emerald-500/50"></div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-12 bg-gray-50/50 rounded-xl border border-dashed border-gray-200">
            <div className="text-5xl mb-4">📦</div>
            <p className="text-gray-500 mb-2">No products synced yet</p>
            <p className="text-gray-400 text-sm">Click "Sync Products" to import from Shopify</p>
          </div>
        )}
      </div>

      {/* Live Activity Ticker */}
      <div className="bg-gradient-to-r from-gray-50 via-white to-gray-50 rounded-2xl p-4 border border-gray-100">
        <div className="flex items-center gap-4 overflow-hidden">
          <div className="flex items-center gap-2 text-gray-500 text-sm whitespace-nowrap">
            <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></span>
            <span className="font-medium text-gray-700">Live Activity</span>
          </div>
          <div className="flex-1 overflow-hidden">
            <div className="flex gap-8 animate-marquee">
              <span className="text-sm text-gray-500 whitespace-nowrap flex items-center gap-2">
                <span className="text-emerald-500">↑</span> New conversion from Instagram • 2m ago
              </span>
              <span className="text-sm text-gray-500 whitespace-nowrap flex items-center gap-2">
                <span className="text-violet-500">✦</span> Ad "Summer Glow" reached 10k impressions • 5m ago
              </span>
              <span className="text-sm text-gray-500 whitespace-nowrap flex items-center gap-2">
                <span className="text-blue-500">→</span> Campaign budget 80% spent • 12m ago
              </span>
              <span className="text-sm text-gray-500 whitespace-nowrap flex items-center gap-2">
                <span className="text-emerald-500">↑</span> ROAS improved +0.3x today • 15m ago
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Products Section
function ProductsSection({ products, ads, fetcher, isSyncing }: { products: any[]; ads: any[]; fetcher: any; isSyncing: boolean }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Get state from URL
  const selectedProductId = searchParams.get("product");
  const selectedProduct = products.find(p => p.id === selectedProductId);
  const selectedImageIndex = parseInt(searchParams.get("img") || "0");
  const activeFilter = searchParams.get("filter") || "all";
  const searchQuery = searchParams.get("search") || "";

  const [isGenerating, setIsGenerating] = useState(false);
  const [generationMessage, setGenerationMessage] = useState<string | null>(null);
  const generateFetcher = useFetcher();
  const revalidator = useRevalidator();
  const lastProcessedAdId = useRef<string | null>(null);

  // Extract unique categories/product types from products
  const categories = Array.from(
    new Set(products.map(p => p.productType).filter(Boolean))
  ).sort() as string[];

  // Count ads per product
  const getProductAdStats = (productId: string) => {
    const productAds = ads.filter(ad => ad.product?.id === productId);
    const activeAds = productAds.filter(ad => ad.status === 'PUBLISHED' || ad.status === 'in_campaign' || ad.status === 'ACTIVE');
    return {
      total: productAds.length,
      active: activeAds.length
    };
  };

  // Filter products based on active filter and search query
  const filteredProducts = products.filter(product => {
    const matchesFilter = activeFilter === "all" || product.productType === activeFilter;
    const matchesSearch = searchQuery === "" ||
      product.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      product.productType?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      product.description?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  // Handle ad generation result
  useEffect(() => {
    if (generateFetcher.data && generateFetcher.state === "idle") {
      // Prevent processing the same response multiple times
      const adId = generateFetcher.data.adId;
      if (adId && lastProcessedAdId.current === adId) {
        return; // Already processed this response
      }

      setIsGenerating(false);
      if (generateFetcher.data.success) {
        // Mark this response as processed
        lastProcessedAdId.current = adId;

        // Show success message
        setGenerationMessage("Ad is being generated! It will appear in the Ads section shortly.");
        navigate("/dashboard?view=products"); // Close modal

        // Revalidate after a delay to allow async generation to complete
        setTimeout(() => {
          revalidator.revalidate();
        }, 3000);

        // Clear message after 5 seconds
        setTimeout(() => {
          setGenerationMessage(null);
        }, 5000);
      } else if (generateFetcher.data.error) {
        setGenerationMessage(`Error: ${generateFetcher.data.error}`);
        setTimeout(() => setGenerationMessage(null), 5000);
      }
    }
  }, [generateFetcher.data, generateFetcher.state, revalidator]);

  const handleGenerateAd = (productId: string) => {
    setIsGenerating(true);
    generateFetcher.submit(
      { productId },
      { method: "post", action: "/api/generate-ad" }
    );
  };

  const closeModal = () => {
    const params = new URLSearchParams(searchParams);
    params.delete("product");
    params.delete("img");
    navigate(`/dashboard?${params.toString()}`);
  };

  const openProduct = (productId: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("product", productId);
    params.delete("img"); // Reset image index
    navigate(`/dashboard?${params.toString()}`);
  };

  const setImageIndex = (index: number) => {
    const params = new URLSearchParams(searchParams);
    params.set("img", index.toString());
    navigate(`/dashboard?${params.toString()}`);
  };

  const setFilter = (filter: string) => {
    const params = new URLSearchParams(searchParams);
    if (filter === "all") {
      params.delete("filter");
    } else {
      params.set("filter", filter);
    }
    navigate(`/dashboard?${params.toString()}`);
  };

  const setSearch = (search: string) => {
    const params = new URLSearchParams(searchParams);
    if (search === "") {
      params.delete("search");
    } else {
      params.set("search", search);
    }
    navigate(`/dashboard?${params.toString()}`);
  };

  return (
    <>
      <div className="space-y-6">
        {/* Header with sync button */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <fetcher.Form method="post">
              <input type="hidden" name="action" value="sync-products" />
              <button
                type="submit"
                disabled={isSyncing}
                className="px-4 py-2 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700 transition shadow-lg shadow-violet-200 disabled:opacity-50"
              >
                {isSyncing ? "Syncing..." : "Sync Products"}
              </button>
            </fetcher.Form>
          </div>
          <div className="text-sm text-gray-500">
            {filteredProducts.length === products.length
              ? `${products.length} products`
              : `${filteredProducts.length} of ${products.length} products`}
          </div>
        </div>

        {/* Generation Status Message */}
        {generationMessage && (
          <div className={`p-4 rounded-xl flex items-center gap-3 ${
            generationMessage.startsWith('Error')
              ? 'bg-red-50 text-red-700 border border-red-200'
              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
          }`}>
            {generationMessage.startsWith('Error') ? (
              <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ) : (
              <svg className="w-5 h-5 flex-shrink-0 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            )}
            <span className="font-medium">{generationMessage}</span>
          </div>
        )}

        {/* Search and Filter Bar */}
        {products.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 space-y-4">
            {/* Search Input */}
            <div className="relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-violet-500 focus:border-transparent text-sm"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearch("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>

            {/* Category Filter Pills */}
            <div className="flex flex-wrap gap-2 items-center">
              <button
                onClick={() => setFilter("all")}
                className={`px-4 py-2 rounded-full text-sm font-medium transition ${
                  activeFilter === "all"
                    ? "bg-violet-600 text-white shadow-lg shadow-violet-200"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                All Products
                <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-xs ${
                  activeFilter === "all" ? "bg-white/20" : "bg-gray-200"
                }`}>
                  {products.length}
                </span>
              </button>
              {categories.length > 0 ? (
                categories.map(category => {
                  const count = products.filter(p => p.productType === category).length;
                  return (
                    <button
                      key={category}
                      onClick={() => setFilter(category)}
                      className={`px-4 py-2 rounded-full text-sm font-medium transition ${
                        activeFilter === category
                          ? "bg-violet-600 text-white shadow-lg shadow-violet-200"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      {category}
                      <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-xs ${
                        activeFilter === category ? "bg-white/20" : "bg-gray-200"
                      }`}>
                        {count}
                      </span>
                    </button>
                  );
                })
              ) : (
                <span className="text-sm text-gray-400 italic ml-2">
                  No categories found — set product types in Shopify and re-sync
                </span>
              )}
            </div>
          </div>
        )}

        {products.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 border border-gray-200 shadow-sm text-center">
            <div className="text-6xl mb-4">📦</div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">No products yet</h3>
            <p className="text-gray-500 mb-6">Sync your products from Shopify to get started</p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 border border-gray-200 shadow-sm text-center">
            <div className="text-6xl mb-4">🔍</div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">No products found</h3>
            <p className="text-gray-500 mb-4">Try adjusting your search or filter</p>
            <button
              onClick={() => { setFilter("all"); setSearch(""); }}
              className="px-4 py-2 bg-violet-100 text-violet-700 rounded-lg font-medium hover:bg-violet-200 transition"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredProducts.map((product) => (
              <div
                key={product.id}
                onClick={() => openProduct(product.id)}
                className="bg-white rounded-2xl overflow-hidden border border-gray-200 hover:border-violet-300 hover:shadow-lg transition-all cursor-pointer group shadow-sm"
              >
                <div className="aspect-square bg-gray-50 relative overflow-hidden">
                  {product.imageUrls?.[0] ? (
                    <img
                      src={product.imageUrls[0]}
                      alt={product.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-4xl">📦</div>
                  )}
                  {/* Image count badge */}
                  {product.imageUrls?.length > 1 && (
                    <div className="absolute bottom-2 right-2 bg-black/60 text-white text-xs px-2 py-1 rounded-full">
                      +{product.imageUrls.length - 1} photos
                    </div>
                  )}
                  {/* Hover overlay */}
                  <div className="absolute inset-0 bg-gradient-to-t from-violet-600/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-center pb-4">
                    <span className="text-white font-medium text-sm flex items-center gap-1">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                      View Details
                    </span>
                  </div>
                </div>
                <div className="p-5">
                  <h3 className="font-semibold text-gray-900 mb-1 line-clamp-1">{product.title}</h3>
                  <p className="text-gray-500 text-sm mb-2">{product.productType || "Product"}</p>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-lg text-gray-900">
                      {product.currency} ${product.price?.toFixed(2) || "N/A"}
                    </span>
                  </div>
                  {/* Ad count badge */}
                  {(() => {
                    const stats = getProductAdStats(product.id);
                    if (stats.total === 0) return null;
                    return (
                      <div className="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                          </svg>
                          <span className="text-sm text-gray-600">{stats.total} ad{stats.total !== 1 ? 's' : ''}</span>
                        </div>
                        {stats.active > 0 && (
                          <span className="flex items-center gap-1 px-2 py-0.5 bg-green-100 text-green-700 rounded-full text-xs font-medium">
                            <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>
                            {stats.active} active
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Product Detail Modal */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
            onClick={closeModal}
          />

          {/* Modal */}
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden">
              {/* Close button */}
              <button
                onClick={closeModal}
                className="absolute top-4 right-4 z-10 w-10 h-10 bg-white/90 hover:bg-white rounded-full flex items-center justify-center shadow-lg transition"
              >
                <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>

              <div className="flex flex-col md:flex-row">
                {/* Image Gallery */}
                <div className="md:w-1/2 bg-gray-100">
                  {/* Main Image */}
                  <div className="aspect-square relative">
                    {selectedProduct.imageUrls?.[selectedImageIndex] ? (
                      <img
                        src={selectedProduct.imageUrls[selectedImageIndex]}
                        alt={selectedProduct.title}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-6xl bg-gray-50">📦</div>
                    )}
                  </div>

                  {/* Thumbnail Gallery */}
                  {selectedProduct.imageUrls?.length > 1 && (
                    <div className="p-3 bg-white border-t border-gray-100">
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {selectedProduct.imageUrls.map((url: string, index: number) => (
                          <button
                            key={index}
                            onClick={() => setImageIndex(index)}
                            className={`flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition ${
                              selectedImageIndex === index
                                ? "border-violet-500 ring-2 ring-violet-200"
                                : "border-gray-200 hover:border-gray-300"
                            }`}
                          >
                            <img
                              src={url}
                              alt={`${selectedProduct.title} - Image ${index + 1}`}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Product Details */}
                <div className="md:w-1/2 p-6 overflow-y-auto max-h-[70vh]">
                  <div className="space-y-4">
                    {/* Title & Price */}
                    <div>
                      <p className="text-sm text-violet-600 font-medium mb-1">{selectedProduct.productType || "Product"}</p>
                      <h2 className="text-2xl font-bold text-gray-900 mb-2">{selectedProduct.title}</h2>
                      <p className="text-3xl font-bold text-gray-900">
                        {selectedProduct.currency} ${selectedProduct.price?.toFixed(2) || "N/A"}
                      </p>
                    </div>

                    {/* Description */}
                    {selectedProduct.description && (
                      <div>
                        <h3 className="text-sm font-semibold text-gray-700 mb-2">Description</h3>
                        <p className="text-gray-600 text-sm leading-relaxed line-clamp-4">
                          {selectedProduct.description.replace(/<[^>]*>/g, '')}
                        </p>
                      </div>
                    )}

                    {/* Product Info */}
                    <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">Product ID</span>
                        <span className="font-medium text-gray-900 font-mono text-xs">{selectedProduct.shopifyId?.split('/').pop() || selectedProduct.id.slice(0, 8)}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">Images</span>
                        <span className="font-medium text-gray-900">{selectedProduct.imageUrls?.length || 0} photos</span>
                      </div>
                      {selectedProduct.vendor && (
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-500">Vendor</span>
                          <span className="font-medium text-gray-900">{selectedProduct.vendor}</span>
                        </div>
                      )}
                    </div>

                    {/* Generate Ad Section */}
                    <div className="border-t border-gray-100 pt-4">
                      <h3 className="text-sm font-semibold text-gray-700 mb-3">Create Ad for this Product</h3>

                      {generateFetcher.data?.success ? (
                        <div className="bg-emerald-50 text-emerald-700 rounded-xl p-4 flex items-center gap-3">
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                          <div>
                            <p className="font-medium">Ad generation started!</p>
                            <p className="text-sm">Check the Ads section for progress.</p>
                          </div>
                        </div>
                      ) : generateFetcher.data?.error ? (
                        <div className="bg-red-50 text-red-700 rounded-xl p-4 text-sm mb-3">
                          {generateFetcher.data.error}
                        </div>
                      ) : null}

                      <button
                        onClick={() => handleGenerateAd(selectedProduct.id)}
                        disabled={isGenerating || generateFetcher.data?.success}
                        className="w-full px-6 py-4 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-xl font-semibold hover:from-indigo-600 hover:via-violet-600 hover:to-purple-600 transition shadow-lg shadow-violet-500/25 disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {isGenerating ? (
                          <>
                            <svg className="w-5 h-5 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                            </svg>
                            Generating Ad...
                          </>
                        ) : generateFetcher.data?.success ? (
                          <>
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                            Ad Created
                          </>
                        ) : (
                          <>
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                            </svg>
                            Generate AI Ad
                          </>
                        )}
                      </button>

                      <p className="text-xs text-gray-500 text-center mt-2">
                        AI will create ad copy and creative for this product
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// Ads Section
// Ad status tabs for inbox workflow
type AdTab = 'all' | 'ready' | 'processing' | 'published' | 'archived' | 'trash';

const AD_TABS: { key: AdTab; label: string; icon: React.ReactNode }[] = [
  { key: 'all', label: 'All Ads', icon: <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg> },
  { key: 'ready', label: 'Ready', icon: <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg> },
  { key: 'processing', label: 'Processing', icon: <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg> },
  { key: 'published', label: 'Published', icon: <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg> },
  { key: 'archived', label: 'Archived', icon: <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" /></svg> },
  { key: 'trash', label: 'Trash', icon: <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg> },
];

function AdsSection({ ads }: { ads: any[] }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Get state from URL
  const activeTab = (searchParams.get('tab') as AdTab) || 'all';
  const selectedAdId = searchParams.get("ad");
  const selectedAd = ads.find(ad => ad.id === selectedAdId);

  const setActiveTab = (tab: AdTab) => {
    setSearchParams(prev => {
      const newParams = new URLSearchParams(prev);
      newParams.set('tab', tab);
      return newParams;
    });
  };

  // Helper functions for URL-based ad selection
  const openAd = (adId: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("ad", adId);
    navigate(`/dashboard?${params.toString()}`);
  };

  const closeAd = () => {
    const params = new URLSearchParams(searchParams);
    params.delete("ad");
    navigate(`/dashboard?${params.toString()}`);
  };

  const [isEditing, setIsEditing] = useState(false);
  const [editedCopy, setEditedCopy] = useState({
    headline: '',
    primaryText: '',
    description: '',
    ctaButton: 'Shop Now'
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const fetcher = useFetcher();
  const editFetcher = useFetcher();
  const bulkFetcher = useFetcher();
  const revalidator = useRevalidator();
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Handle single action result (regenerate copy, etc)
  useEffect(() => {
    if (fetcher.data && fetcher.state === "idle") {
      setIsRegenerating(false);
      if (fetcher.data.success) {
        setActionError(null);
        // Revalidate to show updated data
        revalidator.revalidate();
        // If it was regenerate_copy, show success and close modal after delay
        if (fetcher.data.action === 'regenerated') {
          setActionSuccess('Ad copy generated successfully!');
          setTimeout(() => {
            closeAd();
            setActionSuccess(null);
          }, 1500);
        }
      } else if (fetcher.data.error) {
        setActionError(fetcher.data.error);
      }
    }
  }, [fetcher.data, fetcher.state, revalidator]);

  // Handle edit save result
  useEffect(() => {
    if (editFetcher.data && editFetcher.state === "idle") {
      if (editFetcher.data.success) {
        setIsEditing(false);
        closeAd();
        revalidator.revalidate();
      }
    }
  }, [editFetcher.data, editFetcher.state, revalidator]);

  // Handle bulk action result
  useEffect(() => {
    if (bulkFetcher.data && bulkFetcher.state === "idle") {
      if (bulkFetcher.data.success) {
        setSelectedIds(new Set());
        setIsSelectionMode(false);
      }
    }
  }, [bulkFetcher.data, bulkFetcher.state]);

  // Clear selection when changing tabs
  useEffect(() => {
    setSelectedIds(new Set());
    setIsSelectionMode(false);
  }, [activeTab]);

  // Toggle single ad selection
  const toggleAdSelection = (adId: string) => {
    const newSelected = new Set(selectedIds);
    if (newSelected.has(adId)) {
      newSelected.delete(adId);
    } else {
      newSelected.add(adId);
    }
    setSelectedIds(newSelected);
    if (newSelected.size === 0) {
      setIsSelectionMode(false);
    }
  };

  // Select all visible ads
  const selectAllAds = () => {
    const allIds = new Set(filteredAds.map(ad => ad.id));
    setSelectedIds(allIds);
  };

  // Deselect all
  const deselectAllAds = () => {
    setSelectedIds(new Set());
    setIsSelectionMode(false);
  };

  // Bulk actions
  const handleBulkAction = (action: string) => {
    if (selectedIds.size === 0) return;
    bulkFetcher.submit(
      {
        _action: 'bulk_action',
        action_type: action,
        ad_ids: Array.from(selectedIds).join(',')
      },
      { method: 'post', action: '/api/ads' }
    );
  };

  // Open ad modal
  const openAdModal = (ad: any) => {
    openAd(ad.id);
  };

  // Initialize editedCopy when selectedAd changes
  useEffect(() => {
    if (selectedAd) {
      setEditedCopy({
        headline: selectedAd.adCopy?.headline || '',
        primaryText: selectedAd.adCopy?.primaryText || selectedAd.script || '',
        description: selectedAd.adCopy?.description || '',
        ctaButton: selectedAd.adCopy?.ctaButton || 'Shop Now'
      });
      setIsEditing(false);
      setIsRegenerating(false);
      setActionError(null);
      setActionSuccess(null);
    }
  }, [selectedAd]);

  // Save edited copy
  const handleSaveEdit = () => {
    if (!selectedAd) return;
    editFetcher.submit(
      {
        _action: 'update_ad_copy',
        ad_id: selectedAd.id,
        headline: editedCopy.headline,
        primary_text: editedCopy.primaryText,
        description: editedCopy.description,
        cta_button: editedCopy.ctaButton
      },
      { method: 'post', action: '/api/ads' }
    );
  };

  // Filter ads by tab
  const getAdsForTab = (tab: AdTab) => {
    switch (tab) {
      case 'all':
        return ads.filter(ad => ad.status !== 'archived' && ad.status !== 'trash');
      case 'ready':
        return ads.filter(ad => ad.status === 'VIDEO_READY' || ad.status === 'approved' || ad.status === 'inbox');
      case 'processing':
        return ads.filter(ad => ['DRAFT', 'GENERATING_SCRIPT', 'SCRIPT_READY', 'GENERATING_VIDEO'].includes(ad.status));
      case 'published':
        return ads.filter(ad => ad.status === 'PUBLISHED' || ad.status === 'in_campaign');
      case 'archived':
        return ads.filter(ad => ad.status === 'archived');
      case 'trash':
        return ads.filter(ad => ad.status === 'trash');
      default:
        return [];
    }
  };

  const filteredAds = getAdsForTab(activeTab);

  // Get counts for each tab
  const tabCounts = {
    all: ads.filter(ad => ad.status !== 'archived' && ad.status !== 'trash').length,
    ready: ads.filter(ad => ad.status === 'VIDEO_READY' || ad.status === 'approved' || ad.status === 'inbox').length,
    processing: ads.filter(ad => ['DRAFT', 'GENERATING_SCRIPT', 'SCRIPT_READY', 'GENERATING_VIDEO'].includes(ad.status)).length,
    published: ads.filter(ad => ad.status === 'PUBLISHED' || ad.status === 'in_campaign').length,
    archived: ads.filter(ad => ad.status === 'archived').length,
    trash: ads.filter(ad => ad.status === 'trash').length,
  };

  const handleAdAction = async (action: string, adId: string) => {
    const formData = new FormData();
    formData.append('_action', action);
    formData.append('ad_id', adId);
    fetcher.submit(formData, { method: 'post', action: '/api/ads' });
  };

  // Get status badge styling
  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'VIDEO_READY':
      case 'approved':
      case 'inbox':
        return 'bg-emerald-500';
      case 'PUBLISHED':
      case 'in_campaign':
        return 'bg-blue-500';
      case 'archived':
        return 'bg-gray-500';
      case 'trash':
        return 'bg-red-500';
      case 'FAILED':
        return 'bg-red-500';
      default:
        return 'bg-amber-500';
    }
  };

  return (
    <div className="space-y-6">
      {/* Tab Navigation */}
      <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-2xl overflow-x-auto">
        {AD_TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap ${
              activeTab === tab.key
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-500 hover:text-gray-700 hover:bg-white/50'
            }`}
          >
            <span className={activeTab === tab.key ? 'text-indigo-600' : 'text-gray-400'}>{tab.icon}</span>
            <span>{tab.label}</span>
            {tabCounts[tab.key] > 0 && (
              <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                activeTab === tab.key
                  ? 'bg-indigo-100 text-indigo-700'
                  : 'bg-gray-200 text-gray-600'
              }`}>
                {tabCounts[tab.key]}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Bulk Selection Bar */}
      {filteredAds.length > 0 && (
        <div className="flex items-center justify-between bg-white rounded-xl border border-gray-200 p-3">
          <div className="flex items-center gap-3">
            {!isSelectionMode ? (
              <button
                onClick={() => setIsSelectionMode(true)}
                className="flex items-center gap-2 px-3 py-1.5 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
                Select
              </button>
            ) : (
              <>
                <button
                  onClick={selectedIds.size === filteredAds.length ? deselectAllAds : selectAllAds}
                  className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-violet-700 bg-violet-100 hover:bg-violet-200 rounded-lg transition"
                >
                  {selectedIds.size === filteredAds.length ? (
                    <>
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                      Deselect All
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                      </svg>
                      Select All ({filteredAds.length})
                    </>
                  )}
                </button>
                <button
                  onClick={deselectAllAds}
                  className="text-sm text-gray-500 hover:text-gray-700"
                >
                  Cancel
                </button>
              </>
            )}
          </div>

          {/* Bulk Actions */}
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500 mr-2">
                {selectedIds.size} selected
              </span>
              {activeTab === 'trash' ? (
                <>
                  <button
                    onClick={() => handleBulkAction('restore')}
                    disabled={bulkFetcher.state !== 'idle'}
                    className="px-3 py-1.5 text-sm font-medium text-indigo-700 bg-indigo-100 hover:bg-indigo-200 rounded-lg transition disabled:opacity-50"
                  >
                    Restore All
                  </button>
                  <button
                    onClick={() => handleBulkAction('delete_permanent')}
                    disabled={bulkFetcher.state !== 'idle'}
                    className="px-3 py-1.5 text-sm font-medium text-red-700 bg-red-100 hover:bg-red-200 rounded-lg transition disabled:opacity-50"
                  >
                    Delete Forever
                  </button>
                </>
              ) : activeTab === 'archived' ? (
                <button
                  onClick={() => handleBulkAction('restore')}
                  disabled={bulkFetcher.state !== 'idle'}
                  className="px-3 py-1.5 text-sm font-medium text-indigo-700 bg-indigo-100 hover:bg-indigo-200 rounded-lg transition disabled:opacity-50"
                >
                  Restore All
                </button>
              ) : (
                <>
                  <button
                    onClick={() => handleBulkAction('archive')}
                    disabled={bulkFetcher.state !== 'idle'}
                    className="px-3 py-1.5 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition disabled:opacity-50"
                  >
                    Archive
                  </button>
                  <button
                    onClick={() => handleBulkAction('trash')}
                    disabled={bulkFetcher.state !== 'idle'}
                    className="px-3 py-1.5 text-sm font-medium text-red-700 bg-red-100 hover:bg-red-200 rounded-lg transition disabled:opacity-50"
                  >
                    Delete
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Empty State */}
      {filteredAds.length === 0 ? (
        <div className="bg-white rounded-2xl p-12 border border-gray-100 shadow-sm text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-gray-100 to-gray-50 flex items-center justify-center">
            {activeTab === 'trash' ? (
              <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
            ) : (
              <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
            )}
          </div>
          <h3 className="text-xl font-bold text-gray-900 mb-2">
            {activeTab === 'trash' ? 'Trash is empty' :
             activeTab === 'archived' ? 'No archived ads' :
             activeTab === 'processing' ? 'No ads processing' :
             'No ads yet'}
          </h3>
          <p className="text-gray-500">
            {activeTab === 'trash' ? 'Deleted ads will appear here' :
             activeTab === 'archived' ? 'Archive ads to move them here' :
             'Generate ads from your products to see them here'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {filteredAds.map((ad) => (
            <div key={ad.id} className={`bg-white rounded-2xl overflow-hidden border transition-all duration-300 group ${
              selectedIds.has(ad.id)
                ? 'border-violet-400 ring-2 ring-violet-200'
                : 'border-gray-100 hover:border-indigo-200 hover:shadow-lg'
            }`}>
              <div
                className="aspect-[9/16] bg-gray-100 relative overflow-hidden cursor-pointer"
                onClick={() => isSelectionMode ? toggleAdSelection(ad.id) : openAdModal(ad)}
              >
                {/* Selection Checkbox */}
                {isSelectionMode && (
                  <div
                    className="absolute top-3 left-3 z-10"
                    onClick={(e) => { e.stopPropagation(); toggleAdSelection(ad.id); }}
                  >
                    <div className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition ${
                      selectedIds.has(ad.id)
                        ? 'bg-violet-600 border-violet-600'
                        : 'bg-white/90 border-gray-300 hover:border-violet-400'
                    }`}>
                      {selectedIds.has(ad.id) && (
                        <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                  </div>
                )}
                {ad.thumbnailUrl || ad.product?.imageUrls?.[0] ? (
                  <img
                    src={ad.thumbnailUrl || ad.product?.imageUrls?.[0]}
                    alt={ad.title || "Ad"}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-4xl bg-gradient-to-br from-indigo-50 to-violet-50">
                    🎬
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20" />

                {/* Top badges */}
                <div className="absolute top-3 left-3 right-3 flex items-center justify-between flex-wrap gap-2">
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold text-white backdrop-blur-sm ${
                    ad.videoStyle === 'AVATAR_SPOKESPERSON' ? 'bg-violet-500/90' :
                    ad.videoStyle === 'PRODUCT_SHOWCASE' ? 'bg-fuchsia-500/90' :
                    'bg-emerald-500/90'
                  }`}>
                    {ad.videoStyle?.replace(/_/g, ' ') || 'AD'}
                  </span>
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold text-white backdrop-blur-sm ${getStatusBadge(ad.status)}`}>
                    {ad.status.replace(/_/g, ' ')}
                  </span>
                  {/* AI Generation Error Indicator */}
                  {(ad.thumbnailUrl?.includes('cdn.shopify.com') || ad.error_message) && (
                    <span
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold text-white backdrop-blur-sm bg-red-500/90 cursor-help"
                      title={ad.error_message || "AI generation failed, using product photo"}
                    >
                      ⚠️ AI FAILED
                    </span>
                  )}
                  {/* AI Provider Badge */}
                  {(ad as any).provider && (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold text-white backdrop-blur-sm cursor-help ${
                        (ad as any).provider === 'gemini' ? 'bg-blue-500/90' :
                        (ad as any).provider === 'flux' ? 'bg-purple-500/90' :
                        (ad as any).provider === 'bria' ? 'bg-orange-500/90' :
                        (ad as any).provider === 'fashn' ? 'bg-pink-500/90' :
                        (ad as any).provider === 'ideogram' ? 'bg-teal-500/90' :
                        'bg-gray-500/90'
                      }`}
                      title={`Generated by ${(ad as any).provider?.toUpperCase()}${(ad as any).generation_duration_ms ? ` in ${((ad as any).generation_duration_ms / 1000).toFixed(1)}s` : ''}`}
                    >
                      {(ad as any).provider?.toUpperCase()}
                    </span>
                  )}
                </div>

                {/* Play button */}
                {ad.videoUrl && (
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="w-14 h-14 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30 hover:scale-110 transition-transform cursor-pointer">
                      <div className="w-0 h-0 border-t-[10px] border-b-[10px] border-l-[16px] border-transparent border-l-white ml-1" />
                    </div>
                  </div>
                )}

                {/* Bottom info */}
                <div className="absolute bottom-3 left-3 right-3">
                  <div className="font-semibold text-white truncate">{ad.product?.title || ad.title || "Untitled"}</div>
                  {ad.concept && <div className="text-white/70 text-xs mt-0.5 truncate">{ad.concept}</div>}
                </div>
              </div>

              {/* Action buttons */}
              <div className="p-3 border-t border-gray-100 bg-gray-50/50">
                <div className="flex gap-2">
                  {activeTab === 'trash' ? (
                    <>
                      <button
                        onClick={() => handleAdAction('restore', ad.id)}
                        className="flex-1 px-3 py-2 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700 transition flex items-center justify-center gap-1.5"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>
                        Restore
                      </button>
                      <button
                        onClick={() => handleAdAction('delete_permanent', ad.id)}
                        className="px-3 py-2 bg-red-100 text-red-600 text-xs font-semibold rounded-lg hover:bg-red-200 transition"
                      >
                        Delete Forever
                      </button>
                    </>
                  ) : activeTab === 'archived' ? (
                    <button
                      onClick={() => handleAdAction('restore', ad.id)}
                      className="flex-1 px-3 py-2 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700 transition flex items-center justify-center gap-1.5"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>
                      Restore
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => handleAdAction('archive', ad.id)}
                        className="flex-1 px-3 py-2 bg-gray-100 text-gray-600 text-xs font-semibold rounded-lg hover:bg-gray-200 transition"
                      >
                        Archive
                      </button>
                      <button
                        onClick={() => handleAdAction('trash', ad.id)}
                        className="px-3 py-2 bg-gray-100 text-gray-500 text-xs font-semibold rounded-lg hover:bg-red-100 hover:text-red-600 transition"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Ad Preview/Edit Modal */}
      {selectedAd && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
            onClick={() => { closeAd(); setIsEditing(false); }}
          />

          {/* Modal */}
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden">
              {/* Close button */}
              <button
                onClick={() => { closeAd(); setIsEditing(false); }}
                className="absolute top-4 right-4 z-10 w-10 h-10 bg-white/90 hover:bg-white rounded-full flex items-center justify-center shadow-lg transition"
              >
                <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>

              <div className="flex flex-col md:flex-row">
                {/* Ad Preview - Left Side */}
                <div className="md:w-1/2 bg-gray-900 relative">
                  <div className="aspect-[9/16] relative">
                    {selectedAd.thumbnailUrl || selectedAd.product?.imageUrls?.[0] ? (
                      <img
                        src={selectedAd.thumbnailUrl || selectedAd.product?.imageUrls?.[0]}
                        alt={selectedAd.title || "Ad"}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-6xl bg-gradient-to-br from-indigo-900 to-violet-900">
                        🎬
                      </div>
                    )}

                    {/* Status overlay */}
                    <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
                      <span className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-white backdrop-blur-sm ${
                        selectedAd.videoStyle === 'AVATAR_SPOKESPERSON' ? 'bg-violet-500/90' :
                        selectedAd.videoStyle === 'PRODUCT_SHOWCASE' ? 'bg-fuchsia-500/90' :
                        'bg-emerald-500/90'
                      }`}>
                        {selectedAd.videoStyle?.replace(/_/g, ' ') || 'AD'}
                      </span>
                      <span className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-white backdrop-blur-sm ${
                        selectedAd.status === 'VIDEO_READY' || selectedAd.status === 'approved' ? 'bg-emerald-500' :
                        selectedAd.status === 'PUBLISHED' ? 'bg-blue-500' :
                        selectedAd.status === 'FAILED' ? 'bg-red-500' :
                        'bg-amber-500'
                      }`}>
                        {selectedAd.status.replace(/_/g, ' ')}
                      </span>
                    </div>

                    {/* Product info overlay */}
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-6">
                      <h3 className="text-white font-bold text-lg">{selectedAd.product?.title || selectedAd.title || "Untitled"}</h3>
                      {selectedAd.product?.price && (
                        <p className="text-white/80 text-sm mt-1">${selectedAd.product.price.toFixed(2)}</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Ad Details - Right Side */}
                <div className="md:w-1/2 p-6 overflow-y-auto max-h-[80vh]">
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-bold text-gray-900">
                      {isEditing ? 'Edit Ad Copy' : 'Ad Preview'}
                    </h2>
                    {!isEditing && (
                      <button
                        onClick={() => setIsEditing(true)}
                        className="px-4 py-2 bg-violet-100 text-violet-700 rounded-lg text-sm font-medium hover:bg-violet-200 transition flex items-center gap-2"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                        Edit
                      </button>
                    )}
                  </div>

                  {isEditing ? (
                    /* Edit Mode */
                    <div className="space-y-5">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Headline</label>
                        <input
                          type="text"
                          value={editedCopy.headline}
                          onChange={(e) => setEditedCopy({ ...editedCopy, headline: e.target.value })}
                          placeholder="Enter headline..."
                          className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                        />
                        <p className="text-xs text-gray-400 mt-1">{editedCopy.headline.length}/40 characters</p>
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Primary Text</label>
                        <textarea
                          value={editedCopy.primaryText}
                          onChange={(e) => setEditedCopy({ ...editedCopy, primaryText: e.target.value })}
                          placeholder="Main ad copy..."
                          rows={4}
                          className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-violet-500 focus:border-transparent resize-none"
                        />
                        <p className="text-xs text-gray-400 mt-1">{editedCopy.primaryText.length}/125 characters recommended</p>
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Description</label>
                        <textarea
                          value={editedCopy.description}
                          onChange={(e) => setEditedCopy({ ...editedCopy, description: e.target.value })}
                          placeholder="Additional description..."
                          rows={2}
                          className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-violet-500 focus:border-transparent resize-none"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">CTA Button</label>
                        <select
                          value={editedCopy.ctaButton}
                          onChange={(e) => setEditedCopy({ ...editedCopy, ctaButton: e.target.value })}
                          className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                        >
                          <option value="Shop Now">Shop Now</option>
                          <option value="Learn More">Learn More</option>
                          <option value="Buy Now">Buy Now</option>
                          <option value="Get Offer">Get Offer</option>
                          <option value="Sign Up">Sign Up</option>
                          <option value="Order Now">Order Now</option>
                          <option value="Get Quote">Get Quote</option>
                        </select>
                      </div>

                      {editFetcher.data?.error && (
                        <div className="bg-red-50 text-red-700 rounded-xl p-3 text-sm">
                          {editFetcher.data.error}
                        </div>
                      )}

                      <div className="flex gap-3 pt-2">
                        <button
                          onClick={handleSaveEdit}
                          disabled={editFetcher.state !== "idle"}
                          className="flex-1 px-6 py-3 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-xl font-semibold hover:from-indigo-600 hover:via-violet-600 hover:to-purple-600 transition shadow-lg shadow-violet-500/25 disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {editFetcher.state !== "idle" ? (
                            <>
                              <svg className="w-4 h-4 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                              </svg>
                              Saving...
                            </>
                          ) : (
                            <>
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                              Save Changes
                            </>
                          )}
                        </button>
                        <button
                          onClick={() => setIsEditing(false)}
                          className="px-6 py-3 bg-gray-100 text-gray-700 rounded-xl font-medium hover:bg-gray-200 transition"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Preview Mode */
                    <div className="space-y-5">
                      {/* Ad Copy Preview */}
                      <div className="bg-gray-50 rounded-xl p-5 space-y-4">
                        {/* Success/Error messages */}
                        {actionSuccess && (
                          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-4">
                            <div className="flex items-center gap-2 text-emerald-700">
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                              <span className="text-sm font-medium">{actionSuccess}</span>
                            </div>
                          </div>
                        )}
                        {actionError && (
                          <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
                            <div className="flex items-center gap-2 text-red-700">
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                              </svg>
                              <span className="text-sm font-medium">Error: {actionError}</span>
                            </div>
                          </div>
                        )}
                        {/* Regenerate button if no ad copy */}
                        {!selectedAd.adCopy?.primaryText && !selectedAd.adCopy?.headline && (
                          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-4">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2 text-amber-700">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                                <span className="text-sm font-medium">No ad copy generated</span>
                              </div>
                              <button
                                onClick={() => {
                                  setIsRegenerating(true);
                                  setActionError(null);
                                  handleAdAction('regenerate_copy', selectedAd.id);
                                }}
                                disabled={isRegenerating}
                                className={`px-3 py-1.5 text-white text-xs font-semibold rounded-lg transition flex items-center gap-2 ${
                                  isRegenerating
                                    ? 'bg-amber-400 cursor-not-allowed'
                                    : 'bg-amber-600 hover:bg-amber-700'
                                }`}
                              >
                                {isRegenerating ? (
                                  <>
                                    <svg className="w-3.5 h-3.5 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg>
                                    Generating...
                                  </>
                                ) : (
                                  'Generate Copy'
                                )}
                              </button>
                            </div>
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Headline</label>
                          <p className="text-gray-900 font-semibold">
                            {selectedAd.adCopy?.headline || <span className="text-gray-400 italic">No headline set</span>}
                          </p>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Primary Text</label>
                          <p className="text-gray-900">
                            {selectedAd.adCopy?.primaryText || selectedAd.script || <span className="text-gray-400 italic">No primary text set</span>}
                          </p>
                        </div>

                        {selectedAd.adCopy?.description && (
                          <div>
                            <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Description</label>
                            <p className="text-gray-700 text-sm">{selectedAd.adCopy.description}</p>
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">CTA Button</label>
                          <span className="inline-block px-4 py-2 bg-violet-600 text-white rounded-lg text-sm font-medium">
                            {selectedAd.adCopy?.ctaButton || 'Shop Now'}
                          </span>
                        </div>
                      </div>

                      {/* Concept/Tone */}
                      {(selectedAd.concept || selectedAd.tone) && (
                        <div className="bg-violet-50 rounded-xl p-4">
                          <h4 className="text-sm font-semibold text-violet-900 mb-2">AI Strategy</h4>
                          {selectedAd.concept && (
                            <p className="text-sm text-violet-700 mb-1"><span className="font-medium">Concept:</span> {selectedAd.concept}</p>
                          )}
                          {selectedAd.tone && (
                            <p className="text-sm text-violet-700"><span className="font-medium">Tone:</span> {selectedAd.tone}</p>
                          )}
                        </div>
                      )}

                      {/* Quick Actions */}
                      <div className="pt-4 border-t border-gray-100">
                        <h4 className="text-sm font-semibold text-gray-700 mb-3">Actions</h4>
                        <div className="flex flex-wrap gap-2">
                          {selectedAd.status !== 'PUBLISHED' && selectedAd.status !== 'in_campaign' && (
                            <button
                              onClick={() => {
                                handleAdAction('publish', selectedAd.id);
                                closeAd();
                              }}
                              className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 transition flex items-center gap-2"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                              Approve & Publish
                            </button>
                          )}
                          <button
                            onClick={() => {
                              handleAdAction('archive', selectedAd.id);
                              closeAd();
                            }}
                            className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-200 transition"
                          >
                            Archive
                          </button>
                          <button
                            onClick={() => {
                              handleAdAction('trash', selectedAd.id);
                              closeAd();
                            }}
                            className="px-4 py-2 bg-red-50 text-red-600 rounded-lg text-sm font-medium hover:bg-red-100 transition"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Performance Chart Component - Interactive multi-metric visualization
type ChartMetric = 'revenue' | 'clicks' | 'purchases' | 'efficiency';

interface ChartDataPoint {
  day: string;
  revenue: number;
  spend: number;
  clicks?: number;
  purchases?: number;
}

function PerformanceChart({ chartData }: { chartData: ChartDataPoint[] }) {
  const [activeMetric, setActiveMetric] = useState<ChartMetric>('revenue');
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);

  // Extended chart data with all metrics
  const extendedData = chartData.map((d, i) => ({
    ...d,
    clicks: d.clicks || [127, 158, 142, 189, 201, 178, 165][i] || 150,
    purchases: d.purchases || [5, 8, 6, 11, 13, 9, 7][i] || 7,
    efficiency: d.revenue / d.spend,
  }));

  // JAIM brand color for all chart bars
  const jaimChartColor = 'from-violet-500 to-indigo-600';

  const metrics: { key: ChartMetric; label: string; description: string; color: string; bgColor: string; format: (v: number) => string }[] = [
    { key: 'revenue', label: 'Revenue', description: 'Money earned', color: jaimChartColor, bgColor: 'bg-violet-500', format: (v) => `$${v}` },
    { key: 'clicks', label: 'Clicks', description: 'Store visits', color: jaimChartColor, bgColor: 'bg-violet-500', format: (v) => v.toString() },
    { key: 'purchases', label: 'Sales', description: 'Orders placed', color: jaimChartColor, bgColor: 'bg-violet-500', format: (v) => v.toString() },
    { key: 'efficiency', label: 'Return', description: 'Per $1 spent', color: jaimChartColor, bgColor: 'bg-violet-500', format: (v) => `$${v.toFixed(1)}` },
  ];

  const currentMetric = metrics.find(m => m.key === activeMetric)!;
  const values = extendedData.map(d => activeMetric === 'efficiency' ? d.efficiency : d[activeMetric as keyof typeof d] as number);
  const maxValue = Math.max(...values);
  const total = values.reduce((a, b) => a + b, 0);
  const avg = total / values.length;

  // Calculate trend (compare last 3 days to first 3 days)
  const firstHalf = values.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
  const secondHalf = values.slice(-3).reduce((a, b) => a + b, 0) / 3;
  const trend = firstHalf > 0 ? ((secondHalf - firstHalf) / firstHalf) * 100 : 0;

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      {/* Header with metric tabs */}
      <div className="p-5 border-b border-gray-100">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-semibold text-gray-900">Daily Performance</h3>
            <p className="text-gray-500 text-sm">Track how your ads perform day by day</p>
          </div>
          <div className="flex items-center gap-2 text-sm">
            {trend >= 0 ? (
              <span className="flex items-center gap-1 px-2.5 py-1 bg-violet-50 text-violet-700 rounded-full font-medium">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                </svg>
                +{trend.toFixed(0)}% this week
              </span>
            ) : (
              <span className="flex items-center gap-1 px-2.5 py-1 bg-red-50 text-red-700 rounded-full font-medium">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 17h8m0 0v-8m0 8l-8-8-4 4-6-6" />
                </svg>
                {trend.toFixed(0)}% this week
              </span>
            )}
          </div>
        </div>

        {/* Metric selector tabs */}
        <div className="flex gap-2">
          {metrics.map((metric) => (
            <button
              key={metric.key}
              onClick={() => setActiveMetric(metric.key)}
              className={`flex-1 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                activeMetric === metric.key
                  ? 'bg-gradient-to-r from-violet-500 to-indigo-600 text-white shadow-lg shadow-violet-500/25'
                  : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
              }`}
            >
              <div className="text-left">
                <div className={activeMetric === metric.key ? 'text-white/80' : 'text-gray-400'}>{metric.description}</div>
                <div className="font-bold">{metric.label}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Chart area */}
      <div className="p-5">
        {/* Summary stats */}
        <div className="flex items-center justify-between mb-6 pb-4 border-b border-gray-100">
          <div>
            <div className="text-sm text-gray-500">Weekly Total</div>
            <div className="text-2xl font-bold text-gray-900">
              {activeMetric === 'efficiency'
                ? `$${avg.toFixed(2)} avg`
                : currentMetric.format(Math.round(total))}
            </div>
          </div>
          <div className="text-right">
            <div className="text-sm text-gray-500">Best Day</div>
            <div className="text-lg font-semibold text-gray-700">
              {extendedData[values.indexOf(maxValue)]?.day} — {currentMetric.format(Math.round(maxValue * 10) / 10)}
            </div>
          </div>
        </div>

        {/* Bar chart */}
        <div className="h-52 flex items-end justify-between gap-3">
          {extendedData.map((item, index) => {
            const value = activeMetric === 'efficiency' ? item.efficiency : item[activeMetric as keyof typeof item] as number;
            const height = maxValue > 0 ? (value / maxValue) * 100 : 0;
            const isHovered = hoveredBar === index;

            return (
              <div
                key={item.day}
                className="flex-1 flex flex-col items-center gap-2 group"
                onMouseEnter={() => setHoveredBar(index)}
                onMouseLeave={() => setHoveredBar(null)}
              >
                {/* Tooltip */}
                <div className={`relative transition-all duration-200 ${isHovered ? 'opacity-100 -translate-y-1' : 'opacity-0'}`}>
                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg whitespace-nowrap shadow-xl z-10">
                    <div className="font-bold">{currentMetric.format(Math.round(value * 100) / 100)}</div>
                    <div className="text-gray-400 text-xs">{item.day}</div>
                    {activeMetric === 'revenue' && (
                      <div className="text-emerald-400 text-xs mt-1">Spend: ${item.spend}</div>
                    )}
                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 rotate-45 w-2 h-2 bg-gray-900"></div>
                  </div>
                </div>

                {/* Bar container */}
                <div className="w-full h-44 flex items-end justify-center">
                  <div
                    className={`w-full max-w-12 rounded-t-xl transition-all duration-300 cursor-pointer relative overflow-hidden ${
                      isHovered ? 'scale-105' : ''
                    }`}
                    style={{ height: `${Math.max(height, 4)}%` }}
                  >
                    {/* Gradient fill */}
                    <div className={`absolute inset-0 bg-gradient-to-t ${currentMetric.color} ${isHovered ? 'opacity-100' : 'opacity-80'}`}></div>
                    {/* Shine effect on hover */}
                    {isHovered && (
                      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent"></div>
                    )}
                    {/* Value label inside tall bars */}
                    {height > 30 && (
                      <div className="absolute inset-x-0 top-2 text-center text-white text-xs font-bold opacity-90">
                        {currentMetric.format(Math.round(value))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Day label */}
                <span className={`text-sm font-medium transition-colors ${isHovered ? 'text-gray-900' : 'text-gray-400'}`}>
                  {item.day}
                </span>
              </div>
            );
          })}
        </div>

        {/* Bottom insights */}
        <div className="mt-6 pt-4 border-t border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <div className={`w-3 h-3 rounded-full bg-gradient-to-r ${currentMetric.color}`}></div>
            Showing {currentMetric.label.toLowerCase()} for the past 7 days
          </div>
          <button className="text-sm text-indigo-600 hover:text-indigo-700 font-medium flex items-center gap-1">
            View detailed report
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

// Analytics Section (placeholder with real counts)
function AnalyticsSection({ totalAds, completedAds }: { totalAds: number; completedAds: number }) {
  // Demo data for visualization - in production, this would come from Meta/TikTok APIs
  const [selectedPeriod, setSelectedPeriod] = useState<'7d' | '30d' | '90d'>('30d');
  const [showTooltip, setShowTooltip] = useState<string | null>(null);

  // Simulated performance data
  const performanceData = {
    '7d': { spent: 280, revenue: 1456, roas: 5.2, clicks: 892, views: 18400, purchases: 34 },
    '30d': { spent: 1200, revenue: 6240, roas: 5.2, clicks: 3840, views: 79200, purchases: 146 },
    '90d': { spent: 3600, revenue: 18720, roas: 5.2, clicks: 11520, views: 237600, purchases: 438 },
  };

  const data = performanceData[selectedPeriod];
  const hasData = totalAds > 0;

  // Chart data (7 points for trend)
  const chartData = [
    { day: 'Mon', revenue: 180, spend: 35, clicks: 127, purchases: 5 },
    { day: 'Tue', revenue: 220, spend: 40, clicks: 158, purchases: 8 },
    { day: 'Wed', revenue: 195, spend: 38, clicks: 142, purchases: 6 },
    { day: 'Thu', revenue: 280, spend: 50, clicks: 189, purchases: 11 },
    { day: 'Fri', revenue: 320, spend: 55, clicks: 201, purchases: 13 },
    { day: 'Sat', revenue: 290, spend: 48, clicks: 178, purchases: 9 },
    { day: 'Sun', revenue: 260, spend: 45, clicks: 165, purchases: 7 },
  ];

  // Helper to explain metrics in plain English
  const MetricExplanation = ({ metric, value, explanation }: { metric: string; value: string; explanation: string }) => (
    <div
      className="relative"
      onMouseEnter={() => setShowTooltip(metric)}
      onMouseLeave={() => setShowTooltip(null)}
    >
      <button className="ml-1 w-4 h-4 rounded-full bg-gray-100 text-gray-400 text-xs hover:bg-indigo-100 hover:text-indigo-600 transition inline-flex items-center justify-center">
        ?
      </button>
      {showTooltip === metric && (
        <div className="absolute z-20 bottom-full left-1/2 transform -translate-x-1/2 mb-2 w-64 p-3 bg-gray-900 text-white text-sm rounded-xl shadow-xl">
          <div className="font-medium mb-1">{metric}: {value}</div>
          <div className="text-gray-300 text-xs">{explanation}</div>
          <div className="absolute bottom-0 left-1/2 transform -translate-x-1/2 translate-y-1/2 rotate-45 w-2 h-2 bg-gray-900"></div>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Period Selector */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">How Your Ads Are Doing</h2>
          <p className="text-gray-500 text-sm">Simple breakdown of your ad performance</p>
        </div>
        <div className="flex bg-gray-100 rounded-xl p-1">
          {(['7d', '30d', '90d'] as const).map((period) => (
            <button
              key={period}
              onClick={() => setSelectedPeriod(period)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                selectedPeriod === period
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {period === '7d' ? 'Last 7 Days' : period === '30d' ? 'Last 30 Days' : 'Last 90 Days'}
            </button>
          ))}
        </div>
      </div>

      {!hasData ? (
        /* Empty State */
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-12 text-center">
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-gray-900 mb-2">No Analytics Yet</h3>
          <p className="text-gray-500 mb-6 max-w-md mx-auto">
            Once you create and publish your first ads, you'll see how they're performing here.
            We'll show you exactly how much money your ads are making.
          </p>
          <div className="flex items-center justify-center gap-4">
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <span className="w-2 h-2 rounded-full bg-gray-300"></span>
              No ads running
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Main Metrics - Plain English */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* The Big Number - What You Earned */}
            <div className="md:col-span-2 bg-gradient-to-br from-violet-600 via-indigo-600 to-purple-700 rounded-2xl p-6 text-white relative overflow-hidden">
              <div className="absolute inset-0 opacity-10">
                <div className="absolute top-0 right-0 w-32 h-32 bg-white rounded-full blur-3xl"></div>
                <div className="absolute bottom-0 left-0 w-24 h-24 bg-white rounded-full blur-2xl"></div>
              </div>
              <div className="relative z-10">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-white/80 text-sm font-medium">Money Made from Ads</span>
                  <MetricExplanation
                    metric="Revenue"
                    value={`$${data.revenue.toLocaleString()}`}
                    explanation="This is the total value of orders that came from people who clicked your ads."
                  />
                </div>
                <div className="text-5xl font-bold mb-2">${data.revenue.toLocaleString()}</div>
                <div className="flex items-center gap-4 text-white/80 text-sm">
                  <span>You spent ${data.spent.toLocaleString()} on ads</span>
                  <span className="px-2 py-1 bg-white/20 rounded-full font-medium">
                    +${(data.revenue - data.spent).toLocaleString()} profit
                  </span>
                </div>
              </div>
            </div>

            {/* Return on Investment */}
            <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-gray-500 text-sm font-medium">For Every $1 You Spend</span>
                <MetricExplanation
                  metric="Return"
                  value={`$${data.roas.toFixed(2)}`}
                  explanation="This shows how much money comes back for every dollar you put into ads. Higher is better!"
                />
              </div>
              <div className="flex items-baseline gap-2 mb-3">
                <span className="text-4xl font-bold text-gray-900">${data.roas.toFixed(2)}</span>
                <span className="text-gray-500">comes back</span>
              </div>
              <div className="p-3 bg-violet-50 rounded-xl border border-violet-100">
                <div className="flex items-center gap-2 text-violet-700 text-sm">
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  <span className="font-medium">Great performance!</span>
                </div>
                <p className="text-violet-600 text-xs mt-1">Anything above $2 back per $1 spent is profitable.</p>
              </div>
            </div>
          </div>

          {/* Interactive Metrics Chart */}
          <PerformanceChart chartData={chartData} />

          {/* Detailed Metrics - Plain English */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-lg bg-blue-100 flex items-center justify-center">
                  <svg className="w-4 h-4 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                </div>
                <span className="text-gray-500 text-xs font-medium">People Who Saw Your Ads</span>
              </div>
              <div className="text-2xl font-bold text-gray-900">{data.views.toLocaleString()}</div>
              <p className="text-gray-400 text-xs mt-1">Times your ads appeared on screen</p>
            </div>

            <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-lg bg-violet-100 flex items-center justify-center">
                  <svg className="w-4 h-4 text-violet-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5M7.188 2.239l.777 2.897M5.136 7.965l-2.898-.777M13.95 4.05l-2.122 2.122m-5.657 5.656l-2.12 2.122" />
                  </svg>
                </div>
                <span className="text-gray-500 text-xs font-medium">People Who Clicked</span>
              </div>
              <div className="text-2xl font-bold text-gray-900">{data.clicks.toLocaleString()}</div>
              <p className="text-gray-400 text-xs mt-1">Visited your store from ads</p>
            </div>

            <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-lg bg-violet-100 flex items-center justify-center">
                  <svg className="w-4 h-4 text-violet-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                </div>
                <span className="text-gray-500 text-xs font-medium">People Who Bought</span>
              </div>
              <div className="text-2xl font-bold text-gray-900">{data.purchases}</div>
              <p className="text-gray-400 text-xs mt-1">Made a purchase from your ads</p>
            </div>

            <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center">
                  <svg className="w-4 h-4 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <span className="text-gray-500 text-xs font-medium">Cost Per Sale</span>
              </div>
              <div className="text-2xl font-bold text-gray-900">${(data.spent / data.purchases).toFixed(2)}</div>
              <p className="text-gray-400 text-xs mt-1">What each new customer costs</p>
            </div>
          </div>

          {/* Insights - What This Means */}
          <div className="bg-gradient-to-br from-indigo-50 via-violet-50 to-purple-50 rounded-2xl p-6 border border-indigo-100">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center flex-shrink-0">
                <svg className="w-5 h-5 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-gray-900 mb-2">What This Means For You</h3>
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="w-5 h-5 rounded-full bg-violet-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <svg className="w-3 h-3 text-violet-600" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    </span>
                    <p className="text-gray-700 text-sm">
                      <strong>Your ads are profitable!</strong> For every $1 you spend, you're getting ${data.roas.toFixed(2)} back.
                      That's a {((data.roas - 1) * 100).toFixed(0)}% return on your investment.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-5 h-5 rounded-full bg-blue-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <svg className="w-3 h-3 text-blue-600" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                      </svg>
                    </span>
                    <p className="text-gray-700 text-sm">
                      <strong>Consider increasing your budget.</strong> With these results, spending more could bring in more sales proportionally.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-5 h-5 rounded-full bg-violet-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <svg className="w-3 h-3 text-violet-600" fill="currentColor" viewBox="0 0 20 20">
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                      </svg>
                    </span>
                    <p className="text-gray-700 text-sm">
                      <strong>{((data.clicks / data.views) * 100).toFixed(1)}% of people who see your ads click on them.</strong>
                      {' '}That's above average! Your ad creative is catching attention.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Autopilot Section - Redesigned for intuitive use by non-marketers
function AutopilotSection({ ads, products, fetcher }: {
  ads: any[];
  products: any[];
  fetcher: ReturnType<typeof useFetcher>;
}) {
  const [autopilotEnabled, setAutopilotEnabled] = useState(true);
  const [previewAd, setPreviewAd] = useState<any>(null);
  const [previewProduct, setPreviewProduct] = useState<any>(null);
  const [selectedProducts, setSelectedProducts] = useState<Set<string>>(new Set());
  const [activeStep, setActiveStep] = useState<number>(1);

  // Calculate stats
  const processingAds = ads.filter(ad =>
    ['DRAFT', 'GENERATING_SCRIPT', 'SCRIPT_READY', 'GENERATING_VIDEO'].includes(ad.status)
  );
  const readyAds = ads.filter(ad => ad.status === 'VIDEO_READY' || ad.status === 'inbox');
  const publishedAds = ads.filter(ad => ad.status === 'PUBLISHED' || ad.status === 'in_campaign');
  const eligibleProducts = products.filter(p => p.imageUrls && p.imageUrls.length > 0);

  // Determine current flow step based on data
  const determineCurrentStep = () => {
    if (eligibleProducts.length === 0) return 1; // Need products
    if (processingAds.length > 0) return 2; // Creating ads
    if (readyAds.length > 0) return 3; // Ready to review
    if (publishedAds.length > 0) return 4; // Published
    return 1; // Default to products
  };

  const currentStep = determineCurrentStep();

  // Top performers - use full ad data for preview
  const topPerformers = publishedAds.slice(0, 3).map((ad, i) => ({
    ...ad,
    roas: (4.5 - i * 0.7).toFixed(1),
    insight: [
      "Strong opening - 73% of viewers watch past 3 seconds",
      "Customer reviews drive 2.1x more purchases",
      "Clear pricing helps shoppers decide faster"
    ][i],
  }));

  // Suggested products with plain English reasons
  const suggestions = eligibleProducts.slice(0, 4).map((product, i) => ({
    ...product,
    reason: [
      "Good photos and description - ready for ads",
      "Products like this often perform well",
      "Popular category with high interest",
      "Great price point for impulse purchases"
    ][i % 4],
    score: [95, 88, 82, 78][i % 4],
  }));

  const handleGenerateAds = (productIds?: string[]) => {
    const formData = new FormData();
    formData.append('action', 'generate-ads');
    if (productIds && productIds.length > 0) {
      formData.append('productIds', JSON.stringify(productIds));
    }
    fetcher.submit(formData, { method: 'post' });
  };

  const handleSelectProduct = (productId: string) => {
    const newSelected = new Set(selectedProducts);
    if (newSelected.has(productId)) {
      newSelected.delete(productId);
    } else {
      newSelected.add(productId);
    }
    setSelectedProducts(newSelected);
  };

  const handleSelectAll = () => {
    if (selectedProducts.size === suggestions.length) {
      setSelectedProducts(new Set());
    } else {
      setSelectedProducts(new Set(suggestions.map(p => p.id)));
    }
  };

  const isGenerating = fetcher.state !== 'idle';

  // Flow step definitions
  const flowSteps = [
    {
      number: 1,
      title: "Your Products",
      description: "Products from your store",
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
        </svg>
      ),
      count: eligibleProducts.length,
    },
    {
      number: 2,
      title: "Creating Ads",
      description: "JAIM generates ads",
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
      ),
      count: processingAds.length,
    },
    {
      number: 3,
      title: "Review & Approve",
      description: "Check before publishing",
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      count: readyAds.length,
    },
    {
      number: 4,
      title: "Live & Earning",
      description: "Ads running on Meta",
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      count: publishedAds.length,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Ad Preview Modal */}
      {previewAd && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-6" onClick={() => setPreviewAd(null)}>
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-gray-900">Ad Preview</h3>
                <p className="text-sm text-gray-500">See how your ad will appear</p>
              </div>
              <button onClick={() => setPreviewAd(null)} className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-700 transition">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="p-6">
              <div className="flex gap-6">
                {/* Ad Visual - Phone mockup */}
                <div className="w-56 flex-shrink-0">
                  <div className="bg-gray-900 rounded-[2rem] p-2 shadow-xl">
                    <div className="bg-white rounded-[1.5rem] overflow-hidden">
                      <div className="aspect-[9/16] bg-gray-100 relative">
                        {previewAd.videoUrl ? (
                          <video src={previewAd.videoUrl} controls className="w-full h-full object-cover" poster={previewAd.thumbnailUrl} />
                        ) : previewAd.thumbnailUrl || previewAd.product?.imageUrls?.[0] ? (
                          <img src={previewAd.thumbnailUrl || previewAd.product?.imageUrls?.[0]} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-indigo-100 to-violet-100">
                            <div className="text-center">
                              <div className="text-4xl mb-2">🎬</div>
                              <p className="text-gray-500 text-sm">Video generating...</p>
                            </div>
                          </div>
                        )}
                        {/* Platform badge */}
                        <div className="absolute top-3 left-3 px-2 py-1 bg-black/50 backdrop-blur-sm rounded-full text-white text-xs font-medium flex items-center gap-1">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 2C6.477 2 2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.879V14.89h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.989C18.343 21.129 22 16.99 22 12c0-5.523-4.477-10-10-10z"/>
                          </svg>
                          Facebook
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Ad Details */}
                <div className="flex-1 min-w-0">
                  <div className="mb-4 flex items-center gap-2">
                    <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                      previewAd.status === 'PUBLISHED' || previewAd.status === 'in_campaign'
                        ? 'bg-violet-100 text-violet-700'
                        : previewAd.status === 'VIDEO_READY' || previewAd.status === 'inbox'
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-amber-100 text-amber-700'
                    }`}>
                      {previewAd.status === 'PUBLISHED' || previewAd.status === 'in_campaign'
                        ? 'Live'
                        : previewAd.status === 'VIDEO_READY' || previewAd.status === 'inbox'
                          ? 'Ready to Publish'
                          : 'Creating...'}
                    </span>
                    {previewAd.roas && (
                      <span className="px-3 py-1 bg-violet-100 text-violet-700 rounded-full text-sm font-medium">
                        Earning ${previewAd.roas} per $1 spent
                      </span>
                    )}
                  </div>

                  <h4 className="text-xl font-bold text-gray-900 mb-4">{previewAd.product?.title || previewAd.title}</h4>

                  {previewAd.adCopy?.headline && (
                    <div className="mb-4 p-4 bg-gray-50 rounded-xl border border-gray-100">
                      <div className="text-xs text-gray-500 uppercase tracking-wide mb-2 font-medium">Ad Headline</div>
                      <div className="text-gray-900 font-semibold text-lg">{previewAd.adCopy.headline}</div>
                    </div>
                  )}

                  {previewAd.adCopy?.primaryText && (
                    <div className="mb-4 p-4 bg-gray-50 rounded-xl border border-gray-100">
                      <div className="text-xs text-gray-500 uppercase tracking-wide mb-2 font-medium">Ad Text</div>
                      <div className="text-gray-700">{previewAd.adCopy.primaryText}</div>
                    </div>
                  )}

                  {previewAd.insight && (
                    <div className="p-4 bg-gradient-to-r from-violet-50 to-indigo-50 rounded-xl border border-violet-100">
                      <div className="flex items-center gap-2 text-violet-700 mb-2">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                        </svg>
                        <span className="font-semibold">Why This Ad Works</span>
                      </div>
                      <p className="text-violet-800">{previewAd.insight}</p>
                    </div>
                  )}

                  {/* Action buttons */}
                  <div className="mt-6 flex gap-3">
                    {(previewAd.status === 'VIDEO_READY' || previewAd.status === 'inbox') && (
                      <>
                        <button className="flex-1 py-3 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition flex items-center justify-center gap-2">
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                          Approve & Publish
                        </button>
                        <button className="px-4 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition">
                          Edit
                        </button>
                      </>
                    )}
                    {(previewAd.status === 'PUBLISHED' || previewAd.status === 'in_campaign') && (
                      <button className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition flex items-center justify-center gap-2">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                        </svg>
                        View Performance
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Product Preview Modal */}
      {previewProduct && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-6" onClick={() => setPreviewProduct(null)}>
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-gray-900">Product Details</h3>
                <p className="text-sm text-gray-500">Review before creating an ad</p>
              </div>
              <button onClick={() => setPreviewProduct(null)} className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-700 transition">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="p-6">
              <div className="flex gap-6">
                {/* Product Images */}
                <div className="w-56 flex-shrink-0 space-y-2">
                  {previewProduct.imageUrls?.slice(0, 3).map((img: string, i: number) => (
                    <div key={i} className={`${i === 0 ? 'aspect-square' : 'aspect-video'} rounded-xl bg-gray-100 overflow-hidden shadow-sm`}>
                      <img src={img} alt="" className="w-full h-full object-cover" />
                    </div>
                  )) || (
                    <div className="aspect-square rounded-xl bg-gradient-to-br from-indigo-50 to-violet-50 flex items-center justify-center">
                      <div className="text-center">
                        <div className="text-4xl mb-2">📦</div>
                        <p className="text-gray-500 text-sm">No image</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Product Details */}
                <div className="flex-1 min-w-0">
                  <h4 className="text-xl font-bold text-gray-900 mb-2">{previewProduct.title}</h4>

                  {previewProduct.price && (
                    <div className="text-2xl font-bold text-indigo-600 mb-4">
                      ${Number(previewProduct.price).toFixed(2)}
                    </div>
                  )}

                  {previewProduct.description && (
                    <div className="mb-4">
                      <div className="text-xs text-gray-500 uppercase tracking-wide mb-2 font-medium">Description</div>
                      <div className="text-gray-700 text-sm line-clamp-4 bg-gray-50 p-3 rounded-lg" dangerouslySetInnerHTML={{ __html: previewProduct.description }} />
                    </div>
                  )}

                  {previewProduct.productType && (
                    <div className="mb-4">
                      <span className="px-3 py-1 bg-gray-100 text-gray-600 rounded-full text-sm">{previewProduct.productType}</span>
                    </div>
                  )}

                  {previewProduct.reason && (
                    <div className="p-4 bg-gradient-to-r from-violet-50 to-purple-50 rounded-xl border border-violet-100 mb-4">
                      <div className="flex items-center gap-2 text-violet-700 mb-2">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                        </svg>
                        <span className="font-semibold">Why JAIM Recommends This</span>
                      </div>
                      <p className="text-violet-800">{previewProduct.reason}</p>
                    </div>
                  )}

                  <button
                    onClick={() => { setPreviewProduct(null); handleGenerateAds([previewProduct.id]); }}
                    disabled={isGenerating}
                    className="w-full py-3 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {isGenerating ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        Creating Ad...
                      </>
                    ) : (
                      <>
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                        </svg>
                        Create Ad for This Product
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* How Autopilot Works - Visual Flow */}
      <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-xl font-bold text-gray-900">How Autopilot Works</h2>
            <p className="text-gray-500 text-sm">JAIM handles your ads in 4 simple steps</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div className={`w-2.5 h-2.5 rounded-full ${autopilotEnabled ? 'bg-emerald-500 animate-pulse' : 'bg-gray-300'}`} />
              <span className="text-sm font-medium text-gray-700">{autopilotEnabled ? 'Autopilot On' : 'Autopilot Off'}</span>
            </div>
            <button
              onClick={() => setAutopilotEnabled(!autopilotEnabled)}
              className={`relative w-14 h-8 rounded-full transition-colors ${
                autopilotEnabled ? 'bg-emerald-500' : 'bg-gray-300'
              }`}
            >
              <div className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow-md transition-all ${
                autopilotEnabled ? 'left-7' : 'left-1'
              }`} />
            </button>
          </div>
        </div>

        {/* Flow Steps */}
        <div className="relative">
          {/* Connection line */}
          <div className="absolute top-10 left-0 right-0 h-0.5 bg-gray-200 hidden md:block" style={{ left: '12.5%', right: '12.5%' }} />
          <div className="absolute top-10 left-0 h-0.5 bg-indigo-500 hidden md:block transition-all duration-500" style={{
            left: '12.5%',
            width: `${Math.min((currentStep - 1) * 25, 75)}%`
          }} />

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {flowSteps.map((step, index) => {
              const isActive = step.number === currentStep;
              const isCompleted = step.number < currentStep || (step.number === currentStep && step.count > 0);
              const isPending = step.number > currentStep;

              return (
                <button
                  key={step.number}
                  onClick={() => setActiveStep(step.number)}
                  className={`relative p-4 rounded-xl border-2 transition-all text-left ${
                    isActive
                      ? 'border-indigo-500 bg-indigo-50 shadow-lg shadow-indigo-100'
                      : isCompleted
                        ? 'border-violet-200 bg-violet-50'
                        : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  {/* Step number badge */}
                  <div className={`absolute -top-3 left-4 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                    isActive
                      ? 'bg-indigo-500 text-white'
                      : isCompleted
                        ? 'bg-violet-500 text-white'
                        : 'bg-gray-200 text-gray-500'
                  }`}>
                    {isCompleted && step.number < currentStep ? (
                      <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    ) : step.number}
                  </div>

                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${
                    isActive
                      ? 'bg-indigo-100 text-indigo-600'
                      : isCompleted
                        ? 'bg-violet-100 text-violet-600'
                        : 'bg-gray-100 text-gray-400'
                  }`}>
                    {step.number === 2 && processingAds.length > 0 ? (
                      <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                    ) : step.icon}
                  </div>

                  <h3 className={`font-semibold mb-1 ${isActive ? 'text-indigo-900' : isCompleted ? 'text-violet-900' : 'text-gray-900'}`}>
                    {step.title}
                  </h3>
                  <p className={`text-sm ${isActive ? 'text-indigo-600' : isCompleted ? 'text-violet-600' : 'text-gray-500'}`}>
                    {step.description}
                  </p>

                  {/* Count badge */}
                  {step.count > 0 && (
                    <div className={`absolute -top-2 -right-2 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shadow-lg ${
                      isActive
                        ? 'bg-indigo-500 text-white'
                        : isCompleted
                          ? 'bg-violet-500 text-white'
                          : 'bg-gray-400 text-white'
                    }`}>
                      {step.count}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Context-Aware Action Area - Changes based on current step */}
      {currentStep === 1 && eligibleProducts.length === 0 && (
        /* Empty State - No Products */
        <div className="bg-gradient-to-br from-indigo-50 via-violet-50 to-purple-50 rounded-2xl p-8 border border-indigo-100 text-center">
          <div className="w-16 h-16 rounded-2xl bg-indigo-100 flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-gray-900 mb-2">Let's Get Started!</h3>
          <p className="text-gray-600 mb-6 max-w-md mx-auto">
            First, sync your products from Shopify. JAIM will analyze them and recommend the best ones for ads.
          </p>
          <button
            onClick={() => {
              const formData = new FormData();
              formData.append('action', 'sync-products');
              fetcher.submit(formData, { method: 'post' });
            }}
            disabled={isGenerating}
            className="px-6 py-3 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition disabled:opacity-50 flex items-center gap-2 mx-auto"
          >
            {isGenerating ? (
              <>
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Syncing Products...
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                Sync Products from Shopify
              </>
            )}
          </button>
        </div>
      )}

      {currentStep === 2 && processingAds.length > 0 && (
        /* Generating Ads - Progress View */
        <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
          <div className="flex items-center gap-4 mb-6">
            <div className="w-12 h-12 rounded-xl bg-amber-100 flex items-center justify-center">
              <div className="w-6 h-6 border-3 border-amber-600 border-t-transparent rounded-full animate-spin" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900">Creating Your Ads</h3>
              <p className="text-gray-500">JAIM is generating {processingAds.length} ad{processingAds.length !== 1 ? 's' : ''} for you</p>
            </div>
          </div>

          <div className="space-y-3">
            {processingAds.slice(0, 3).map((ad, index) => (
              <div key={ad.id} className="flex items-center gap-4 p-4 bg-amber-50 rounded-xl border border-amber-100">
                <div className="w-12 h-12 rounded-lg bg-amber-100 overflow-hidden flex-shrink-0">
                  {ad.product?.imageUrls?.[0] ? (
                    <img src={ad.product.imageUrls[0]} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xl bg-gradient-to-br from-amber-50 to-orange-50">📦</div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 truncate">{ad.product?.title || ad.title}</p>
                  <p className="text-sm text-amber-600">
                    {ad.status === 'DRAFT' && 'Starting...'}
                    {ad.status === 'GENERATING_SCRIPT' && 'Writing ad copy...'}
                    {ad.status === 'SCRIPT_READY' && 'Creating video...'}
                    {ad.status === 'GENERATING_VIDEO' && 'Almost done...'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className="w-2 h-2 bg-amber-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-2 h-2 bg-amber-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-2 h-2 bg-amber-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 p-4 bg-blue-50 rounded-xl border border-blue-100">
            <div className="flex items-start gap-3">
              <svg className="w-5 h-5 text-blue-500 mt-0.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
              </svg>
              <div>
                <p className="text-blue-900 font-medium">This usually takes 1-2 minutes</p>
                <p className="text-blue-700 text-sm">JAIM is writing copy, selecting the best images, and creating your ad. You can leave this page - we'll notify you when it's ready.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {currentStep === 3 && readyAds.length > 0 && (
        /* Ready to Review */
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100 bg-gradient-to-r from-indigo-50 to-violet-50">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-900 flex items-center gap-2">
                  <span className="w-2 h-2 bg-indigo-500 rounded-full animate-pulse" />
                  {readyAds.length} Ad{readyAds.length !== 1 ? 's' : ''} Ready for Review
                </h3>
                <p className="text-gray-600 text-sm">Check them out and approve to go live</p>
              </div>
              <button className="px-4 py-2 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 transition text-sm">
                Approve All
              </button>
            </div>
          </div>
          <div className="divide-y divide-gray-100">
            {readyAds.slice(0, 3).map((ad) => (
              <div key={ad.id} className="p-4 hover:bg-gray-50 transition">
                <div className="flex gap-4">
                  <button
                    onClick={() => setPreviewAd(ad)}
                    className="w-20 h-28 rounded-xl bg-gray-100 overflow-hidden flex-shrink-0 relative group shadow-sm"
                  >
                    {ad.thumbnailUrl || ad.product?.imageUrls?.[0] ? (
                      <img src={ad.thumbnailUrl || ad.product?.imageUrls?.[0]} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-indigo-50 to-violet-50 text-2xl">🎬</div>
                    )}
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                      <svg className="w-8 h-8 text-white" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clipRule="evenodd" />
                      </svg>
                    </div>
                  </button>
                  <div className="flex-1 min-w-0">
                    <button onClick={() => setPreviewAd(ad)} className="font-semibold text-gray-900 hover:text-indigo-600 transition text-left mb-2 block">
                      {ad.product?.title || ad.title}
                    </button>
                    {ad.adCopy?.headline && (
                      <p className="text-gray-600 text-sm mb-3 line-clamp-2">"{ad.adCopy.headline}"</p>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setPreviewAd(ad)}
                        className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition"
                      >
                        Preview & Approve
                      </button>
                      <button className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-200 transition">
                        Edit
                      </button>
                      <button className="px-3 py-1.5 text-gray-400 hover:text-red-500 rounded-lg text-sm font-medium transition">
                        Skip
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Product Selection & Generation */}
      {eligibleProducts.length > 0 && (currentStep === 1 || (currentStep !== 2 && processingAds.length === 0)) && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-900">Select Products for Ads</h3>
                <p className="text-gray-500 text-sm">Choose which products you want to advertise</p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={handleSelectAll}
                  className="text-sm text-indigo-600 hover:text-indigo-700 font-medium"
                >
                  {selectedProducts.size === suggestions.length ? 'Deselect All' : 'Select All'}
                </button>
                <button
                  onClick={() => handleGenerateAds(Array.from(selectedProducts))}
                  disabled={isGenerating || selectedProducts.size === 0}
                  className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {isGenerating ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                      </svg>
                      Create {selectedProducts.size > 0 ? selectedProducts.size : ''} Ad{selectedProducts.size !== 1 ? 's' : ''}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="divide-y divide-gray-100">
            {suggestions.map((product) => {
              const isSelected = selectedProducts.has(product.id);
              return (
                <div
                  key={product.id}
                  className={`p-4 transition cursor-pointer ${isSelected ? 'bg-indigo-50' : 'hover:bg-gray-50'}`}
                  onClick={() => handleSelectProduct(product.id)}
                >
                  <div className="flex gap-4">
                    {/* Checkbox */}
                    <div className="flex items-start pt-1">
                      <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition ${
                        isSelected ? 'bg-indigo-600 border-indigo-600' : 'border-gray-300'
                      }`}>
                        {isSelected && (
                          <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        )}
                      </div>
                    </div>

                    {/* Product image */}
                    <button
                      onClick={(e) => { e.stopPropagation(); setPreviewProduct(product); }}
                      className="w-16 h-16 rounded-xl bg-gray-100 overflow-hidden flex-shrink-0 relative group"
                    >
                      {product.imageUrls?.[0] ? (
                        <img src={product.imageUrls[0]} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100 text-xl">📦</div>
                      )}
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                        <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                      </div>
                    </button>

                    {/* Product info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between mb-1">
                        <button
                          onClick={(e) => { e.stopPropagation(); setPreviewProduct(product); }}
                          className="font-medium text-gray-900 hover:text-indigo-600 transition text-left"
                        >
                          {product.title}
                        </button>
                        {product.price && (
                          <span className="text-gray-900 font-semibold">${Number(product.price).toFixed(2)}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <div className="w-16 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-violet-500 rounded-full"
                              style={{ width: `${product.score}%` }}
                            />
                          </div>
                          <span className="text-xs text-gray-500 font-medium">{product.score}%</span>
                        </div>
                        <span className="text-sm text-gray-500">{product.reason}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {eligibleProducts.length > 4 && (
            <div className="px-6 py-4 border-t border-gray-100 bg-gray-50">
              <button className="text-indigo-600 hover:text-indigo-700 font-medium text-sm flex items-center gap-1">
                View all {eligibleProducts.length} products
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Top Performers Section */}
      {publishedAds.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100">
            <h3 className="font-bold text-gray-900">Your Best Performing Ads</h3>
            <p className="text-gray-500 text-sm">Learn what's working so JAIM can make more like these</p>
          </div>

          <div className="divide-y divide-gray-100">
            {topPerformers.map((ad) => (
              <div key={ad.id} className="p-4 hover:bg-gray-50 transition">
                <div className="flex gap-4">
                  <button
                    onClick={() => setPreviewAd(ad)}
                    className="w-16 h-24 rounded-xl bg-gray-100 overflow-hidden flex-shrink-0 relative group shadow-sm"
                  >
                    {ad.thumbnailUrl || ad.product?.imageUrls?.[0] ? (
                      <img src={ad.thumbnailUrl || ad.product?.imageUrls?.[0]} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-violet-50 to-indigo-50 text-xl">🎬</div>
                    )}
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                      <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    </div>
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-2">
                      <button onClick={() => setPreviewAd(ad)} className="font-medium text-gray-900 hover:text-indigo-600 transition text-left">
                        {ad.product?.title || ad.title}
                      </button>
                      <span className="px-3 py-1 bg-violet-100 text-violet-700 rounded-full text-sm font-medium">
                        ${ad.roas} back per $1 spent
                      </span>
                    </div>
                    <div className="p-3 bg-gradient-to-r from-violet-50 to-indigo-50 rounded-lg border border-violet-100">
                      <div className="flex items-center gap-2 text-violet-700">
                        <svg className="w-4 h-4 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                        </svg>
                        <span className="text-sm font-medium">{ad.insight}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Help Section */}
      <div className="bg-gradient-to-br from-slate-50 to-gray-50 rounded-2xl p-6 border border-gray-200">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center flex-shrink-0">
            <svg className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <h3 className="font-semibold text-gray-900 mb-1">How does Autopilot work?</h3>
            <p className="text-gray-600 text-sm leading-relaxed">
              When Autopilot is on, JAIM automatically creates ads for your best products every day.
              You'll always get to review and approve ads before they go live - nothing gets published without your OK.
              The more ads you approve, the better JAIM learns what works for your store.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

// Settings Section
function SettingsSection({
  store,
  metaConnection
}: {
  store: { id: string; shopifyDomain: string; shopName: string; seasonalDays: boolean };
  metaConnection: { id: string; adAccountName: string; pageName: string; tokenExpiresAt: string; isActive: boolean } | null;
}) {
  const [showAddStore, setShowAddStore] = useState(false);
  const [shopDomain, setShopDomain] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [seasonalDays, setSeasonalDays] = useState(store.seasonalDays);
  const seasonalFetcher = useFetcher();

  const storeInitials = store.shopName
    ? store.shopName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
    : store.shopifyDomain.slice(0, 2).toUpperCase();

  const isTokenExpiring = metaConnection?.tokenExpiresAt
    ? new Date(metaConnection.tokenExpiresAt).getTime() - Date.now() < 7 * 24 * 60 * 60 * 1000 // 7 days
    : false;

  const handleAddStore = () => {
    if (!shopDomain.trim()) return;
    setIsConnecting(true);
    // Clean up the domain - add .myshopify.com if not present
    let domain = shopDomain.trim().toLowerCase();
    if (!domain.includes('.myshopify.com')) {
      domain = domain.replace('.myshopify.com', '') + '.myshopify.com';
    }
    window.location.href = `/auth/shopify?shop=${encodeURIComponent(domain)}`;
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Add Store Modal */}
      {showAddStore && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md mx-4 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">Add Shopify Store</h3>
              <button
                onClick={() => setShowAddStore(false)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <p className="text-sm text-gray-500 mb-4">
              Enter your Shopify store domain to connect another store.
            </p>
            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">Store Domain</label>
              <div className="flex items-center">
                <input
                  type="text"
                  value={shopDomain}
                  onChange={(e) => setShopDomain(e.target.value)}
                  placeholder="your-store"
                  className="flex-1 px-4 py-2.5 border border-gray-300 rounded-l-lg focus:ring-2 focus:ring-violet-500 focus:border-violet-500 outline-none text-gray-900"
                  onKeyDown={(e) => e.key === 'Enter' && handleAddStore()}
                />
                <span className="px-3 py-2.5 bg-gray-100 border border-l-0 border-gray-300 rounded-r-lg text-gray-500 text-sm">
                  .myshopify.com
                </span>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowAddStore(false)}
                className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleAddStore}
                disabled={!shopDomain.trim() || isConnecting}
                className="flex-1 px-4 py-2.5 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isConnecting ? 'Connecting...' : 'Connect Store'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shopify Connection */}
      <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-gray-900">Shopify Connection</h3>
          <button
            onClick={() => setShowAddStore(true)}
            className="text-sm text-violet-600 hover:text-violet-700 font-medium"
          >
            + Add Store
          </button>
        </div>
        <div className="flex items-center justify-between p-4 bg-gray-50 rounded-xl border border-gray-100">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center">
              <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                <path d="M15.337 3.415c-.193-.017-.39-.017-.584-.017-2.18 0-3.89 1.695-4.493 3.322H8.185c-.228 0-.426.16-.474.386l-.277 1.358a.488.488 0 00.474.588h1.747l-1.747 8.73a.488.488 0 00.474.588h1.84a.488.488 0 00.474-.386l1.747-8.932h2.343a.488.488 0 00.474-.588l-.277-1.358a.488.488 0 00-.474-.386h-2.059c.339-.965.976-1.626 1.777-1.626.193 0 .39.017.584.051a.488.488 0 00.537-.353l.277-1.358a.488.488 0 00-.29-.558 3.78 3.78 0 00-.943-.137z"/>
              </svg>
            </div>
            <div>
              <div className="font-medium text-gray-900">{store.shopifyDomain}</div>
              <div className="text-sm text-violet-600 flex items-center gap-2">
                <span className="w-2 h-2 bg-violet-500 rounded-full animate-pulse"></span>
                Connected
              </div>
            </div>
          </div>
          <span className="px-3 py-1 bg-violet-50 text-violet-700 rounded-full text-sm font-medium border border-violet-100">
            Active
          </span>
        </div>
      </div>

      {/* Meta/Facebook Connection */}
      <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-semibold text-gray-900">Meta Ads Connection</h3>
            <p className="text-sm text-gray-500">Connect to publish ads to Facebook & Instagram</p>
          </div>
        </div>

        {metaConnection ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-blue-50 rounded-xl border border-blue-100">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center">
                  <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2C6.477 2 2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.879V14.89h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.989C18.343 21.129 22 16.99 22 12c0-5.523-4.477-10-10-10z"/>
                  </svg>
                </div>
                <div>
                  <div className="font-medium text-gray-900">{metaConnection.adAccountName || 'Ad Account Connected'}</div>
                  {metaConnection.pageName && (
                    <div className="text-sm text-gray-500">Page: {metaConnection.pageName}</div>
                  )}
                  <div className={`text-sm flex items-center gap-2 ${metaConnection.isActive ? 'text-emerald-600' : 'text-gray-500'}`}>
                    <span className={`w-2 h-2 rounded-full ${metaConnection.isActive ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`}></span>
                    {metaConnection.isActive ? 'Connected' : 'Inactive'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {isTokenExpiring && (
                  <span className="px-3 py-1 bg-amber-50 text-amber-700 rounded-full text-xs font-medium border border-amber-100">
                    Token expiring soon
                  </span>
                )}
                <a
                  href="/auth/meta"
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition"
                >
                  Reconnect
                </a>
              </div>
            </div>

            {/* Connected platforms */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-blue-700 flex items-center justify-center">
                  <span className="text-white text-xs font-bold">f</span>
                </div>
                <div>
                  <div className="text-sm font-medium text-gray-900">Facebook</div>
                  <div className="text-xs text-emerald-600">Ready</div>
                </div>
              </div>
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500 via-pink-500 to-orange-400 flex items-center justify-center">
                  <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073z"/>
                  </svg>
                </div>
                <div>
                  <div className="text-sm font-medium text-gray-900">Instagram</div>
                  <div className="text-xs text-emerald-600">Ready</div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-6 bg-gray-50 rounded-xl border border-gray-200 border-dashed text-center">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-600 mx-auto mb-4 flex items-center justify-center">
              <svg className="w-8 h-8 text-white" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.477 2 2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.879V14.89h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.989C18.343 21.129 22 16.99 22 12c0-5.523-4.477-10-10-10z"/>
              </svg>
            </div>
            <h4 className="font-semibold text-gray-900 mb-2">Connect Meta Ads</h4>
            <p className="text-sm text-gray-500 mb-4">
              Link your Meta Business account to publish ads directly to Facebook and Instagram
            </p>
            <a
              href="/auth/meta"
              className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 transition shadow-lg shadow-blue-200"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.477 2 2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.879V14.89h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.989C18.343 21.129 22 16.99 22 12c0-5.523-4.477-10-10-10z"/>
              </svg>
              Connect Meta Account
            </a>
          </div>
        )}
      </div>

      {/* TikTok Connection (Coming Soon) */}
      <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm opacity-75">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-semibold text-gray-900">TikTok Ads Connection</h3>
            <p className="text-sm text-gray-500">Connect to publish ads to TikTok</p>
          </div>
          <span className="px-3 py-1 bg-gray-100 text-gray-600 rounded-full text-xs font-medium">
            Coming Soon
          </span>
        </div>
        <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-black flex items-center justify-center">
            <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-5.2 1.74 2.89 2.89 0 012.31-4.64 2.93 2.93 0 01.88.13V9.4a6.84 6.84 0 00-1-.05A6.33 6.33 0 005 20.1a6.34 6.34 0 0010.86-4.43v-7a8.16 8.16 0 004.77 1.52v-3.4a4.85 4.85 0 01-1-.1z"/>
            </svg>
          </div>
          <div className="flex-1">
            <div className="font-medium text-gray-500">TikTok for Business</div>
            <div className="text-sm text-gray-400">Available soon</div>
          </div>
        </div>
      </div>

      {/* Ad Generation Settings */}
      <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
        <h3 className="font-semibold text-gray-900 mb-4">Ad Generation Settings</h3>
        <div className="space-y-4">
          {/* Seasonal Days Toggle */}
          <div className="flex items-center justify-between p-4 bg-gray-50 rounded-xl border border-gray-100">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </div>
              <div>
                <div className="font-medium text-gray-900">Seasonal Days</div>
                <div className="text-sm text-gray-500">
                  Auto-theme ads for upcoming holidays (Valentine's, Mother's Day, Black Friday, etc.)
                </div>
              </div>
            </div>
            <button
              onClick={() => {
                const newValue = !seasonalDays;
                setSeasonalDays(newValue);
                seasonalFetcher.submit(
                  { action: "update-seasonal-days", enabled: newValue ? "true" : "false" },
                  { method: "POST", action: "/api/autopilot/settings" }
                );
              }}
              className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-violet-500 focus:ring-offset-2 ${
                seasonalDays ? 'bg-violet-600' : 'bg-gray-200'
              }`}
              role="switch"
              aria-checked={seasonalDays}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  seasonalDays ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Store Details */}
      <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
        <h3 className="font-semibold text-gray-900 mb-4">Store Details</h3>
        <div className="space-y-3">
          <div>
            <label className="text-sm font-medium text-gray-500 mb-1 block">Store Name</label>
            <div className="px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-gray-900">
              {store.shopName}
            </div>
          </div>
          <div>
            <label className="text-sm font-medium text-gray-500 mb-1 block">Shopify Domain</label>
            <div className="px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-gray-900">
              {store.shopifyDomain}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Campaigns Section - Meta Connection & Campaign Management
// Countries for targeting - comprehensive list
const campaignCountries = [
  { code: "US", name: "United States", region: "North America" },
  { code: "CA", name: "Canada", region: "North America" },
  { code: "MX", name: "Mexico", region: "North America" },
  { code: "GB", name: "United Kingdom", region: "Europe" },
  { code: "DE", name: "Germany", region: "Europe" },
  { code: "FR", name: "France", region: "Europe" },
  { code: "IT", name: "Italy", region: "Europe" },
  { code: "ES", name: "Spain", region: "Europe" },
  { code: "NL", name: "Netherlands", region: "Europe" },
  { code: "BE", name: "Belgium", region: "Europe" },
  { code: "AT", name: "Austria", region: "Europe" },
  { code: "CH", name: "Switzerland", region: "Europe" },
  { code: "SE", name: "Sweden", region: "Europe" },
  { code: "NO", name: "Norway", region: "Europe" },
  { code: "DK", name: "Denmark", region: "Europe" },
  { code: "FI", name: "Finland", region: "Europe" },
  { code: "IE", name: "Ireland", region: "Europe" },
  { code: "PT", name: "Portugal", region: "Europe" },
  { code: "PL", name: "Poland", region: "Europe" },
  { code: "AU", name: "Australia", region: "Asia Pacific" },
  { code: "NZ", name: "New Zealand", region: "Asia Pacific" },
  { code: "JP", name: "Japan", region: "Asia Pacific" },
  { code: "KR", name: "South Korea", region: "Asia Pacific" },
  { code: "SG", name: "Singapore", region: "Asia Pacific" },
  { code: "MY", name: "Malaysia", region: "Asia Pacific" },
  { code: "TH", name: "Thailand", region: "Asia Pacific" },
  { code: "PH", name: "Philippines", region: "Asia Pacific" },
  { code: "IN", name: "India", region: "Asia Pacific" },
  { code: "AE", name: "United Arab Emirates", region: "Middle East" },
  { code: "SA", name: "Saudi Arabia", region: "Middle East" },
  { code: "IL", name: "Israel", region: "Middle East" },
  { code: "BR", name: "Brazil", region: "Latin America" },
  { code: "AR", name: "Argentina", region: "Latin America" },
  { code: "CL", name: "Chile", region: "Latin America" },
  { code: "CO", name: "Colombia", region: "Latin America" },
  { code: "ZA", name: "South Africa", region: "Africa" },
  { code: "NG", name: "Nigeria", region: "Africa" },
  { code: "EG", name: "Egypt", region: "Africa" },
];

const campaignRegions = ["North America", "Europe", "Asia Pacific", "Middle East", "Latin America", "Africa"];

function CampaignsSection({
  metaConnection,
  storeId
}: {
  metaConnection: { id: string; adAccountName: string; pageName: string; tokenExpiresAt: string; isActive: boolean } | null;
  storeId: string;
}) {
  const fetcher = useFetcher();
  const campaignsFetcher = useFetcher();
  const actionFetcher = useFetcher();
  const [showModal, setShowModal] = useState(false);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [expandedCampaign, setExpandedCampaign] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<any>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  // Wizard state
  const [currentStep, setCurrentStep] = useState(1);
  const [campaignName, setCampaignName] = useState("");
  const [objective, setObjective] = useState("OUTCOME_TRAFFIC");
  const [dailyBudget, setDailyBudget] = useState("10");
  const [targetingType, setTargetingType] = useState("worldwide");
  const [selectedCountries, setSelectedCountries] = useState<string[]>([]);
  const [ageMin, setAgeMin] = useState("18");
  const [ageMax, setAgeMax] = useState("65");
  const [gender, setGender] = useState("All");
  const [countrySearch, setCountrySearch] = useState("");
  const [expandedRegion, setExpandedRegion] = useState<string | null>(null);

  const isLoading = fetcher.state !== "idle";

  // Fetch campaigns on mount
  useEffect(() => {
    campaignsFetcher.load("/api/campaigns");
  }, []);

  // Update campaigns when fetched
  useEffect(() => {
    if (campaignsFetcher.data?.campaigns) {
      setCampaigns(campaignsFetcher.data.campaigns);
    }
  }, [campaignsFetcher.data]);

  // Handle form submission result
  useEffect(() => {
    if (fetcher.data && fetcher.state === "idle") {
      if (fetcher.data.success) {
        setLastCreated(fetcher.data);
        setShowModal(false);
        resetWizard();
        // Refresh campaigns list
        campaignsFetcher.load("/api/campaigns");
        // Auto-expand the new campaign
        if (fetcher.data.campaignId) {
          setExpandedCampaign(fetcher.data.campaignId);
        }
      }
    }
  }, [fetcher.data, fetcher.state]);

  // Handle action results (pause/delete)
  useEffect(() => {
    if (actionFetcher.data && actionFetcher.state === "idle") {
      if (actionFetcher.data.success) {
        // Refresh campaigns list
        campaignsFetcher.load("/api/campaigns");
        setConfirmDelete(null);
      }
    }
  }, [actionFetcher.data, actionFetcher.state]);

  const handlePauseCampaign = (campaignId: string) => {
    actionFetcher.submit(
      { _action: "update_campaign", campaign_id: campaignId, status: "PAUSED" },
      { method: "post", action: "/api/campaigns" }
    );
  };

  const handleResumeCampaign = (campaignId: string) => {
    actionFetcher.submit(
      { _action: "update_campaign", campaign_id: campaignId, status: "ACTIVE" },
      { method: "post", action: "/api/campaigns" }
    );
  };

  const handleDeleteCampaign = (campaignId: string) => {
    actionFetcher.submit(
      { _action: "delete_campaign", campaign_id: campaignId },
      { method: "post", action: "/api/campaigns" }
    );
  };

  // Filter countries
  const filteredCountries = campaignCountries.filter(c =>
    c.name.toLowerCase().includes(countrySearch.toLowerCase()) ||
    c.code.toLowerCase().includes(countrySearch.toLowerCase())
  );

  const groupedCountries = campaignRegions.reduce((acc, region) => {
    const regionCountries = filteredCountries.filter(c => c.region === region);
    if (regionCountries.length > 0) acc[region] = regionCountries;
    return acc;
  }, {} as Record<string, typeof campaignCountries>);

  const toggleCountry = (code: string) => {
    setSelectedCountries(prev =>
      prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]
    );
  };

  const resetWizard = () => {
    setCurrentStep(1);
    setCampaignName("");
    setObjective("OUTCOME_TRAFFIC");
    setDailyBudget("10");
    setTargetingType("worldwide");
    setSelectedCountries([]);
    setAgeMin("18");
    setAgeMax("65");
    setGender("All");
    setCountrySearch("");
  };

  const openModal = () => {
    resetWizard();
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    resetWizard();
  };

  // Campaign objectives
  const objectives = [
    { value: 'OUTCOME_SALES', label: 'Sales & Conversions', description: 'Optimize for purchases', icon: 'cart' },
    { value: 'OUTCOME_TRAFFIC', label: 'Website Traffic', description: 'Drive visitors to your site', icon: 'cursor' },
    { value: 'OUTCOME_AWARENESS', label: 'Brand Awareness', description: 'Reach new audiences', icon: 'eye' },
  ];

  const canProceed = currentStep === 1 ? campaignName.trim().length > 0 : true;

  // If not connected to Meta
  if (!metaConnection) {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 text-center">
          <div className="w-20 h-20 bg-gradient-to-br from-blue-500 to-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-lg shadow-blue-200">
            <svg className="w-10 h-10 text-white" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 2C6.477 2 2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.879V14.89h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.989C18.343 21.129 22 16.99 22 12c0-5.523-4.477-10-10-10z"/>
            </svg>
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-3">Connect Meta Ads</h2>
          <p className="text-gray-600 mb-8 max-w-md mx-auto">
            Connect your Meta (Facebook/Instagram) ad account to create and manage campaigns directly from JAIM.
          </p>
          <a
            href="/auth/meta"
            className="inline-flex items-center gap-3 px-8 py-4 bg-blue-600 text-white rounded-xl font-semibold text-lg hover:bg-blue-700 transition shadow-lg shadow-blue-200"
          >
            <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 2C6.477 2 2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.879V14.89h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.989C18.343 21.129 22 16.99 22 12c0-5.523-4.477-10-10-10z"/>
            </svg>
            Connect Meta Account
          </a>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Main Content - Always visible */}
      <div className="space-y-6">
        {/* Success banner after creating campaign */}
        {lastCreated && (
          <div className="bg-gradient-to-r from-emerald-50 to-teal-50 rounded-2xl p-4 border border-emerald-200 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <div>
                <p className="font-semibold text-emerald-900">Campaign "{lastCreated.campaignName}" created!</p>
                <p className="text-sm text-emerald-700">{lastCreated.adSetsCreated} ad sets • {lastCreated.adsQueued} ads queued</p>
              </div>
            </div>
            <button onClick={() => setLastCreated(null)} className="text-emerald-600 hover:text-emerald-800">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Connection Status */}
        <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center">
                <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C6.477 2 2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.879V14.89h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.989C18.343 21.129 22 16.99 22 12c0-5.523-4.477-10-10-10z"/>
                </svg>
              </div>
              <div>
                <div className="font-semibold text-gray-900">{metaConnection.adAccountName || 'Meta Ads Connected'}</div>
                <div className="text-sm text-emerald-600 flex items-center gap-2">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></span>
                  Connected
                </div>
              </div>
            </div>
            <button
              onClick={openModal}
              className="px-4 py-2 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-lg font-medium hover:from-indigo-600 hover:via-violet-600 hover:to-purple-600 transition flex items-center gap-2 shadow-lg shadow-violet-500/25"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              New Campaign
            </button>
          </div>
        </div>

        {/* Campaigns List */}
        {campaigns.length === 0 ? (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-12 text-center">
            <div className="w-20 h-20 bg-violet-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-10 h-10 text-violet-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">No Campaigns Yet</h2>
            <p className="text-gray-600 mb-6 max-w-md mx-auto">
              Create your first campaign to start running AI-powered ads on Meta.
            </p>
            <button
              onClick={openModal}
              className="px-6 py-3 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-xl font-semibold hover:from-indigo-600 hover:via-violet-600 hover:to-purple-600 transition shadow-lg shadow-violet-500/25"
            >
              Create Your First Campaign
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {campaigns.map((campaign: any) => (
              <div key={campaign.id} className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                <div
                  className="p-6 cursor-pointer hover:bg-gray-50 transition"
                  onClick={() => setExpandedCampaign(expandedCampaign === campaign.id ? null : campaign.id)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center">
                        <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
                        </svg>
                      </div>
                      <div>
                        <h3 className="text-lg font-semibold text-gray-900">{campaign.name}</h3>
                        <p className="text-sm text-gray-500">{objectives.find(o => o.value === campaign.objective)?.label} • ${(campaign.daily_budget / 100).toFixed(0)}/day</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                        campaign.status === "ACTIVE" ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"
                      }`}>
                        {campaign.status}
                      </span>
                      <svg className={`w-5 h-5 text-gray-400 transition-transform ${expandedCampaign === campaign.id ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </div>
                </div>

                {/* Expanded campaign details */}
                {expandedCampaign === campaign.id && (
                  <div className="border-t border-gray-100 bg-gray-50 p-6">
                    <h4 className="text-sm font-semibold text-gray-700 mb-3">Ad Sets</h4>
                    <div className="space-y-2">
                      {campaign.adSets?.map((adSet: any) => (
                        <div key={adSet.id} className="bg-white rounded-lg p-4 border border-gray-200">
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="font-medium text-gray-900">{adSet.name}</p>
                              <p className="text-xs text-gray-500">${(adSet.daily_budget / 100).toFixed(0)}/day • {adSet.optimization_goal}</p>
                            </div>
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                              adSet.status === "ACTIVE" ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"
                            }`}>
                              {adSet.status}
                            </span>
                          </div>
                        </div>
                      )) || (
                        <p className="text-sm text-gray-500 italic">Loading ad sets...</p>
                      )}
                    </div>

                    {/* Quick stats */}
                    <div className="mt-4 grid grid-cols-3 gap-3">
                      <div className="bg-white rounded-lg p-3 border border-gray-200 text-center">
                        <p className="text-lg font-bold text-violet-600">{campaign.adSets?.length || 0}</p>
                        <p className="text-xs text-gray-500">Ad Sets</p>
                      </div>
                      <div className="bg-white rounded-lg p-3 border border-gray-200 text-center">
                        <p className="text-lg font-bold text-violet-600">{campaign.adsCount || 0}</p>
                        <p className="text-xs text-gray-500">Ads</p>
                      </div>
                      <div className="bg-white rounded-lg p-3 border border-gray-200 text-center">
                        <p className="text-lg font-bold text-violet-600">${(campaign.daily_budget / 100).toFixed(0)}</p>
                        <p className="text-xs text-gray-500">Daily Budget</p>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="mt-4 pt-4 border-t border-gray-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {campaign.status === "ACTIVE" ? (
                          <button
                            onClick={(e) => { e.stopPropagation(); handlePauseCampaign(campaign.id); }}
                            disabled={actionFetcher.state !== "idle"}
                            className="px-4 py-2 bg-yellow-100 text-yellow-700 rounded-lg text-sm font-medium hover:bg-yellow-200 transition flex items-center gap-2 disabled:opacity-50"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            Pause Campaign
                          </button>
                        ) : (
                          <button
                            onClick={(e) => { e.stopPropagation(); handleResumeCampaign(campaign.id); }}
                            disabled={actionFetcher.state !== "idle"}
                            className="px-4 py-2 bg-green-100 text-green-700 rounded-lg text-sm font-medium hover:bg-green-200 transition flex items-center gap-2 disabled:opacity-50"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            Resume Campaign
                          </button>
                        )}
                      </div>

                      {confirmDelete === campaign.id ? (
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-red-600">Delete this campaign?</span>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDeleteCampaign(campaign.id); }}
                            disabled={actionFetcher.state !== "idle"}
                            className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition disabled:opacity-50"
                          >
                            Yes, Delete
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); setConfirmDelete(null); }}
                            className="px-3 py-1.5 bg-gray-200 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-300 transition"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={(e) => { e.stopPropagation(); setConfirmDelete(campaign.id); }}
                          className="px-4 py-2 text-red-600 hover:bg-red-50 rounded-lg text-sm font-medium transition flex items-center gap-2"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Overlay */}
      {showModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
            onClick={closeModal}
          />

          {/* Modal */}
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
              {/* Modal Header */}
              <div className="sticky top-0 bg-white border-b border-gray-100 px-6 py-4 flex items-center justify-between rounded-t-2xl z-10">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">Create Campaign</h2>
                  <p className="text-sm text-gray-500">Step {currentStep} of 3</p>
                </div>
                <div className="flex items-center gap-4">
                  {/* Step indicators */}
                  <div className="flex items-center gap-1">
                    {[1, 2, 3].map((step) => (
                      <div key={step} className="flex items-center">
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold ${
                          currentStep >= step
                            ? "bg-gradient-to-br from-violet-500 to-indigo-600 text-white"
                            : "bg-gray-100 text-gray-400"
                        }`}>
                          {currentStep > step ? "✓" : step}
                        </div>
                        {step < 3 && <div className={`w-4 h-0.5 ${currentStep > step ? "bg-violet-500" : "bg-gray-200"}`} />}
                      </div>
                    ))}
                  </div>
                  <button onClick={closeModal} className="text-gray-400 hover:text-gray-600">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <fetcher.Form method="post" action="/api/campaigns/create">
                <input type="hidden" name="store_id" value={storeId} />
                <input type="hidden" name="meta_connection_id" value={metaConnection.id} />
                <input type="hidden" name="campaign_name" value={campaignName} />
                <input type="hidden" name="objective" value={objective} />
                <input type="hidden" name="daily_budget" value={dailyBudget} />
                <input type="hidden" name="targeting_type" value={targetingType} />
                <input type="hidden" name="selected_countries" value={selectedCountries.join(",")} />
                <input type="hidden" name="age_min" value={ageMin} />
                <input type="hidden" name="age_max" value={ageMax} />
                <input type="hidden" name="gender" value={gender} />

                <div className="p-6">
                  {/* Step 1: Campaign Basics */}
                  {currentStep === 1 && (
                    <div className="space-y-5">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Campaign Name</label>
                        <input
                          type="text"
                          value={campaignName}
                          onChange={(e) => setCampaignName(e.target.value)}
                          placeholder="e.g., Summer Sale 2026"
                          className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Objective</label>
                        <div className="space-y-2">
                          {objectives.map((obj) => (
                            <button
                              key={obj.value}
                              type="button"
                              onClick={() => setObjective(obj.value)}
                              className={`w-full flex items-center gap-3 p-3 rounded-xl border transition-all text-left ${
                                objective === obj.value
                                  ? "border-violet-300 bg-violet-50"
                                  : "border-gray-200 hover:border-gray-300"
                              }`}
                            >
                              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                                objective === obj.value ? "bg-violet-500 text-white" : "bg-gray-100 text-gray-500"
                              }`}>
                                {obj.icon === 'cart' && <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg>}
                                {obj.icon === 'cursor' && <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5" /></svg>}
                                {obj.icon === 'eye' && <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>}
                              </div>
                              <div className="flex-1">
                                <p className="font-medium text-gray-900 text-sm">{obj.label}</p>
                                <p className="text-xs text-gray-500">{obj.description}</p>
                              </div>
                              {objective === obj.value && (
                                <svg className="w-5 h-5 text-violet-500" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                                </svg>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Daily Budget (USD)</label>
                        <div className="relative">
                          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">$</span>
                          <input
                            type="number"
                            min="1"
                            value={dailyBudget}
                            onChange={(e) => setDailyBudget(e.target.value)}
                            className="w-full pl-8 pr-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Step 2: Audience Targeting */}
                  {currentStep === 2 && (
                    <div className="space-y-5">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Location</label>
                        <div className="flex gap-2 mb-3">
                          <button type="button" onClick={() => setTargetingType("worldwide")}
                            className={`flex-1 py-2 rounded-lg border text-sm font-medium ${targetingType === "worldwide" ? "border-violet-300 bg-violet-50 text-violet-700" : "border-gray-200 text-gray-600"}`}>
                            🌍 Worldwide
                          </button>
                          <button type="button" onClick={() => setTargetingType("specific")}
                            className={`flex-1 py-2 rounded-lg border text-sm font-medium ${targetingType === "specific" ? "border-violet-300 bg-violet-50 text-violet-700" : "border-gray-200 text-gray-600"}`}>
                            📍 Specific
                          </button>
                        </div>

                        {targetingType === "specific" && (
                          <div className="border border-gray-200 rounded-xl overflow-hidden">
                            <div className="p-2 bg-gray-50 border-b border-gray-200">
                              <input
                                type="text"
                                value={countrySearch}
                                onChange={(e) => setCountrySearch(e.target.value)}
                                placeholder="Search countries..."
                                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm"
                              />
                            </div>
                            {selectedCountries.length > 0 && (
                              <div className="p-2 bg-violet-50 border-b border-gray-200 flex flex-wrap gap-1">
                                {selectedCountries.map(code => (
                                  <span key={code} className="px-2 py-1 bg-violet-100 text-violet-700 rounded text-xs font-medium flex items-center gap-1">
                                    {campaignCountries.find(c => c.code === code)?.name}
                                    <button type="button" onClick={() => toggleCountry(code)}>×</button>
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="max-h-40 overflow-y-auto">
                              {Object.entries(groupedCountries).map(([region, countries]) => (
                                <div key={region}>
                                  <button type="button" onClick={() => setExpandedRegion(expandedRegion === region ? null : region)}
                                    className="w-full px-3 py-2 flex justify-between items-center bg-gray-100 hover:bg-gray-200 text-xs font-medium">
                                    {region}
                                    <span className="text-gray-400">{expandedRegion === region ? '−' : '+'}</span>
                                  </button>
                                  {(expandedRegion === region || countrySearch) && (
                                    <div className="grid grid-cols-2 gap-1 p-2">
                                      {countries.map(country => (
                                        <button key={country.code} type="button" onClick={() => toggleCountry(country.code)}
                                          className={`px-2 py-1.5 text-xs rounded-lg text-left ${selectedCountries.includes(country.code) ? "bg-violet-500 text-white" : "bg-gray-50 hover:bg-gray-100"}`}>
                                          {country.name}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Age Min</label>
                          <input type="number" min="13" max="65" value={ageMin} onChange={(e) => setAgeMin(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Age Max</label>
                          <input type="number" min="13" max="65" value={ageMax} onChange={(e) => setAgeMax(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Gender</label>
                          <select value={gender} onChange={(e) => setGender(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 text-sm">
                            <option value="All">All</option>
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Step 3: Review */}
                  {currentStep === 3 && (
                    <div className="space-y-4">
                      <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-500">Name</span>
                          <span className="font-medium text-gray-900">{campaignName}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-500">Objective</span>
                          <span className="font-medium text-gray-900">{objectives.find(o => o.value === objective)?.label}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-500">Budget</span>
                          <span className="font-medium text-gray-900">${dailyBudget}/day</span>
                        </div>
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-500">Location</span>
                          <span className="font-medium text-gray-900">{targetingType === "worldwide" ? "Worldwide" : `${selectedCountries.length} countries`}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-500">Audience</span>
                          <span className="font-medium text-gray-900">{ageMin}-{ageMax}, {gender}</span>
                        </div>
                      </div>

                      <div className="bg-violet-50 rounded-xl p-4 flex items-start gap-3">
                        <div className="w-8 h-8 rounded-lg bg-violet-500 flex items-center justify-center flex-shrink-0">
                          <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                          </svg>
                        </div>
                        <div className="text-sm">
                          <p className="font-semibold text-violet-900">AI will auto-generate:</p>
                          <p className="text-violet-700">2 ad sets • Up to 4 products • 3 variants each</p>
                        </div>
                      </div>

                      {fetcher.data?.error && (
                        <div className="bg-red-50 text-red-700 rounded-xl p-3 text-sm">
                          {fetcher.data.error}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Modal Footer */}
                <div className="sticky bottom-0 bg-white border-t border-gray-100 px-6 py-4 flex justify-between rounded-b-2xl">
                  {currentStep > 1 ? (
                    <button type="button" onClick={() => setCurrentStep(currentStep - 1)}
                      className="px-4 py-2 text-gray-600 hover:text-gray-900 text-sm font-medium">
                      ← Back
                    </button>
                  ) : (
                    <button type="button" onClick={closeModal}
                      className="px-4 py-2 text-gray-600 hover:text-gray-900 text-sm font-medium">
                      Cancel
                    </button>
                  )}

                  {currentStep < 3 ? (
                    <button type="button" onClick={() => setCurrentStep(currentStep + 1)} disabled={!canProceed}
                      className="px-5 py-2 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-lg font-semibold text-sm disabled:opacity-50">
                      Continue →
                    </button>
                  ) : (
                    <button type="submit" disabled={isLoading}
                      className="px-5 py-2 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-lg font-semibold text-sm disabled:opacity-50 flex items-center gap-2">
                      {isLoading ? "Creating..." : "Launch Campaign"}
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                      </svg>
                    </button>
                  )}
                </div>
              </fetcher.Form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================
// Style Training Modal
// Shown during onboarding to learn merchant preferences
// ============================================

interface MockAd {
  id: string;
  style: string;
  styleLabel: string;
  description: string;
  imageUrl: string;
  headline: string;
  primaryText: string;
  humanPresence: "none" | "hands" | "model";
  colorMood: string;
  strategy: string;
}

const MOCK_ADS: MockAd[] = [
  {
    id: "style-1",
    style: "clean_product",
    styleLabel: "Clean & Minimal",
    description: "Simple, focused on the product",
    imageUrl: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&h=600&fit=crop",
    headline: "Pure Simplicity",
    primaryText: "Less is more. Let the product speak for itself.",
    humanPresence: "none",
    colorMood: "minimal",
    strategy: "clean_product",
  },
  {
    id: "style-2",
    style: "emotion_lifestyle",
    styleLabel: "Lifestyle & Emotion",
    description: "Aspirational, in-context scenes",
    imageUrl: "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?w=600&h=600&fit=crop",
    headline: "Live Your Best Life",
    primaryText: "Discover the feeling of having exactly what you need.",
    humanPresence: "model",
    colorMood: "rich_warm",
    strategy: "emotion_lifestyle",
  },
  {
    id: "style-3",
    style: "ugc_relatable",
    styleLabel: "UGC / Relatable",
    description: "Phone-quality, authentic feel",
    imageUrl: "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=600&h=600&fit=crop",
    headline: "POV: You Found It",
    primaryText: "Real people, real results. No filter needed.",
    humanPresence: "hands",
    colorMood: "dopamine",
    strategy: "ugc_relatable",
  },
  {
    id: "style-4",
    style: "specs_focused",
    styleLabel: "Specs & Features",
    description: "Highlight product details",
    imageUrl: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600&h=600&fit=crop",
    headline: "Built Different",
    primaryText: "Premium materials. Superior craftsmanship. Made to last.",
    humanPresence: "none",
    colorMood: "high_contrast",
    strategy: "specs_focused",
  },
  {
    id: "style-5",
    style: "scroll_stopper",
    styleLabel: "Bold & Attention-Grabbing",
    description: "High contrast, stop the scroll",
    imageUrl: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=600&h=600&fit=crop",
    headline: "WAIT.",
    primaryText: "You're going to want to see this. Trust us.",
    humanPresence: "none",
    colorMood: "dopamine",
    strategy: "scroll_stopper",
  },
  {
    id: "style-6",
    style: "ugc_aspirational",
    styleLabel: "Aspirational UGC",
    description: "Authentic but elevated",
    imageUrl: "https://images.unsplash.com/photo-1483985988355-763728e1935b?w=600&h=600&fit=crop",
    headline: "Main Character Energy",
    primaryText: "The one everyone asks about. Now it's your turn.",
    humanPresence: "model",
    colorMood: "trendy",
    strategy: "ugc_aspirational",
  },
  {
    id: "style-7",
    style: "styled_product",
    styleLabel: "Styled & Editorial",
    description: "Magazine-quality presentation",
    imageUrl: "https://images.unsplash.com/photo-1560343090-f0409e92791a?w=600&h=600&fit=crop",
    headline: "Curated Perfection",
    primaryText: "Every detail considered. Every angle perfected.",
    humanPresence: "none",
    colorMood: "luxury_deep",
    strategy: "styled_product",
  },
  {
    id: "style-8",
    style: "ugc_discovery",
    styleLabel: "Discovery / Unboxing",
    description: "Hands-on, first impressions",
    imageUrl: "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=600&h=600&fit=crop",
    headline: "Unboxing Moment",
    primaryText: "That feeling when it arrives. Pure excitement.",
    humanPresence: "hands",
    colorMood: "brand_palette",
    strategy: "ugc_discovery",
  },
];

function StyleTrainingModal({
  storeId,
  onComplete,
  onSkip,
}: {
  storeId: string;
  onComplete: () => void;
  onSkip: () => void;
}) {
  const fetcher = useFetcher();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [swipes, setSwipes] = useState<Record<string, "like" | "dislike">>({});
  const [dragOffset, setDragOffset] = useState(0);
  const [swipeDirection, setSwipeDirection] = useState<"left" | "right" | null>(null);
  const isDragging = useRef(false);
  const startX = useRef(0);

  const currentAd = MOCK_ADS[currentIndex];
  const nextAd = MOCK_ADS[currentIndex + 1];
  const isComplete = currentIndex >= MOCK_ADS.length;
  const likedCount = Object.values(swipes).filter(s => s === "like").length;

  // Handle swipe action
  const handleSwipe = (signal: "like" | "dislike") => {
    const ad = MOCK_ADS[currentIndex];
    setSwipes(prev => ({ ...prev, [ad.id]: signal }));
    setSwipeDirection(signal === "like" ? "right" : "left");

    // Record swipe to backend
    fetcher.submit(
      {
        adId: `mock-${ad.id}`,
        signal,
        strategy: ad.strategy,
        humanPresence: ad.humanPresence,
        colorMood: ad.colorMood,
        brandTone: "warm_organic",
        isOnboarding: "true",
      },
      { method: "post", action: "/api/swipe", encType: "application/json" }
    );

    // Move to next card after animation
    setTimeout(() => {
      setSwipeDirection(null);
      setDragOffset(0);
      setCurrentIndex(prev => prev + 1);
    }, 300);
  };

  // Drag handlers
  const handleDragStart = (clientX: number) => {
    isDragging.current = true;
    startX.current = clientX;
  };

  const handleDragMove = (clientX: number) => {
    if (!isDragging.current) return;
    setDragOffset(clientX - startX.current);
  };

  const handleDragEnd = () => {
    isDragging.current = false;
    if (dragOffset > 80) {
      handleSwipe("like");
    } else if (dragOffset < -80) {
      handleSwipe("dislike");
    } else {
      setDragOffset(0);
    }
  };

  // Card transform style
  const getCardStyle = () => {
    if (swipeDirection === "right") {
      return { transform: "translateX(120%) rotate(15deg)", opacity: 0 };
    }
    if (swipeDirection === "left") {
      return { transform: "translateX(-120%) rotate(-15deg)", opacity: 0 };
    }
    if (dragOffset !== 0) {
      return { transform: `translateX(${dragOffset}px) rotate(${dragOffset * 0.03}deg)` };
    }
    return {};
  };

  // Completion screen
  if (isComplete) {
    return (
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl max-w-md w-full p-8 text-center shadow-2xl">
          <div className="w-20 h-20 bg-gradient-to-br from-green-400 to-emerald-500 rounded-full flex items-center justify-center mx-auto mb-6 shadow-lg shadow-green-500/30">
            <svg className="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">JAIM Knows Your Style!</h2>
          <p className="text-gray-500 mb-6">
            You liked {likedCount} of 8 styles. JAIM will use this to create ads that match your brand.
          </p>
          <div className="flex flex-wrap justify-center gap-2 mb-8">
            {MOCK_ADS.filter(ad => swipes[ad.id] === "like").map(ad => (
              <span key={ad.id} className="px-3 py-1 bg-violet-100 text-violet-700 rounded-full text-sm font-medium">
                {ad.styleLabel}
              </span>
            ))}
          </div>
          <button
            onClick={onComplete}
            className="w-full py-4 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-2xl font-bold text-lg shadow-xl shadow-violet-500/25 hover:shadow-violet-500/40 transition-all hover:scale-[1.02]"
          >
            Start Creating Ads
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-gradient-to-br from-slate-50 via-white to-violet-50 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Teach JAIM Your Style</h2>
            <p className="text-sm text-gray-500">Swipe through ad styles to personalize your experience</p>
          </div>
          <button
            onClick={onSkip}
            className="text-gray-400 hover:text-gray-600 text-sm font-medium"
          >
            Skip for now
          </button>
        </div>

        {/* Progress */}
        <div className="px-6 py-3 bg-gray-50/50">
          <div className="flex items-center justify-between text-sm mb-2">
            <span className="text-gray-500">Progress</span>
            <span className="font-semibold text-violet-600">{currentIndex + 1} of {MOCK_ADS.length}</span>
          </div>
          <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-violet-500 to-purple-500 rounded-full transition-all duration-300"
              style={{ width: `${((currentIndex + 1) / MOCK_ADS.length) * 100}%` }}
            />
          </div>
        </div>

        {/* Card Stack */}
        <div className="relative h-[400px] p-6">
          {/* Next card preview */}
          {nextAd && (
            <div className="absolute inset-6 rounded-2xl overflow-hidden transform scale-95 opacity-50">
              <img src={nextAd.imageUrl} alt="" className="w-full h-full object-cover" />
            </div>
          )}

          {/* Current card */}
          {currentAd && (
            <div
              className="absolute inset-6 bg-white rounded-2xl overflow-hidden shadow-xl cursor-grab active:cursor-grabbing transition-all duration-300"
              style={getCardStyle()}
              onMouseDown={(e) => handleDragStart(e.clientX)}
              onMouseMove={(e) => handleDragMove(e.clientX)}
              onMouseUp={handleDragEnd}
              onMouseLeave={() => isDragging.current && handleDragEnd()}
              onTouchStart={(e) => handleDragStart(e.touches[0].clientX)}
              onTouchMove={(e) => handleDragMove(e.touches[0].clientX)}
              onTouchEnd={handleDragEnd}
            >
              {/* Image */}
              <div className="relative h-52">
                <img
                  src={currentAd.imageUrl}
                  alt={currentAd.headline}
                  className="w-full h-full object-cover"
                  draggable={false}
                />
                {/* Style badge */}
                <div className="absolute top-3 left-3 px-3 py-1.5 bg-black/60 backdrop-blur-sm rounded-full">
                  <span className="text-white text-sm font-semibold">{currentAd.styleLabel}</span>
                </div>
                {/* Swipe indicators */}
                {dragOffset > 40 && (
                  <div className="absolute inset-0 bg-green-500/20 flex items-center justify-center">
                    <span className="text-6xl">👍</span>
                  </div>
                )}
                {dragOffset < -40 && (
                  <div className="absolute inset-0 bg-red-500/20 flex items-center justify-center">
                    <span className="text-6xl">👎</span>
                  </div>
                )}
              </div>

              {/* Content */}
              <div className="p-5">
                <h3 className="font-bold text-lg text-gray-900 mb-1">{currentAd.headline}</h3>
                <p className="text-gray-500 text-sm mb-3">{currentAd.primaryText}</p>
                <p className="text-xs text-violet-600 font-medium">{currentAd.description}</p>
              </div>
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div className="px-6 pb-6 flex justify-center gap-6">
          <button
            onClick={() => handleSwipe("dislike")}
            className="w-16 h-16 bg-white rounded-full shadow-lg flex items-center justify-center hover:scale-110 transition-transform border-2 border-red-100 hover:border-red-300"
          >
            <span className="text-3xl">👎</span>
          </button>
          <button
            onClick={() => handleSwipe("like")}
            className="w-16 h-16 bg-white rounded-full shadow-lg flex items-center justify-center hover:scale-110 transition-transform border-2 border-green-100 hover:border-green-300"
          >
            <span className="text-3xl">👍</span>
          </button>
        </div>

        {/* Instructions */}
        <div className="px-6 pb-6 text-center">
          <p className="text-xs text-gray-400">
            Swipe right or tap 👍 if you like this style, left or 👎 if not
          </p>
        </div>
      </div>
    </div>
  );
}
