import { parse } from "@babel/parser";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** How a component module exports a name. "unknown" means its value cannot be read statically. */
export type ComponentExportKind = "function" | "island" | "definition" | "unknown";

export interface ComponentExports {
  names: Map<string, ComponentExportKind>;
  /** False when the module re-exports names that cannot be listed statically. */
  complete: boolean;
}

export interface ComponentUse {
  name: string;
  /** The tag sets the per-use `client` prop. */
  client: boolean;
}

interface SyntaxNode {
  type: string;
  [key: string]: any;
}

/** Lists the named exports of a component module without executing it. */
export function readComponentExports(source: string): ComponentExports {
  const program = parse(source, { sourceType: "module", plugins: ["typescript", "jsx"] }).program;
  const body = program.body as unknown as SyntaxNode[];
  const locals = new Map<string, ComponentExportKind>();
  const names = new Map<string, ComponentExportKind>();
  let complete = true;

  for (const statement of body) {
    const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    for (const [name, kind] of declaredNames(declaration)) {
      locals.set(name, kind);
      if (statement.type === "ExportNamedDeclaration") names.set(name, kind);
    }
  }
  for (const statement of body) {
    if (statement.type === "ExportAllDeclaration") complete = false;
    if (statement.type !== "ExportNamedDeclaration") continue;
    for (const specifier of statement.specifiers as SyntaxNode[]) {
      const exported = specifier.exported.name ?? specifier.exported.value;
      const local = statement.source ? undefined : locals.get(specifier.local?.name);
      names.set(exported, local ?? "unknown");
    }
  }
  return { names, complete };
}

function declaredNames(node: SyntaxNode | null | undefined): [string, ComponentExportKind][] {
  if (!node) return [];
  if (node.type === "FunctionDeclaration" && node.id) return [[node.id.name, "function"]];
  if (node.type === "ClassDeclaration" && node.id) return [[node.id.name, "unknown"]];
  if (node.type !== "VariableDeclaration") return [];
  return (node.declarations as SyntaxNode[]).flatMap((item): [string, ComponentExportKind][] =>
    item.id.type === "Identifier" ? [[item.id.name, valueKind(item.init)]] : [],
  );
}

function valueKind(value: SyntaxNode | null | undefined): ComponentExportKind {
  let node = value;
  while (node && ["TSAsExpression", "TSSatisfiesExpression", "ParenthesizedExpression"].includes(node.type)) {
    node = node.expression as SyntaxNode;
  }
  if (node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression") return "function";
  if (node?.type !== "ObjectExpression") return "unknown";
  const properties = node.properties as SyntaxNode[];
  if (properties.some((property) => property.type === "SpreadElement")) return "unknown";
  const client = properties.find((property) => (property.key?.name ?? property.key?.value) === "client");
  if (!client) return "definition";
  if (client.value?.type !== "BooleanLiteral") return "unknown";
  return client.value.value ? "island" : "definition";
}

/** Component tags in a slide, leaving out code samples and names the MDX itself defines. */
export function readComponentUses(slide: string, prelude = ""): ComponentUse[] {
  const uses = new Map<string, ComponentUse>();
  const declared = new Set<string>();
  const visit = (node: SyntaxNode): void => {
    if (node.type === "mdxjsEsm") collectDeclaredNames(node.data?.estree?.body ?? [], declared);
    if ((node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") && /^[A-Z]/.test(node.name ?? "")) {
      const name = String(node.name).split(".")[0]!;
      const client = (node.attributes as SyntaxNode[]).some((attribute) => attribute.name === "client");
      uses.set(name, { name, client: client || Boolean(uses.get(name)?.client) });
    }
    for (const child of (node.children ?? []) as SyntaxNode[]) visit(child);
  };
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).use(remarkMdx);
  for (const source of [prelude, slide]) if (source) visit(processor.parse(source) as unknown as SyntaxNode);
  return [...uses.values()].filter(({ name }) => !declared.has(name));
}

function collectDeclaredNames(body: SyntaxNode[], declared: Set<string>): void {
  for (const statement of body) {
    for (const specifier of (statement.specifiers ?? []) as SyntaxNode[]) {
      if (specifier.local?.name) declared.add(specifier.local.name);
    }
    const declaration = (statement.declaration ?? statement) as SyntaxNode;
    if (declaration.id?.name) declared.add(declaration.id.name);
    for (const item of (declaration.declarations ?? []) as SyntaxNode[]) if (item.id?.name) declared.add(item.id.name);
  }
}
