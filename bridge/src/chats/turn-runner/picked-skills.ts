import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import type { SkillSummary } from '../../../../core/src/contracts/skills.ts';
import { SKILL_ERROR } from '../../../../core/src/skills/skill-constants.ts';
import { SkillError } from '../../../../core/src/skills/skill-page.ts';
import type { PickedSkills, SkillRequest } from '../../../../core/src/skills/skill-page.ts';
import type { ContentReview, ReviewPlace } from '../../approvals/content-review/index.ts';
import { TurnError } from './turn-error.ts';

const REVIEWED_AS = 'the skill you picked';

export type SkillReader = {
  read: (request: SkillRequest) => Promise<PickedSkills>;
  /** For the Logseq AI app's menu; null without the page. The panel in Logseq reads its own list. */
  list: () => Promise<SkillSummary[] | null>;
};
export type SkillDependencies = {
  skills?: Pick<SkillReader, 'read'> | undefined;
  review?: ContentReview | undefined;
};

/**
 * The skills the user picked for a message (ids only). The model follows them, so a skill that can't be
 * read refuses the message: an answer that quietly skipped it would look like one that used it.
 */
export async function loadPickedSkills(
  { skills, review }: SkillDependencies,
  { uuids = [], locality }: { uuids: readonly string[] | undefined; locality: SkillRequest['locality'] },
  place: Omit<ReviewPlace, 'what'>,
): Promise<PickedSkills | undefined> {
  if (uuids.length === 0) return undefined;

  const picked = await readPicked(skills, { uuids, locality });
  if (!review) return picked;

  // Abort has already stopped the turn, and leaves no text here.
  const { text } = await review.reviewText(picked.text, { ...place, what: REVIEWED_AS });
  return { ...picked, text };
}

async function readPicked(skills: SkillDependencies['skills'], request: SkillRequest): Promise<PickedSkills> {
  try {
    if (skills) return await skills.read(request);
  } catch (error) {
    if (error instanceof SkillError) throw new TurnError(HTTP_STATUS.conflict, error.message);
  }

  throw new TurnError(HTTP_STATUS.conflict, SKILL_ERROR.unreadable);
}
