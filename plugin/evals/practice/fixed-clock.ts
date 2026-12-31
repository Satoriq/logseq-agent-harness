/**
 * Loaded before the Orchestrator with `node --import`: its clock starts at the time in PRACTICE_START, the day of the
 * practice notes, and runs on from there. Only the Orchestrator of the evals gets it.
 */
import { CLOCK_VARIABLE } from './practice-constants.ts';

const RealDate = Date;
const realNow = RealDate.now.bind(RealDate);
const startsAt = RealDate.parse(process.env[CLOCK_VARIABLE] ?? '');
if (Number.isNaN(startsAt)) throw new Error(`${CLOCK_VARIABLE} is not a time`);

const difference = startsAt - realNow();
RealDate.now = () => realNow() + difference;

globalThis.Date = new Proxy(RealDate, {
  construct: (target, parts: unknown[], maker: typeof RealDate) =>
    Reflect.construct(target, parts.length === 0 ? [target.now()] : parts, maker) as Date,
});
