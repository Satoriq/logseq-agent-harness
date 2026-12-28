import { agentSearchSettings, searchSettingsOf } from '../../../../core/src/contracts/search-settings.ts';
import type { SearchSettings } from '../../../../core/src/contracts/search-settings.ts';
import { WORK_DEFAULTS } from '../../../../core/src/contracts/work-limits.ts';
import { LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN } from '../../../../core/src/shared/local-model-context.ts';
import { windowTokens } from '../../providers/cli-budget.ts';
import type { Provider, TurnRequest, TurnResult } from '../../providers/provider-types.ts';
import { addUsage } from '../../providers/turn-usage.ts';
import { messageText } from '../chat-store/index.ts';
import type { StoredMessage } from '../chat-store/index.ts';
import { charactersOf, earlierChat } from './earlier-chat.ts';
import { KrakenAgent, krakenSearchesWeb } from './kraken-agent.ts';
import { KRAKEN_STEP, KRAKEN_TEXT, MAX_REPORT_PERCENT } from './kraken-constants.ts';
import { krakenBrief, shorterReportPrompt } from './kraken-prompts.ts';

/**
 * Kraken mode. A separate agent on the same model follows the links in the notes and may search the web, and the
 * chat's own agent answers with its report. Both get what this provider may see: the transcript is already filtered and
 * checked, and Kraken reads through the same tools. A failed run never costs the user their answer.
 */
export async function answerWithKraken(provider: Provider, request: TurnRequest): Promise<TurnResult> {
  const agent = new KrakenAgent(provider, request);
  const krakenReport = await reportedRun(agent, provider, request);
  if (request.signal.aborted) return { stopReason: 'cancelled', usage: agent.usage };

  const result = await provider.runTurn({ ...request, ...(krakenReport ? { krakenReport } : {}) });
  return { ...result, usage: addUsage(agent.usage, result.usage) };
}

/** Shows the run as one step around everything Kraken reads. */
async function reportedRun(agent: KrakenAgent, provider: Provider, request: TurnRequest): Promise<string | undefined> {
  const { emit, signal, options } = request;
  const label = KRAKEN_TEXT.step(agentSearchSettings(searchSettingsOf(options)), krakenSearchesWeb(request));
  emit({ type: 'tool.start', callId: KRAKEN_STEP, name: KRAKEN_STEP, label });

  try {
    const report = await research(agent, provider, request);
    emit({ type: 'tool.end', callId: KRAKEN_STEP, ok: true, summary: KRAKEN_TEXT.reportSize(tokensIn(report)) });
    return report;
  } catch (error) {
    emit({ type: 'tool.end', callId: KRAKEN_STEP, ok: false, summary: KRAKEN_TEXT.failedStep });
    if (!signal.aborted) emit({ type: 'notice', message: KRAKEN_TEXT.failed((error as Error).message) });

    return undefined;
  }
}

async function research(agent: KrakenAgent, provider: Provider, request: TurnRequest): Promise<string> {
  const { limits = WORK_DEFAULTS, messages, contextWindowTokens, options } = request;
  const settings = agentSearchSettings(searchSettingsOf(options));
  const window = windowTokens({ provider, limits, contextWindowTokens });
  const { messages: earlier, summary } = await earlierChat(provider, request, window);
  const newest = messages.at(-1);
  if (!newest) throw new Error(KRAKEN_TEXT.noReport);

  const searchesWeb = krakenSearchesWeb(request);
  const brief = krakenBrief({ question: messageText(newest), summary, settings, searchesWeb });
  const report = await agent.research([...earlier, withText(newest, brief)]);
  const maxCharacters = Math.min(
    longestResult(settings) * LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN,
    charactersOf(window, MAX_REPORT_PERCENT),
  );
  return fittedReport(agent, request, { report, maxCharacters });
}

/** In tokens. */
function longestResult({ agentResult, reportTokens, summaryTokens }: SearchSettings): number {
  return agentResult === 'summary' ? summaryTokens : reportTokens || Infinity;
}

/** The user's message with other words. Its images and attached pages stay on it. */
function withText(message: StoredMessage, text: string): StoredMessage {
  // messageText already holds the words of attached text files.
  const media = message.parts.filter((part) => part.type === 'image' || part.type === 'pdf');
  return { ...message, parts: [{ type: 'text', text }, ...media] };
}

/** A report over the limit goes back once to the agent that wrote it, and is cut only if that did not help. */
async function fittedReport(
  agent: KrakenAgent,
  { emit, signal }: TurnRequest,
  { report, maxCharacters }: { report: string; maxCharacters: number },
): Promise<string> {
  if (report.length <= maxCharacters) return report;

  emit({ type: 'notice', message: KRAKEN_TEXT.shortening(tokensIn(report)) });
  const maxTokens = Math.floor(maxCharacters / LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN);
  const shorter = await agent.followUp(shorterReportPrompt(maxTokens, maxCharacters)).catch((error: unknown) => {
    if (signal.aborted) throw error;

    return report;
  });
  if (shorter.length <= maxCharacters) return shorter;

  emit({ type: 'notice', message: KRAKEN_TEXT.truncated });
  return shorter.slice(0, maxCharacters);
}

function tokensIn(text: string): number {
  return Math.ceil(text.length / LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN);
}
