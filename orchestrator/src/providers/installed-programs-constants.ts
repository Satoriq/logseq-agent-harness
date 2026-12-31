/** Editor folders in the home folder that hold VS Code extensions, and what the source list calls them. */
export const EDITORS = {
  '.vscode': 'VS Code',
  '.vscode-insiders': 'VS Code Insiders',
  '.vscode-oss': 'Code OSS',
  '.vscode-server': 'VS Code Server',
  '.vscode-server-insiders': 'VS Code Server Insiders',
  '.cursor': 'Cursor',
  '.cursor-server': 'Cursor Server',
  '.windsurf': 'Windsurf',
  '.vscode-oss-dev': 'Code OSS Dev',
  '.vscodium': 'VSCodium',
  '.antigravity': 'Antigravity',
};

export const PROGRAM_LABELS = {
  codexApp: 'Codex app',
  chatGptApp: 'ChatGPT app',
  npmCli: 'npm CLI',
  cliPrefix: 'CLI · ',
  extensionSuffix: ' extension',
} as const;

export const SYSTEM_BIN_DIRECTORIES = {
  darwin: ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/opt/local/bin'],
  linux: ['/usr/local/bin', '/usr/bin', '/home/linuxbrew/.linuxbrew/bin', '/snap/bin'],
} as const;

export const HOME_BIN_DIRECTORIES = [
  '.local/bin',
  '.npm-global/bin',
  '.volta/bin',
  '.bun/bin',
  '.cargo/bin',
  '.nix-profile/bin',
  '.local/share/pnpm',
  'bin',
  'scoop/shims',
] as const;

export const LINUX_APP_PARENTS = ['/opt', '/usr/lib', '/usr/share'] as const;
export const LINUX_APPS = ['chatgpt', 'ChatGPT', 'codex', 'Codex', 'codex-desktop'] as const;
export const DESKTOP_APPS = ['ChatGPT', 'Codex'] as const;

/** Characters of the SHA-256 that names an extra source. `isExtraSource` checks the same length. */
export const SOURCE_ID_CHARS = 20;
