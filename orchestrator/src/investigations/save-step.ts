import type { WriteCall } from '../tools/graph-write-tools/approval-flow.ts';
import { writeAnswer, writeFindings, writeHypotheses, writeStatus } from './investigation-page.ts';
import type { NewFinding } from './investigation-page.ts';
import type { SavedStep, StepAnswer, StoredInvestigation } from './investigation-types.ts';
import { isQuoted } from './note-text.ts';
import type { OpenStep } from './investigations.ts';

/** Each one costs a step of its own at the end, and more than this is no list of answers any more. */
const MAX_HYPOTHESES = 10;

export type AnsweredStep = { stored: StoredInvestigation; open: OpenStep; answer: StepAnswer };

/** What holds: the quote is in the line that was given, and that line was in this step. */
function provenFindings({ stored, open, answer }: AnsweredStep, hypotheses: readonly string[]): NewFinding[] {
  const known = new Set(stored.findings.map(({ source, hypothesis }) => `${source} ${hypothesis ?? ''}`));
  const isCheck = open.checked !== null;

  return answer.findings.flatMap(({ line, quote, text, hypothesis, supports }) => {
    const source = open.lines[line - 1];
    if (!source || !isQuoted(source, quote)) return [];

    const about = open.checked ?? (hypothesis === null ? null : (hypotheses[hypothesis - 1] ?? null));
    // A check reads notes a second time, and may only add what speaks against the hypothesis.
    if (isCheck && (supports || known.has(`${source.uuid} ${about}`))) return [];

    return [{ source, quote, text, hypothesis: about, supports }];
  });
}

/** Hypotheses first, because findings link to them. */
async function saveEvidence(call: WriteCall, answered: AnsweredStep) {
  const { stored, open, answer } = answered;
  const room = open.step.kind === 'read' ? Math.max(0, MAX_HYPOTHESES - stored.hypotheses.length) : 0;
  const added = await writeHypotheses(call, stored, answer.hypotheses.slice(0, room));
  const findings = provenFindings(answered, [...open.hypotheses, ...added.map(({ uuid }) => uuid)]);
  const from = [...open.known, ...findings.map(({ source }) => source.uuid)];
  const backed = new Set(findings.map(({ hypothesis }) => hypothesis));
  // Without a quote to show for it, a hypothesis can rest on any line of this step.
  const given = open.lines.map(({ uuid }) => uuid);
  return {
    added: added.map((hypothesis) => ({
      ...hypothesis,
      from: [...new Set(backed.has(hypothesis.uuid) ? from : [...from, ...given])],
    })),
    findings: await writeFindings(call, stored, findings),
  };
}

/** Writes the answer of one step to the graph, and gives the record of it. */
export async function saveStep(
  call: WriteCall,
  answered: AnsweredStep,
): Promise<{ changed: StoredInvestigation; saved: SavedStep }> {
  const { stored, open, answer } = answered;

  if (open.step.kind === 'answer') {
    const uuid = await writeAnswer(call, stored, answer);
    const answers = [...(stored.answers ?? []), ...(uuid ? [{ uuid, from: [...open.known] }] : [])];
    await writeStatus(call, stored, true);
    return { changed: { ...stored, answers, isAnswered: true }, saved: { findings: 0, refused: 0, hypotheses: 0 } };
  }

  // New evidence reopens a finished one.
  if (stored.isAnswered) await writeStatus(call, stored, false);

  const { added, findings } = await saveEvidence(call, answered);
  const hypotheses = [...stored.hypotheses, ...added].map((hypothesis) =>
    hypothesis.uuid === open.checked ? { ...hypothesis, isChecked: true } : hypothesis,
  );
  return {
    changed: {
      ...stored,
      ...{ hypotheses, isAnswered: false, findings: [...stored.findings, ...findings] },
      read:
        open.step.kind === 'read' ? [...new Set([...stored.read, ...open.notes.map(({ key }) => key)])] : stored.read,
    },
    saved: {
      findings: findings.length,
      refused: answer.findings.length - findings.length,
      hypotheses: added.length,
    },
  };
}
