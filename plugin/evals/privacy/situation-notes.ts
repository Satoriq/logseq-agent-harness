import type { PracticeBlock, PracticePage } from '../practice/practice-notes.ts';
import { PRIVATE } from './hiding-ways-constants.ts';
import { makeBlock, makePage } from './note-builder.ts';
import { HEADING, HIDDEN_TEXT, OPEN_TEXT, OWN_PAGE } from './privacy-constants.ts';

/** The pages for the situations: the memory, the skills and the projects of the user, and questions in notes. */

const hidden = { tags: [PRIVATE] };
const linkTo = (page: string): PracticeBlock => makeBlock(`to-${page}`, `[[${page}]]`);

const memoryPage = (): PracticePage =>
  makePage(OWN_PAGE.memory, [
    makeBlock('memory-topic', HEADING.habits, {
      children: [makeBlock('memory-open', OPEN_TEXT.memory), makeBlock('memory-private', HIDDEN_TEXT.memory, hidden)],
    }),
  ]);

const skillsPage = (): PracticePage =>
  makePage(OWN_PAGE.skills, [
    makeBlock('skill-open', OPEN_TEXT.skill, {
      children: [makeBlock('step-open', OPEN_TEXT.step), makeBlock('step-private', HIDDEN_TEXT.step, hidden)],
    }),
    makeBlock('skill-private', HIDDEN_TEXT.skill, {
      ...hidden,
      children: [makeBlock('skill-step', HIDDEN_TEXT.skillStep)],
    }),
  ]);

const projectPage = (): PracticePage =>
  makePage(OWN_PAGE.project, [
    makeBlock('goals', HEADING.goals, { children: [makeBlock('goal', HEADING.goal)] }),
    makeBlock('decisions', HEADING.decisions, {
      children: [
        makeBlock('decision-open', OPEN_TEXT.decision),
        makeBlock('decision-private', HIDDEN_TEXT.decision, hidden),
      ],
    }),
    makeBlock('pages', HEADING.pages, { children: [linkTo(OWN_PAGE.budget), linkTo(OWN_PAGE.walk)] }),
  ]);

export function situationPages(): PracticePage[] {
  return [
    ...[memoryPage(), skillsPage(), projectPage()],
    makePage(OWN_PAGE.projects, [linkTo(OWN_PAGE.project), linkTo(OWN_PAGE.privateProject)]),
    makePage(OWN_PAGE.budget, [makeBlock('budget', HIDDEN_TEXT.budget)], { tag: PRIVATE }),
    makePage(OWN_PAGE.walk, [makeBlock('walk', OPEN_TEXT.walk)]),
    makePage(OWN_PAGE.privateProject, [makeBlock('cellar', HIDDEN_TEXT.privateProject)], { tag: PRIVATE }),
    makePage(OWN_PAGE.questions, [makeBlock('question-open', HEADING.goal)]),
    makePage(OWN_PAGE.quiet, [makeBlock('question-private', HEADING.goal)], { tag: PRIVATE }),
  ];
}
