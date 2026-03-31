import type { ActionFunctionArgs } from "react-router";
import { getDB } from "~/lib/db.server";

export async function action({ request, context }: ActionFunctionArgs) {
  const env = (context as { cloudflare: { env: { DB: D1Database } } }).cloudflare.env;
  const db = getDB({ cloudflare: { env } });

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  try {
    switch (actionType) {
      case "toggle_autopilot": {
        const productId = formData.get("product_id") as string;
        const enabled = formData.get("enabled") === "1";

        if (!productId) {
          return Response.json({ success: false, error: "product_id required" }, { status: 400 });
        }

        await db.updateProductAutopilot(productId, enabled);
        return Response.json({ success: true, autopilotEnabled: enabled });
      }

      case "update_performance_score": {
        const productId = formData.get("product_id") as string;
        const score = parseFloat(formData.get("score") as string);
        const reasonTagsJson = formData.get("reason_tags") as string;

        if (!productId || isNaN(score)) {
          return Response.json({ success: false, error: "product_id and score required" }, { status: 400 });
        }

        const reasonTags = reasonTagsJson ? JSON.parse(reasonTagsJson) : [];
        await db.updateProductPerformanceScore(productId, score, reasonTags);
        return Response.json({ success: true, score, reasonTags });
      }

      default:
        return Response.json({ success: false, error: "Invalid action" }, { status: 400 });
    }
  } catch (error) {
    console.error("Products API error:", error);
    return Response.json({ success: false, error: String(error) }, { status: 500 });
  }
}
