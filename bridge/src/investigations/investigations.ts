import { randomUUID } from 'node:crypto';
import type { InvestigationScope } from '../../../core/src/contracts/investigations.ts';
import { PROJECT_HEADING } from '../../../core/src/contracts/projects.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { truncate } from '../../../core/src/shared/text-format.ts';
import type { WriteCall } from '../tools/graph-write-tools/approval-flow.ts';
import type { WriteToolDeps } from '../tools/graph-write-tools/index.ts';
import { projectHeading } from '../tools/graph-write-tools/insert-place.ts';
import { ToolInputError } from '../tools/tool-contracts/index.ts';
import type { InvestigationStore } from './investigation-store.ts';
import { canRead, markOutdated, outdatedReason, writeDraft, wordsOf } from './investigation-page.ts';
import type { Draft } from './investigation-page.ts';
import { taskFor } from './investigation-prompts.ts';
import type {
  NoteReader,
  SavedStep,
  Step,
  StepAnswer,
  StoredFinding,
  StoredInvestigation,
} from './investigation-types.ts';
import { NoteList } from './note-list.ts';
import type { Note } from './note-list.ts';
import { readNoteText } from './note-text.ts';
import type { NoteLine } from './note-text.ts';
import { saveStep } from './save-step.ts';
import { closestNotes, fitting, stateText } from './step-text.ts';
import type { KnownFinding, KnownState } from './step-text.ts';

/** A list is read again after this long, so that new notes come in while an investigation runs. */
const KEEP_NOTES_MS = 600_000;
const MAX_KEPT_LISTS = 20;
const MAX_OPEN_STEPS = 20;
const MAX_QUESTION_CHARACTERS = 1_000;

export const INVESTIGATION_ERROR = {
  unknown: 'There is no investigation with this id that you can open.',
  otherGraph: 'This investigation belongs to another graph. Open that graph in Logseq first.',
  oldStep: 'This batch is not open any more. Call next_notes for the current one.',
  wholeGraph: 'This investigation covers the whole graph, and this connection reaches only its project.',
  noAnswer: 'This is the last step: give the answer to the question in "answer".',
  noWords: 'Give words to look for: the whole graph is too much to read without them.',
} as const;

/** A step that waits for its answer. It is kept in memory only, because its lines are note text. */
export type OpenStep = {
  step: Step;
  uuid: string;
  /** Whose notes these are: the answer to a local model's step may not come from a cloud model. */
  locality: NoteReader['locality'];
  notes: readonly Note[];
  lines: readonly NoteLine[];
  /** Hypotheses by the number the model was given, first one is 1. */
  hypotheses: readonly string[];
  checked: string | null;
  /** The notes behind what the model was told that others had found. */
  known: readonly string[];
};

type NoteListEntry = { notes: Note[]; readAt: number };
type Work = { stored: StoredInvestigation; call: WriteCall; reader: NoteReader; state: KnownState; notes: Note[] };
type StepParts = Pick<OpenStep, 'notes' | 'checked'> & Pick<Step, 'kind' | 'left'> & { state: string };

/**
 * Questions over more notes than fit into one context. Code decides which notes come next, checks every quote
 * and writes down what was found, so any model can take the next step without having seen the earlier ones.
 */
export class Investigations {
  readonly #dependencies: WriteToolDeps;
  readonly #store: InvestigationStore;
  readonly #lists = new Map<string, NoteListEntry>();
  readonly #steps = new Map<string, OpenStep>();
  readonly #now: () => number;

  constructor(dependencies: WriteToolDeps, store: InvestigationStore, now: () => number = Date.now) {
    this.#dependencies = dependencies;
    this.#store = store;
    this.#now = now;
  }

  get store(): InvestigationStore {
    return this.#store;
  }

  /** The notes a start would read. */
  async count(
    { project, scope, words }: { project: string; scope: InvestigationScope; words: readonly string[] },
    reader: Pick<NoteReader, 'locality' | 'limit'>,
  ): Promise<{ notes: number; characters: number }> {
    if (scope === 'graph' && words.length === 0) throw new ToolInputError(INVESTIGATION_ERROR.noWords);

    await this.#dependencies.ensureGraph();
    const notes = await new NoteList(this.#dependencies, reader).read({ project, scope, words });
    return { notes: notes.length, characters: notes.reduce((sum, { length }) => sum + length, 0) };
  }

  /** Writes the question under "Investigations" of the project in the call. */
  async create(call: WriteCall, draft: Draft, isByUser: boolean): Promise<StoredInvestigation> {
    const place = await projectHeading(call, PROJECT_HEADING.investigations);
    const stored = await writeDraft(call, { draft, place, isByUser });
    await this.#store.save(stored);
    this.#dependencies.onApplied?.();
    return stored;
  }

  /** The next piece of work, or null when the investigation is finished. */
  async nextStep(uuid: string, call: WriteCall, reader: NoteReader): Promise<Step | null> {
    const work = await this.#open(uuid, call, reader);
    const { stored, notes } = work;
    const read = new Set(stored.read);
    const unread = notes.filter(({ key }) => !read.has(key));
    if (stored.total !== notes.length) await this.#store.save({ ...stored, total: notes.length });
    if (unread.length > 0) return this.#readStep(work, unread);

    const unchecked = work.state.hypotheses.find(({ isChecked }) => !isChecked);
    if (unchecked) return this.#checkStep(work, unchecked.uuid);

    if (!stored.isAnswered || work.state.needsAnswer) {
      return this.#keep(work, { kind: 'answer', notes: [], left: 0, checked: null, state: '' });
    }

    this.refresh(uuid);
    return null;
  }

  /** Reads the list of notes anew: something may have changed since the last run. */
  refresh(uuid: string): void {
    for (const key of this.#lists.keys()) if (key.includes(uuid)) this.#lists.delete(key);
  }

  /** Checks the answer against the notes of its step, and writes what holds. */
  async save(stepId: string, answer: StepAnswer, call: WriteCall): Promise<SavedStep> {
    const open = this.#steps.get(stepId);
    const stored = open && (await this.#store.get(open.uuid));

    if (!open || !stored || open.locality !== call.toolContext.locality) {
      throw new ToolInputError(INVESTIGATION_ERROR.oldStep);
    }

    this.#requireGraph(stored);

    if (open.step.kind === 'answer' && answer.answer.length === 0) {
      throw new ToolInputError(INVESTIGATION_ERROR.noAnswer);
    }

    this.#steps.delete(stepId);

    try {
      const { changed, saved } = await saveStep(call, { stored, open, answer });
      await this.#store.save(changed);
      this.#dependencies.onApplied?.();
      if (changed.isAnswered) this.refresh(changed.uuid);

      return saved;
    } catch (error) {
      // Nothing was counted as read, so the same step can be tried again.
      this.#steps.set(stepId, open);
      throw error;
    }
  }

  /** The step a caller answers, for a check of who it is for. */
  openStep(stepId: string): OpenStep | undefined {
    return this.#steps.get(stepId);
  }

  async #open(uuid: string, call: WriteCall, reader: NoteReader): Promise<Work> {
    await this.#dependencies.ensureGraph();
    const stored = await this.#store.get(uuid);
    if (!stored) throw new ToolInputError(INVESTIGATION_ERROR.unknown);

    this.#requireGraph(stored);
    if (stored.scope === 'graph' && reader.limit) throw new ToolInputError(INVESTIGATION_ERROR.wholeGraph);

    const [question, line] = await this.#nodes([stored.uuid, stored.notesUuid]);
    if (!canRead(call, question)) throw new ToolInputError(INVESTIGATION_ERROR.unknown);

    const { known, state } = await this.#state(stored, call, question);
    return { stored: known, call, reader, state, notes: await this.#notes(known, wordsOf(line), reader) };
  }

  #requireGraph({ graph }: StoredInvestigation): void {
    if (graph !== this.#dependencies.graph) throw new ToolInputError(INVESTIGATION_ERROR.otherGraph);
  }

  /** In the order asked for. A block that is gone leaves its place empty. */
  async #nodes(uuids: readonly string[]): Promise<(GNode | undefined)[]> {
    const found = uuids.length === 0 ? [] : await this.#dependencies.reader.byUuids(uuids);
    const byUuid = new Map(found.map((node) => [node.uuid?.toLowerCase(), node]));
    return uuids.map((uuid) => byUuid.get(uuid));
  }

  /**
   * What was found so far, as this model may read it. A finding that the user deleted, or whose source changed,
   * is dropped for good. One whose source this model may not see is only left out for it.
   */
  async #state(
    stored: StoredInvestigation,
    call: WriteCall,
    question: GNode,
  ): Promise<{ known: StoredInvestigation; state: KnownState }> {
    const { findings, hypotheses } = stored;
    const blocks = await this.#nodes(findings.map(({ uuid }) => uuid));
    const sources = await this.#nodes(findings.map(({ source }) => source));
    const kept: StoredFinding[] = [];
    const usable: KnownFinding[] = [];

    for (const [index, finding] of findings.entries()) {
      const [block, source] = [blocks[index], sources[index]];
      if (!block) continue;

      const reason = outdatedReason(finding, source);

      if (reason) await markOutdated(call, finding, reason);
      else {
        kept.push(finding);
        if (canRead(call, block) && canRead(call, source)) usable.push({ ...finding, text: block.title });
      }
    }

    const named = await this.#nodes(hypotheses.map(({ uuid }) => uuid));
    const known = { ...stored, findings: kept, hypotheses: hypotheses.filter((_, index) => named[index]) };
    if (kept.length !== findings.length || known.hypotheses.length !== hypotheses.length) await this.#store.save(known);

    const readable = hypotheses.flatMap((hypothesis, index) => {
      const node = named[index];
      return canRead(call, node) ? [{ ...hypothesis, text: node.title }] : [];
    });
    const all = findings.map(({ source }) => source);
    const behind = [...usable.map(({ source }) => source), ...readable.flatMap(({ from }) => from ?? all)];
    const needsAnswer = usable.length > 0 && (await this.#isAnswerHidden(stored, call));
    return {
      known,
      state: {
        ...{ from: [...new Set(behind)], needsAnswer, hypotheses: readable },
        question: truncate(question.title, MAX_QUESTION_CHARACTERS),
        findings: usable,
      },
    };
  }

  async #isAnswerHidden({ isAnswered, answers, findings }: StoredInvestigation, call: WriteCall): Promise<boolean> {
    if (!isAnswered) return false;

    const from = answers?.at(-1)?.from ?? findings.map(({ source }) => source);
    // The same as in the privacy policy: what came from a deleted note stays readable for models on this Mac.
    const isGoneHidden = call.toolContext.locality === 'cloud';
    return (await this.#nodes(from)).some((source) => (source ? !canRead(call, source) : isGoneHidden));
  }

  async #notes(stored: StoredInvestigation, words: readonly string[], reader: NoteReader): Promise<Note[]> {
    const { policy } = this.#dependencies;
    const isLimited = reader.limit !== undefined;
    const key = JSON.stringify([stored.uuid, reader.locality, isLimited, policy.revision, words]);
    const kept = this.#lists.get(key);
    if (kept && this.#now() - kept.readAt < KEEP_NOTES_MS) return kept.notes;

    const { project, scope } = stored;
    const notes = await new NoteList(this.#dependencies, reader).read({ project, scope, words });
    makeRoom(this.#lists, MAX_KEPT_LISTS);
    this.#lists.set(key, { notes, readAt: this.#now() });
    return notes;
  }

  #readStep(work: Work, unread: readonly Note[]): Promise<Step> {
    const { maxCharacters, maxNotes } = work.reader;
    const notes = fitting(unread.slice(0, maxNotes), maxCharacters);
    const state = stateText(work.state);
    return this.#keep(work, { kind: 'read', notes, left: unread.length - notes.length, checked: null, state });
  }

  #checkStep(work: Work, checked: string): Promise<Step> {
    const text = work.state.hypotheses.find(({ uuid }) => uuid === checked)?.text ?? '';
    const notes = fitting(closestNotes(work.notes, text), work.reader.maxCharacters);
    return this.#keep(work, { kind: 'check', notes, left: 0, checked, state: stateText(work.state, checked) });
  }

  async #keep(work: Work, { kind, notes, left, checked, state }: StepParts): Promise<Step> {
    const { text, lines } = await readNoteText(this.#dependencies, notes, work.reader);
    const found = kind === 'answer' ? stateText(work.state, null, work.reader.maxCharacters) : state;
    const step: Step = {
      ...{ id: randomUUID(), kind, notes: notes.length, left, task: taskFor(kind) },
      text: [found, ...(text === '' ? [] : [`<notes>\n${text}\n</notes>`])].join('\n\n'),
      sentUuids: [...lines.map(({ uuid }) => uuid), ...work.state.findings.map(({ uuid }) => uuid)],
    };
    const hypotheses = work.state.hypotheses.map(({ uuid }) => uuid);
    const { locality } = work.reader;
    const open: OpenStep = {
      step,
      uuid: work.stored.uuid,
      locality,
      notes,
      lines,
      hypotheses,
      checked,
      known: work.state.from,
    };
    makeRoom(this.#steps, MAX_OPEN_STEPS);
    this.#steps.set(step.id, open);
    return step;
  }
}

function makeRoom(map: Map<string, unknown>, maximum: number): void {
  const [oldest] = map.keys();
  if (map.size >= maximum && oldest !== undefined) map.delete(oldest);
}
