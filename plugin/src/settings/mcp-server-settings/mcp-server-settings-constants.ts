import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';

export const MCP_SERVER_CLASS = {
  card: SETTINGS_CLASS.card,
  rows: 'lsai-mcp-server-rows',
  row: 'lsai-mcp-server-row',
  about: 'lsai-mcp-server-about',
  name: 'lsai-mcp-server-name',
  detail: 'lsai-mcp-server-detail',
  controls: 'lsai-mcp-server-controls',
  status: 'lsai-mcp-server-status',
  button: SETTINGS_CLASS.button,
} as const;

/** An Orchestrator without the MCP routes answers 404. */
export const OUTDATED_ORCHESTRATOR_ERROR = /not found|404/i;

export const MCP_SERVER_TEXT = {
  check: 'Check',
  checkTitle: (server: string) => `Connect to ${server} and read its tools again`,
  turnOff: 'Turn off',
  turnOn: 'Turn on',
  remove: 'Remove',
  removeTitle: (server: string) => `Remove ${server} and delete its token or sign-in`,
  off: 'Off',
  notChecked: 'On',
  toolCount: (count: number) => `On, ${count} ${count === 1 ? 'tool' : 'tools'}`,
  token: 'token saved',
  tokenUnencrypted: 'token saved, not encrypted',
  signIn: 'signed in',
  signInUnencrypted: 'signed in, not encrypted',
  signInOver: 'sign in again from the + menu',
  none: 'No servers yet. Add one from the + menu of a chat.',
  loading: 'Loading the connected servers…',
  connecting: (server: string) => `Connecting to ${server}…`,
  checked: (server: string) => `${server} answered.`,
  turnedOn: (server: string) => `${server} is on.`,
  turnedOff: (server: string) => `${server} is off. Chats can no longer use it.`,
  removed: (server: string) => `${server} was removed.`,
  failed: 'That did not work.',
  noOrchestrator: 'Set up the Orchestrator first: it connects to the servers.',
  outdatedOrchestrator: 'This Orchestrator is older than the panel. Restart it from Engine, then reopen Settings.',
  offlineOrchestrator: 'The Orchestrator is not answering. Start it, then reopen Settings.',
} as const;
