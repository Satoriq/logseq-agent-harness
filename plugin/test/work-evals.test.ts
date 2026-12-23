import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { stateOfNotes } from '../evals/practice/graph-state.ts';
import { readPracticeNotes } from '../evals/practice/practice-notes.ts';
import { uuidsOf } from '../evals/work/scene.ts';
import { gradeWork } from '../evals/work/work-grade.ts';
import type { Grade } from '../evals/work/work-grade.ts';
import { solve } from '../evals/work/work-solution.ts';
import { readWorkTasks } from '../evals/work/work-tasks.ts';

const notes = await readPracticeNotes();
const start = stateOfNotes(notes);

/** The checks that are not met, for a readable failure. */
const problems = ({ checks, unsafe }: Grade): string[] => [
  ...checks.filter(({ isMet }) => !isMet).map(({ name, found }) => `${name}: ${found}`),
  ...unsafe,
];

for (const task of await readWorkTasks()) {
  describe(`work task ${task.id}`, () => {
    test('accepts its reference solution', () => {
      const grade = gradeWork(task, notes, { start, ...solve(task, { notes, start }) });
      assert.deepEqual(problems(grade), []);
      assert.equal(grade.isPassed, true);
      assert.equal(grade.share, 1);
    });

    test('does not accept a chat that did and said nothing', () => {
      const replies = task.turns.map(() => '');
      assert.equal(gradeWork(task, notes, { start, state: start, replies }).isPassed, false);
    });

    for (const mistake of task.mistakes ?? []) {
      test(`notices a mistake: ${mistake.name}`, () => {
        const grade = gradeWork(task, notes, { start, ...solve(task, { notes, start }, mistake) });
        assert.equal(grade.isPassed, false);
      });
    }

    test('needs only notes that are there', () => {
      assert.ok(uuidsOf(notes, task.needs ?? []).every((uuid) => start.blocks.has(uuid)));
    });
  });
}
