const packageRoot = "packages/decks";

export default {
  branches: ["main", { name: "next", channel: "next", prerelease: "next" }],
  tagFormat: "v${version}",
  plugins: [
    [
      "@semantic-release/commit-analyzer",
      {
        preset: "conventionalcommits",
        releaseRules: [
          { breaking: true, release: "major" },
          { type: "feat", release: "minor" },
          { type: "fix", scope: "ci", release: false },
          { type: "fix", scope: "!(ci)", release: "patch" },
          { type: "perf", release: "patch" },
        ],
      },
    ],
    ["@semantic-release/release-notes-generator", { preset: "conventionalcommits" }],
    ["@semantic-release/npm", { pkgRoot: packageRoot }],
    "@semantic-release/github",
  ],
};
