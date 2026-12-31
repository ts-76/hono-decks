import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { runHonoDecksCli } from "../src/node/cli";
import { exportDecks } from "../src/node/export-decks";

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
});

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const FILES: Record<string, string> = {
  "hono-decks.config.ts": 'export default { mountPath: "/decks", build: { root: "decks" } };',
  "decks/talk/deck.mdx": [
    "---\ntitle: Talk\n---",
    "# Talk",
    "![Logo](./assets/my logo.svg)".replace("my logo", "my%20logo"),
    "<Counter initial={3} />",
    "{/* PRIVATE NOTE */}",
    "---",
    "## Two",
    '<img src="https://cdn.example.com/a.png" alt="" />',
    "[docs](https://example.com/docs)",
  ].join("\n\n"),
  "decks/talk/assets/my logo.svg": SVG,
  "decks/talk/components/index.tsx":
    "export const Counter = { client: true, component: (props: any) => <button>{props.initial}</button> };",
  "decks/talk/components/client/index.tsx":
    'export function Counter({ initial }: any) { return <button title="</script>">{initial}</button>; }',
  "decks/plain.mdx": "# Plain",
  "decks/secret.mdx": "---\ndraft: true\n---\n\n# Secret",
};

async function project(files: Record<string, string> = FILES): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "hono-decks-export-test-"));
  directories.push(cwd);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(cwd, path)), { recursive: true });
    await writeFile(join(cwd, path), content, "utf8");
  }
  await symlink(resolve(import.meta.dirname, "../node_modules"), join(cwd, "node_modules"), "dir");
  return cwd;
}

const input = (cwd: string) => ({ cwd, root: "decks", mountPath: "/decks", out: "site" });
const read = (cwd: string, path: string) => readFile(join(cwd, path), "utf8");

describe("exportDecks", () => {
  it("writes a site without drafts, notes, or presenter pages", async () => {
    const cwd = await project();
    const { files, remote } = await exportDecks(input(cwd));

    expect(files.sort()).toEqual(
      [
        "site/decks/_assets/client.js",
        "site/decks/index.html",
        "site/decks/talk/assets/my logo.svg",
        ...["plain", "talk"].flatMap((slug) =>
          ["", "/overview", "/presentation", "/print", "/render"].map((page) => `site/decks/${slug}${page}/index.html`),
        ),
      ].sort(),
    );
    for (const file of files.filter((path) => path.endsWith(".html"))) {
      expect(await read(cwd, file), file).not.toContain("PRIVATE NOTE");
    }
    expect(await read(cwd, "site/decks/index.html")).not.toContain("Secret");
    expect(await read(cwd, "site/decks/talk/assets/my logo.svg")).toBe(SVG);
    expect(await read(cwd, "site/decks/talk/render/index.html")).toContain('src="/decks/talk/assets/my%20logo.svg"');
    expect(remote).toEqual({ plain: [], talk: ["https://cdn.example.com/a.png"] });
  });

  it("prefixes URLs with the base but not output paths", async () => {
    const cwd = await project();
    const { files } = await exportDecks({ ...input(cwd), base: "/my-repo/", slugs: ["talk"], presenter: true });
    expect(files).toContain("site/decks/talk/presenter/index.html");
    expect(files.some((file) => file.includes("plain"))).toBe(false);
    expect(await read(cwd, "site/decks/talk/index.html")).toContain('src="/my-repo/decks/talk/render"');
    expect(await read(cwd, "site/decks/talk/render/index.html")).toContain('src="/my-repo/decks/_assets/client.js"');
    expect(await read(cwd, "site/decks/talk/presenter/index.html")).toContain("PRIVATE NOTE");
  });

  it("inlines assets and islands into one file per deck", async () => {
    const cwd = await project();
    const { files } = await exportDecks({ ...input(cwd), single: true });
    expect(files.sort()).toEqual(["site/plain.html", "site/talk.html"]);
    const talk = await read(cwd, "site/talk.html");
    expect(talk).toContain(`src="data:image/svg+xml;base64,${Buffer.from(SVG).toString("base64")}"`);
    expect(talk).toContain("hydrateDeckIslands");
    expect(talk).not.toMatch(/["'(]\/decks\//);
    expect(talk).not.toContain('title: "</script>"');
    expect(talk).not.toContain("PRIVATE NOTE");
    expect(await read(cwd, "site/plain.html")).not.toContain('<script type="module"');
  });

  it("explains failures and keeps the previous export", async () => {
    const cwd = await project({ ...FILES, "decks/broken.mdx": "# One\n\n---\n\n<Missing />" });
    await mkdir(join(cwd, "site"));
    await writeFile(join(cwd, "site/keep.txt"), "keep");
    await expect(exportDecks(input(cwd))).rejects.toThrow(/broken\/render: Render failed in .* slide 2: .*Missing/s);
    expect(await readdir(join(cwd, "site"))).toEqual(["keep.txt"]);
    await expect(exportDecks({ ...input(cwd), slugs: ["none"] })).rejects.toThrow("Deck not found: none");
    await expect(exportDecks({ ...input(cwd), slugs: ["secret"] })).rejects.toThrow("is a draft");
    await expect(exportDecks({ ...input(cwd), out: "../outside" })).rejects.toThrow("relative path inside");
  });
});

describe("hono-decks export", () => {
  it("exports selected decks and reports notes, remote resources, and invalid options", async () => {
    const cwd = await project();
    const run = async (...args: string[]) => {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const { exitCode } = await runHonoDecksCli({
        argv: ["export", ...args],
        cwd,
        stdout: (line) => stdout.push(line),
        stderr: (line) => stderr.push(line),
      });
      return { exitCode, stdout, stderr: stderr.join("\n") };
    };
    const ok = await run("talk", "--presenter");
    expect(ok).toMatchObject({ exitCode: 0, stdout: ["Exported 9 files to dist-decks"] });
    expect(ok.stderr).toContain("presenter pages include speaker notes");
    expect(ok.stderr).toContain("https://cdn.example.com/a.png");
    expect((await run("--single", "--presenter")).stderr).toContain("remove --presenter");
    expect((await run("--zip")).stderr).toContain("Unknown option: --zip");
  });
});
