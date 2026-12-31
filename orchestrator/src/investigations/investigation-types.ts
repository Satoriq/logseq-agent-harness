import type { InvestigationScope } from '../../../core/src/contracts/investigations.ts';
import type { ProjectMembers } from '../../../core/src/projects/project-members.ts';
import type { Locality } from '../policy/privacy-policy/index.ts';

/** A finding whose text is a block in the graph. */
export type StoredFinding = {
  uuid: string;
  /** The block that the quote is from, and a fingerprint of its text at that time. */
  source: string;
  fingerprint: string;
  hypothesis: string | null;
  supports: boolean;
};

/** `from`: the notes behind what the model knew when it wrote this. Missing in older files: any of them. */
export type StoredHypothesis = { uuid: string; isChecked: boolean; from?: string[] };
export type StoredAnswer = { uuid: string; from: string[] };

/**
 * How far an investigation is. The file holds ids and fingerprints only: the question, the findings and the
 * quotes are blocks on the project's page, where the user can read, change and delete them.
 */
export type StoredInvestigation = {
  version: 1;
  /** The block with the question. */
  uuid: string;
  graph: string;
  project: string;
  scope: InvestigationScope;
  /** Blocks under the question. */
  notesUuid: string;
  statusUuid: string;
  hypothesesUuid: string;
  findingsUuid: string;
  /** Fingerprints of the notes that were read. A note that changed has another one, so it is read again. */
  read: string[];
  total: number;
  hypotheses: StoredHypothesis[];
  findings: StoredFinding[];
  /** Oldest first. */
  answers?: StoredAnswer[];
  isAnswered: boolean;
};

/** Who reads: what it may see, and the project that a connection may not leave. */
export type NoteReader = {
  locality: Locality;
  limit?: ProjectMembers | undefined;
  /** For the notes of one step. */
  maxCharacters: number;
  maxNotes?: number;
};

export type ProposedFinding = {
  line: number;
  quote: string;
  text: string;
  hypothesis: number | null;
  supports: boolean;
};

/** What a model answered for one step, checked for its form only. */
export type StepAnswer = {
  findings: ProposedFinding[];
  hypotheses: string[];
  answer: string[];
  nextSteps: string[];
};

export type StepKind = 'read' | 'check' | 'answer';

/** One piece of work for a model that knows nothing but this text. */
export type Step = {
  id: string;
  kind: StepKind;
  /** How to answer. Written by the Orchestrator. */
  task: string;
  /** Notes, and what was found before. It is data. */
  text: string;
  sentUuids: string[];
  /** The notes in this step. */
  notes: number;
  /** Notes that are left after this step. */
  left: number;
};

export type SavedStep = { findings: number; refused: number; hypotheses: number };
