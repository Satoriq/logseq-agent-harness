import { readFile } from 'node:fs/promises';
import { isRecord, isUuid } from '../../../../core/src/shared/guards.ts';
import { readList, requiredText } from '../../../../core/src/shared/field-readers.ts';
import { writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';
import type { McpServer } from './types.ts';

function storedServer(value: unknown): McpServer[] {
  if (!isRecord(value)) return [];

  const text = requiredText(value, ['id', 'name', 'url']);
  if (!text || !isUuid(text.id)) return [];

  // Only a clear "on" lets chats use a server.
  return [
    {
      ...text,
      enabled: value.enabled === true,
      hasToken: value.hasToken === true,
      hasSignIn: value.hasSignIn === true,
    },
  ];
}

/** The connected servers, without their tokens. */
export class McpServerStore {
  readonly #file: string;
  /** One change at a time, so two clicks don't undo each other. */
  #writes: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  /** Read on every use, so turning a server off works at once. A missing or damaged file means none. */
  async read(): Promise<McpServer[]> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.#file, 'utf8'));
      return readList(parsed).flatMap(storedServer);
    } catch {
      return [];
    }
  }

  async change(edit: (servers: readonly McpServer[]) => readonly McpServer[]): Promise<void> {
    const work = async (): Promise<void> => {
      const servers = edit(await this.read());
      await writeFileAtomic(this.#file, `${JSON.stringify(servers, null, 2)}\n`);
    };

    const pending = this.#writes.then(work, work);
    this.#writes = pending.catch(() => undefined);
    await pending;
  }
}
