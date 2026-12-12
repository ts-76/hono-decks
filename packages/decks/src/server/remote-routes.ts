import { resolveTimerDisplay, talkPlan } from "../shared/talk-time";
import { parseDuration } from "../deck/duration";
import { renderRemotePage } from "./remote/ui";
import type { Env, Hono } from "hono";
import type { DecksRouterOptions } from "./router";
import type { resolveRouterDocument as DocumentResolver } from "./router";
import { resolveVisibleDeck } from "./access";
export function registerRemoteRoutes<E extends Env>(
  router: Hono<E>,
  options: DecksRouterOptions<E>,
  resolveMountPath: (path: string, suffix: string) => string,
  resolveRouterDocument: typeof DocumentResolver,
) {
  router.get("/:slug/remote", async (c) => {
    const remote = options.remote;
    if (!remote || !remote.namespace({ c })) return c.notFound();
    const slug = c.req.param("slug");
    const page = await resolveVisibleDeck(c, options, slug);
    if (!page) return c.notFound();
    const { deck } = page;
    if (!(await remote.authorize({ c, slug, role: "presenter" }))) return c.text("Forbidden", 403);
    const mountPath = resolveMountPath(c.req.path, `/${slug}/remote`);
    const document = await resolveRouterDocument(c, options, "presenter", mountPath, deck);
    c.header("Cache-Control", "private, no-store");
    const presenterDuration = options.presenter === false ? undefined : options.presenter?.duration;
    const duration = presenterDuration === undefined ? deck.meta.duration : parseDuration(presenterDuration, "seconds");
    const display = resolveTimerDisplay(
      deck.meta.timer,
      options.presenter === false ? undefined : options.presenter?.timer,
    );
    return c.html(
      renderRemotePage(deck, document, options.messages, { duration, display, plan: talkPlan(deck.slides) }),
    );
  });

  router.get("/:slug/remote/socket", async (c) => {
    const remote = options.remote;
    const namespace = remote?.namespace({ c });
    if (!remote || !namespace) return c.notFound();
    const slug = c.req.param("slug");
    const page = await resolveVisibleDeck(c, options, slug);
    if (!page) return c.notFound();
    const { deck } = page;
    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") return c.text("Upgrade required", 426);
    const role = c.req.query("role");
    if (role !== "presenter" && role !== "follower") return c.text("Forbidden", 403);
    const origin = c.req.header("origin");
    if ((origin && origin !== new URL(c.req.url).origin) || !(await remote.authorize({ c, slug, role }))) {
      return c.text("Forbidden", 403);
    }
    const headers = new Headers(c.req.raw.headers);
    headers.set("X-Hono-Decks-Role", role);
    headers.set("X-Hono-Decks-Slide-Count", String(deck.slides.length));
    const request = new Request(c.req.raw, { headers });
    return namespace.get(namespace.idFromName(remote.session?.({ c, slug }) ?? slug)).fetch(request);
  });
}
