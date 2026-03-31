/**
 * Debug Catalogue Endpoint
 *
 * Shows exactly what's happening with cross-product styling
 * GET /api/debug-catalogue?productId=xxx
 */

import type { Route } from "./+types/api.debug";
import { getDB } from "~/lib/db.server";
import { getStoreFromSession } from "~/lib/session.server";
import {
  buildCrossProductStyling,
  selectComplementaryProducts,
  type CatalogueProduct,
} from "~/marketing/generation/creative-director.server";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = getDB(context);
  const url = new URL(request.url);
  const productId = url.searchParams.get("productId");

  // Get store from session
  const store = await getStoreFromSession(db, request);
  if (!store) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  // Fetch all products from the store
  const productsResult = await db.db
    .prepare(
      `SELECT id, title, product_type, price, currency, image_urls, tags
       FROM products
       WHERE store_id = ? AND is_active = 1
       ORDER BY title`
    )
    .bind(store.id)
    .all();

  if (!productsResult.results || productsResult.results.length === 0) {
    return Response.json({
      error: "No products found in store",
      storeId: store.id,
    });
  }

  // Build catalogue with subcategory detection
  const catalogue: (CatalogueProduct & { detectedSubcategory: string })[] = productsResult.results.map((row: Record<string, unknown>) => {
    const title = (row.title as string) || "";
    const titleLower = title.toLowerCase();
    let subcategory: string | undefined;

    // Same detection logic as buildStoreCatalogue
    if (titleLower.includes("jean") || titleLower.includes("denim pant")) subcategory = "jeans";
    else if (titleLower.includes("t-shirt") || titleLower.includes("tee")) subcategory = "t-shirt";
    else if (titleLower.includes("shirt") || titleLower.includes("blouse")) subcategory = "shirt";
    else if (titleLower.includes("sweater") || titleLower.includes("knit")) subcategory = "sweater";
    else if (titleLower.includes("hoodie")) subcategory = "hoodie";
    else if (titleLower.includes("jacket") || titleLower.includes("coat")) subcategory = "jacket";
    else if (titleLower.includes("sneaker") || titleLower.includes("trainer")) subcategory = "sneakers";
    else if (titleLower.includes("boot")) subcategory = "boots";
    else if (titleLower.includes("heel") || titleLower.includes("pump")) subcategory = "heels";
    else if (titleLower.includes("watch")) subcategory = "watch";
    else if (titleLower.includes("bag") || titleLower.includes("purse")) subcategory = "bag";
    else if (titleLower.includes("shorts") || titleLower.includes("short")) subcategory = "shorts";
    else if (titleLower.includes("pants") || titleLower.includes("trouser") || titleLower.includes("chino")) subcategory = "pants";
    else if (titleLower.includes("skirt")) subcategory = "skirt";
    else if (titleLower.includes("dress")) subcategory = "dress";

    return {
      id: row.id as string,
      title,
      category: "fashion" as const,
      subcategory,
      detectedSubcategory: subcategory || "UNKNOWN",
      price: row.price as number | undefined,
    };
  });

  // If productId provided, show cross-product styling for that product
  let crossProductResult = null;
  let heroProduct = null;
  let availableCatalogue: typeof catalogue = [];

  if (productId) {
    heroProduct = catalogue.find(p => p.id === productId || p.id.startsWith(productId));

    if (heroProduct) {
      // Filter out hero product
      availableCatalogue = catalogue.filter(p => p.id !== heroProduct!.id);

      // Test complementary selection
      const complementaryProducts = selectComplementaryProducts(
        {
          title: heroProduct.title,
          category: "fashion",
          subcategory: heroProduct.subcategory,
        },
        availableCatalogue,
        3
      );

      // Build full cross-product styling
      crossProductResult = buildCrossProductStyling(
        {
          id: heroProduct.id,
          title: heroProduct.title,
          category: "fashion",
          price: heroProduct.price,
        },
        availableCatalogue
      );
    }
  }

  return Response.json({
    storeId: store.id,
    storeName: store.shop_name,
    totalProducts: catalogue.length,

    // All products with their detected subcategories
    products: catalogue.map(p => ({
      id: p.id.substring(0, 8) + "...",
      title: p.title,
      subcategory: p.detectedSubcategory,
    })),

    // Hero product info (if productId provided)
    heroProduct: heroProduct ? {
      id: heroProduct.id.substring(0, 8) + "...",
      title: heroProduct.title,
      subcategory: heroProduct.detectedSubcategory,
    } : null,

    // Available catalogue for styling (excluding hero)
    availableCatalogue: availableCatalogue.map(p => ({
      id: p.id.substring(0, 8) + "...",
      title: p.title,
      subcategory: p.detectedSubcategory,
    })),

    // Cross-product styling result
    crossProductStyling: crossProductResult ? {
      enabled: crossProductResult.enabled,
      styledWithCount: crossProductResult.styledWith.length,
      styledWith: crossProductResult.styledWith.map(s => ({
        title: s.product.title,
        role: s.role,
        visibility: s.visibility,
        stylingNote: s.stylingNote,
      })),
      catalogueGaps: crossProductResult.catalogueGaps,
    } : null,
  });
}
