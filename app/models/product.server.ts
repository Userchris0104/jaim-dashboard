/**
 * Product Model (D1 Version)
 *
 * Handles product CRUD operations and Shopify sync
 * Simplified for Cloudflare Workers + D1
 */

import { Database, type Product, type Store } from "~/lib/db.server";
import { fetchProducts as fetchShopifyProducts } from "~/services/shopify.server";

interface ShopifyProduct {
  id: number;
  title: string;
  body_html?: string;
  images: Array<{ src: string }>;
  variants: Array<{ price: string }>;
  handle: string;
  product_type?: string;
  vendor?: string;
}

/**
 * Sync all products from Shopify to local database
 */
export async function syncProductsFromShopify(db: Database, store: Store) {
  try {
    // Fetch products from Shopify
    const shopifyProducts = await fetchShopifyProducts(
      store.shopify_domain,
      store.shopify_access_token
    );

    if (!shopifyProducts || shopifyProducts.length === 0) {
      return {
        synced: 0,
        skipped: 0,
      };
    }

    let syncedCount = 0;
    let skippedCount = 0;

    for (const shopifyProduct of shopifyProducts) {
      try {
        await db.upsertProduct({
          store_id: store.id,
          shopify_product_id: shopifyProduct.id.toString(),
          title: shopifyProduct.title,
          description: shopifyProduct.body_html || undefined,
          image_urls: shopifyProduct.images?.map((img: { src: string }) => img.src) || [],
          price: parseFloat(shopifyProduct.variants?.[0]?.price || "0") || undefined,
          currency: "USD",
          product_url: `https://${store.shopify_domain}/products/${shopifyProduct.handle}`,
          product_type: shopifyProduct.product_type,
          vendor: shopifyProduct.vendor,
        });
        syncedCount++;
      } catch (error) {
        console.error(`Error syncing product ${shopifyProduct.id}:`, error);
        skippedCount++;
      }
    }

    return {
      synced: syncedCount,
      skipped: skippedCount,
    };
  } catch (error) {
    console.error("Error syncing products from Shopify:", error);
    throw error;
  }
}

/**
 * Handle Shopify webhook for product creation/update
 */
export async function handleProductWebhook(
  db: Database,
  store: Store,
  shopifyProduct: ShopifyProduct
) {
  return db.upsertProduct({
    store_id: store.id,
    shopify_product_id: shopifyProduct.id.toString(),
    title: shopifyProduct.title,
    description: shopifyProduct.body_html || undefined,
    image_urls: shopifyProduct.images?.map((img) => img.src) || [],
    price: parseFloat(shopifyProduct.variants?.[0]?.price || "0") || undefined,
    currency: "USD",
    product_url: `https://${store.shopify_domain}/products/${shopifyProduct.handle}`,
    product_type: shopifyProduct.product_type,
    vendor: shopifyProduct.vendor,
  });
}

/**
 * Handle product deletion webhook
 */
export async function handleProductDeletion(
  db: Database,
  storeId: string,
  shopifyProductId: string
) {
  await db.deleteProduct(storeId, shopifyProductId);
}

/**
 * Get products for a store
 */
export async function getStoreProducts(db: Database, storeId: string) {
  return db.getProductsByStore(storeId);
}

/**
 * Get a single product by ID
 */
export async function getProduct(db: Database, productId: string) {
  return db.getProductById(productId);
}
