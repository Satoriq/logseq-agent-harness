import type { Locality } from '../policy/privacy-policy.ts';
import type { ProjectAccess } from '../contracts/tool.ts';
import { ToolInputError } from '../tools/tool-contracts.ts';
import { readMembers } from './project-members.ts';
import type { ProjectMembers } from './project-members.ts';
import { ProjectError } from './project-page.ts';
import type { ProjectDeps } from './project-page.ts';

/** One answer makes several searches in a row. A line linked meanwhile counts after this long. */
const KEEP_MS = 15_000;

export type ProjectRef = { uuid: string; locality: Locality };
type Entry = { members: Promise<ProjectMembers>; readAt: number; version: string };

/** Reads what belongs to a project, and keeps it for the next search of the same answer. */
export class ProjectScopes {
  readonly #dependencies: ProjectDeps;
  readonly #now: () => number;
  readonly #entries = new Map<string, Entry>();

  constructor(dependencies: ProjectDeps, now: () => number = Date.now) {
    this.#dependencies = dependencies;
    this.#now = now;
  }

  members({ uuid, locality }: ProjectRef): Promise<ProjectMembers> {
    const key = `${locality}:${uuid.toLowerCase()}`;
    const version = this.#version();
    const known = this.#entries.get(key);
    if (known && known.version === version && this.#now() - known.readAt < KEEP_MS) return known.members;

    const entry: Entry = {
      members: readMembers(this.#dependencies, { uuid, locality }),
      readAt: this.#now(),
      version,
    };
    this.#entries.set(key, entry);
    entry.members.catch(() => {
      if (this.#entries.get(key) === entry) this.#entries.delete(key);
    });
    return entry.members;
  }

  /** For the tools of one request. A project that is gone or hidden fails the tool with the reason. */
  access(project: ProjectRef, isLimit: boolean): ProjectAccess {
    return {
      uuid: project.uuid,
      isLimit,
      members: () =>
        this.members(project).catch((error: unknown) => {
          throw error instanceof ProjectError ? new ToolInputError(error.forModel) : error;
        }),
    };
  }

  /** After a change to the graph that may add something to a project. */
  forget(): void {
    this.#entries.clear();
  }

  /** Another graph or other privacy rules make everything that was read before wrong. */
  #version(): string {
    const { reader, policy } = this.#dependencies;
    return `${reader.graph ?? ''}:${reader.graphRevision ?? 0}:${policy.revision}`;
  }
}
