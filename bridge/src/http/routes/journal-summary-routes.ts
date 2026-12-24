import { SUMMARY_RANGE } from '../../../../core/src/contracts/journal-summaries.ts';
import type { SummaryRange, SummaryRequest } from '../../../../core/src/contracts/journal-summaries.ts';
import type { JournalSummaries } from '../../journal-summaries/index.ts';
import { badRequest, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import { explained, readChoice } from './explained.ts';
import { recordSettingChange } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

/** Only the user starts summaries. They are written on their own page without a card, as the start says. */
export const JOURNAL_SUMMARY_ROUTES: Routes = {
  'GET journal-summaries': (context) => explained(() => state(context)),
  'POST journal-summaries': (context) =>
    explained(async () => {
      const summaries = requireSummaries(context);
      const body = await readJsonBody(context.request);

      if (body.action === 'estimate') return context.reply(await summaries.estimate(readRequest(body)));

      await change(context, body);
      await state(context);
    }),
};

async function change(context: RouteContext, body: Record<string, unknown>): Promise<void> {
  const summaries = requireSummaries(context);

  switch (body.action) {
    case 'start':
      return summaries.start(readRequest(body));
    case 'stop':
      await summaries.stopAll();
      return recordSettingChange(context.dependencies, 'journal_summaries_daily', 'off');
    case 'remove':
      return summaries.removeAll();
    case 'daily': {
      const daily = body.choice === null ? null : readChoice(body.choice);
      await summaries.setDaily(daily);
      return recordSettingChange(context.dependencies, 'journal_summaries_daily', daily ? 'on' : 'off');
    }
    default:
      throw badRequest('"action" must be estimate, start, stop, remove or daily');
  }
}

function isRange(value: unknown): value is SummaryRange {
  return typeof value === 'string' && Object.hasOwn(SUMMARY_RANGE, value);
}

function readRequest({ range, choice }: Record<string, unknown>): SummaryRequest {
  if (!isRange(range)) throw badRequest(`"range" must be one of ${Object.keys(SUMMARY_RANGE).join(', ')}`);

  return { range, choice: readChoice(choice) };
}

function requireSummaries({ dependencies }: RouteContext): JournalSummaries {
  if (!dependencies.summaries) throw notFound();

  return dependencies.summaries;
}

async function state(context: RouteContext): Promise<void> {
  context.reply(await requireSummaries(context).state());
}
