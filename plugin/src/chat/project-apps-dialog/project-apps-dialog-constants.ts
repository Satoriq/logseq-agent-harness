export const PROJECT_APPS_CLASS = {
  text: 'lsai-hint',
  command: 'lsai-mic-help-command',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
} as const;

export const PROJECT_APPS_KEY = 'project-apps';

export const PROJECT_APPS_TEXT = {
  title: (name: string) => `Claude Code and “${name}”`,
  close: 'Close',
  loading: 'Asking the Bridge…',
  noBridge: 'This needs the Bridge. Start it from the Engine menu, then open this again.',
  about:
    'Connect Claude Code to this project, and it can read and change the project’s notes from VS Code or the terminal. Its changes show a card here, unless Settings → Connected apps says Allow.',
  connect: 'Connect',
  connectTitle: 'Makes a connection for this project only',
  disconnect: 'Disconnect',
  disconnectTitle: 'Cuts this project’s connection at once',
  run: 'Run this once in the terminal, in the folder of your repo. Then start Claude Code there again.',
  ownServer:
    'If Claude Code also has Logseq’s own MCP server, remove it (claude mcp list shows it). That one has no privacy filter and is not limited to a project.',
  codex: 'Claude Desktop and Codex connect without a project. They can open it by name.',
  copy: 'Copy command',
  copied: 'Command copied.',
  copyFailed: 'Select and copy the command shown above.',
  failed: 'The Bridge did not answer.',
} as const;

/** What Claude Code may reach. The project's own notes are the default. */
export const GRAPH_ACCESS = {
  label: 'Graph access',
  hint: 'Project: this project, its sub-projects and related pages, which are the links under “Pages” on the project’s page. Full graph: every note that your privacy rules allow.',
  choices: [
    { isLimited: true, label: 'Project' },
    { isLimited: false, label: 'Full graph' },
  ],
} as const;

export const SAVED_CHATS = {
  label: 'Saved chats',
  hint: 'Connected apps can read the chats saved for this project.',
} as const;
