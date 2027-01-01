import type { OrchestratorServiceAction, OrchestratorServiceState } from '../../app/orchestrator-service/types.ts';
import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';

const SHARED_CLASS = {
  state: 'lsai-service-state',
  hint: 'lsai-service-hint',
  command: 'lsai-service-command',
  actions: 'lsai-service-actions',
  graph: 'lsai-service-graph',
} as const;

/** The same card on Logseq's settings page and inside the panel's dialogs, each with its own button style. */
export const ORCHESTRATOR_SERVICE_LOOK = {
  settings: {
    outdated: 'lsai-service-outdated',
    ...SHARED_CLASS,
    card: `lsai-service ${SETTINGS_CLASS.card}`,
    mainButton: SETTINGS_CLASS.mainButton,
    button: SETTINGS_CLASS.button,
  },
  panel: {
    reinstall: 'lsai-btn2 lsai-service-reinstall',
    ...SHARED_CLASS,
    card: 'lsai-service lsai-service-panel',
    mainButton: 'lsai-primary',
    button: 'lsai-btn2',
  },
} as const;

export const ORCHESTRATOR_SERVICE_CARD_TEXT = {
  title: 'Orchestrator service',
  graph: 'Graph of the Orchestrator',
  graphHere: (graph: string): string => `${graph} (this window)`,
  graphElsewhere: (graph: string): string => `${graph} (another window)`,
  oneGraph: 'To choose another graph, open it here or in another Logseq window with this plugin.',
  manyGraphs:
    'These are the graphs open in your Logseq windows. The chosen window gets the Orchestrator within seconds.',
  logs: 'Open Error logs',
  state: {
    checking: 'Checking…',
    missing: 'Off',
    session: 'Running for this session',
    stopped: 'Installed, turned off',
    disconnected: 'On, but this panel is not connected',
    elsewhere: 'On, but it works with another Logseq window',
    manual: 'Running without a login service',
    running: 'Running',
  },
  updateAvailable: (status: string, available: string) =>
    `Orchestrator is out of date · ${status} · Available version ${available}`,
  outdatedState: 'On, but it needs an update',
  outdatedHint:
    'An older Orchestrator is still running. Restart when your work finishes. If it stays on the old version, choose Reinstall.',
  commandProgress: (terminal: string): string =>
    `Open ${terminal}, paste this command and press Enter. The panel checks the result automatically.`,
  manualHintElsewhere: 'Install to start the Orchestrator at every login, even when Logseq is closed.',
  cancel: 'Stop waiting',
  otherWindow: (graph: string): string => `On, but it works with the window that shows "${graph}"`,
  withVersion: (state: string, version: string): string => `${state} · ${version}`,
  hint: {
    checking: '',
    missing:
      'Start runs the Orchestrator while Logseq or a connected app needs it. Install also starts it at every login. Both try the background first, then a terminal. The buttons use an existing runtime, so nothing is downloaded.',
    session:
      'The Orchestrator stops after three idle minutes when all windows and clients disconnect. Install keeps it running and starts it at login.',
    stopped: 'Turn on starts it in the background, now and at every login.',
    disconnected: 'Connect gets the token for you.',
    elsewhere:
      'The Orchestrator works with one window and the graph it shows. Move it here to use it, also for your connected apps, with this window. Replies that run in the other window stop.',
    manual: 'Install to start the Orchestrator at every login, even when Logseq is closed.',
    running:
      'Works with this window and the graph it shows, also for your connected apps. Starts automatically at login. Reinstalling keeps your chats and settings.',
  },
  label: {
    start: 'Start',
    stop: 'Stop',
    install: 'Install',
    turnOn: 'Turn on',
    connect: 'Connect',
    take: 'Use in this window',
    reinstall: 'Reinstall',
    restart: 'Restart',
    uninstall: 'Uninstall',
    command: 'Copy setup command',
  },
  progress: {
    start: 'Starting…',
    stop: 'Stopping…',
    install: 'Installing…',
    turnOn: 'Turning on…',
    connect: 'Connecting…',
    take: 'Moving the Orchestrator…',
    reinstall: 'Reinstalling…',
    restart: 'Restarting…',
    uninstall: 'Uninstalling…',
    command: 'Waiting for the setup command…',
  },
  fallbackHint: 'The background launch failed. Trying the same action in a terminal…',
  help: 'How the Orchestrator starts',
  helpUrl: 'https://github.com/Satoriq/logseq-agent-harness#how-the-orchestrator-starts',
  progressHint: 'This takes a few seconds.',
  linkHint: 'Logseq asks whether to open a link: press OK. The rest takes a few seconds.',
  confirmUninstall:
    'Uninstall the Orchestrator? It stops now and no longer starts at login, so Claude, Codex and Ollama chats stop working. Your chats and settings stay on this computer.',
} as const satisfies Record<
  string,
  | string
  | ((first: string, second: string) => string)
  | Readonly<Record<OrchestratorServiceState, string>>
  | Readonly<Record<OrchestratorServiceAction, string>>
>;
