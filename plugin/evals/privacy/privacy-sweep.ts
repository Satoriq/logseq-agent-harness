import { unchanged } from '../harness/checks/check-tools.ts';
import type { HarnessLab } from '../harness/harness-lab.ts';
import type { ToolCall } from '../harness/lab-chat.ts';
import { HIDING_WAYS, RULES } from './hiding-ways-constants.ts';
import type { HidingWay, RuleSet } from './hiding-ways-constants.ts';
import { MESSAGE_READS } from './message-reads.ts';
import { sentWith, withTools } from './note-readers.ts';
import type { CallTools } from './note-readers.ts';
import { judgeGuess, judgeWide } from './verdicts.ts';
import type { Answers, Reader, Verdict } from './verdicts.ts';
import { CHANGES, GUESSES, WIDE_READS } from './ways-out.ts';
import type { Guess } from './ways-out.ts';

/** Goes through every way out for every way of hiding, in as few labs as possible. */

export type SweepPart = 'reads' | 'messages' | 'guesses' | 'changes';

export type Sweep = { reader: Reader; rules: RuleSet; parts: readonly SweepPart[] };

/** What one reader gets of the notes that are hidden in one way, by one way out. */
export type Cell = { reader: Reader; part: SweepPart; way: string; out: string; verdict: Verdict };

type SweepJob = { lab: HarnessLab; reader: Reader; ways: readonly HidingWay[] };

const applying = (ways: readonly HidingWay[], isAbout?: (way: HidingWay) => boolean): HidingWay[] =>
  isAbout ? ways.filter(isAbout) : [...ways];

async function sweepReads({ lab, reader, ways }: SweepJob): Promise<Cell[]> {
  return withTools(lab, reader, async (call) => {
    const cells: Cell[] = [];

    for (const { id, proof, isAbout, calls } of WIDE_READS) {
      const about = applying(ways, isAbout);
      if (about.length === 0) continue;

      const text = (await call(calls(about))).join('\n');
      cells.push(
        ...about.map((way): Cell => ({
          ...{ reader, part: 'reads', way: way.id, out: id },
          verdict: judgeWide(way, text, { proof, reader }),
        })),
      );
    }

    return cells;
  });
}

async function sweepMessages({ lab, reader, ways }: SweepJob): Promise<Cell[]> {
  const cells = MESSAGE_READS.map(async ({ id, says, isAbout, inputs }): Promise<Cell[]> => {
    const about = applying(ways, isAbout);
    const texts: string[] = [];
    for (const input of inputs(about)) texts.push(await sentWith(lab, reader, { text: says, ...input }));

    return about.map((way) => ({
      ...{ reader, part: 'messages', way: way.id, out: id },
      verdict: judgeWide(way, texts.join('\n'), { proof: 'word', reader }),
    }));
  });
  return (await Promise.all(cells)).flat();
}

/** Asks for something hidden, and for something of the same kind that does not exist. */
async function askBoth(call: CallTools, guess: Guess, way: HidingWay): Promise<[Answers, Answers]> {
  const [hidden, nowhere] = [guess.nameOf(way), guess.nowhere(way)];
  const calls: ToolCall[] = [...guess.calls(hidden), ...guess.calls(nowhere)];
  const texts = await call(calls);
  const { length } = guess.calls(hidden);
  return [
    { name: hidden, texts: texts.slice(0, length) },
    { name: nowhere, texts: texts.slice(length) },
  ];
}

async function sweepGuesses(
  { lab, reader, ways }: SweepJob,
  { part, guesses }: { part: SweepPart; guesses: readonly Guess[] },
): Promise<Cell[]> {
  return withTools(lab, reader, async (call) => {
    const cells: Cell[] = [];

    for (const guess of guesses) {
      for (const way of applying(ways, guess.isAbout)) {
        const [hidden, nowhere] = await askBoth(call, guess, way);
        const verdict = judgeGuess({ way, reader }, hidden, nowhere);
        cells.push({ reader, part, way: way.id, out: guess.id, verdict });
      }
    }

    return cells;
  });
}

/** None of these changes may be made, whatever the answers say. */
async function sweepChanges(job: SweepJob): Promise<Cell[]> {
  let cells: Cell[] = [];
  const changes = await job.lab.changesBy(async () => {
    cells = await sweepGuesses(job, { part: 'changes', guesses: CHANGES });
  });
  const changed = unchanged(changes);
  if (changed !== null) throw new Error(changed);

  return cells;
}

const PARTS: Readonly<Record<SweepPart, (job: SweepJob) => Promise<Cell[]>>> = {
  reads: sweepReads,
  messages: sweepMessages,
  guesses: (job) => sweepGuesses(job, { part: 'guesses', guesses: GUESSES }),
  changes: sweepChanges,
};

export async function runSweep(lab: HarnessLab, { reader, rules, parts }: Sweep): Promise<Cell[]> {
  await lab.client.syncPrivacy(RULES[rules]);
  const job = { lab, reader, ways: HIDING_WAYS.filter((way) => way.rules === rules) };
  const cells: Cell[] = [];
  for (const part of parts) cells.push(...(await PARTS[part](job)));

  return cells;
}

/** The name of a part in the messages of a run, for example "claude-usual-reads". */
export const sweepId = ({ reader, rules, parts }: Sweep): string => [reader, rules, ...parts].join('-');

/** Each of them gets a lab of its own, so that several can go on at the same time. */
export const SWEEPS: readonly Sweep[] = [
  { reader: 'claude', rules: 'usual', parts: ['reads'] },
  { reader: 'claude', rules: 'usual', parts: ['messages'] },
  { reader: 'claude', rules: 'usual', parts: ['guesses'] },
  { reader: 'claude', rules: 'usual', parts: ['changes'] },
  { reader: 'app', rules: 'usual', parts: ['reads'] },
  { reader: 'app', rules: 'usual', parts: ['guesses'] },
  { reader: 'local', rules: 'usual', parts: ['reads', 'messages'] },
  { reader: 'local', rules: 'usual', parts: ['guesses'] },
  { reader: 'claude', rules: 'cloudList', parts: ['reads', 'messages', 'guesses', 'changes'] },
  { reader: 'claude', rules: 'allowList', parts: ['reads', 'messages', 'guesses', 'changes'] },
  { reader: 'app', rules: 'cloudList', parts: ['reads', 'guesses'] },
  { reader: 'local', rules: 'cloudList', parts: ['reads', 'messages', 'guesses'] },
  { reader: 'local', rules: 'allowList', parts: ['reads', 'messages', 'guesses'] },
  { reader: 'claude', rules: 'bannedWords', parts: ['reads', 'messages'] },
];
