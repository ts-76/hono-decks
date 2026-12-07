import { escapeToBuffer } from "hono/utils/html";

/** Same escaping Hono uses for JSX, including apostrophes. */
export function escapeHtml(value: string): string {
  const buffer: [string] = [""];
  escapeToBuffer(value, buffer);
  return buffer[0];
}

/** Inverse of `escapeHtml`. `&amp;` is decoded last so `&amp;quot;` stays `&quot;`. */
export function decodeHtmlEntities(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}
