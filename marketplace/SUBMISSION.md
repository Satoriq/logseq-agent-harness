# Logseq Marketplace submission

## Release

1. Update the SemVer version in [plugin/package.json](../plugin/package.json), the plugin lockfile
   and the `?__v__=` URL in [plugin/index.html](../plugin/index.html).
2. With [development dependencies](../docs/TESTING.md#automated-checks) installed, run
   `npm --prefix plugin run release:package` from the repository root. This builds the plugin,
   runs its unit tests and writes the ZIP and SHA-256 file in `plugin/release/`.
3. Extract the ZIP and [load it as an unpacked plugin](../docs/TESTING.md#load-the-build-and-connect).
   Check the panel and the bundled Orchestrator before publishing.
4. Once the release commit is on `main`, push its exact `v<version>` tag. The
   [publish workflow](../.github/workflows/publish.yml) runs [CI](../.github/workflows/ci.yml),
   checks ancestry and version, rebuilds, then attaches `logseq-agent-harness-<version>.zip` and
   its `.sha256` file to the GitHub release.

## Marketplace pull request

1. Fork [`logseq/marketplace`](https://github.com/logseq/marketplace).
2. Create `packages/logseq-agent-harness/manifest.json` in the fork.
3. Copy the contents of this directory's `manifest.json` into it.
4. Open a pull request to `logseq/marketplace`.

## Review notes

- This is a desktop-only, Logseq DB-only plugin: `web` is false and both DB flags are true.
- `effect` is intentionally true. The panel uses Logseq's host DOM so it can coexist with the
  editor; it does not grant the plugin permission to run arbitrary operating-system commands.
- Users can start a session, connect to an existing Orchestrator or install a per-user login service.
  The panel offers a [manual command](../docs/GUIDE.md#starting-the-orchestrator) when launch fails.
  Only the manual Windows and Linux installers can download a missing Node runtime.

- The repository README contains a real panel screenshot, as Marketplace asks for.
