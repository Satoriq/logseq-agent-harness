import { PROJECT_ERROR } from '../../../../core/src/projects/project-constants.ts';
import { ProjectError } from '../../../../core/src/projects/project-page.ts';
import { SKILL_ERROR } from '../../../../core/src/skills/skill-constants.ts';
import { SkillError } from '../../../../core/src/skills/skill-page.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { PluginEngineNativeReadOnlyRuntime } from '../../engine/native-read-only-runtime/index.ts';
import type { PluginEngineTurnInput } from '../../engine/turn-runner/index.ts';
import type { SendInput } from '../../transport/orchestrator-client/index.ts';
import type { ActiveTurn } from './types.ts';

/** A preview runs in no turn: this only names its banned-words check. */
const PREVIEW_ID = 'preview';

type GoalsReader = Pick<PluginEngineNativeReadOnlyRuntime, 'goals'>;
type Readers = Pick<PluginEngineNativeReadOnlyRuntime, 'skills' | 'project'>;
type Followed = Pick<ActiveTurn, 'skills' | 'project'>;

/** Skill and project errors are written for the user. Any other one can hold details of the graph. */
async function readable<T>(read: Promise<T>, unreadable: string): Promise<T> {
  try {
    return await read;
  } catch (error) {
    const isForUser = error instanceof SkillError || error instanceof ProjectError;
    throw isForUser ? error : new Error(unreadable, { cause: error });
  }
}

/** The picked skills and the project of a message. Throws the reason, for the user, when one can't be used. */
export async function followedNotes(
  { skills, project }: Readers,
  { skills: uuids = [], project: choice }: Pick<SendInput, 'skills' | 'project'>,
): Promise<Followed> {
  return omitUndefined({
    project: typeof choice === 'string' ? await readable(project.read(choice), PROJECT_ERROR.unreadable) : choice,
    skills: uuids.length > 0 ? await readable(skills.read(uuids), SKILL_ERROR.unreadable) : undefined,
  });
}

type Place = { chatId: string; turnId: string; preview?: boolean };

/** The user's goals for the prompt. A page that can't be read never stops a message: goals only help. */
export async function goalsText({ goals }: GoalsReader, place: Place): Promise<string | undefined> {
  const view = await goals.read().catch(() => null);
  return view ? goals.review(view, place) : undefined;
}

/** What the model would get. A block with a banned word is left out, because a preview never asks. */
export async function previewFollowedNotes(
  runtime: Readers & GoalsReader,
  chatId: string | null,
  input: Pick<SendInput, 'skills' | 'project'>,
): Promise<Pick<PluginEngineTurnInput, 'goals' | 'skills' | 'project'>> {
  const { skills, project } = await followedNotes(runtime, input);
  const place = { chatId: chatId ?? PREVIEW_ID, turnId: PREVIEW_ID, preview: true };
  return omitUndefined({
    goals: await goalsText(runtime, place),
    project: project && { uuid: project.uuid, text: await runtime.project.review(project, place) },
    skills: skills && (await runtime.skills.review(skills, place)),
  });
}
