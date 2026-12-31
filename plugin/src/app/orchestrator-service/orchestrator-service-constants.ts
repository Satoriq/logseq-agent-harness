import { PAIRING_LIFETIME_MS } from '../../../../core/src/contracts/orchestrator-pairing.ts';
import type { OrchestratorServiceAction, OrchestratorServiceState } from './types.ts';

export const ORCHESTRATOR_SERVICE_LIMIT = {
  secretBytes: 32,
  heartbeatMs: 30_000,
  otherWindowPollMs: 5_000,
  requestTimeoutMs: 2_000,
  pollIntervalMs: 500,
  /** The system has this long to start the app. */
  appStartPolls: 40,
  /** The whole installation; it ends well within the ten minutes the Orchestrator accepts a pairing request. */
  appFinishPolls: 360,
  answerPolls: 60,
  /** The Orchestrator replies to a restart request first and stops a moment later. */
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

type ActionsByState = Readonly<Record<OrchestratorServiceState, readonly OrchestratorServiceAction[]>>;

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

export const ORCHESTRATOR_SERVICE_TEXT = {
  noPair: 'The running Orchestrator could not pair. Check its plugin folder or choose Reinstall',
  noLogin: 'The Orchestrator started but could not register at login',
  busy: 'Wait for active jobs to finish',
  oldProcess: 'The previous Orchestrator is still running',
  stillInstalled: 'Login registration is still present',
  badSecret: 'this Logseq could not make a one-time secret',
  appNotOpened: 'this system could not open the setup program',
  appNotStarted: 'this system did not start the setup program',
  appFailed: 'the setup program reported an error. Check setup.log for details',
  appTimedOut: 'the setup program did not finish in time',
  noAnswer: 'the Orchestrator did not answer. Check the Orchestrator URL in the plugin settings',
  stillRunning: 'the Orchestrator did not stop',
  commandTimedOut: 'no Orchestrator answered. If the command showed an error, it says what to do',
  unknownError: 'unknown error',
  notMoved: 'Could not move the Orchestrator',
  failed: {
    start: 'Could not start the Orchestrator',
    stop: 'Could not stop the Orchestrator',
    install: 'Could not install the Orchestrator',
    turnOn: 'Could not turn on the Orchestrator',
    connect: 'Could not connect',
    take: 'Could not use the Orchestrator here',
    reinstall: 'Could not reinstall the Orchestrator',
    restart: 'Could not restart the Orchestrator',
    uninstall: 'Could not uninstall the Orchestrator',
    command: 'Could not connect',
  },
  finished: {
    start: 'The Orchestrator is connected for this session.',
    stop: 'The Orchestrator session has ended.',
    install: 'The Orchestrator is installed and connected.',
    turnOn: 'The Orchestrator is on.',
    connect: 'Logseq AI is connected to the Orchestrator.',
    take: 'The Orchestrator now works with this window.',
    reinstall: 'The Orchestrator is reinstalled and connected.',
    restart: 'The Orchestrator has restarted.',
    uninstall: 'The Orchestrator is uninstalled. Your chats and settings are still on this computer.',
    command: 'The Orchestrator is on and connected.',
  },
} as const satisfies Record<string, string | Readonly<Record<OrchestratorServiceAction, string>>>;
