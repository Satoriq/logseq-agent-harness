import { lstat, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { isolatedHome } from './app-server.ts';
import { codexLoginFile, loginFingerprint } from './codex-login.ts';
import { createCodexProcessEnvironment } from './codex-process.ts';

const REMOVE_RETRIES = 3;

/** `home` is null when Codex has to run without the App Server. Call `release` once Codex has ended. */
export type BorrowedHome = { home: string | null; isLinkBlocked: boolean; release: () => Promise<void> };

/** Whether the folder still stands and its login is still the link to the user's own, not a copy. */
async function hasLinkedLogin(home: string, environment: NodeJS.ProcessEnv): Promise<boolean> {
  try {
    return (await lstat(join(home, basename(codexLoginFile(environment))))).isSymbolicLink();
  } catch {
    return false;
  }
}

/** One folder and how many running turns use it. */
class SharedHome {
  readonly path: string;
  readonly login: string | null;
  #users = 0;
  #isRetired = false;

  constructor(path: string, login: string | null) {
    this.path = path;
    this.login = login;
  }

  lend(): BorrowedHome {
    this.#users += 1;
    return { home: this.path, isLinkBlocked: false, release: () => this.#release() };
  }

  async retire(): Promise<void> {
    this.#isRetired = true;
    await this.#removeUnused();
  }

  async #release(): Promise<void> {
    this.#users -= 1;
    await this.#removeUnused();
  }

  async #removeUnused(): Promise<void> {
    if (!this.#isRetired || this.#users > 0) return;

    await rm(this.path, { recursive: true, force: true, maxRetries: REMOVE_RETRIES });
  }
}

/**
 * The private Codex folder of the chats, kept from one message to the next. In a new folder Codex first reads every
 * saved session to build its index, about 3 seconds each time. The sessions themselves stay in the user's Codex folder.
 *
 * The index holds chat text, so the folder is thrown away when a chat is deleted. An Orchestrator restart removes it too
 * (`removeStaleRunArtifacts`).
 */
export class KeptCodexHome {
  readonly #runDir: string;
  #current: SharedHome | null = null;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(runDir: string) {
    this.#runDir = runDir;
  }

  /** One at a time, so that two chats that start together share one folder. */
  borrow(): Promise<BorrowedHome> {
    const borrowed = this.#queue.then(() => this.#borrow());
    this.#queue = borrowed.catch(() => undefined);
    return borrowed;
  }

  /** The next message gets a new folder. This one goes as soon as no running turn uses it. */
  async retire(): Promise<void> {
    const shared = this.#current;
    this.#current = null;
    await shared?.retire();
  }

  async #borrow(): Promise<BorrowedHome> {
    const environment = createCodexProcessEnvironment();
    const login = await loginFingerprint(environment);
    const shared = this.#current;
    const isUsable = shared?.login === login && (await hasLinkedLogin(shared.path, environment));
    if (!isUsable) await this.retire();
    // `retire` may also have run while the login was checked.
    if (this.#current) return this.#current.lend();

    const { home, isLinkBlocked } = await isolatedHome(this.#runDir, environment);
    if (!home) return { home, isLinkBlocked, release: () => Promise.resolve() };

    this.#current = new SharedHome(home, login);
    return this.#current.lend();
  }
}
