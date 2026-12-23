import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { TaskEntry, WorkTask } from './work-types.ts';

const TASKS_FOLDER = new URL('../tasks/', import.meta.url);
const TASKS_FILE = '.json';
const INPUT_CHARS = 12;

/** Stands for all that a task does with the assistant. Its checks are not part of it, so they can still change. */
export function inputOf({ kind, turns, open, project, skills, cards, failingWrites }: WorkTask): string {
  const input = JSON.stringify([kind, turns, open, project, skills, cards, failingWrites]);
  return createHash('sha256').update(input).digest('hex').slice(0, INPUT_CHARS);
}

function toTask(entry: TaskEntry, kind: string): WorkTask {
  const { say, turns = say === undefined ? [] : [{ say }] } = entry;
  if (turns.length === 0) throw new Error(`The task ${entry.id} says nothing to the assistant`);

  return { ...entry, kind, turns };
}

/** Every task, with the name of its file as its kind. */
export async function readWorkTasks(): Promise<WorkTask[]> {
  const files = (await readdir(TASKS_FOLDER)).filter((file) => file.endsWith(TASKS_FILE)).sort();
  const tasks = await Promise.all(
    files.map(async (file) => {
      const entries = JSON.parse(await readFile(new URL(file, TASKS_FOLDER), 'utf8')) as TaskEntry[];
      return entries.map((entry) => toTask(entry, basename(file, TASKS_FILE)));
    }),
  );
  const all = tasks.flat();
  const repeated = all.find(({ id }, index) => all.findIndex((other) => other.id === id) !== index);
  if (repeated) throw new Error(`Two tasks have the id ${repeated.id}`);

  return all;
}
