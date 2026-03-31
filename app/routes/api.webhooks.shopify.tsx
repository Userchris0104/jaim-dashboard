import type { Route } from "./+types/api.webhooks.shopify";
import { verifyWebhookSignature, getShopifyConfig } from "~/services/shopify.server";
import { getDB } from "~/lib/db.server";

/**
 * Shopify Webhook Handler
 *
 * Handles incoming webhooks from Shopify for:
 * - products/create
 * - products/update
 * - products/delete
 * - app/uninstalled
 */
export async function action({ request, context }: Route.ActionArgs) {
  // Get webhook headers
  const hmacHeader = request.headers.get("X-Shopify-Hmac-Sha256");
  const shopDomain = request.headers.get("X-Shopify-Shop-Domain");
  const topic = request.headers.get("X-Shopify-Topic");

  if (!hmacHeader || !shopDomain || !topic) {
    return Response.json({ error: "Missing required webhook headers" }, { status: 400 });
  }

  // Get raw body for HMAC verification
  const rawBody = await request.text();

  // Verify webhook authenticity
  const env = (context as { cloudflare: { env: Record<string, string> } }).cloudflare.env;
  const config = getShopifyConfig(env);
  const isValid = await verifyWebhookSignature(rawBody, hmacHeader, config.apiSecret);

  if (!isValid) {
    console.error("Invalid webhook HMAC signature");
    return Response.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  // Parse webhook payload
  const payload = JSON.parse(rawBody);

  try {
    const db = getDB(context);

    // Find store by Shopify domain
    const store = await db.getStoreByDomain(shopDomain);

    if (!store) {
      console.error(`Store not found for domain: ${shopDomain}`);
      return Response.json({ error: "Store not found" }, { status: 404 });
    }

    // Handle different webhook topics
    switch (topic) {
      case "products/create":
      case "products/update":
        // Upsert product
        await db.upsertProduct({
          store_id: store.id,
          shopify_product_id: String(payload.id),
          title: payload.title,
          description: payload.body_html,
          image_urls: payload.images?.map((img: { src: string }) => img.src) || [],
          price: payload.variants?.[0]?.price ? parseFloat(payload.variants[0].price) : undefined,
          currency: "USD",
          product_url: `https://${shopDomain}/products/${payload.handle}`,
          product_type: payload.product_type,
          vendor: payload.vendor,
        });
        console.log(`Product ${topic} webhook processed for ${shopDomain}`);
        break;

      case "products/delete":
        await db.deleteProduct(store.id, String(payload.id));
        console.log(`Product deleted webhook processed for ${shopDomain}`);
        break;

      case "app/uninstalled":
        // Deactivate store
        await db.db
          .prepare("UPDATE stores SET is_active = 0, updated_at = ? WHERE id = ?")
          .bind(new Date().toISOString(), store.id)
          .run();
        console.log(`App uninstalled for ${shopDomain}`);
        break;

      default:
        console.log(`Unhandled webhook topic: ${topic}`);
    }

    return Response.json({ success: true });
  } catch (error) {
    console.error("Webhook processing error:", error);
    return Response.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
