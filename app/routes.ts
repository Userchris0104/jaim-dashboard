import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  // Root redirects to dev-login
  index("routes/_index.tsx"),

  // Test route
  route("test", "routes/test.tsx"),

  // Auth
  route("auth/shopify", "routes/auth.shopify.tsx"),
  route("auth/shopify/callback", "routes/auth.shopify.callback.tsx"),
  route("auth/meta", "routes/auth.meta.tsx"),
  route("auth/meta/callback", "routes/auth.meta.callback.tsx"),
  route("auth/meta/select-account", "routes/auth.meta.select-account.tsx"),
  route("logout", "routes/logout.tsx"),
  route("dev-login", "routes/dev-login.tsx"),

  // App (protected)
  route("dashboard", "routes/dashboard.tsx"),
  route("settings", "routes/settings.tsx"),
  route("autopilot", "routes/autopilot.tsx"),
  route("campaigns", "routes/campaigns.tsx"),
  route("campaigns/new", "routes/campaigns.new.tsx"),

  // API
  route("api/ads", "routes/api.ads.tsx"),
  route("api/dev-image", "routes/api.dev-image.tsx"),
  route("api/sync-products", "routes/api.sync-products.tsx"),
  route("api/generate-ad", "routes/api.generate-ad.tsx"),
  route("api/ad-status/:adId", "routes/api.ad-status.$adId.tsx"),
  route("api/autopilot/run", "routes/api.autopilot.run.tsx"),
  route("api/autopilot/status", "routes/api.autopilot.status.tsx"),
  route("api/webhooks/shopify", "routes/api.webhooks.shopify.tsx"),
  route("api/campaigns", "routes/api.campaigns.tsx"),
  route("api/campaigns/create", "routes/api.campaigns.create.tsx"),
  route("api/cron/winning-check", "routes/api.cron.winning-check.tsx"),
  route("api/cron/autopilot", "routes/api.cron.autopilot.tsx"),
  route("api/cron/metrics-sync", "routes/api.cron.metrics-sync.tsx"),
  route("api/storage", "routes/api.storage.tsx"),
  route("api/test-gemini", "routes/api.test-gemini.tsx"),
  route("api/test-ad-pipeline", "routes/api.test-ad-pipeline.tsx"),
  route("api/test-two-stage", "routes/api.test-two-stage.tsx"),
  route("api/test-real-product", "routes/api.test-real-product.tsx"),
  route("api/test-pixel-perfect", "routes/api.test-pixel-perfect.tsx"),
  route("api/test-pipeline-v2", "routes/api.test-pipeline-v2.tsx"),
  route("api/test-sync", "routes/api.test-sync.tsx"),
  route("api/test-variants", "routes/api.test-variants.tsx"),
  route("api/check-ad/:adId", "routes/api.check-ad.$adId.tsx"),
  route("api/switch-store", "routes/api.switch-store.tsx"),
] satisfies RouteConfig;
