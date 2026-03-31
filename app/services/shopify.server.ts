/**
 * Shopify Service for Cloudflare Workers
 * Uses fetch-based OAuth instead of the Node.js SDK
 */

// Get environment variables from context
export function getShopifyConfig(env: {
  SHOPIFY_API_KEY?: string;
  SHOPIFY_API_SECRET?: string;
  SHOPIFY_SCOPES?: string;
}) {
  if (!env.SHOPIFY_API_KEY || !env.SHOPIFY_API_SECRET) {
    throw new Error("SHOPIFY_API_KEY and SHOPIFY_API_SECRET are required");
  }
  return {
    apiKey: env.SHOPIFY_API_KEY,
    apiSecret: env.SHOPIFY_API_SECRET,
    scopes: env.SHOPIFY_SCOPES || "read_products,write_products",
  };
}

/**
 * Sanitize shop domain
 */
export function sanitizeShop(shop: string): string | null {
  // Remove protocol if present
  let sanitized = shop.replace(/^https?:\/\//, "");

  // Remove trailing slash
  sanitized = sanitized.replace(/\/$/, "");

  // If it doesn't end with .myshopify.com, add it
  if (!sanitized.includes(".myshopify.com")) {
    sanitized = `${sanitized}.myshopify.com`;
  }

  // Validate format
  const regex = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/;
  if (!regex.test(sanitized)) {
    return null;
  }

  return sanitized;
}

/**
 * Generate OAuth authorization URL
 */
export function getAuthUrl(
  shop: string,
  apiKey: string,
  scopes: string,
  redirectUri: string,
  state: string
): string {
  const params = new URLSearchParams({
    client_id: apiKey,
    scope: scopes,
    redirect_uri: redirectUri,
    state: state,
  });

  return `https://${shop}/admin/oauth/authorize?${params.toString()}`;
}

/**
 * Exchange authorization code for access token
 */
export async function exchangeCodeForToken(
  shop: string,
  code: string,
  apiKey: string,
  apiSecret: string
): Promise<{ access_token: string; scope: string }> {
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: apiKey,
      client_secret: apiSecret,
      code: code,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to exchange code for token: ${error}`);
  }

  return response.json();
}

/**
 * Verify HMAC signature from Shopify
 */
export async function verifyHmac(
  query: Record<string, string>,
  apiSecret: string
): Promise<boolean> {
  const hmac = query.hmac;
  if (!hmac) return false;

  // Create message from query params (excluding hmac)
  const params = { ...query };
  delete params.hmac;

  const sortedParams = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");

  // Compute HMAC
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(apiSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(sortedParams)
  );

  const computedHmac = Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return hmac === computedHmac;
}

/**
 * Fetch shop info
 */
export async function fetchShopInfo(
  shop: string,
  accessToken: string
): Promise<{
  id: number;
  name: string;
  email: string;
  domain: string;
  myshopify_domain: string;
}> {
  const response = await fetch(`https://${shop}/admin/api/2024-10/shop.json`, {
    headers: {
      "X-Shopify-Access-Token": accessToken,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch shop info: ${response.statusText}`);
  }

  const data = await response.json() as { shop: any };
  return data.shop;
}

/**
 * Product pagination result with cursor support
 */
export interface ProductsPage {
  products: any[];
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    endCursor: string | null;
    startCursor: string | null;
  };
}

/**
 * Fetch products from Shopify store (legacy offset-based)
 * @deprecated Use fetchProductsWithCursor for better performance
 */
export async function fetchProducts(
  shop: string,
  accessToken: string,
  limit = 250
): Promise<any[]> {
  const response = await fetch(
    `https://${shop}/admin/api/2024-10/products.json?limit=${limit}`,
    {
      headers: {
        "X-Shopify-Access-Token": accessToken,
        "Content-Type": "application/json",
      },
    }
  );

  if (!response.ok) {
    throw new Error(`Failed to fetch products: ${response.statusText}`);
  }

  const data = await response.json() as { products: any[] };
  return data.products;
}

/**
 * Fetch products using cursor-based pagination (GraphQL)
 * More efficient and reliable than offset-based pagination
 *
 * @param shop - Shop domain
 * @param accessToken - Shopify access token
 * @param limit - Number of products per page (max 250)
 * @param cursor - Cursor for next page (null for first page)
 */
export async function fetchProductsWithCursor(
  shop: string,
  accessToken: string,
  limit = 50,
  cursor: string | null = null
): Promise<ProductsPage> {
  const query = `
    query getProducts($first: Int!, $after: String) {
      products(first: $first, after: $after) {
        edges {
          cursor
          node {
            id
            title
            handle
            descriptionHtml
            description
            vendor
            productType
            tags
            status
            createdAt
            updatedAt
            publishedAt
            priceRangeV2 {
              minVariantPrice {
                amount
                currencyCode
              }
              maxVariantPrice {
                amount
                currencyCode
              }
            }
            compareAtPriceRange {
              minVariantCompareAtPrice {
                amount
                currencyCode
              }
              maxVariantCompareAtPrice {
                amount
                currencyCode
              }
            }
            featuredImage {
              url
              altText
            }
            images(first: 10) {
              edges {
                node {
                  url
                  altText
                }
              }
            }
            variants(first: 100) {
              edges {
                node {
                  id
                  title
                  price
                  compareAtPrice
                  sku
                  inventoryQuantity
                  selectedOptions {
                    name
                    value
                  }
                }
              }
            }
          }
        }
        pageInfo {
          hasNextPage
          hasPreviousPage
          endCursor
          startCursor
        }
      }
    }
  `;

  const response = await fetch(
    `https://${shop}/admin/api/2024-10/graphql.json`,
    {
      method: "POST",
      headers: {
        "X-Shopify-Access-Token": accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query,
        variables: {
          first: Math.min(limit, 250),
          after: cursor,
        },
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Failed to fetch products: ${response.statusText}`);
  }

  const data = await response.json() as {
    data?: {
      products: {
        edges: Array<{ cursor: string; node: any }>;
        pageInfo: {
          hasNextPage: boolean;
          hasPreviousPage: boolean;
          endCursor: string | null;
          startCursor: string | null;
        };
      };
    };
    errors?: Array<{ message: string }>;
  };

  if (data.errors && data.errors.length > 0) {
    throw new Error(`GraphQL error: ${data.errors[0].message}`);
  }

  if (!data.data?.products) {
    throw new Error("No products data in response");
  }

  // Transform GraphQL response to match REST API format
  const products = data.data.products.edges.map(edge => {
    const node = edge.node;
    return {
      id: node.id.replace("gid://shopify/Product/", ""),
      title: node.title,
      handle: node.handle,
      body_html: node.descriptionHtml,
      description: node.description,
      vendor: node.vendor,
      product_type: node.productType,
      tags: node.tags,
      status: node.status?.toLowerCase(),
      created_at: node.createdAt,
      updated_at: node.updatedAt,
      published_at: node.publishedAt,
      // Price from first variant or price range
      price: node.priceRangeV2?.minVariantPrice?.amount,
      currency: node.priceRangeV2?.minVariantPrice?.currencyCode,
      compare_at_price: node.compareAtPriceRange?.minVariantCompareAtPrice?.amount,
      // Images
      image: node.featuredImage ? {
        src: node.featuredImage.url,
        alt: node.featuredImage.altText,
      } : null,
      images: node.images?.edges?.map((img: any) => ({
        src: img.node.url,
        alt: img.node.altText,
      })) || [],
      // Variants
      variants: node.variants?.edges?.map((v: any) => ({
        id: v.node.id.replace("gid://shopify/ProductVariant/", ""),
        title: v.node.title,
        price: v.node.price,
        compare_at_price: v.node.compareAtPrice,
        sku: v.node.sku,
        inventory_quantity: v.node.inventoryQuantity,
        options: v.node.selectedOptions,
      })) || [],
      // Keep cursor for pagination
      _cursor: edge.cursor,
    };
  });

  return {
    products,
    pageInfo: data.data.products.pageInfo,
  };
}

/**
 * Fetch ALL products using cursor-based pagination
 * Automatically handles pagination to get complete catalog
 *
 * @param shop - Shop domain
 * @param accessToken - Shopify access token
 * @param onProgress - Optional callback for progress updates
 */
export async function fetchAllProducts(
  shop: string,
  accessToken: string,
  onProgress?: (fetched: number, hasMore: boolean) => void
): Promise<any[]> {
  const allProducts: any[] = [];
  let cursor: string | null = null;
  let hasMore = true;

  while (hasMore) {
    const page = await fetchProductsWithCursor(shop, accessToken, 250, cursor);
    allProducts.push(...page.products);

    hasMore = page.pageInfo.hasNextPage;
    cursor = page.pageInfo.endCursor;

    if (onProgress) {
      onProgress(allProducts.length, hasMore);
    }

    // Small delay to avoid rate limiting
    if (hasMore) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  return allProducts;
}

/**
 * Fetch a single product by ID
 */
export async function fetchProduct(
  shop: string,
  accessToken: string,
  productId: string
): Promise<any> {
  const response = await fetch(
    `https://${shop}/admin/api/2024-10/products/${productId}.json`,
    {
      headers: {
        "X-Shopify-Access-Token": accessToken,
        "Content-Type": "application/json",
      },
    }
  );

  if (!response.ok) {
    throw new Error(`Failed to fetch product: ${response.statusText}`);
  }

  const data = await response.json() as { product: any };
  return data.product;
}

/**
 * Register webhooks for product updates
 */
export async function registerWebhooks(
  shop: string,
  accessToken: string,
  webhookBaseUrl: string
): Promise<void> {
  const webhooks = [
    { topic: "products/create", address: `${webhookBaseUrl}/api/webhooks/shopify` },
    { topic: "products/update", address: `${webhookBaseUrl}/api/webhooks/shopify` },
    { topic: "products/delete", address: `${webhookBaseUrl}/api/webhooks/shopify` },
    { topic: "app/uninstalled", address: `${webhookBaseUrl}/api/webhooks/shopify` },
  ];

  for (const webhook of webhooks) {
    try {
      const response = await fetch(`https://${shop}/admin/api/2024-10/webhooks.json`, {
        method: "POST",
        headers: {
          "X-Shopify-Access-Token": accessToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ webhook }),
      });

      if (!response.ok) {
        console.error(`Failed to register webhook ${webhook.topic}: ${response.statusText}`);
      } else {
        console.log(`Registered webhook: ${webhook.topic}`);
      }
    } catch (error) {
      console.error(`Error registering webhook ${webhook.topic}:`, error);
    }
  }
}

/**
 * Verify webhook signature
 */
export async function verifyWebhookSignature(
  rawBody: string,
  hmacHeader: string,
  apiSecret: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(apiSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(rawBody)
  );

  const computedHmac = btoa(String.fromCharCode(...new Uint8Array(signature)));

  return hmacHeader === computedHmac;
}

/**
 * Generate a random state for OAuth
 */
export function generateState(): string {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return Array.from(array)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
