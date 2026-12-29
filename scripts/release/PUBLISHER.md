# Private npm publisher dependency exception

The private runtime pins `postcss-selector-parser` 7.2.1 and omits the unused `npm init` dependencies `init-package-json` and `promzard`. The upstream npm manifest retains its declared ranges. The installer extracts only the locked packages from verified archives, so this runtime does not support project initialization. Do not run a dependency install inside it.

The publisher reconstructs the official npm 11.21.3 CLI from integrity-pinned archives. Its private lock selects `glob` 14.0.7, `minimatch` 11.0.10 and `tar` 8.1.3 outside the ranges specified by npm and several of its dependencies. These pins support the restricted release commands. The lock also pins `path-scurry` 3.0.0 and `@isaacs/nonrecursive-glob-match` 1.1.0.

`glob` 14.0.7 addresses GHSA-c6wh-w8c3-cv3g and GHSA-qxr8-q827-836c. Its default bundles still embed `minimatch` 11.0.5. After verifying the archive integrity, reconstruction switches both CommonJS and ESM to glob's published raw entrypoints and removes the bundles and their sourcemaps. The raw entrypoints load the pinned `minimatch` 11.0.10.

Verification compares embedded third-party source with the installed packages in the OSV inventory. It also checks the embedded source paths and contents of all four self-contained tar bundles against individual module maps from the same pinned archive. The reconstruction also adapts the pack and tarball publication paths in npm and pacote to tar 8's create, list and extract APIs. Integrity hashes cover the resulting runtime files, and a fresh OSV audit must have zero unreviewed findings.

The publisher CI also checks the actual pinned CLI's pack/ignore behavior, version operation, and `publish` and `stage publish` dry-runs against a local registry that rejects writes. These checks do not establish compatibility for other npm commands or prove real OIDC exchange, provenance signing, or registry acceptance. The existing release-time OIDC, exact-artifact and provenance gates remain required. Replace this exception with an upstream-supported dependency set when available; update the lock, inventory, file hashes, bundle verification and tests together.
