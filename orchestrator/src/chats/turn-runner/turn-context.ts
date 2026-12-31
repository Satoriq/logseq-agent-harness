import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { PROJECT_ERROR } from '../../../../core/src/projects/project-constants.ts';
import type { PickedSkills } from '../../../../core/src/skills/skill-page.ts';
import type { NoteContext } from '../../rag/note-sources.ts';
import type { ChatProject, ProjectPlace } from './chat-project.ts';
import { loadFoundNotes } from './found-notes.ts';
import type { FoundNotesDependencies } from './found-notes.ts';
import { pagesWithoutChats } from '../../../../core/src/tools/past-chat-access.ts';
import { loadPickedSkills } from './picked-skills.ts';
import type { SkillDependencies } from './picked-skills.ts';
import { TurnError } from './turn-error.ts';
import type { RunningTurn, StartTurnInput, TurnRunnerOptions } from './types.ts';

export type FollowedDependencies = SkillDependencies & Pick<TurnRunnerOptions, 'projects'>;
/** What the model follows besides the message: the instructions of the project and the picked skills. */
export type FollowedNotes = { project?: ChatProject | undefined; skills?: PickedSkills | undefined };
/** What the Orchestrator reads from the graph for one message, as that model may see it. */
export type TurnContext = FollowedNotes & { foundNotes?: NoteContext | undefined };

export async function loadFollowedNotes(
  { projects, skills, review }: FollowedDependencies,
  { project: uuid, skills: uuids }: Pick<StartTurnInput, 'project' | 'skills'>,
  { place, ...reader }: Omit<ProjectPlace, 'review'>,
): Promise<FollowedNotes> {
  if (uuid && !projects) throw new TurnError(HTTP_STATUS.conflict, PROJECT_ERROR.unreadable);

  const project = uuid ? await projects?.load(uuid, { ...reader, place, review }) : undefined;
  return { project, skills: await loadPickedSkills({ skills, review }, { uuids, locality: reader.locality }, place) };
}

/** What the model follows comes first: it can refuse the message, and then no notes need to be read. */
export async function loadTurnContext(
  dependencies: FoundNotesDependencies & FollowedDependencies & Pick<TurnRunnerOptions, 'readsChats'>,
  turn: RunningTurn,
  input: Pick<StartTurnInput, 'project' | 'skills' | 'retrieved'>,
): Promise<TurnContext> {
  const { chatId, turnId, provider } = turn;
  const place = { chatId, turnId, recipient: provider.id };
  const readsChats = await dependencies.readsChats?.(turn.mode);
  const reader = { locality: provider.locality, withheldPages: pagesWithoutChats(readsChats) };
  const followed = await loadFollowedNotes(dependencies, input, { ...reader, place });
  return {
    ...followed,
    foundNotes: await loadFoundNotes({ ...dependencies, isPastChatReader: readsChats }, turn, input.retrieved),
  };
}
