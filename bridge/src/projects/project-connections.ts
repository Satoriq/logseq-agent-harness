import { readFile } from 'node:fs/promises';
import { DEFAULT_PROJECT_APP_SETTINGS } from '../../../core/src/contracts/project-access.ts';
import type { ProjectAppSettings } from '../../../core/src/contracts/project-access.ts';
import { isRecord } from '../../../core/src/shared/guards.ts';
import { writeFileAtomic } from '../configuration/bridge-configuration/index.ts';
import { newToken, tokenEquals } from '../security/token-authentication/index.ts';

const MIN_TOKEN_CHARS = 32;

/** The project a connection of Claude Code belongs to. */
export type ConnectedProject = { uuid: string; graph: string; isLimited: boolean };

type StoredProject = ProjectAppSettings & { graph: string; token: string | null };
type StoredProjects = Record<string, StoredProject>;

function storedProject(value: unknown): StoredProject | null {
  if (!isRecord(value) || typeof value.graph !== 'string') return null;

  const { graph, token } = value;
  return {
    graph,
    token: typeof token === 'string' && token.length >= MIN_TOKEN_CHARS ? token : null,
    // Only a clear "off" removes a limit. Only a clear "on", or nothing saved, shares chats.
    isLimited: value.isLimited !== false,
    readsChats: value.readsChats === undefined || value.readsChats === true,
  };
}

/**
 * What connected apps may do with each project, and the token of the Claude Code connection tied to it. Each
 * project has its own token, so one can be cut off alone. The file holds ids and settings, no note text.
 */
export class ProjectConnections {
  readonly #file: string;
  /** One change at a time, so two clicks don't undo each other. */
  #writes: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  async settings(uuid: string): Promise<ProjectAppSettings & { isConnected: boolean }> {
    const project = (await this.#read())[uuid.toLowerCase()];
    const { isLimited, readsChats } = project ?? DEFAULT_PROJECT_APP_SETTINGS;
    return { isLimited, readsChats, isConnected: project !== undefined && project.token !== null };
  }

  /** Read on every use, so that disconnecting works at once. Compares with every token to keep timing uniform. */
  async projectOf(token: string): Promise<ConnectedProject | null> {
    let found: ConnectedProject | null = null;

    for (const [uuid, project] of Object.entries(await this.#read())) {
      if (project.token !== null && tokenEquals(token, project.token)) {
        found = { uuid, graph: project.graph, isLimited: project.isLimited };
      }
    }

    return found;
  }

  async token(uuid: string): Promise<string | undefined> {
    return (await this.#read())[uuid.toLowerCase()]?.token ?? undefined;
  }

  async connect(uuid: string, graph: string): Promise<void> {
    await this.#change(uuid, graph, (project) => ({ ...project, graph, token: project.token ?? newToken() }));
  }

  async disconnect(uuid: string, graph: string): Promise<void> {
    await this.#change(uuid, graph, (project) => ({ ...project, token: null }));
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
      const current = projects[key] ?? { ...DEFAULT_PROJECT_APP_SETTINGS, graph, token: null };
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
