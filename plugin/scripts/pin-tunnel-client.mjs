// Rebuilds orchestrator/src/mcp/chatgpt-tunnel/tunnel-client-manifest.ts: the release of OpenAI's tunnel-client that the
// Orchestrator downloads. Run it only to move to another release on purpose. For the arguments see pin-release.mjs.
import { pinRelease } from './pin-release.mjs';

/** OpenAI's names for what Node calls win32 and x64. */
const releaseName = (system) => system.replace('win32', 'windows').replace('x64', 'amd64');

await pinRelease({
  repository: 'openai/tunnel-client',
  checksumFile: 'SHA256SUMS.txt',
  assetName: (version, system) => `tunnel-client-v${version}-${releaseName(system)}.zip`,
  target: 'orchestrator/src/mcp/chatgpt-tunnel/tunnel-client-manifest.ts',
  script: 'pin-tunnel-client.mjs',
  typesImport: '../../runtime/pinned-archive/types.ts',
  constant: 'TUNNEL_CLIENT_MANIFEST',
  description: (version) => [
    `The release of OpenAI's tunnel-client that the Orchestrator downloads (${version}), with the size and SHA-256`,
    "of its zip per system. Each checksum is in the release's SHA256SUMS.txt and in GitHub's digest of the asset.",
  ],
});
