import type { Context, Env } from "hono";
import type { DecksRouterOptions } from "./router";

export async function resolveVisibleDeck<E extends Env>(
  c: Context<E>,
  options: Pick<DecksRouterOptions<E>, "dev" | "source">,
  slug: string,
) {
  const deck = await options.source.getCompiledDeck(c, slug);
  if (!deck) return;
  const dev = await isDevEnabled(c, options);
  if (!dev && deck.meta.draft) return;
  return { deck, dev };
}

export async function isDevEnabled<E extends Env>(
  c: Context<E>,
  options: Pick<DecksRouterOptions<E>, "dev">,
): Promise<boolean> {
  if (typeof options.dev === "function") return Boolean(await options.dev({ c }));
  if (typeof options.dev === "boolean") return options.dev;
  return inferToolchainDevMode();
}

function inferToolchainDevMode(): boolean {
  try {
    return process.env.NODE_ENV === "development";
  } catch {
    return false;
  }
}
