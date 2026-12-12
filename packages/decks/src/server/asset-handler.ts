import type { Context, Env } from "hono";
import type { DecksRouterOptions } from "./router";
import { resolveVisibleDeck } from "./access";
import { extractAssetPath } from "./path-utils";
export async function serveAsset<E extends Env>(c: Context<E>, options: DecksRouterOptions<E>, slug: string) {
  const assetPath = extractAssetPath(c.req.path, slug);
  const page = await resolveVisibleDeck(c, options, slug);
  if (!page) return c.notFound();
  const response = await options.source.getAsset?.(c, slug, assetPath);
  if (!response) return c.notFound();
  const headers = new Headers(response.headers);
  if (page.dev) {
    headers.set("cache-control", "no-store");
    headers.delete("etag");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  const etag = headers.get("etag");
  const candidates = c.req
    .header("if-none-match")
    ?.split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""));
  if (
    response.status === 200 &&
    etag &&
    !headers.get("cache-control")?.includes("no-store") &&
    candidates?.some((tag) => tag === "*" || tag === etag.replace(/^W\//, ""))
  ) {
    await response.body?.cancel();
    return new Response(null, { status: 304, headers });
  }
  return response;
}
