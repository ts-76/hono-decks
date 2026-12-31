# Release channels

| Git branch | npm tag | Version example | Hono | Publication |
| --- | --- | --- | --- | --- |
| `main` | `latest` | `2.3.0` | `^4.13.16 || ^5.0.2` | Push to main, or manual Release dispatch |
| `next` | `next` | `3.0.0-next.1` | `^5.0.2` for the current experiments | Manual Release dispatch on next only |

Versions are examples. semantic-release uses the last reachable release and Conventional Commits. Squash titles and breaking-change footers matter. The stable Hono 5 compatibility work, viewer fixes and internal cleanup ship together in a single feature PR. A preview dropping Hono 4 needs a breaking commit. No RC branch or tag is configured.

The workflow runs semantic-release 26 on Node 26.15.1. The isolated npm publisher
is installed and verified first on Node 24.22.1. Its wrapper keeps the absolute
Node 24 executable path when the release coordinator switches runtimes.

## Choosing a target

- Keep experimental Hono APIs out of stable runtime code, bundles, examples and public declarations. Test the packed package against both supported Hono majors.
- Use PRs into `next` for experiments such as Signals and defineHandler. Document preview APIs and changes to installation requirements in that branch. Preview consumers explicitly opt in with `bun add hono-decks@next hono@^5.0.2` once published. Check availability first with `npm view hono-decks dist-tags`.
- Merge stable fixes forward into `next`. After the initial stable squash release, merge the tagged main history into next before the first preview publication. Keep the preview changes and its compatibility matrix when resolving conflicts.
- Promote reviewed changes via a PR to main. Check upstream API stability, the public type diff, the packed browser and Worker builds, navigation, rendering and cleanup. Preserve the stable peer range or explicitly plan a major release with migration notes. Avoid merging the experimental branch wholesale.

## Release checklist

1. Verify the target branch, latest stable tag ancestry and intended squash message. Run `pnpm run check`, `pnpm run smoke:package:compat` and `node --test scripts/release/*.test.mjs`. Confirm the PR checks, including browser rendering, passed on the intended commit.
2. For stable, merging a release-worthy PR starts the workflow. For previews, confirm the workflow is present on the default branch, select the Release workflow and explicitly choose the next branch after approval. A push to next alone never publishes.
3. The isolated publisher checks branch, tag and version together, and verifies tested archive contents. Stable accepts plain versions. Next accepts only versions ending in `-next.N` with a positive integer. Keep provenance and archive checks enabled on both channels.
4. Verify the published Git tag, GitHub release, archived tarball and npm dist-tags. Confirm that publishing a preview left latest unchanged. To leave the preview, install `hono-decks@latest` and remove any preview-only APIs.

## Verifying a published version

Fetch tags and full history before running `vp run release:plan` or `vp run release:verify`.
Both use the highest stable version tag reachable from HEAD for `latest`.
On the preview branch, use `RELEASE_DIST_TAG=next vp run release:verify` for reachable
`vX.Y.Z-next.N` tags. Missing tags fail closed. To check a specific version against
a channel, set `RELEASE_VERSION` explicitly. The checked-in manifest version is
only the bootstrap baseline for semantic-release. Do not move tags to match it.
