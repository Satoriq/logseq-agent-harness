import { ERROR_REPORT_FIELD, ERROR_REPORT_TEXT } from './error-report-dialog-constants.ts';

const ISO_MINUTE_LENGTH = 'YYYY-MM-DDTHH:MM'.length;
const FENCE = '```';

export type ReportParts = { when: string; steps: string; versions: string; log: string };

/** The user's own time, with the UTC time that the log uses. */
export function whenText(at: number): string {
  const date = new Date(at);
  const local = date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  return `${local} (${date.toISOString().slice(0, ISO_MINUTE_LENGTH).replace('T', ' ')} UTC)`;
}

/** Markdown that reads well on GitHub and on Discord. */
export function reportText({ when, steps, versions, log }: ReportParts): string {
  const { noSteps, empty } = ERROR_REPORT_TEXT;
  return [
    `**${ERROR_REPORT_FIELD.when.label}:** ${when.trim() || noSteps}`,
    `**${ERROR_REPORT_FIELD.steps.label}:**\n${steps.trim() || noSteps}`,
    `**Versions:** ${versions}`,
    `**${ERROR_REPORT_FIELD.log.label}** (UTC):\n${FENCE}\n${log || empty}\n${FENCE}`,
  ].join('\n\n');
}
