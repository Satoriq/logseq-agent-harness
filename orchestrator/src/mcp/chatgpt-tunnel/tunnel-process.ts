import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { HEALTHY_RUN_MS, RESTART_WAITS_MS, STOP_GRACE_MS } from './chatgpt-tunnel-constants.ts';
import { tunnelArguments, tunnelEnvironment } from './index.ts';
import type { TunnelOptions } from './index.ts';
import { readTunnelHealth } from './tunnel-health.ts';
import type { TunnelHealth } from './tunnel-health.ts';

export type TunnelLaunch = Omit<TunnelOptions, 'statusFile'> & { program: string };

type TunnelRun = { child: ChildProcess; statusFile: string; startedAt: number };

/**
 * Keeps OpenAI's tunnel program running while ChatGPT is connected, and starts it again when it stops by itself.
 * Its output is dropped: the Orchestrator asks its status page instead, which holds no text from notes or chats.
 */
export class TunnelProcess {
  readonly #folder: string;
  readonly #restartWaits: readonly number[];
  #run: TunnelRun | null = null;
  #restart: NodeJS.Timeout | undefined;
  #shortRuns = 0;
  #isWanted = false;

  constructor(folder: string, restartWaits: readonly number[] = RESTART_WAITS_MS) {
    this.#folder = folder;
    this.#restartWaits = restartWaits;
  }

  /** Replaces a running tunnel, so a new id or key counts at once. */
  start(launch: TunnelLaunch): void {
    this.stop();
    this.#isWanted = true;
    this.#shortRuns = 0;
    this.#launch(launch);
  }

  stop(): void {
    this.#isWanted = false;
    clearTimeout(this.#restart);
    const child = this.#run?.child;
    this.#run = null;
    if (!child) return;

    child.kill('SIGTERM');
    setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }, STOP_GRACE_MS).unref();
  }

  async health(): Promise<TunnelHealth> {
    if (!this.#isWanted) return { state: 'off' };

    return this.#run ? readTunnelHealth(this.#run.statusFile) : { state: 'failed', problem: 'stopped' };
  }

  #launch(launch: TunnelLaunch): void {
    const statusFile = join(this.#folder, `chatgpt-tunnel-${randomUUID()}.url`);
    const child = spawn(launch.program, tunnelArguments({ ...launch, statusFile }), {
      env: tunnelEnvironment(launch),
      shell: false,
      stdio: 'ignore',
      windowsHide: true,
    });
    const run = { child, statusFile, startedAt: Date.now() };
    this.#run = run;
    // A program that can't start gives an error and no exit.
    child.once('error', () => this.#ended(run, launch));
    child.once('exit', () => this.#ended(run, launch));
  }

  #ended(run: TunnelRun, launch: TunnelLaunch): void {
    void rm(run.statusFile, { force: true });
    if (this.#run !== run) return;

    this.#run = null;
    log.warn('the ChatGPT tunnel stopped', { exitCode: run.child.exitCode });
    if (Date.now() - run.startedAt >= HEALTHY_RUN_MS) this.#shortRuns = 0;

    const wait = this.#restartWaits[Math.min(this.#shortRuns, this.#restartWaits.length - 1)];
    this.#shortRuns += 1;
    this.#restart = setTimeout(() => this.#launch(launch), wait).unref();
  }
}
