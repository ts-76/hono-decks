/** Path strings shared by the compiler and the Worker. Mount paths are trimmed without a regular expression. */

export function normalizePath(path: string): string {
  return path
    .replaceAll("\\", "/")
    .replace(/^\.\/+/, "")
    .replace(/\/+/g, "/");
}

export function dirname(path: string): string {
  const normalized = normalizePath(path);
  const index = normalized.lastIndexOf("/");
  return index === -1 ? "." : normalized.slice(0, index);
}

/** One leading slash, no trailing slash. `/` stays `/`. Linear in the input length. */
export function normalizeMountPath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "/") return "/";
  let start = 0;
  let end = trimmed.length;
  while (trimmed[start] === "/") start += 1;
  while (end > start && trimmed[end - 1] === "/") end -= 1;
  return `/${trimmed.slice(start, end)}`;
}

/**
 * Compares a compiled asset URL with a request path. Hono decodes part of `c.req.path`
 * (spaces and non-ASCII text, but not "#" or "%"), so both sides are decoded first.
 */
export function matchesAssetPath(publicPath: string, slug: string, assetPath: string): boolean {
  return decodePath(publicPath).endsWith(`/${slug}/assets/${decodePath(assetPath)}`);
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
