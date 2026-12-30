import { PAIRING_LIFETIME_MS } from '../../../../core/src/contracts/bridge-pairing.ts';
import type { BridgeServiceAction, BridgeServiceState } from './types.ts';

export const BRIDGE_SERVICE_LIMIT = {
  secretBytes: 32,
  heartbeatMs: 30_000,
  otherWindowPollMs: 5_000,
  requestTimeoutMs: 2_000,
  pollIntervalMs: 500,
  /** The system has this long to start the app. */
  appStartPolls: 40,
  /** The whole installation; it ends well within the ten minutes the Bridge accepts a pairing request. */
  appFinishPolls: 360,
  answerPolls: 60,
  /** The Bridge replies to a restart request first and stops a moment later. */
  restartDelayMs: 1_500,
  /** Logseq stands still while it asks about the link, so the panel first has to show that it is busy. */
  linkDelayMs: 200,
  commandPollIntervalMs: 2_000,
  /** How long a copied command may wait in the clipboard: as long as its pairing request is valid. */
  commandWaitMs: PAIRING_LIFETIME_MS,
} as const;

/** The words `scripts/run-in-background.sh` and `.ps1` write; `pending` is the panel's own, from before the app starts. */
export const SETUP_RESULT = {
  pending: 'pending',
  terminal: 'pending-terminal',
  started: 'started',
  ok: 'ok',
  failed: 'failed',
} as const;

type ActionsByState = Readonly<Record<BridgeServiceState, readonly BridgeServiceAction[]>>;

export const ACTIONS_BY_STATE: ActionsByState = {
  checking: [],
  missing: ['start', 'install'],
  session: ['install', 'restart', 'stop'],
  stopped: ['turnOn', 'uninstall'],
  disconnected: ['connect', 'reinstall', 'uninstall'],
  elsewhere: ['take'],
  manual: ['install'],
  running: ['reinstall', 'restart', 'uninstall'],
};

export const BRIDGE_SERVICE_TEXT = {
  noPair: 'The running Bridge could not pair. Check its plugin folder or choose Reinstall',
  noLogin: 'The Bridge started but could not register at login',
  busy: 'Wait for active jobs to finish',
  oldProcess: 'The previous Bridge is still running',
  stillInstalled: 'Login registration is still present',
  badSecret: 'this Logseq could not make a one-time secret',
  appNotOpened: 'this system could not open the setup program',
  appNotStarted: 'this system did not start the setup program',
  appFailed: 'the setup program reported an error. Check setup.log for details',
  appTimedOut: 'the setup program did not finish in time',
  noAnswer: 'the Bridge did not answer. Check the Bridge URL in the plugin settings',
  stillRunning: 'the Bridge did not stop',
  commandTimedOut: 'no Bridge answered. If the command showed an error, it says what to do',
  unknownError: 'unknown error',
  notMoved: 'Could not move the Bridge',
  failed: {
    start: 'Could not start the Bridge',
    stop: 'Could not stop the Bridge',
    install: 'Could not install the Bridge',
    turnOn: 'Could not turn on the Bridge',
    connect: 'Could not connect',
    take: 'Could not use the Bridge here',
    reinstall: 'Could not reinstall the Bridge',
    restart: 'Could not restart the Bridge',
    uninstall: 'Could not uninstall the Bridge',
    command: 'Could not connect',
  },
  finished: {
    start: 'The Bridge is connected for this session.',
    stop: 'The Bridge session has ended.',
    install: 'The Bridge is installed and connected.',
    turnOn: 'The Bridge is on.',
    connect: 'Logseq AI is connected to the Bridge.',
    take: 'The Bridge now works with this window.',
    reinstall: 'The Bridge is reinstalled and connected.',
    restart: 'The Bridge has restarted.',
    uninstall: 'The Bridge is uninstalled. Your chats and settings are still on this computer.',
    command: 'The Bridge is on and connected.',
  },
} as const satisfies Record<string, string | Readonly<Record<BridgeServiceAction, string>>>;
