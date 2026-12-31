import type {
  HelperEvent,
  HelperReport,
  HelperRunState,
  HelperSettings,
} from '../../../../core/src/contracts/helper-app.ts';
import { HELPER_SUPERVISION } from './helper-app-constants.ts';
import type { HelperAppControl, HelperInstallPhase, LaunchHelper } from './types.ts';

/** One connected helper's event stream. */
export type HelperEventSink = { send: (event: HelperEvent) => void; close: () => void };

export type SupervisorClock = {
  now: () => number;
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

export type HelperSupervisorDeps = {
  helper: HelperAppControl;
  launch: LaunchHelper;
  clock?: SupervisorClock;
};

export type { HelperRunState };

/** What the panel and the CLI can ask of a running (or stopped) helper. */
export type HelperSupervisorControl = {
  /** Starts the helper in the tray when it is installed and set to start with the Orchestrator. */
  start: () => void;
  /** The helper's event stream connected; the returned function is called when it closes. */
  connect: (sink: HelperEventSink) => () => void;
  /** Shows or hides the window, starting the helper when it is not running. */
  toggle: () => Promise<'sent' | 'launched'>;
  /** Asks the helper to quit and keeps it stopped (before a removal or an update). */
  quit: () => void;
  /** Hands changed settings to the running helper, or starts it when it may now run. */
  applySettings: (settings: HelperSettings) => void;
  /** Closes the streams, so the helper reconnects with its new token. */
  disconnectAll: () => void;
  report: (report: HelperReport) => void;
  state: () => HelperRunState;
  /** The Orchestrator is stopping: no more restarts. The helper itself keeps running and reconnects later. */
  dispose: () => void;
};

/** An install replaces the app: nothing starts it meanwhile. */
const INSTALLING: ReadonlySet<HelperInstallPhase> = new Set(['downloading', 'checking', 'extracting', 'assembling']);

const SYSTEM_CLOCK: SupervisorClock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => {
    const handle = setTimeout(run, ms);
    handle.unref();
    return handle;
  },
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

/**
 * Keeps the helper app running while the Orchestrator runs: starts it, notices through its event stream when it
 * stops, and starts it again after a growing wait. A helper the user quit stays quit until they ask again.
 */
class HelperSupervisor implements HelperSupervisorControl {
  readonly #helper: HelperAppControl;
  readonly #launch: LaunchHelper;
  readonly #clock: SupervisorClock;
  readonly #sinks = new Set<HelperEventSink>();
  #connectedAt: number | null = null;
  #failedStarts = 0;
  #timer: unknown = null;
  /** Quit on purpose (by the user, a removal or an update): no restarts until asked again. */
  #held = false;
  #disposed = false;
  #report: HelperReport | null = null;

  constructor({ helper, launch, clock = SYSTEM_CLOCK }: HelperSupervisorDeps) {
    this.#helper = helper;
    this.#launch = launch;
    this.#clock = clock;
  }

  start(): void {
    this.#held = false;
    // A helper from before an Orchestrator restart reconnects on its own within a few seconds.
    this.#schedule(HELPER_SUPERVISION.backoffMs[0] ?? 0);
  }

  connect(sink: HelperEventSink): () => void {
    this.#sinks.add(sink);
    this.#cancelTimer();
    this.#connectedAt = this.#clock.now();
    this.#held = false;
    return () => this.#disconnected(sink);
  }

  async toggle(): Promise<'sent' | 'launched'> {
    if (this.#sinks.size > 0) {
      this.#send({ type: 'toggle' });
      return 'sent';
    }

    this.#held = false;
    await this.#launchInstalled(false);
    return 'launched';
  }

  quit(): void {
    this.#held = true;
    this.#cancelTimer();
    this.#send({ type: 'quit' });
  }

  applySettings(settings: HelperSettings): void {
    if (this.#sinks.size > 0) {
      this.#send({ type: 'settings', settings });
      return;
    }

    if (settings.autoStart && !this.#held) this.#schedule(0);
  }

  disconnectAll(): void {
    for (const sink of this.#sinks) sink.close();
  }

  report(report: HelperReport): void {
    this.#report = report;
    if (report.quitting) this.#held = true;
  }

  state(): HelperRunState {
    return { running: this.#sinks.size > 0, report: this.#report };
  }

  dispose(): void {
    this.#disposed = true;
    this.#cancelTimer();
    this.disconnectAll();
  }

  #send(event: HelperEvent): void {
    for (const sink of this.#sinks) sink.send(event);
  }

  #disconnected(sink: HelperEventSink): void {
    if (!this.#sinks.delete(sink) || this.#sinks.size > 0) return;

    const connectedFor = this.#clock.now() - (this.#connectedAt ?? this.#clock.now());
    if (connectedFor >= HELPER_SUPERVISION.healthyAfterMs) this.#failedStarts = 0;

    this.#connectedAt = null;
    this.#restartLater();
  }

  /** The next wait grows with each start that did not last; the longest one repeats. */
  #restartLater(): void {
    const waits = HELPER_SUPERVISION.backoffMs;
    const wait = waits[Math.min(this.#failedStarts, waits.length - 1)] ?? 0;
    this.#failedStarts += 1;
    this.#schedule(wait);
  }

  #schedule(ms: number): void {
    if (this.#disposed || this.#held) return;

    this.#cancelTimer();
    this.#timer = this.#clock.setTimeout(() => void this.#autoStart(), ms);
  }

  #cancelTimer(): void {
    if (this.#timer !== null) this.#clock.clearTimeout(this.#timer);

    this.#timer = null;
  }

  async #autoStart(): Promise<void> {
    this.#timer = null;
    if (this.#disposed || this.#held || this.#sinks.size > 0) return;

    const settings = await this.#helper.settings();
    if (settings.autoStart) await this.#launchInstalled(true);
  }

  /** Starts the installed helper, and counts it as a failed start when it never connects. */
  async #launchInstalled(background: boolean): Promise<void> {
    const status = await this.#helper.status();
    const isInstalling = status.progress !== null && INSTALLING.has(status.progress.phase);
    if (!status.installed || !status.path || isInstalling) return;

    await this.#helper.prepare();
    this.#launch(status.path, background);
    this.#cancelTimer();
    this.#timer = this.#clock.setTimeout(() => {
      this.#timer = null;
      if (this.#sinks.size === 0) this.#restartLater();
    }, HELPER_SUPERVISION.connectTimeoutMs);
  }
}

export function createHelperSupervisor(dependencies: HelperSupervisorDeps): HelperSupervisorControl {
  return new HelperSupervisor(dependencies);
}
