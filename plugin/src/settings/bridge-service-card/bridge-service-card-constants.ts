import type { BridgeServiceAction, BridgeServiceState } from '../../app/bridge-service/types.ts';

const SHARED_CLASS = {
  state: 'lsai-service-state',
  hint: 'lsai-service-hint',
  command: 'lsai-service-command',
  actions: 'lsai-service-actions',
} as const;

/** The same card on Logseq's settings page and inside the panel's dialogs, each with its own button style. */
export const BRIDGE_SERVICE_LOOK = {
  settings: {
    ...SHARED_CLASS,
    card: 'lsai-service lsai-native-model-card',
    mainButton: 'lsai-write-btn lsai-write-yes',
    button: 'lsai-write-btn',
  },
  panel: {
    reinstall: 'lsai-btn2 lsai-service-reinstall',
    ...SHARED_CLASS,
    card: 'lsai-service lsai-service-panel',
    mainButton: 'lsai-primary',
    button: 'lsai-btn2',
  },
} as const;

export const BRIDGE_SERVICE_CARD_TEXT = {
  title: 'Bridge service',
  logs: 'Open Error logs',
  state: {
    checking: 'Checking…',
    missing: 'Off',
    session: 'Running for this session',
    stopped: 'Installed, turned off',
    disconnected: 'On, but this panel is not connected',
    manual: 'Running without a login service',
    running: 'Running',
  },
  outdatedState: 'On, but it needs an update',
  outdatedHint:
    'An older Bridge is still running. Restart when your work finishes. If it stays on the old version, choose Reinstall.',
  commandProgress: (terminal: string): string =>
    `Open ${terminal}, paste this command and press Enter. The panel checks the result automatically.`,
  manualHintElsewhere: 'Install to start the Bridge at every login, even when Logseq is closed.',
  cancel: 'Stop waiting',
  withVersion: (state: string, version: string): string => `${state} · ${version}`,
  hint: {
    checking: '',
    missing:
      'Start runs the Bridge while Logseq or a connected app needs it. Install also starts it at every login. Both try the background first, then a terminal. The buttons use an existing runtime, so nothing is downloaded.',
    session:
      'The Bridge stops after three idle minutes when all windows and clients disconnect. Install keeps it running and starts it at login.',
    stopped: 'Turn on starts it in the background, now and at every login.',
    disconnected: 'Connect gets the token for you.',
    manual: 'Install to start the Bridge at every login, even when Logseq is closed.',
    running: 'Starts automatically at login. Reinstalling keeps your chats and settings.',
  },
  label: {
    start: 'Start',
    stop: 'Stop',
    install: 'Install',
    turnOn: 'Turn on',
    connect: 'Connect',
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
    reinstall: 'Reinstalling…',
    restart: 'Restarting…',
    uninstall: 'Uninstalling…',
    command: 'Waiting for the setup command…',
  },
  fallbackHint: 'The background launch failed. Trying the same action in a terminal…',
  help: 'How the Bridge starts',
  helpUrl: 'https://github.com/Satoriq/logseq-llm#how-the-bridge-starts',
  progressHint: 'This takes a few seconds.',
  linkHint: 'Logseq asks whether to open a link: press OK. The rest takes a few seconds.',
  confirmUninstall:
    'Uninstall the Bridge? It stops now and no longer starts at login, so Claude, Codex and Ollama chats stop working. Your chats and settings stay on this computer.',
} as const satisfies Record<
  string,
  | string
  | ((first: string, second: string) => string)
  | Readonly<Record<BridgeServiceState, string>>
  | Readonly<Record<BridgeServiceAction, string>>
>;
