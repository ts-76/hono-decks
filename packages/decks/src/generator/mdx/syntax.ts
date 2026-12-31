import { codeToHtml } from "shiki";
import { stripEdges } from "../../shared/edge";
import {
  codeOptionHint,
  codeStepsTransformer,
  lineBeyondCode,
  parseCodeOptions,
  parseCodeSteps,
  splitCodeInfo,
  type CodeStep,
} from "./code-block";
import { renderMermaid } from "./mermaid";
import type { LinkCardOgpMetadata } from "./ogp";

export interface MarkdownNode {
  type: string;
  name?: string;
  value?: unknown;
  lang?: string;
  meta?: string;
  url?: string;
  title?: string | null;
  attributes?: MarkdownNode[] | Record<string, unknown>;
  children?: MarkdownNode[];
  data?: {
    hProperties?: Record<string, unknown>;
    /** Parsed expression of an MDX `{…}` child. */
    estree?: { body?: { expression?: LiteralExpression }[] } | null;
  };
}

interface LiteralExpression {
  type: string;
  value?: unknown;
  expressions?: unknown[];
  quasis?: { value: { cooked?: string | null } }[];
}

export function remarkDeckSyntax(input: { linkCardMetadata?: Map<string, LinkCardOgpMetadata> } = {}) {
  return () => (tree: MarkdownNode) => {
    transformDeckSyntaxChildren(tree, input);
  };
}

/** Split only a top-level marker paragraph; code and nested JSX remain untouched. */
export function remarkTwoColumns() {
  return (tree: MarkdownNode) => {
    const children = tree.children ?? [];
    const split = children.findIndex(
      (node) =>
        node.type === "paragraph" &&
        node.children?.length === 1 &&
        node.children[0]?.type === "text" &&
        node.children[0]?.value === "::right::",
    );
    if (split < 0) return;
    const column = (content: MarkdownNode[]): MarkdownNode => ({
      type: "mdxJsxFlowElement",
      name: "div",
      attributes: [{ type: "mdxJsxAttribute", name: "className", value: "hono-decks-column" }],
      children: content,
    });
    tree.children = [column(children.slice(0, split)), column(children.slice(split + 1))];
  };
}

export interface SyntaxWarning {
  code: string;
  message: string;
  hint?: string;
}

export interface CodeHighlightContext {
  warn(this: void, warning: SyntaxWarning): void;
  /** Returns the code selected by a fence's `file` option. */
  readCode(reference: string): Promise<string>;
  /** Makes diagram IDs unique in the page, which holds every slide. */
  slideNumber: number;
}

interface HighlightState extends CodeHighlightContext {
  diagrams: number;
}

/** Highlights code blocks and draws ```mermaid ones. `<CodeBlock lang="mermaid">` shows the source. */
export function remarkCodeHighlight(context: CodeHighlightContext) {
  return (tree: MarkdownNode) => highlightMarkdownNode(tree, { ...context, diagrams: 0 });
}

function transformDeckSyntaxChildren(
  node: MarkdownNode,
  input: { linkCardMetadata?: Map<string, LinkCardOgpMetadata> },
): void {
  if (!Array.isArray(node.children)) return;

  const children: MarkdownNode[] = [];
  for (const child of node.children) {
    transformDeckSyntaxChildren(child, input);
    rejectRemovedFireAuthoring(child);
    children.push(
      fireAttributeNode(child) ??
        zennEmbedNode(child, input) ??
        plainUrlLinkNode(child) ??
        fireDirectiveNode(child) ??
        unknownDirectiveFallback(child) ??
        child,
    );
  }
  node.children = children;
}

function rejectRemovedFireAuthoring(node: MarkdownNode): void {
  if (node.type !== "mdxJsxFlowElement" && node.type !== "mdxJsxTextElement") return;
  if (!Array.isArray(node.attributes)) return;
  if (node.attributes.some((attribute) => attribute.name === "$fire")) {
    throw new Error('The "$fire" prop is not supported. Use fire or fire="effect" on a block-level custom component.');
  }
  if (node.name === "Fire" && node.attributes.some((attribute) => attribute.name === "order")) {
    throw new Error('The Fire "order" prop is not supported. Fires reveal in source order.');
  }
  if (node.name === "Fire") {
    const atAttribute = node.attributes.find((attribute) => attribute.name === "at");
    if (atAttribute) fireAtAttributeValue(atAttribute.value);
  }
}

function fireAttributeNode(node: MarkdownNode): MarkdownNode | undefined {
  if (node.type !== "mdxJsxFlowElement" && node.type !== "mdxJsxTextElement") return undefined;
  if (!Array.isArray(node.attributes)) return undefined;

  const fireAttribute = node.attributes.find(
    (attribute) => attribute.type === "mdxJsxAttribute" && attribute.name === "fire",
  );
  if (!fireAttribute) return undefined;
  const atAttribute = node.attributes.find(
    (attribute) => attribute.type === "mdxJsxAttribute" && attribute.name === "at",
  );

  if (node.name === "Fire") {
    throw new Error('The "fire" attribute is not supported on <Fire>. Use the effect prop instead.');
  }
  if (!node.name || !/^[A-Z]/.test(node.name)) {
    throw new Error('The "fire" attribute is only supported on custom components. Use :::fire for Markdown content.');
  }
  if (node.type !== "mdxJsxFlowElement") {
    throw new Error(
      'The "fire" attribute is only supported on block-level custom components. Move the component to its own line.',
    );
  }
  if (fireAttribute.value !== null && fireAttribute.value !== undefined && typeof fireAttribute.value !== "string") {
    throw new Error('The "fire" attribute accepts no value or a static effect name such as fire="fade-up".');
  }

  const effect = typeof fireAttribute.value === "string" ? fireAttribute.value.trim() : "";
  const at = atAttribute ? fireAtAttributeValue(atAttribute.value) : undefined;
  node.attributes = node.attributes.filter((attribute) => attribute !== fireAttribute && attribute !== atAttribute);
  return mdxElement(
    "Fire",
    [...(effect ? [mdxAttribute("effect", effect)] : []), ...(at ? [mdxAttribute("at", at)] : [])],
    [node],
  );
}

function fireAtAttributeValue(value: unknown): string {
  if (typeof value === "string") {
    const at = value.trim();
    if (/^(?:\d+|[+-]\d+)$/.test(at)) return at;
  }
  throw new Error('The fire "at" attribute accepts a non-negative integer or a relative value such as "+1".');
}

function zennEmbedNode(
  node: MarkdownNode,
  input: { linkCardMetadata?: Map<string, LinkCardOgpMetadata> },
): MarkdownNode | undefined {
  if (node.type !== "paragraph" || !Array.isArray(node.children) || node.children.length !== 2) return undefined;

  const [prefix, link] = node.children;
  if (prefix?.type !== "text" || typeof prefix.value !== "string" || prefix.value.trim() !== "@") return undefined;
  if (link?.type !== "link" || typeof link.url !== "string") return undefined;

  const name = collectMarkdownText(link).trim().toLowerCase();
  if (name === "youtube") {
    return mdxElement(
      "EmbedFrame",
      [
        mdxAttribute("provider", "youtube"),
        mdxAttribute("src", toYoutubeEmbedUrl(link.url)),
        mdxAttribute("fallbackHref", link.url),
        mdxAttribute("title", "YouTube embed example"),
      ],
      [{ type: "text", value: "Open YouTube embed" }],
    );
  }
  if (name === "x") {
    return mdxElement("TweetEmbed", [mdxAttribute("href", link.url), mdxAttribute("label", "Open post on X")], []);
  }
  if (name === "card") {
    const metadata = input.linkCardMetadata?.get(link.url);
    return mdxElement("LinkCard", [mdxAttribute("href", link.url), ...metadataAttributes(metadata)], []);
  }
  if (name === "embed" || name === "iframe") {
    return mdxElement(
      "EmbedFrame",
      [mdxAttribute("src", link.url), mdxAttribute("title", "Embedded content")],
      [{ type: "text", value: "Open embed" }],
    );
  }
  return undefined;
}

function metadataAttributes(metadata: LinkCardOgpMetadata | undefined): MarkdownNode[] {
  if (!metadata) return [];
  return [
    ...(metadata.title ? [mdxAttribute("title", metadata.title)] : []),
    ...(metadata.description ? [mdxAttribute("description", metadata.description)] : []),
    ...(metadata.image ? [mdxAttribute("image", metadata.image)] : []),
    ...(metadata.siteName ? [mdxAttribute("siteName", metadata.siteName)] : []),
  ];
}

function plainUrlLinkNode(node: MarkdownNode): MarkdownNode | undefined {
  if (node.type !== "paragraph" || !Array.isArray(node.children) || node.children.length !== 1) return undefined;

  const [child] = node.children;
  if (child?.type !== "text" || typeof child.value !== "string") return undefined;

  const value = child.value.trim();
  if (!isHttpUrl(value)) return undefined;

  return {
    type: "paragraph",
    children: [
      {
        type: "link",
        url: value,
        children: [{ type: "text", value }],
      },
    ],
  };
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function fireDirectiveNode(node: MarkdownNode): MarkdownNode | undefined {
  if (node.type !== "containerDirective" || node.name !== "fire") return undefined;
  const attributes = directiveAttributes(node);
  if (attributes.order !== undefined) {
    throw new Error('The fire "order" attribute is not supported. Fires reveal in source order.');
  }
  if (attributes.each === undefined && (attributes.depth !== undefined || attributes.every !== undefined)) {
    throw new Error('The fire "depth" and "every" attributes require each="item".');
  }
  if (attributes.each !== undefined) return fireEachItemNode(node, attributes);
  const at = attributes.at !== undefined ? fireAtAttributeValue(attributes.at) : undefined;
  const fireAttributes = [
    ...(typeof attributes.effect === "string" ? [mdxAttribute("effect", attributes.effect)] : []),
    ...(at ? [mdxAttribute("at", at)] : []),
  ];
  return mdxElement("Fire", fireAttributes, node.children ?? []);
}

function fireEachItemNode(node: MarkdownNode, attributes: Record<string, string>): MarkdownNode {
  if (attributes.each !== "item") {
    throw new Error('The fire "each" attribute only accepts "item".');
  }
  const children = node.children ?? [];
  const list = children.length === 1 && children[0]?.type === "list" ? children[0] : undefined;
  if (!list) {
    throw new Error('fire each="item" must contain exactly one Markdown list.');
  }

  const depth = positiveFireInteger(attributes.depth, "depth", 1);
  const every = positiveFireInteger(attributes.every, "every", 1);
  const at = attributes.at !== undefined ? fireAtAttributeValue(attributes.at) : undefined;
  const effect = attributes.effect ? fireEffectToken(attributes.effect) : undefined;
  const items = fireListItems(list, depth);
  for (const [itemIndex, item] of items.entries()) {
    const itemAt = fireListItemAt(at, every, itemIndex);
    item.data = {
      ...item.data,
      hProperties: {
        ...item.data?.hProperties,
        "data-hono-decks-fire": "true",
        ...(itemAt ? { "data-fire-at": itemAt } : {}),
        ...(effect ? { "data-fire-effect": effect } : {}),
      },
    };
  }
  return list;
}

function positiveFireInteger(value: string | undefined, name: "depth" | "every", fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed > 0) return parsed;
  throw new Error(`The fire "${name}" attribute accepts a positive integer.`);
}

function fireListItems(list: MarkdownNode, maxDepth: number, depth = 1): MarkdownNode[] {
  const items: MarkdownNode[] = [];
  for (const item of list.children ?? []) {
    if (item.type !== "listItem") continue;
    items.push(item);
    if (depth >= maxDepth) continue;
    for (const child of item.children ?? []) {
      if (child.type === "list") items.push(...fireListItems(child, maxDepth, depth + 1));
    }
  }
  return items;
}

function fireListItemAt(at: string | undefined, every: number, itemIndex: number): string | undefined {
  if (at && /^\d+$/.test(at)) return String(Number(at) + Math.floor(itemIndex / every));
  if (!at && every === 1) return undefined;
  if (itemIndex === 0) return at;
  return itemIndex % every === 0 ? "+1" : "+0";
}

function fireEffectToken(value: string): string {
  return stripEdges(value.trim().replace(/[^A-Za-z0-9_-]+/g, "-"), "-").toLowerCase() || "fade";
}

function unknownDirectiveFallback(node: MarkdownNode): MarkdownNode | undefined {
  if (node.type === "textDirective") return { type: "text", value: `:${node.name ?? ""}` };
  if (node.type === "leafDirective") return { type: "text", value: `::${node.name ?? ""}` };
  if (node.type === "containerDirective") {
    return {
      type: "paragraph",
      children: [{ type: "text", value: `:::${node.name ?? ""}` }, ...(node.children ?? [])],
    };
  }
  return undefined;
}

function directiveAttributes(node: MarkdownNode): Record<string, string> {
  if (!node.attributes || Array.isArray(node.attributes)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(node.attributes)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      result[key] = String(value);
    }
  }
  return result;
}

function mdxElement(name: string, attributes: MarkdownNode[], children: MarkdownNode[]): MarkdownNode {
  return {
    type: "mdxJsxFlowElement",
    name,
    attributes,
    children,
  };
}

function toYoutubeEmbedUrl(value: string): string {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id ? `https://www.youtube.com/embed/${id}` : value;
    }
    if (host === "youtube.com" || host === "m.youtube.com") {
      if (url.pathname.startsWith("/embed/")) return value;
      const id = url.searchParams.get("v");
      return id ? `https://www.youtube.com/embed/${id}` : value;
    }
    return value;
  } catch {
    return value;
  }
}

async function highlightMarkdownNode(node: MarkdownNode, context: HighlightState): Promise<void> {
  const { warn } = context;
  if (node.type === "code") {
    const info = splitCodeInfo(node.lang, node.meta);
    const { title, file, steps, unsupported } = parseCodeOptions(info.meta);
    const lang = info.lang ?? (file && /\.([A-Za-z0-9]+)(?:#.*)?$/.exec(file)?.[1]);
    const diagramId = `diagram-${context.slideNumber}-${(context.diagrams += 1)}-`;
    const written = typeof node.value === "string" ? node.value : "";
    if (file && written.trim()) throw new Error(`A code block with file="${file}" must be empty.`);
    const code = file ? await context.readCode(file) : written;
    for (const option of unsupported) {
      warn({
        code: "unsupported-code-option",
        message: `Code block option ${option} is not supported and has no effect.`,
        hint: codeOptionHint(option),
      });
    }
    const caption = title ? [mdxAttribute("filename", title)] : [];
    delete node.value;
    delete node.lang;
    delete node.meta;
    if (lang === "mermaid" || lang === "mmd") {
      if (steps) {
        warn({
          code: "unsupported-code-option",
          message: "Line numbers have no effect on a Mermaid diagram.",
          hint: 'Use <CodeBlock lang="mermaid"> to show the source instead.',
        });
      }
      const { svg, width } = await renderMermaid(code, diagramId);
      const attributes = [mdxAttribute("svg", svg), mdxAttribute("width", width), ...caption];
      Object.assign(node, mdxElement("MermaidDiagram", attributes, []));
      return;
    }
    warnAboutMissingLines(steps, code, warn);
    const highlightedHtml = await highlightCodeBlock(code, lang, steps);

    const attributes = [
      ...(lang ? [mdxAttribute("lang", lang)] : []),
      ...caption,
      mdxAttribute("highlightedHtml", highlightedHtml),
    ];
    Object.assign(node, mdxElement("CodeBlock", attributes, [{ type: "text", value: code }]));
    return;
  }

  if (node.type === "mdxJsxFlowElement" && node.name === "CodeBlock") {
    const code = codeBlockSource(node);
    if (code?.trim()) {
      const lang = getMdxStringAttribute(node, "lang");
      const highlight = codeBlockHighlight(node);
      const steps = highlight ? parseCodeSteps(highlight) : undefined;
      if (highlight && !steps) {
        warn({
          code: "unsupported-code-option",
          message: `CodeBlock highlight="${highlight}" is not a list of line numbers and has no effect.`,
          hint: 'Use highlight="2", highlight="2-3,7", or steps such as highlight="2-3|5|all".',
        });
      }
      warnAboutMissingLines(steps, code, warn);
      const highlightedHtml = await highlightCodeBlock(code, lang, steps);
      node.attributes = upsertMdxStringAttribute(node.attributes, "highlightedHtml", highlightedHtml);
    }
    return;
  }

  if (!Array.isArray(node.children)) return;
  await Promise.all(node.children.map((child) => highlightMarkdownNode(child, context)));
}

/**
 * The text of `<CodeBlock>`, reading `{`…`}` and `{"…"}` children as their value.
 * Undefined when a child is computed; the component then renders it as plain code.
 */
function codeBlockSource(node: MarkdownNode): string | undefined {
  const expressions = (node.children ?? []).filter((child) => child.type === "mdxFlowExpression");
  if (!expressions.length) return collectMarkdownText(node);
  const parts = (node.children ?? []).map((child) => {
    if (child.type !== "mdxFlowExpression") return collectMarkdownText(child);
    const expression = child.data?.estree?.body?.[0]?.expression;
    if (typeof expression?.value === "string") return expression.value;
    if (expression?.type !== "TemplateLiteral" || expression.expressions?.length) return undefined;
    return expression.quasis?.[0]?.value.cooked ?? undefined;
  });
  return parts.includes(undefined) ? undefined : parts.join("").replace(/^\n|\n$/g, "");
}

/** `highlight="2-3"` or a literal expression such as `highlight={2}`. */
function codeBlockHighlight(node: MarkdownNode): string | undefined {
  const attributes = Array.isArray(node.attributes) ? node.attributes : [];
  const value = attributes.find((item) => item.type === "mdxJsxAttribute" && item.name === "highlight")?.value;
  if (typeof value === "string") return value;
  const expression = value && typeof value === "object" && "value" in value ? value.value : undefined;
  return typeof expression === "string" ? expression.trim().replace(/^(["'`])(.*)\1$/, "$2") : undefined;
}

function warnAboutMissingLines(
  steps: CodeStep[] | undefined,
  code: string,
  warn: (warning: SyntaxWarning) => void,
): void {
  const line = steps && lineBeyondCode(steps, code);
  if (!line) return;
  const count = code.split("\n").length;
  warn({
    code: "code-line-out-of-range",
    message: `A code block highlights line ${line}, but it has ${count} ${count === 1 ? "line" : "lines"}.`,
  });
}

async function highlightCodeBlock(code: string, lang: string | undefined, steps?: CodeStep[]): Promise<string> {
  const language = lang && /^[A-Za-z0-9_#+.-]+$/.test(lang) ? lang : "text";
  const options = { theme: "github-dark", transformers: steps ? [codeStepsTransformer(steps)] : [] };
  try {
    return await codeToHtml(code, { ...options, lang: language });
  } catch (error) {
    if (language === "text") throw error;
    return codeToHtml(code, { ...options, lang: "text" });
  }
}

function mdxAttribute(name: string, value: string): MarkdownNode {
  return { type: "mdxJsxAttribute", name, value };
}

function getMdxStringAttribute(node: MarkdownNode, name: string): string | undefined {
  const attributes = Array.isArray(node.attributes) ? node.attributes : [];
  const attribute = attributes.find((item) => item.type === "mdxJsxAttribute" && item.name === name);
  return typeof attribute?.value === "string" ? attribute.value : undefined;
}

function upsertMdxStringAttribute(
  attributes: MarkdownNode["attributes"] | undefined,
  name: string,
  value: string,
): MarkdownNode[] {
  const next = Array.isArray(attributes) ? [...attributes] : [];
  const index = next.findIndex((item) => item.type === "mdxJsxAttribute" && item.name === name);
  const attribute = mdxAttribute(name, value);
  if (index === -1) return [...next, attribute];
  next[index] = attribute;
  return next;
}

function collectMarkdownText(node: MarkdownNode): string {
  if (typeof node.value === "string") return node.value;
  if (!Array.isArray(node.children)) return "";
  return node.children.map((child) => collectMarkdownText(child)).join(node.type === "paragraph" ? "\n" : "");
}
