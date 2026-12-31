import { readFile } from 'node:fs/promises';
import {
  DEFAULT_PROJECT_APP_SETTINGS,
  isSavedChatScope,
  PROJECT_APPS,
} from '../../../core/src/contracts/project-access.ts';
import type { ProjectApp, ProjectAppSettings, SavedChatScope } from '../../../core/src/contracts/project-access.ts';
import { isRecord } from '../../../core/src/shared/guards.ts';
import { writeFileAtomic } from '../configuration/orchestrator-configuration/index.ts';
import { newToken, tokenEquals } from '../security/token-authentication/index.ts';

const MIN_TOKEN_CHARS = 32;

/** Where the file keeps each app's token. */
const TOKEN_KEY = { 'claude-code': 'token', codex: 'codexToken' } as const satisfies Record<ProjectApp, string>;

/** The project a connection of Claude Code or Codex belongs to. */
export type ConnectedProject = { uuid: string; graph: string; isLimited: boolean };

/** Which app a token belongs to, and its project. */
export type ProjectConnection = { app: ProjectApp; project: ConnectedProject };

type StoredProject = ProjectAppSettings & {
  graph: string;
  token: string | null;
  codexToken: string | null;
};
type StoredProjects = Record<string, StoredProject>;

const NO_TOKENS = { token: null, codexToken: null } as const;

function storedToken(value: unknown): string | null {
  return typeof value === 'string' && value.length >= MIN_TOKEN_CHARS ? value : null;
}

/** Before there was a choice, `readsChats` was on or off. Anything unclear shares nothing. */
function storedChatScope({ savedChats, readsChats }: Record<string, unknown>): SavedChatScope {
  if (savedChats !== undefined) return isSavedChatScope(savedChats) ? savedChats : 'none';

  return readsChats === undefined || readsChats === true ? 'project' : 'none';
}

function storedProject(value: unknown): StoredProject | null {
  if (!isRecord(value) || typeof value.graph !== 'string') return null;

  return {
    graph: value.graph,
    token: storedToken(value.token),
    codexToken: storedToken(value.codexToken),
    // Only a clear "off" removes a limit.
    isLimited: value.isLimited !== false,
    savedChats: storedChatScope(value),
  };
}

/**
 * What connected apps may do with each project, and the tokens of the connections tied to it. Each app has its
 * own token for each project, so one can be cut off alone. The file holds ids and settings, no note text.
 */
export class ProjectConnections {
  readonly #file: string;
  /** One change at a time, so two clicks don't undo each other. */
  #writes: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  async settings(uuid: string): Promise<ProjectAppSettings & { connected: Record<ProjectApp, boolean> }> {
    const project = (await this.#read())[uuid.toLowerCase()];
    const { isLimited, savedChats } = project ?? DEFAULT_PROJECT_APP_SETTINGS;
    const { token, codexToken } = project ?? NO_TOKENS;
    return { isLimited, savedChats, connected: { 'claude-code': token !== null, codex: codexToken !== null } };
  }

  /** Read on every use, so that disconnecting works at once. Compares with every token to keep timing uniform. */
  async projectOf(token: string): Promise<ProjectConnection | null> {
    let found: ProjectConnection | null = null;

    for (const [uuid, project] of Object.entries(await this.#read())) {
      for (const app of PROJECT_APPS) {
        const stored = project[TOKEN_KEY[app]];
        if (stored === null || !tokenEquals(token, stored)) continue;

        found = { app, project: { uuid, graph: project.graph, isLimited: project.isLimited } };
      }
    }

    return found;
  }

  async token(uuid: string, app: ProjectApp): Promise<string | undefined> {
    return (await this.#read())[uuid.toLowerCase()]?.[TOKEN_KEY[app]] ?? undefined;
  }

  async connect(uuid: string, app: ProjectApp, graph: string): Promise<void> {
    const key = TOKEN_KEY[app];
    await this.#change(uuid, graph, (project) => ({ ...project, graph, [key]: project[key] ?? newToken() }));
  }

  /** A project without a record has no connection to cut. */
  async disconnect(uuid: string, app: ProjectApp): Promise<void> {
    await this.#change(uuid, '', (project) => ({ ...project, [TOKEN_KEY[app]]: null }));
  }

  async save(uuid: string, graph: string, settings: Partial<ProjectAppSettings>): Promise<void> {
    await this.#change(uuid, graph, (project) => ({ ...project, ...settings }));
  }

  /** Cuts the project's connection and forgets its settings. */
  async remove(uuid: string): Promise<void> {
    await this.#enqueue(async () => {
      const projects = await this.#read();
      await this.#write(Object.fromEntries(Object.entries(projects).filter(([key]) => key !== uuid.toLowerCase())));
    });
  }

  async #change(uuid: string, graph: string, change: (project: StoredProject) => StoredProject): Promise<void> {
    await this.#enqueue(async () => {
      const projects = await this.#read();
      const key = uuid.toLowerCase();
      const current = projects[key] ?? { ...DEFAULT_PROJECT_APP_SETTINGS, ...NO_TOKENS, graph };
      await this.#write({ ...projects, [key]: change(current) });
    });
  }

  async #enqueue(work: () => Promise<void>): Promise<void> {
    const pending = this.#writes.then(work, work);
    this.#writes = pending.catch(() => undefined);
    await pending;
  }

  /** A missing or damaged file means that no project is connected. */
  async #read(): Promise<StoredProjects> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.#file, 'utf8'));
      if (!isRecord(parsed)) return {};

      return Object.fromEntries(
        Object.entries(parsed).flatMap(([uuid, value]) => {
          const project = storedProject(value);
          return project ? [[uuid.toLowerCase(), project]] : [];
        }),
      );
    } catch {
      return {};
    }
  }

  async #write(projects: StoredProjects): Promise<void> {
    await writeFileAtomic(this.#file, `${JSON.stringify(projects, null, 2)}\n`);
  }
}
