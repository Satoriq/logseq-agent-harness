// Rebuilds orchestrator/src/automation/helper-app/electron-manifest.ts: the Electron release the Logseq AI helper app is
// built from. Run it only to move to another Electron release on purpose. For the arguments see pin-release.mjs.
import { pinRelease } from './pin-release.mjs';

await pinRelease({
  repository: 'electron/electron',
  checksumFile: 'SHASUMS256.txt',
  assetName: (version, system) => `electron-v${version}-${system}.zip`,
  target: 'orchestrator/src/automation/helper-app/electron-manifest.ts',
  script: 'pin-electron.mjs',
  typesImport: '../../runtime/pinned-archive/types.ts',
  constant: 'ELECTRON_MANIFEST',
  description: (version) => [
    `The Electron release the helper app is built from (${version}), with the size and SHA-256 of its zip`,
    "per system. Each checksum is in the release's SHASUMS256.txt and in GitHub's digest of the asset.",
  ],
});
