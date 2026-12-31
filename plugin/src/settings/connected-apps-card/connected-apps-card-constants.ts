import type { ConnectedAppId, RefusalReason, TunnelProblem } from '../../../../core/src/contracts/connected-apps.ts';
import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';

export const CONNECTED_APPS_CLASS = {
  card: SETTINGS_CLASS.card,
  rows: 'lsai-app-link-rows',
  howToUse: 'lsai-app-link-how',
  row: 'lsai-app-link-row',
  head: 'lsai-app-link-head',
  name: 'lsai-app-link-name',
  graphs: 'lsai-app-link-graphs',
  graph: 'lsai-app-link-graph',
  graphText: 'lsai-app-link-graph-text',
  server: 'lsai-app-link-server',
  dot: 'lsai-app-link-dot',
  controls: 'lsai-app-link-controls',
  about: 'lsai-app-link-about',
  state: 'lsai-app-link-state',
  form: 'lsai-app-link-form',
  field: 'lsai-app-link-field',
  input: SETTINGS_CLASS.input,
  error: SETTINGS_CLASS.error,
  mainButton: SETTINGS_CLASS.mainButton,
  button: SETTINGS_CLASS.button,
} as const;

/** While something is about to change: a tunnel that starts, or an app the user has to open again. */
export const BUSY_POLL_MS = 3_000;
export const IDLE_POLL_MS = 15_000;

/** An Orchestrator without these routes answers 404. */
export const OUTDATED_ORCHESTRATOR_ERROR = /not found|404/i;

export const OPENAI_PAGE = {
  tunnels: 'https://platform.openai.com/settings/organization/tunnels',
  keys: 'https://platform.openai.com/settings/organization/api-keys',
  plugins: 'https://chatgpt.com/plugins',
} as const;

type AppText = {
  name: string;
  about: string;
  /** What finishes a connection the Orchestrator has not heard from yet. */
  waiting: string;
};

export const APP_TEXT: Readonly<Record<ConnectedAppId, AppText>> = {
  'claude-desktop': {
    name: 'Claude Desktop and claude.ai',
    about: 'claude.ai can use your notes only while Claude Desktop is open on this computer.',
    waiting: 'Waiting for Claude Desktop: quit it and open it again.',
  },
  codex: {
    name: 'Codex and the ChatGPT app',
    about:
      'For Codex and for Codex or Work in the ChatGPT app. Ordinary chats in that app do not call local tools yet.',
    waiting: 'Waiting for Codex: quit it and open it again, then start a new chat.',
  },
  chatgpt: {
    name: 'ChatGPT site',
    about:
      "Goes through OpenAI's own tunnel program, which the Orchestrator runs while this is connected. One tunnel serves one graph.",
    waiting: '',
  },
};

export const CONNECTED_APPS_TEXT = {
  connect: (graph: string) => `Connect "${graph}"`,
  connectInstead: (graph: string) => `Use "${graph}" instead`,
  howToUse: (graph: string) =>
    `Each graph has a connection of its own and never answers for another one. In a chat, name the graph: "Find my trip notes in ${graph}".`,
  noGraph: 'Open a graph in this window to connect it.',
  repair: 'Repair',
  disconnect: 'Disconnect',
  forgetKey: 'Delete key',
  connecting: 'Connecting…',
  repairing: 'Repairing…',
  disconnecting: 'Disconnecting…',
  forgetting: 'Deleting the key…',
  loading: 'Checking the connections…',
  off: 'Not connected.',
  notInstalled: 'Not connected. The app was not found on this computer.',
  broken:
    'Not working: its settings no longer start this Orchestrator. Press Repair, then quit the app and open it again.',
  running: 'Connected. The app is open.',
  otherGraph: (graph: string, openGraph: string | null) =>
    `Paused${openGraph ? ` while this window shows "${openGraph}"` : ''}. It answers when you open "${graph}" here.`,
  old: 'Made before each graph had its own connection, so it gives no notes any more. Connect a graph, then quit the app and open it again.',
  lastUsed: (time: string) => `Last used ${time}.`,
  lastRefused: (time: string, reason: string) => `The last request, ${time}, was refused: ${reason}`,
  noOrchestrator: 'Set up the Orchestrator first: these apps reach your notes through it.',
  otherWindow: (graph: string | null) =>
    `These apps work with ${graph ? `the window that shows "${graph}"` : 'another Logseq window'}. To use this window instead, move the Orchestrator here above, under Orchestrator service.`,
  outdatedOrchestrator: 'This Orchestrator is older than the panel. Restart it above, under Orchestrator service.',
  offlineOrchestrator: 'The Orchestrator is not answering. Start it above, under Orchestrator service.',
  failed: 'That did not work.',
} as const;

/** What the user reads after "was refused:". */
export const REFUSAL_TEXT: Readonly<Record<RefusalReason, (openGraph: string) => string>> = {
  'other-graph': (openGraph) => `the window with the Orchestrator showed "${openGraph}".`,
  'other-folder': (openGraph) => `the window with the Orchestrator showed the "${openGraph}" of another Logseq.`,
  'no-graph': () => 'no graph was open.',
  'graph-unavailable': () => 'Logseq did not find this graph. Check that Logseq is running.',
  'lists-pending': () => 'Logseq had not sent the privacy lists of this graph yet.',
  busy: () => 'Logseq took too long to answer.',
  failed: () => 'the Orchestrator could not check the graph. Its log has the error.',
};

/** How OpenAI's keys start. */
export const OPENAI_KEY_START = 'sk-';

export const TUNNEL_TEXT = {
  starting: 'Connecting to OpenAI…',
  downloading: "Downloading OpenAI's tunnel program and checking it, then connecting…",
  connected: 'Connected to OpenAI.',
  lastStep: (server: string, tunnelId: string) =>
    `Last step, only once: press the button to copy the tunnel id and open ChatGPT. There, press +, then Add custom MCP server. Name it ${server}, choose Tunnel, paste the id (${tunnelId}) and choose No authentication.`,
  openPlugins: 'Copy id and open ChatGPT',
  id: '1. Create a tunnel for your ChatGPT workspace, copy its id and paste it here.',
  idPlaceholder: 'tunnel_…',
  idLabel: 'Tunnel id',
  createTunnel: 'Create a tunnel',
  key: '2. Create an API key with only Tunnels: Read and Use, and paste it. The rest then runs by itself.',
  keySaved: '2. Your key is saved. Paste another one to replace it.',
  keySavedUnencrypted:
    '2. Your key is saved in a plain file that only your user account can open, because the password store did not work.',
  keyPlaceholder: 'Paste the key',
  keyLabel: 'OpenAI key for the tunnel',
  createKey: 'Create a key',
  download: (version: string, megabytes: number) =>
    `Connecting downloads OpenAI's tunnel-client ${version} (${megabytes} MB) from its GitHub releases. It is used only if its SHA-256 matches the one in this plugin.`,
} as const;

export const TUNNEL_PROBLEM_TEXT: Readonly<Record<TunnelProblem, string>> = {
  'no-program': "Not working: OpenAI's tunnel program is missing. Press Connect to download it again.",
  'no-key': 'Not working: the key is missing. Paste it again.',
  'no-id': 'Not working: the tunnel id is missing. Paste it again.',
  'key-refused': 'OpenAI refused the key. Paste a new one.',
  'no-access': 'This key may not use this tunnel. It needs Tunnels: Read and Use, in the same organization.',
  'no-tunnel': 'OpenAI does not know this tunnel. A new one needs half a minute; otherwise check its id.',
  offline: 'OpenAI cannot be reached. The Orchestrator keeps trying.',
  'service-error': 'OpenAI answers with an error. The Orchestrator keeps trying.',
  stopped: 'The tunnel program stopped. The Orchestrator starts it again by itself.',
};
