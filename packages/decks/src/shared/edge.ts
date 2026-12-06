/** Trim one repeated character from both ends without a regular expression. */
export function stripEdges(value: string, char: string): string {
  let start = 0;
  let end = value.length;
  while (value[start] === char) start += 1;
  while (end > start && value[end - 1] === char) end -= 1;
  return value.slice(start, end);
}

/** Download and export names. Edge dashes are trimmed in linear time. */
export function safeFilename(value: string): string {
  const sanitized = value.trim().replaceAll(/[^a-zA-Z0-9._-]+/g, "-");
  return stripEdges(sanitized, "-") || "deck";
}
