import { TOOL_ERROR } from '../../../../core/src/tools/tool-errors.ts';
import { framedText } from '../../../../core/src/tools/tool-runner.ts';
import type { ToolResult } from '../../../../core/src/tools/tool-runner.ts';
import { windowTokens } from '../../providers/cli-budget.ts';
import { charactersOf } from './earlier-chat.ts';
import { MAX_READS_PERCENT, MAX_READS_PER_TARGET } from './kraken-constants.ts';

/** Pages read in a list count as pages read with this tool. */
const ONE_PAGE_TOOL = 'get_page';
/** The first line of a result that has more: the graph's own offer, and only made while something is left. */
const NEXT_OFFSET = /^Next offset: (\d+)\n/u;

type KrakenRead = { tool: string; args: Record<string, unknown> };

/** Claude and Codex compact a full context by themselves. */
const SELF_COMPACTING: ReadonlySet<string> = new Set(['claude', 'codex']);

/**
 * What one Kraken run has read. Linked notes lead in circles, so each read is answered once and each page only
 * a few times. The graph is finite, which means following links ends even without a level limit.
 */
export class KrakenReads {
  readonly #maxCharacters: number;
  readonly #made = new Set<string>();
  readonly #timesByTarget = new Map<string, number>();
  /** Where the lists that were cut go on. Two hundred backlinks are one page of notes, but many reads. */
  readonly #continuations = new Set<string>();
  #characters = 0;

  constructor(maxCharacters: number) {
    this.#maxCharacters = maxCharacters;
  }

  async run(call: KrakenRead, read: () => Promise<ToolResult>): Promise<ToolResult> {
    const exact = exactKey(call);
    const targets = targetKeys(call);
    const isNew =
      this.#continuations.has(continuationKey(call, call.args.offset)) ||
      targets.some((target) => (this.#timesByTarget.get(target) ?? 0) < timesAllowed(call));

    if (this.#characters >= this.#maxCharacters) return { text: TOOL_ERROR.krakenReadEnough, isError: true };

    if (this.#made.has(exact) || !isNew) {
      return { text: TOOL_ERROR.krakenAlreadyRead, isError: true };
    }

    // Noted before the read, so the same call made twice at once counts too.
    this.#made.add(exact);
    for (const target of targets) this.#timesByTarget.set(target, (this.#timesByTarget.get(target) ?? 0) + 1);

    const result = await read();
    if (result.isError) this.#made.delete(exact);
    else this.#noteResult(call, result.text);

    return result;
  }

  #noteResult(call: KrakenRead, text: string): void {
    this.#characters += text.length;
    const nextOffset = NEXT_OFFSET.exec(framedText(text))?.[1];
    if (nextOffset !== undefined) this.#continuations.add(continuationKey(call, Number(nextOffset)));
  }
}

/** The characters Kraken may read. Models that cannot compact need room left to write the report. */
export function krakenReadBudget(turn: Parameters<typeof windowTokens>[0]): number {
  return SELF_COMPACTING.has(turn.provider.id) ? Infinity : charactersOf(windowTokens(turn), MAX_READS_PERCENT);
}

function exactKey({ tool, args }: KrakenRead): string {
  const entries = Object.entries(args).map(([name, value]) => [name, comparable(value)] as const);
  return JSON.stringify([tool, entries.sort(([first], [second]) => first.localeCompare(second))]);
}

/** The same question at another place in its list. */
function continuationKey({ tool, args }: KrakenRead, offset: unknown): string {
  return exactKey({ tool, args: { ...args, offset } });
}

/** The same page read with another depth or limit is still the same page, alone or together with others. */
function targetKeys(call: KrakenRead): string[] {
  const { title, titles, uuid } = call.args;
  if (Array.isArray(titles)) return titles.map((each) => JSON.stringify([ONE_PAGE_TOOL, comparable(each)]));

  const target = title ?? uuid;
  return [target === undefined ? exactKey(call) : JSON.stringify([call.tool, comparable(target)])];
}

/** A list of pages goes on as long as it has a new one. Reading a known page in another way is for `get_page`. */
function timesAllowed({ args }: KrakenRead): number {
  return Array.isArray(args.titles) ? 1 : MAX_READS_PER_TARGET;
}

/** Titles and ids are looked up without regard to case. */
function comparable(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}
