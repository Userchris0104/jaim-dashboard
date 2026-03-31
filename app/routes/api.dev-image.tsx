/**
 * Development-only image storage endpoint
 * Saves base64 images to the public folder for local development
 * In production, R2 should be used instead
 */

import type { Route } from "./+types/api.dev-image";
import { writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

const LOCAL_STORAGE_PATH = "./public/generated-ads";

export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const { key, dataUrl } = await request.json();

    if (!key || !dataUrl) {
      return Response.json({ error: "key and dataUrl required" }, { status: 400 });
    }

    // Parse the data URL
    const matches = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!matches) {
      return Response.json({ error: "Invalid base64 data URL format" }, { status: 400 });
    }

    const base64Data = matches[2];

    // Convert base64 to buffer
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // Write to file
    const filePath = join(LOCAL_STORAGE_PATH, key);
    const dir = dirname(filePath);

    if (!existsSync(dir)) {
      await mkdir(dir, { recursive: true });
    }

    await writeFile(filePath, bytes);

    const url = `/generated-ads/${key}`;
    console.log("[DevImage] Saved:", url);

    return Response.json({ success: true, url });
  } catch (error) {
    console.error("[DevImage] Error:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to save image" },
      { status: 500 }
    );
  }
}

export async function loader() {
  return Response.json({ service: "dev-image", status: "ready" });
}
