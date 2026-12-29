import { GOALS_PAGE, MAX_LOCAL_GOALS_CHARS } from '../../../../core/src/contracts/goals.ts';
import { readGoals } from '../../../../core/src/goals/goals-page.ts';
import type { GoalsText } from '../../../../core/src/goals/goals-page.ts';
import { goalsSection } from '../../../../core/src/goals/goals-prompt.ts';
import { wholePages } from '../../../../core/src/graph/whole-pages.ts';
import { SHORT_BRIEF } from '../../../../core/src/projects/project-brief.ts';
import { readProject } from '../../../../core/src/projects/project-page.ts';
import { pagesWithoutChats } from '../../../../core/src/tools/past-chat-access.ts';
import type { ProjectText } from '../../../../core/src/projects/project-page.ts';
import { formatProject } from '../../../../core/src/projects/project-prompt.ts';
import { readSkills } from '../../../../core/src/skills/skill-page.ts';
import type { PickedSkills } from '../../../../core/src/skills/skill-page.ts';
import type { ContentReview } from '../content-review/index.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import type { ReviewedWritePorts } from '../reviewed-write/index.ts';

const LOCALITY = 'local';
const REVIEWED_AS = {
  goals: `your page "${GOALS_PAGE}"`,
  skills: 'the skill you picked',
  brief: 'the project of this chat',
  instructions: "the project's instructions",
} as const;

type FollowedPlace = { chatId: string; turnId: string; preview?: boolean };
type FollowedPorts = Omit<ReviewedWritePorts, 'reader'> & {
  reader: SdkGraphPort;
  readsChats?: (() => boolean) | undefined;
};
type Sent = { tool: 'goals' | 'skills' | 'project'; sentUuids: string[]; hiddenCount: number };

/** Notes whose instructions a browser-local model follows, under the same privacy rules as the notes it reads. */
export type FollowedNotes<Picked, Request> = {
  /** As a local model may see them. Throws an error that says why they can't be used. */
  read: (request: Request) => Promise<Picked>;
  /** Asks about banned words, and records what the model gets. Returns the text for the prompt. */
  review: (picked: Picked, place: FollowedPlace) => Promise<string>;
};
export type NativeSkills = FollowedNotes<PickedSkills, readonly string[]>;
export type NativeGoals = FollowedNotes<GoalsText, void>;
export type NativeProject = FollowedNotes<ProjectText, string>;

/** Notes a preview only shows are not recorded as sent. */
async function recordSent({ audit }: FollowedPorts, { chatId, turnId, preview }: FollowedPlace, sent: Sent) {
  if (preview === true) return;

  await audit?.record({ kind: 'tool', chatId, turnId, locality: LOCALITY, ...sent });
}

export function nativeSkills(ports: FollowedPorts, review: Pick<ContentReview, 'reviewText'>): NativeSkills {
  const dependencies = { ...ports, skillPage: wholePages(ports.reader) };
  return {
    read: (uuids) => readSkills(dependencies, { uuids, locality: LOCALITY }),
    async review({ text, sentUuids, hiddenCount }, place) {
      const reviewed = await review.reviewText(text, { ...place, what: REVIEWED_AS.skills });
      if (!reviewed.aborted) await recordSent(ports, place, { tool: 'skills', sentUuids, hiddenCount });

      return reviewed.text;
    },
  };
}

export function nativeGoals(ports: FollowedPorts, review: Pick<ContentReview, 'reviewText'>): NativeGoals {
  const dependencies = { ...ports, goalsPage: wholePages(ports.reader) };
  return {
    read: () => readGoals(dependencies, { locality: LOCALITY, maxChars: MAX_LOCAL_GOALS_CHARS }),
    async review({ text, sentUuids, hiddenCount }, place) {
      if (text === '') return '';

      const reviewed = await review.reviewText(text, { ...place, what: REVIEWED_AS.goals });
      if (reviewed.aborted) return '';

      await recordSent(ports, place, { tool: 'goals', sentUuids, hiddenCount });
      return goalsSection(reviewed.text).trimEnd();
    },
  };
}

/** These models have little room, so they get the short brief: the project's name and its current state. */
export function nativeProject(ports: FollowedPorts, review: Pick<ContentReview, 'reviewText'>): NativeProject {
  const dependencies = { ...ports, pages: wholePages(ports.reader) };
  return {
    read: (uuid) =>
      readProject(dependencies, {
        ...{ uuid, locality: LOCALITY, plan: SHORT_BRIEF },
        withheldPages: pagesWithoutChats(ports.readsChats?.()),
      }),
    async review({ brief, instructions, sentUuids, hiddenCount }, place) {
      const facts = await review.reviewText(brief, { ...place, what: REVIEWED_AS.brief });
      // Abort on that card has already stopped the turn, so nothing goes out and the instructions need no second one.
      if (facts.aborted) return '';

      const guide = await review.reviewText(instructions, { ...place, what: REVIEWED_AS.instructions });
      if (guide.aborted) return '';

      await recordSent(ports, place, { tool: 'project', sentUuids, hiddenCount });
      return formatProject({ brief: facts.text, instructions: guide.text }).trimEnd();
    },
  };
}

export function nativeFollowedNotes(ports: FollowedPorts, review: Pick<ContentReview, 'reviewText'>) {
  return {
    goals: nativeGoals(ports, review),
    skills: nativeSkills(ports, review),
    project: nativeProject(ports, review),
  };
}
