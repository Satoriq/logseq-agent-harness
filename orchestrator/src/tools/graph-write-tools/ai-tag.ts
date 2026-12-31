import { aiTagNames, DEFAULT_AI_TAG, hasAiTag } from '../../../../core/src/contracts/ai-tag.ts';
import type { AiTagNames } from '../../../../core/src/contracts/ai-tag.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { cliMessage } from '../cli-result-utils.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import { hasTag, tagExists } from './graph-tags.ts';
import type { GraphWriter } from './graph-writer.ts';

// Graph event notifications echo the AI's own changes back to @ai and to jobs that start from a note.
const ECHO_WINDOW_MS = 60_000;

/** The tag for one write, under the name it has now. */
export class AiTag {
  readonly title: string;
  readonly #names: AiTagNames;

  constructor(names: AiTagNames) {
    this.title = names.current;
    this.#names = names;
  }

  /** True if the block, a parent, or the page already carries the tag, so a new block needs none of its own. */
  covers(nodes: readonly GNode[]): boolean {
    return nodes.some((node) => hasTag(node.tags, this.title));
  }

  /** The same under any name it had, so editing an older note does not add today's name to it. */
  marks(nodes: readonly GNode[]): boolean {
    return nodes.some((node) => hasAiTag(node.tags, this.#names));
  }
}

/** Puts the tag on the top block of whatever the AI writes, and remembers what the AI wrote last. */
export class AiTagger {
  readonly #fallback: string;
  readonly #recent = new Map<string, number>();

  /** When the AI wrote to this entry, if that was in the last minute. */
  writtenAt(graph: string | null, id: number): number | null {
    const expiry = this.#recent.get(`${graph}:${id}`) ?? 0;
    return expiry > Date.now() ? expiry - ECHO_WINDOW_MS : null;
  }

  #remember(graph: string, ids: number[]): void {
    const now = Date.now();

    for (const [key, expiry] of this.#recent) {
      if (expiry > now) break;

      this.#recent.delete(key);
    }

    for (const id of ids) {
      const key = `${graph}:${id}`;
      this.#recent.delete(key);
      this.#recent.set(key, now + ECHO_WINDOW_MS);
    }
  }

  /** Graph and tag name together: each graph needs the tag, and a new name needs it once more. */
  readonly #checked = new Set<string>();

  constructor(fallback = DEFAULT_AI_TAG) {
    this.#fallback = fallback;
  }

  /** Remembers what this writer writes for a moment, so the AI's own change is never taken for the user's. */
  track(writer: GraphWriter): void {
    writer.reportWrites((ids) => this.#remember(writer.graph, ids));
  }

  /** It must exist before it's used; in a writable graph the orchestrator creates it once. */
  async forWrite(writer: GraphWriter): Promise<AiTag | null> {
    this.track(writer);
    const { aiTagEnabled, aiTag } = writer.dependencies;
    if ((await aiTagEnabled?.()) === false) return null;

    const names = (await aiTag?.names()) ?? aiTagNames(this.#fallback, []);
    const title = names.current;
    const key = `${writer.graph}:${title}`;

    if (!this.#checked.has(key)) {
      if (!(await tagExists(writer, title))) await this.#create(writer, title);

      // Saved before the first note gets it: @ai and jobs know the AI's own notes by the names in this list.
      await aiTag?.used(title);
      this.#checked.add(key);
    }

    return new AiTag(names);
  }

  async #create(writer: GraphWriter, title: string): Promise<void> {
    const cliResult = await writer.run(['upsert', 'tag'], { name: title });

    if (!cliResult.ok) {
      throw new ToolInputError(
        `The tag "${title}" doesn't exist and couldn't be created (${cliMessage(cliResult)}). The user can create it with: logseq upsert tag --graph="${writer.graph}" --name=${title}`,
      );
    }

    void writer.dependencies.audit?.record({
      kind: 'write',
      chatId: 'orchestrator',
      tool: 'create_ai_tag',
      outcome: 'applied',
    });
  }
}
