import type { OrchestratorAgentStatus } from '../../contracts/plugin-contracts.ts';
import type { OrchestratorServiceFiles, OrchestratorSetupPlatform } from '../orchestrator-setup.ts';
import type { OrchestratorWindowInfo } from '../../../../core/src/contracts/orchestrator-window.ts';
import type { OtherWindow } from '../orchestrator-window.ts';
import type { OrchestratorProbe } from '../logseq-orchestrator-client.ts';

/**
 * `disconnected`: it runs, but this panel has no working token. `manual`: it runs in a Terminal window and is
 * not installed. `elsewhere`: it works for another window of Logseq.
 */
export type OrchestratorServiceState =
  'checking' | 'session' | 'missing' | 'stopped' | 'disconnected' | 'elsewhere' | 'manual' | 'running';

/** `command`: copy the setup command, then connect by itself once the user has run it. It works everywhere. */
export type OrchestratorServiceAction =
  'start' | 'stop' | 'install' | 'turnOn' | 'connect' | 'take' | 'reinstall' | 'restart' | 'uninstall' | 'command';

/** What a running Orchestrator can do to itself when the panel asks. */
export type OrchestratorSelfAction = 'stop' | 'install' | 'restart' | 'uninstall';

/** A Logseq window with its graph. `isHere` is the window that shows the list. */
export type WindowChoice = OrchestratorWindowInfo & { isHere: boolean };

export type OrchestratorServiceSnapshot = {
  state: OrchestratorServiceState;
  version: string | null;
  /** The plugin was updated and brings a newer Orchestrator than the one that runs. */
  isOutdated: boolean;
  /** The buttons that make sense now; the first is the main one. */
  actions: readonly OrchestratorServiceAction[];
  running: OrchestratorServiceAction | null;
  /** Why the last action did not finish. */
  error: string | null;
  inTerminal?: boolean;
  /** The window that has the Orchestrator while the state is `elsewhere`. */
  otherWindow?: OtherWindow;
  /** The windows the Orchestrator can work with. Empty while it is off, or too old to say. */
  windows: readonly WindowChoice[];
};

/** What the buttons in the panel and on the settings page use. They all follow the same snapshot. */
export type OrchestratorServiceControls = {
  readonly snapshot: OrchestratorServiceSnapshot;
  readonly setupCommand: OrchestratorSetupCommand;
  subscribe: (listener: (snapshot: OrchestratorServiceSnapshot) => void) => () => void;
  refresh: () => Promise<void>;
  /** Never rejects: a failure is in the snapshot. One action at a time, a click during another is ignored. */
  run: (action: OrchestratorServiceAction) => Promise<void>;
  /** Moves the Orchestrator to an open window from the list. Never rejects either. */
  useWindow: (id: string) => Promise<void>;
  /** Ends the wait of a running `command`. */
  cancel: () => void;
};

/** The command a user runs where no button can do it, and the program to paste it into. */
export type OrchestratorSetupCommand = { platform: OrchestratorSetupPlatform; terminal: string; text: string };

/** What the Orchestrator says about itself, null where it does not; or that it does not accept this panel's token. */
export type OrchestratorReport =
  | {
      epoch?: string;
      version: string | null;
      agent: OrchestratorAgentStatus | null;
      otherWindow?: OtherWindow;
      windows?: readonly WindowChoice[];
    }
  | 'refused';

export type OrchestratorServiceOptions = {
  /** Paths `orchestratorSetupCommands` built: the system starts whatever program two of them name. */
  files: OrchestratorServiceFiles;
  setupCommand: OrchestratorSetupCommand;
  commands?: Partial<Record<'start' | 'uninstall', string>>;
  /** The card shows the command as well, so a clipboard that refuses does no harm. */
  copyCommand: (text: string) => Promise<unknown>;
  openApp: (path: string, terminal: boolean) => Promise<void>;
  writeFile: (path: string, text: string) => void;
  /** The word the setup or uninstall app last wrote about its progress. */
  readResult: () => Promise<string>;
  /** Whether the system has the Orchestrator's login service, also while the Orchestrator is off. */
  isInstalled: () => Promise<boolean>;
  probe: () => Promise<OrchestratorProbe>;
  report: (token?: string) => Promise<OrchestratorReport>;
  /** Asks the running Orchestrator itself; it replaces or ends itself after its reply. */
  control: (action: OrchestratorSelfAction) => Promise<void>;
  /** Sends the one-time secret to the Orchestrator; null while it is off, too old, or refuses. */
  requestToken: (secret: string) => Promise<string | null>;
  saveToken: (token: string) => void;
  /** Moves the Orchestrator to this window and its graph. */
  takeWindow: (token?: string) => Promise<void>;
  moveToWindow: (id: string) => Promise<void>;
  notify: (message: string) => void;
  /** The Orchestrator came, went or changed, so whatever shows its models has to look again. */
  onChanged: () => void;
  wait: (durationMs: number) => Promise<void>;
};
