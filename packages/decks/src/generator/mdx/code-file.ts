import { dedent } from "../../shared/dedent";
import { closestName } from "../../shared/suggest";
import { dirname, normalizePath } from "../../shared/path-text";

export interface CodeFileReference {
  /** Path from the project root. */
  path: string;
  /** Region name, or lines such as `L10-L20`. */
  part?: string;
}

/** `./x.ts` is relative to the deck file; `/src/x.ts` starts at the project root. */
export function resolveCodeFile(reference: string, deckPath: string): CodeFileReference {
  const [file, part] = splitReference(normalizePath(reference));
  const segments = file.startsWith("/") ? [] : dirname(normalizePath(deckPath)).split("/");
  for (const segment of file.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment !== "..") segments.push(segment);
    else if (segments.filter((item) => item !== ".").length) segments.pop();
    else throw new Error(`Code file "${reference}" is outside the project.`);
  }
  const path = segments.filter((segment) => segment !== "" && segment !== ".").join("/");
  if (!path) throw new Error(`Code file "${reference}" is not a file path.`);
  return { path, ...(part ? { part } : {}) };
}

function splitReference(reference: string): [string, string | undefined] {
  const hash = reference.indexOf("#");
  return hash < 0 ? [reference, undefined] : [reference.slice(0, hash), reference.slice(hash + 1)];
}

/** Picks the referenced region or lines, without region markers and shared indentation. */
export function selectCode(source: string, { path, part }: CodeFileReference): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const range = part === undefined ? undefined : /^L(\d+)(?:-L?(\d+))?$/.exec(part);
  const selected =
    part === undefined ? lines : range ? selectRange(lines, range, path) : selectRegion(lines, part, path);
  const code = dedent(selected);
  if (!code) throw new Error(`Code file "${path}"${part ? ` has no code in "${part}"` : " is empty"}.`);
  return code;
}

function selectRange(lines: string[], range: RegExpExecArray, path: string): string[] {
  const start = Number(range[1]);
  const end = Number(range[2] ?? range[1]);
  const count = lines.at(-1) === "" ? lines.length - 1 : lines.length;
  if (start < 1 || end < start || end > count) {
    throw new Error(`Code file "${path}" has ${count} lines, so "${range[0]}" cannot be shown.`);
  }
  return lines.slice(start - 1, end);
}

function selectRegion(lines: string[], name: string, path: string): string[] {
  const markers = lines.map(regionMarker);
  const start = markers.findIndex((marker) => marker?.type === "region" && marker.name === name);
  if (start < 0) {
    const names = markers.flatMap((marker) => (marker?.type === "region" && marker.name ? [marker.name] : []));
    const near = closestName(name, names);
    throw new Error(`Region "${name}" was not found in "${path}".${near ? ` Did you mean "${near}"?` : ""}`);
  }
  let depth = 0;
  for (let index = start; index < lines.length; index += 1) {
    const marker = markers[index];
    if (marker) depth += marker.type === "region" ? 1 : -1;
    if (depth === 0) return lines.slice(start, index).filter((_, offset) => !markers[start + offset]);
  }
  throw new Error(`Region "${name}" in "${path}" has no matching #endregion.`);
}

const COMMENT_OPENERS = ["//", "/*", "<!--", "--", ";", "%"];

/** Editor folding markers: `// #region name`, `# region name`, `<!-- #endregion -->`. */
function regionMarker(line: string): { type: "region" | "endregion"; name: string } | undefined {
  const text = line.trim();
  const opener = COMMENT_OPENERS.find((item) => text.startsWith(item)) ?? "";
  const match = /^#\s*(region|endregion)(?![\w-])(.*)$/.exec(text.slice(opener.length).trim());
  if (!match) return undefined;
  // Letters and digits only, so a closing comment such as "*/" is not part of the name.
  const name = match[2]!.split(/[^\p{L}\p{N}_.-]+/u).filter((word) => /[\p{L}\p{N}_]/u.test(word));
  return { type: match[1] as "region" | "endregion", name: name.join(" ") };
}
