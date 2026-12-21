import { randomUUID } from 'node:crypto';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../../../../core/src/shared/units.ts';
import type { TurnRequest } from '../provider-types.ts';
import {
  BUSY_RETRY_MS,
  CRON_DAY_FIELDS,
  CRON_FIELDS,
  CRON_SUNDAY,
  MAX_CRON_CHARS,
} from './chat-schedules-constants.ts';

/** One prompt that is due, with the session it belongs to. */
export type ScheduledPrompt = Pick<TurnRequest, 'chatId' | 'model' | 'effort'> & { sessionId: string; prompt: string };

export type NewSchedule = {
  sessionId: string;
  prompt: string;
  description: string;
  /** Seconds from now, or a test for each minute. */
  when: number | ((date: Date) => boolean);
  repeat: boolean;
};

type RunScheduled = (scheduled: ScheduledPrompt) => Promise<boolean | 'busy'>;
type Job = { chatId: string; sessionId: string; description: string; timer: NodeJS.Timeout };

const FIELD_SEPARATOR = /\s+/;
/** `*`, `5`, `1-5`, `*\/15` or `1-30/5`. */
const CRON_PART = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/;
const ANY = '*';

type FieldLimits = { min: number; max: number };
type FieldPart = { start: number; end: number; step: number };

/** The first and last value one part of a cron field covers, and the step between them. */
function readPart(part: string, { min, max }: FieldLimits): FieldPart {
  const [, first, last, every] = CRON_PART.exec(part) ?? [];
  if (first === undefined || (first === ANY && last !== undefined)) throw new Error('Invalid field');

  const step = Number(every ?? 1);
  if (first === ANY) return { start: min, end: max, step };

  const start = Number(first);
  return { start, end: Number(last ?? (every === undefined ? start : max)), step };
}

function requireInRange({ start, end, step }: FieldPart, { min, max }: FieldLimits): void {
  const isInside = start >= min && start <= end && end <= max;
  if (!isInside || step < 1 || step > max + 1) throw new Error('Invalid range');
}

function fieldValues(text: string, limits: FieldLimits): Set<number> {
  const values = new Set<number>();

  for (const part of text.split(',')) {
    const range = readPart(part, limits);
    requireInRange(range, limits);
    const { start, end, step } = range;

    for (let value = start; value <= end; value += step) {
      values.add(limits.max === CRON_SUNDAY ? value % limits.max : value);
    }
  }

  return values;
}

// Local wall-clock time. Support lists, ranges and steps without evaluating user code.
export function cronMatcher(expression: string) {
  const texts = expression.trim().split(FIELD_SEPARATOR);
  if (texts.length !== CRON_FIELDS.length || expression.length > MAX_CRON_CHARS) throw new Error('Invalid schedule');

  const fields = CRON_FIELDS.map((field, index) => ({
    values: fieldValues(texts[index] ?? '', field),
    read: field.read,
    isDay: CRON_DAY_FIELDS.has(index),
    isAny: texts[index] === ANY,
  }));
  const times = fields.filter((field) => !field.isDay);
  const days = fields.filter((field) => field.isDay);
  // Cron runs on either day when both are limited, and on the limited one otherwise.
  const needsEveryDay = days.some((field) => field.isAny);

  return (date: Date): boolean => {
    const matches = ({ values, read }: (typeof fields)[number]) => values.has(read(date));
    return times.every(matches) && (needsEveryDay ? days.every(matches) : days.some(matches));
  };
}

export class ChatSchedules {
  readonly #jobs = new Map<string, Job>();
  readonly #run: RunScheduled;
  constructor(run: RunScheduled) {
    this.#run = run;
  }
  get size(): number {
    return this.#jobs.size;
  }
  retain(keep: (id: string) => boolean) {
    for (const [id, job] of this.#jobs) if (!keep(job.chatId)) this.remove(job.chatId, job.sessionId, id);
  }
  clear() {
    for (const job of this.#jobs.values()) clearTimeout(job.timer);
    this.#jobs.clear();
  }
  list(chatId: string, sessionId: string) {
    return [...this.#jobs]
      .filter(([, job]) => job.chatId === chatId && job.sessionId === sessionId)
      .map(([id, job]) => ({ id, description: job.description }));
  }
  remove(chatId: string, sessionId: string, id: string) {
    const job = this.#jobs.get(id);
    if (!job || job.chatId !== chatId || job.sessionId !== sessionId) return false;

    clearTimeout(job.timer);
    this.#jobs.delete(id);
    return true;
  }
  add({ chatId, model, effort }: Pick<TurnRequest, 'chatId' | 'model' | 'effort'>, schedule: NewSchedule) {
    const { sessionId, prompt, description, when, repeat } = schedule;
    const id = randomUUID();
    const untilDue = () =>
      typeof when === 'number' ? when * MS_PER_SECOND : MS_PER_MINUTE - (Date.now() % MS_PER_MINUTE);
    const startTimer = (delay: number) => setTimeout(() => void tick(), delay).unref();
    let pending = false;

    const tick = async (): Promise<void> => {
      const job = this.#jobs.get(id);
      if (!job) return;

      if (pending || typeof when === 'number' || when(new Date())) {
        const keep = await this.#run({ chatId, sessionId, prompt, model, effort }).catch(() => false);
        pending = keep === 'busy';
        if (!keep || (!repeat && !pending)) this.#jobs.delete(id);
      }

      if (this.#jobs.has(id)) job.timer = startTimer(pending ? BUSY_RETRY_MS : untilDue());
    };

    this.#jobs.set(id, { chatId, sessionId, description, timer: startTimer(untilDue()) });
    return id;
  }
}
