import type { ProjectApp, SavedChatScope } from '../../../../core/src/contracts/project-access.ts';

export const PROJECT_APPS_CLASS = {
  text: 'lsai-hint',
  steps: 'lsai-hint lsai-connect-steps',
  command: 'lsai-mic-help-command',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
} as const;

export const PROJECT_APPS_KEY = 'project-apps';

export const PROJECT_APPS_TEXT = {
  title: (app: string, project: string) => `${app} and “${project}”`,
  close: 'Close',
  loading: 'Asking the Orchestrator…',
  noOrchestrator: 'This needs the Orchestrator. Start it from the Engine menu, then open this again.',
  connect: 'Connect',
  connectTitle: 'Makes a connection for this project only',
  disconnect: 'Disconnect',
  disconnectTitle: 'Cuts this project’s connection at once',
  copy: 'Copy command',
  copied: 'Command copied.',
  copyFailed: 'Select and copy the command shown above.',
  failed: 'The Orchestrator did not answer.',
} as const;

type AppText = {
  label: string;
  about: string;
  /** How the connection works, in order. Shown before it is made and after. */
  steps: readonly string[];
};

const CONNECT_ABOUT = (app: string): string =>
  `${app} can then read and change this project’s notes, from VS Code or the terminal. Its changes show a card here, unless Settings → Connected apps says Allow.`;
const FILTER_STEP = 'When it asks for a note, your privacy rules are applied, and it gets only what you allow below.';

export const PROJECT_APP_TEXT: Record<ProjectApp, AppText> = {
  'claude-code': {
    label: 'Claude Code',
    about: CONNECT_ABOUT('Claude Code'),
    steps: [
      'Connect makes a key for this project and Claude Code only.',
      'Run the command that appears once in the terminal, in the folder of your repo. It tells Claude Code how to reach this project.',
      'Start a new Claude Code chat in that folder. The VS Code extension uses the same connection there. Other folders don’t have it.',
      FILTER_STEP,
      'Disconnect cancels the key at once.',
    ],
  },
  codex: {
    label: 'Codex',
    about: CONNECT_ABOUT('Codex'),
    steps: [
      'Connect makes a key for this project and Codex only.',
      'Run the command that appears once in the terminal, in any folder. It tells Codex how to reach this project.',
      'Start Codex again. It keeps one list for all folders, so it can reach this project from every folder.',
      FILTER_STEP,
      'Disconnect cancels the key at once. A connection to the whole graph in Settings → Connected apps stays.',
    ],
  },
};

/** What an app may reach. The project's own notes are the default. It counts for every app tied to the project. */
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
  hint: 'Which chats from this panel the apps connected to this project can find and read. A chat can quote notes from outside the project. With None, apps of other projects don’t get this project’s chats either. Apps connected to the whole graph are not limited by this.',
  choices: [
    { savedChats: 'project', label: 'This project' },
    { savedChats: 'unassigned', label: 'This project and chats without a project' },
    { savedChats: 'all', label: 'All chats' },
    { savedChats: 'none', label: 'None' },
  ],
} as const satisfies { label: string; hint: string; choices: readonly { savedChats: SavedChatScope; label: string }[] };
