import { formatDate } from '../../../core/src/graph/graph-entities.ts';
import { projectOverview } from '../../../core/src/projects/project-overview.ts';
import type { DecisionSummary, ProjectOverview } from '../../../core/src/projects/project-overview.ts';
import type { NewerNote, ProjectReviewPort } from '../chat/project-card/types.ts';
import { FORGET_TEXT } from '../chat/forget-dialog/forget-dialog-constants.ts';
import { log } from '../shared/logger.ts';
import { currentBridgeClient } from './logseq-host.ts';
import type { GraphNoteIndex, NoteIndex } from './browser-local/note-index.ts';

/** For the panel's card of a project: what was decided, what is open, and newer notes about the same thing. */
export class ProjectReview implements ProjectReviewPort {
  readonly #noteIndex: NoteIndex;

  constructor(noteIndex: NoteIndex) {
    this.#noteIndex = noteIndex;
  }

  async overview(project: string): Promise<ProjectOverview> {
    const { nativeGraph: reader, policy } = await this.#noteIndex.forActiveGraph();
    return projectOverview({ reader, policy }, project);
  }

  async markPrivate(project: string): Promise<unknown> {
    return currentBridgeClient()?.projects.markPrivate(project) ?? Promise.reject(new Error(FORGET_TEXT.noBridge));
  }

  /** Null without a note index. The index ranks by meaning, and only notes written after the decision count. */
  async newerNotes(project: string, decision: DecisionSummary): Promise<NewerNote[] | null> {
    const index = await this.#noteIndex.forActiveGraph();
    if (!(await index.rag.hasIndex())) return null;

    try {
      return await findNewer(index, project, decision);
    } catch (error) {
      log.warn('could not search for newer notes about a decision', error);
      return [];
    }
  }
}

/** Shown under one decision, so a few are enough. */
const MAX_NEWER_NOTES = 6;

async function findNewer(
  { rag, nativeGraph }: GraphNoteIndex,
  project: string,
  { uuid, text, assumes, since }: DecisionSummary,
): Promise<NewerNote[]> {
  // What a decision rests on finds the note that shakes it better than its own words.
  const query = [text, assumes].filter(Boolean).join(' ');
  const results = await rag.search(query, { project, limit: MAX_NEWER_NOTES });
  const blocks = await nativeGraph.byUuids(results.map((result) => result.uuid));
  const created = new Map(blocks.map((block) => [block.uuid?.toLowerCase(), block]));
  return results.flatMap((result) => {
    const block = created.get(result.uuid.toLowerCase());
    if (!block?.uuid || block.createdAt === null || block.uuid === uuid || block.parent?.uuid === uuid) return [];

    const day = formatDate(block.createdAt);
    return day > since ? [{ uuid: block.uuid, text: result.text, day }] : [];
  });
}
