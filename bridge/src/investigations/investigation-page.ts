import type { InvestigationScope } from '../../../core/src/contracts/investigations.ts';
import { chainOf } from '../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { ANSWER_START, INVESTIGATION_LABEL, INVESTIGATION_LINE } from '../../../core/src/graph/quoted-sources.ts';
import { inertLine } from '../../../core/src/import/import-outline.ts';
import { today } from '../../../core/src/projects/project-entries.ts';
import { tagsEdn } from '../tools/graph-write-text.ts';
import type { WriteCall } from '../tools/graph-write-tools/approval-flow.ts';
import { accessOptions } from '../tools/graph-write-tools/graph-tags.ts';
import { fingerprint } from '../tools/graph-write-tools/import-ledger.ts';
import { insertOutline } from '../tools/graph-write-tools/outline-insert.ts';
import type { ProjectPlace } from '../tools/graph-write-tools/project-place.ts';
import type { StoredFinding, StoredHypothesis, StoredInvestigation } from './investigation-types.ts';
import type { NoteLine } from './note-text.ts';

/** The blocks of an investigation in the graph. Model text goes in as plain words: no links, tags or images. */

const LABEL = { ...INVESTIGATION_LABEL, nextSteps: 'Look at next' } as const;
const STATUS = {
  open: `${INVESTIGATION_LINE.status}not finished`,
  done: `${INVESTIGATION_LINE.status}finished`,
} as const;
const SCOPE_TEXT: Record<InvestigationScope, string> = {
  project: `${INVESTIGATION_LINE.notes}this project`,
  graph: `${INVESTIGATION_LINE.notes}the whole graph`,
};
const WORDS_TEXT = ', with the words: ';
const WITH_WORDS = /, with the words:\s*(.+)$/u;
const NO_WORDS = '…';
const WORD_SEPARATOR = ',';
const OUTDATED = {
  changed: 'The source has changed since this was written, so it does not count any more.',
  gone: 'The source is gone, so it does not count any more.',
} as const;

export type NewFinding = {
  source: NoteLine;
  quote: string;
  text: string;
  hypothesis: string | null;
  supports: boolean;
};
export type Outdated = keyof typeof OUTDATED;

/** Never empty: an empty line would make no block, and the ids of the ones after it would be wrong. */
function plain(text: string): string {
  return inertLine(text) || NO_WORDS;
}

export function splitWords(words: string): string[] {
  return [...new Set(words.split(WORD_SEPARATOR).map((word) => word.trim()))].filter((word) => word !== '');
}

function notesLine(scope: InvestigationScope, words: readonly string[]): string {
  return words.length === 0 ? SCOPE_TEXT[scope] : `${SCOPE_TEXT[scope]}${WORDS_TEXT}${plain(words.join(', '))}`;
}

/** The user can change the words in the graph. The next run follows them. */
export function wordsOf(line: GNode | undefined): string[] {
  return splitWords(WITH_WORDS.exec(line?.title ?? '')?.[1] ?? '');
}

export type Draft = { question: string; scope: InvestigationScope; words: readonly string[] };

/** What a start adds, as the card shows it. */
export function draftOutline({ question, scope, words }: Draft): string {
  return [
    `- ${plain(question)}`,
    `  - ${notesLine(scope, words)}`,
    `  - ${STATUS.open}`,
    `  - ${LABEL.hypotheses}`,
    `  - ${LABEL.findings}`,
  ].join('\n');
}

/** `isByUser`: the question was typed in the panel, so it isn't hidden from any model. */
export async function writeDraft(
  call: WriteCall,
  { draft, place, isByUser }: { draft: Draft; place: ProjectPlace; isByUser: boolean },
): Promise<StoredInvestigation> {
  const { writer, aiTag, toolContext } = call;
  const uuids = await insertOutline(call, draftOutline(draft), {
    ...(await place.options(writer)),
    pos: 'first-child',
    ...(aiTag ? { 'update-tags': tagsEdn([aiTag.title]) } : {}),
    ...(isByUser ? {} : await accessOptions(call)),
  });
  const [uuid, notesUuid, statusUuid, hypothesesUuid, findingsUuid] = uuids.map((id) => id.toLowerCase());
  const project = place.page.uuid ?? toolContext.homeProject;

  if (!uuid || !notesUuid || !statusUuid || !hypothesesUuid || !findingsUuid || !project) {
    throw new Error('the investigation could not be written');
  }

  return {
    ...{ version: 1, uuid, notesUuid, statusUuid, hypothesesUuid, findingsUuid },
    ...{ graph: writer.graph, project: project.toLowerCase(), scope: draft.scope },
    ...{ read: [], total: 0, hypotheses: [], findings: [], isAnswered: false },
  };
}

export async function writeHypotheses(
  call: WriteCall,
  { hypothesesUuid }: StoredInvestigation,
  texts: readonly string[],
): Promise<StoredHypothesis[]> {
  if (texts.length === 0) return [];

  const uuids = await insertOutline(call, texts.map((text) => `- ${plain(text)}`).join('\n'), {
    ...{ 'target-uuid': hypothesesUuid, pos: 'last-child' },
    ...(await accessOptions(call)),
  });
  return uuids.map((uuid) => ({ uuid: uuid.toLowerCase(), isChecked: false }));
}

function findingLines({ text, quote, source, hypothesis, supports }: NewFinding): string[] {
  return [
    `- ${plain(text)}`,
    `  - “${plain(quote)}” [[${source.uuid}]]`,
    ...(hypothesis === null ? [] : [`  - Speaks ${supports ? 'for' : 'against'}: [[${hypothesis}]]`]),
  ];
}

export async function writeFindings(
  call: WriteCall,
  { findingsUuid }: StoredInvestigation,
  findings: readonly NewFinding[],
): Promise<StoredFinding[]> {
  if (findings.length === 0) return [];

  const outlines = findings.map(findingLines);
  const uuids = await insertOutline(call, outlines.flat().join('\n'), {
    ...{ 'target-uuid': findingsUuid, pos: 'last-child' },
    ...(await accessOptions(call)),
  });
  let line = 0;
  return findings.flatMap(({ source, hypothesis, supports }, index) => {
    const uuid = uuids[line]?.toLowerCase();
    line += outlines[index]?.length ?? 0;
    return uuid ? [{ uuid, source: source.uuid, fingerprint: source.fingerprint, hypothesis, supports }] : [];
  });
}

/** On top of an earlier answer, which stays: both have their day. */
export async function writeAnswer(
  call: WriteCall,
  { statusUuid }: StoredInvestigation,
  { answer, nextSteps }: { answer: readonly string[]; nextSteps: readonly string[] },
): Promise<string | undefined> {
  const lines = [
    `- ${ANSWER_START}${today()}`,
    ...answer.map((text) => `  - ${plain(text)}`),
    ...(nextSteps.length > 0 ? [`  - ${LABEL.nextSteps}`, ...nextSteps.map((text) => `    - ${plain(text)}`)] : []),
  ];
  const [uuid] = await insertOutline(call, lines.join('\n'), {
    ...{ 'target-uuid': statusUuid, pos: 'sibling' },
    ...(await accessOptions(call)),
  });
  return uuid?.toLowerCase();
}

/** No numbers here: how many notes a local model read would tell a cloud model that some are hidden from it. */
export async function writeStatus({ writer }: WriteCall, { statusUuid }: StoredInvestigation, isDone: boolean) {
  await writer.apply(['upsert', 'block'], { uuid: statusUuid, content: isDone ? STATUS.done : STATUS.open });
}

export async function markOutdated({ writer }: WriteCall, finding: StoredFinding, reason: Outdated): Promise<void> {
  await writer.apply(['upsert', 'block'], {
    ...{ 'target-uuid': finding.uuid, pos: 'last-child', content: OUTDATED[reason] },
  });
}

/** Null while the source says the same as when it was quoted. */
export function outdatedReason(finding: StoredFinding, source: GNode | undefined): Outdated | null {
  if (!source) return 'gone';

  return fingerprint(source.title) === finding.fingerprint ? null : 'changed';
}

/** Whether this model may see the block, and it is still there. */
export function canRead({ notes }: WriteCall, node: GNode | undefined): node is GNode {
  return node !== undefined && notes.canSee(node, chainOf(node));
}
