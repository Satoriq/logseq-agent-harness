import { readFiniteNumber, readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import { MS_PER_SECOND, PERCENT } from '../../../core/src/shared/units.ts';

/** Only provider failure envelopes may establish a limit. Never inspect assistant text. */
export type UsageLimit = { resetAtMs?: number };

const QUOTA =
  /\b(?:usage[-_ ]limit(?:_reached)?|rate[-_ ]limit(?:ed|_error)?|too many requests|hit your (?:claude |plan |session |weekly )?limit|HTTP 429)\b/iu;
const BILLING = /credits_required|insufficient_quota|billing|credit balance|purchase credits/iu;

export function quotaError(error: unknown): boolean {
  const { codexErrorInfo, message } = readRecord(error);
  const text = typeof error === 'string' ? error : (readText(message) ?? '');
  return !BILLING.test(text) && (codexErrorInfo === 'usageLimitExceeded' || QUOTA.test(text));
}

/** Both CLIs report epoch seconds. Every exhausted window must have reopened. */
export function usageLimit(seconds: unknown[]): UsageLimit {
  const resetAtMs = Math.max(...seconds.map((value) => (readFiniteNumber(value) ?? 0) * MS_PER_SECOND));
  return Number.isSafeInteger(resetAtMs) && resetAtMs > 0 ? { resetAtMs } : {};
}

export function codexLimit(snapshot: unknown): UsageLimit {
  const { primary, secondary } = readRecord(snapshot);
  return usageLimit(
    [primary, secondary]
      .map(readRecord)
      .filter((window) => (readFiniteNumber(window.usedPercent) ?? 0) >= PERCENT)
      .map((window) => window.resetsAt),
  );
}

export function claudeLimit(info: unknown): UsageLimit | undefined {
  const { status, errorCode, resetsAt, unifiedWindows } = readRecord(info);
  if (status !== 'rejected' || errorCode === 'credits_required') return undefined;

  const exhausted = Object.values(readRecord(unifiedWindows))
    .map(readRecord)
    .filter((window) => (readFiniteNumber(window.utilization) ?? 0) >= 1);
  return usageLimit([resetsAt, ...exhausted.map((window) => window.resetsAt)]);
}

export class CompletionLimit extends Error {
  readonly limit: UsageLimit;
  constructor(limit: UsageLimit = {}) {
    super('Provider usage limit reached during completion');
    this.limit = limit;
  }
}
