import { ORCHESTRATOR_VERSION, isOlderVersion } from '../../../../core/src/contracts/orchestrator-version.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import {
  ACTIONS_BY_STATE,
  ORCHESTRATOR_SERVICE_LIMIT,
  ORCHESTRATOR_SERVICE_TEXT,
  SETUP_RESULT,
} from './orchestrator-service-constants.ts';
import { canAutoUpdate, launcherFor, loginReady, replacementReady } from './lifecycle.ts';
import type { Launcher } from './lifecycle.ts';
import { createPairingSecret, pairingRequestFor } from './pairing-secret.ts';
import type {
  OrchestratorReport,
  OrchestratorServiceAction,
  OrchestratorServiceControls,
  OrchestratorServiceOptions,
  OrchestratorServiceSnapshot,
  OrchestratorServiceState,
  OrchestratorSetupCommand,
} from './types.ts';

type DetectedService = Pick<
  OrchestratorServiceSnapshot,
  'state' | 'version' | 'isOutdated' | 'otherWindow' | 'windows'
>;

const CANCELLED = /\bcancell?ed\b/i;

class LaunchFailure extends Error {}
class ControlUnavailable extends Error {}

/** The result file and pairing request are shared by all windows of this plugin. */
async function exclusive(work: () => Promise<void>): Promise<void> {
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request('logseq-ai-orchestrator', work);

  await work();
}

/** One operation per window, serialized across desktop windows when Web Locks are available. */
export class OrchestratorService implements OrchestratorServiceControls {
  readonly #options: OrchestratorServiceOptions;
  readonly #listeners = new Set<(snapshot: OrchestratorServiceSnapshot) => void>();
  #snapshot: OrchestratorServiceSnapshot = {
    state: 'checking',
    version: null,
    isOutdated: false,
    actions: [],
    running: null,
    error: null,
    windows: [],
  };
  #latestRefresh = 0;
  #offersCommand = false;
  #command: Launcher = 'setup';
  #attemptedUpdate?: string;
  /** From the last pairing. Logseq can still be writing it to the settings. */
  #token: string | undefined;
  #maintaining = false;
  #isCancelled = false;

  constructor(options: OrchestratorServiceOptions) {
    this.#options = options;
  }

  get snapshot(): OrchestratorServiceSnapshot {
    return this.#snapshot;
  }

  get setupCommand(): OrchestratorSetupCommand {
    const { setupCommand, commands } = this.#options;
    if (this.#command === 'setup') return setupCommand;

    return { ...setupCommand, text: commands?.[this.#command] ?? setupCommand.text };
  }

  subscribe(listener: (snapshot: OrchestratorServiceSnapshot) => void): () => void {
    this.#listeners.add(listener);
    listener(this.#snapshot);
    return () => this.#listeners.delete(listener);
  }

  async refresh(): Promise<void> {
    this.#latestRefresh += 1;
    const refresh = this.#latestRefresh;
    const detected = await this.#detect();
    // A running action reports the state itself when it ends.
    if (refresh === this.#latestRefresh && this.#snapshot.running === null) this.#update(detected);
  }

  /** Only restart a managed, idle process from this very plugin folder. Never wake an offline Orchestrator. */
  async maintain(): Promise<void> {
    if (this.#maintaining || this.#snapshot.running) return;

    this.#maintaining = true;

    try {
      await this.refresh();
      if (!this.#snapshot.isOutdated) return;

      await exclusive(async () => {
        if (this.#snapshot.running) return;

        const report = await this.#options.report();

        if (report === 'refused' || !report.epoch || !canAutoUpdate(report) || this.#attemptedUpdate === report.epoch) {
          return;
        }

        const proof = await this.#options.requestToken(await this.#writePairingRequest());
        if (!proof || this.#snapshot.running) return;

        this.#attemptedUpdate = report.epoch;
        this.#update({ running: 'restart', error: null });

        try {
          await this.#replace('restart');
          this.#options.onChanged();
        } catch (error) {
          this.#update({ error: errorMessage(error, ORCHESTRATOR_SERVICE_TEXT.noAnswer) });
        } finally {
          this.#update({ ...(await this.#detect()), running: null });
        }
      });
    } finally {
      this.#maintaining = false;
    }
  }

  async run(action: OrchestratorServiceAction): Promise<void> {
    if (this.#snapshot.running !== null) return;

    this.#isCancelled = false;
    this.#offersCommand = false;
    if (action !== 'command') this.#command = launcherFor(action, this.#snapshot.state);

    this.#update({ running: action, error: null });
    const error = await this.#failureOf(action);
    this.#offersCommand = error !== null && action !== 'stop' && this.#canCopy();
    this.#update({ ...(await this.#detect()), running: null, error });

    if (error === null && !this.#isCancelled) {
      const finished = action === 'command' && this.#command === 'uninstall' ? 'uninstall' : action;
      this.#options.notify(ORCHESTRATOR_SERVICE_TEXT.finished[finished]);
    }

    this.#options.onChanged();
  }

  async useWindow(id: string): Promise<void> {
    if (this.#snapshot.running !== null) return;

    this.#update({ running: 'take', error: null });
    const error = await this.#options.moveToWindow(id).then(
      () => null,
      (reason: unknown) =>
        `${ORCHESTRATOR_SERVICE_TEXT.notMoved}: ${errorMessage(reason, ORCHESTRATOR_SERVICE_TEXT.unknownError)}.`,
    );
    this.#update({ ...(await this.#detect()), running: null, error });
    this.#options.onChanged();
  }

  cancel(): void {
    this.#isCancelled = true;
  }

  #canCopy(): boolean {
    return this.#command === 'setup' || !!this.#options.commands?.[this.#command];
  }

  #update(change: Partial<OrchestratorServiceSnapshot>): void {
    const snapshot = { ...this.#snapshot, ...change };
    this.#snapshot = { ...snapshot, actions: this.#actionsFor(snapshot.state) };
    for (const listener of this.#listeners) listener(this.#snapshot);
  }

  #actionsFor(state: OrchestratorServiceState): readonly OrchestratorServiceAction[] {
    const actions = ACTIONS_BY_STATE[state];
    return this.#offersCommand && !actions.includes('command') ? [...actions, 'command'] : actions;
  }

  async #detect(): Promise<DetectedService> {
    const { probe, report, isInstalled } = this.#options;

    if ((await probe()).state !== 'online') {
      const state = (await isInstalled()) ? 'stopped' : 'missing';
      return { state, version: null, isOutdated: false, windows: [] };
    }

    const reported = await report();
    if (reported === 'refused') return { state: 'disconnected', version: null, isOutdated: false, windows: [] };

    return this.#classify(reported);
  }

  #classify(reported: Exclude<OrchestratorReport, 'refused'>): DetectedService {
    const { version, agent, otherWindow, windows = [] } = reported;
    const isManual = agent?.supported && (!agent.installed || agent.managed === false);
    const isOutdated = version !== null && isOlderVersion(version, ORCHESTRATOR_VERSION);
    if (otherWindow) return { state: 'elsewhere', version, isOutdated, otherWindow, windows };
    if (agent?.session) return { state: 'session', version, isOutdated, windows };

    return { state: isManual ? 'manual' : 'running', version, isOutdated, windows };
  }

  async #failureOf(action: OrchestratorServiceAction): Promise<string | null> {
    try {
      await exclusive(async () => {
        if (this.#isCancelled) return;
        if (action === 'command') await this.#waitForCommand();
        else if (action !== 'take') await this.#perform(action);

        await this.#takeWindow(action);
      });
      return null;
    } catch (error) {
      return `${ORCHESTRATOR_SERVICE_TEXT.failed[action]}: ${errorMessage(error, ORCHESTRATOR_SERVICE_TEXT.unknownError)}.`;
    }
  }

  async #perform(action: Exclude<OrchestratorServiceAction, 'command' | 'take'>): Promise<void> {
    const { state } = await this.#detect();

    switch (action) {
      case 'start':
        return this.#start(state);
      case 'connect':
        return this.#connect();
      case 'restart':
        return this.#replace('restart');
      case 'stop':
        if (state === 'session') await this.#end('stop');

        return;
      case 'uninstall':
        return this.#uninstall(state);
      case 'install':
      case 'reinstall':
      case 'turnOn':
        return this.#install(state, action === 'reinstall');
    }
  }

  /** Whoever starts or connects the Orchestrator here wants it for this window. */
  async #takeWindow(action: OrchestratorServiceAction): Promise<void> {
    if (this.#isCancelled || action === 'stop' || action === 'uninstall') return;

    try {
      await this.#options.takeWindow(this.#token);
    } catch (error) {
      // Without an open graph the Orchestrator still runs, and the window connects once it has one.
      if (action === 'take') throw error;
    }
  }

  #saveToken(token: string): void {
    this.#token = token;
    this.#options.saveToken(token);
  }

  async #start(state: OrchestratorServiceState): Promise<void> {
    if (state === 'disconnected') return this.#connect();
    if (state === 'missing' || state === 'stopped') await this.#setUp('start');
  }

  async #install(state: OrchestratorServiceState, reinstall: boolean): Promise<void> {
    if (state === 'running' && !reinstall) return;
    if (state === 'manual' || state === 'session') return this.#replace('install');

    if (state === 'running' && this.setupCommand.platform === 'linux') {
      try {
        return await this.#replace('install');
      } catch (error) {
        // Older Linux Orchestrators lack install control. Never override a busy process or an ongoing handover.
        if (!(error instanceof ControlUnavailable) || !this.#options.files.apps.terminal) throw error;
      }
    }

    await this.#setUp('setup');
  }

  async #uninstall(state: OrchestratorServiceState): Promise<void> {
    if (state === 'running' && this.setupCommand.platform === 'linux') {
      try {
        return await this.#end('uninstall');
      } catch (error) {
        if (!this.#options.files.apps.terminal) throw error;
      }
    }

    await this.#runApp('uninstall');
    if (this.#isCancelled) return;
    if (await this.#options.isInstalled()) throw new Error(ORCHESTRATOR_SERVICE_TEXT.stillInstalled);
  }

  async #setUp(action: 'start' | 'setup'): Promise<void> {
    const secret = await this.#writePairingRequest();
    await this.#runApp(action);
    if (this.#isCancelled) return;

    const token = await this.#poll(ORCHESTRATOR_SERVICE_LIMIT.answerPolls, () => this.#options.requestToken(secret));
    if (token === null) throw new Error(ORCHESTRATOR_SERVICE_TEXT.noAnswer);

    this.#saveToken(token);
    // Logseq may still be writing settings. Check the newly paired token directly.
    const report = await this.#options.report(token);
    if (report === 'refused' || !report.version || !report.agent) throw new Error(ORCHESTRATOR_SERVICE_TEXT.noAnswer);
    if (isOlderVersion(report.version, ORCHESTRATOR_VERSION)) throw new Error(ORCHESTRATOR_SERVICE_TEXT.oldProcess);
    if (action === 'setup' && !loginReady(report)) throw new Error(ORCHESTRATOR_SERVICE_TEXT.noLogin);
  }

  async #connect(): Promise<void> {
    const token = await this.#options.requestToken(await this.#writePairingRequest());

    if (token === null) {
      throw new Error(ORCHESTRATOR_SERVICE_TEXT.noPair);
    }

    this.#saveToken(token);
  }

  /** An old process can still answer for a while after accepting the request. */
  async #replace(action: 'install' | 'restart'): Promise<void> {
    const before = await this.#options.report();
    if (before !== 'refused' && before.agent?.busy) throw new Error(ORCHESTRATOR_SERVICE_TEXT.busy);

    try {
      await this.#options.control(action);
    } catch (error) {
      throw new ControlUnavailable(errorMessage(error, ORCHESTRATOR_SERVICE_TEXT.noAnswer));
    }

    await this.#options.wait(ORCHESTRATOR_SERVICE_LIMIT.restartDelayMs);
    const ready = await this.#poll(ORCHESTRATOR_SERVICE_LIMIT.answerPolls, async () => {
      if ((await this.#options.probe()).state !== 'online') return null;

      return replacementReady(action, before, await this.#options.report()) ? true : null;
    });
    if (!ready) throw new Error(ORCHESTRATOR_SERVICE_TEXT.noAnswer);
  }

  async #end(action: 'uninstall' | 'stop'): Promise<void> {
    await this.#options.control(action);
    if (!(await this.#waitUntilOnline(false))) throw new Error(ORCHESTRATOR_SERVICE_TEXT.stillRunning);
  }

  async #waitUntilOnline(wanted: boolean): Promise<boolean> {
    const hasArrived = async (): Promise<true | null> =>
      ((await this.#options.probe()).state === 'online') === wanted ? true : null;
    return (await this.#poll(ORCHESTRATOR_SERVICE_LIMIT.answerPolls, hasArrived)) === true;
  }

  /**
   * Nothing tells the panel when the command is pasted, so it asks until an Orchestrator knows the secret. An old
   * Orchestrator that still runs knows it too, so then the wait goes on until the new one is there.
   */
  async #waitForCommand(): Promise<void> {
    const { commandPollIntervalMs, commandWaitMs } = ORCHESTRATOR_SERVICE_LIMIT;
    await this.#options.copyCommand(this.setupCommand.text).catch(() => undefined);
    const secret = this.#command === 'uninstall' ? null : await this.#writePairingRequest();
    let isPaired = false;
    const isFinished = await this.#poll(
      commandWaitMs / commandPollIntervalMs,
      async () => {
        if (this.#isCancelled) return true;

        if (secret === null) return (await this.#detect()).state === 'missing' ? true : null;

        const token = isPaired ? null : await this.#options.requestToken(secret);
        if (token !== null) this.#saveToken(token);

        isPaired ||= token !== null;
        if (!isPaired) return null;

        return this.#commandComplete();
      },
      commandPollIntervalMs,
    );
    if (!isFinished) throw new Error(ORCHESTRATOR_SERVICE_TEXT.commandTimedOut);
  }

  async #commandComplete(): Promise<true | null> {
    const result = await this.#detect();
    if (result.isOutdated) return null;
    if (result.state === 'running') return true;

    return this.#command === 'start' && result.state === 'session' ? true : null;
  }

  async #writePairingRequest(): Promise<string> {
    const secret = createPairingSecret();
    this.#options.writeFile(this.#options.files.pairingFile, await pairingRequestFor(secret));
    return secret;
  }

  async #runApp(action: Launcher): Promise<void> {
    const { apps } = this.#options.files;
    const app = apps[action];
    if (!app) throw new Error(ORCHESTRATOR_SERVICE_TEXT.appNotOpened);

    try {
      await this.#launch(app, false);

      // Launchers wait for health before reporting success. A child may still exit immediately afterwards.
      if (action !== 'uninstall' && !this.#isCancelled && (await this.#options.probe()).state === 'offline') {
        throw new LaunchFailure(ORCHESTRATOR_SERVICE_TEXT.noAnswer);
      }
    } catch (error) {
      const terminal = apps.terminal?.[action];
      if (!(error instanceof LaunchFailure) || !terminal || this.#isCancelled) throw error;

      this.#update({ inTerminal: true });

      try {
        await this.#launch(terminal, true);
      } finally {
        this.#update({ inTerminal: false });
      }
    }
  }

  async #launch(app: string, terminal: boolean): Promise<void> {
    const { files, openApp, writeFile, readResult } = this.#options;
    const { resultFile } = files.apps;
    const pending = terminal ? SETUP_RESULT.terminal : SETUP_RESULT.pending;
    writeFile(resultFile, pending);
    const opening: { failure?: string } = {};
    // Some desktops resolve openPath only when the program exits.
    void Promise.resolve()
      .then(() => openApp(app, terminal))
      .catch((error: unknown) => {
        opening.failure = errorMessage(error, ORCHESTRATOR_SERVICE_TEXT.appNotOpened);
        if (CANCELLED.test(opening.failure)) this.#isCancelled = true;
      });
    let polls = 0;
    let started = false;
    const isFinished = await this.#poll(ORCHESTRATOR_SERVICE_LIMIT.appFinishPolls, async () => {
      polls += 1;
      const result = await readResult().catch(() => '');
      if (result === SETUP_RESULT.ok) return true;
      if (result === SETUP_RESULT.failed) throw new LaunchFailure(ORCHESTRATOR_SERVICE_TEXT.appFailed);

      started ||= result === SETUP_RESULT.started;

      if (!started && (this.#isCancelled || opening.failure || polls >= ORCHESTRATOR_SERVICE_LIMIT.appStartPolls)) {
        writeFile(resultFile, SETUP_RESULT.failed);
        if (this.#isCancelled) return true;

        throw new LaunchFailure(opening.failure ?? ORCHESTRATOR_SERVICE_TEXT.appNotStarted);
      }

      return null;
    });
    // Never overlap a running installer, even if it ran past our deadline.
    if (!isFinished) throw new Error(ORCHESTRATOR_SERVICE_TEXT.appTimedOut);
  }

  /** The first answer that is not null, or null after `attempts` tries. */
  async #poll<Answer>(
    attempts: number,
    ask: () => Promise<Answer | null>,
    intervalMs: number = ORCHESTRATOR_SERVICE_LIMIT.pollIntervalMs,
  ): Promise<Answer | null> {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      await this.#options.wait(intervalMs);
      const answer = await ask();
      if (answer !== null) return answer;
    }

    return null;
  }
}
