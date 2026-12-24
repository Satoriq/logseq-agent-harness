import type { ApprovalDecision, ApprovalRequest } from '../../../../core/src/contracts/approval.ts';
import type { SiteAnswer } from '../../../../core/src/contracts/chat-records.ts';
import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { INVISIBLE_CHARACTERS } from '../../../../core/src/shared/inert-text.ts';
import { WHITESPACE_RUN } from '../../../../core/src/shared/text-patterns.ts';
import type { ToolApprovalPort } from '../../../../core/src/tools/tool-runner.ts';
import type { McpSession } from '../../mcp/mcp-endpoint/index.ts';
import { ChatLocks } from '../../chats/chat-locks.ts';
import type { ChatStore } from '../../chats/chat-store/index.ts';
import type { TurnRequest } from '../provider-types.ts';
import { APPROVAL_TARGET } from './chat-actions-constants.ts';
import {
  MAX_TRACKED_CHATS,
  PAGES_BEFORE_REVIEW,
  SHARED_SECOND_LEVELS,
  WEB_PAGE_CARD,
  WEB_PAGE_PERMISSION,
  WEB_PAGE_REFUSAL,
  WEB_PAGE_TOOL,
} from './web-page-review-constants.ts';

const IP_ADDRESS = /^[\d.]+$|^\[/;
const TRAILING_DOT = /\.$/;
const COUNTRY_CODE_CHARS = 2;
const SITE_LABELS = 2;

type Turn = Pick<TurnRequest, 'chatId' | 'turnId' | 'signal'>;
type WebPage = { url: string; site: string };
/** The pages a chat opened last, all on one site. */
type SiteRun = { site: string; urls: readonly string[] };

export type WebPageReviewDependencies = {
  approvals: ToolApprovalPort;
  store: Pick<ChatStore, 'get' | 'update'>;
};

/**
 * Answers Claude Code's question before it opens a web page. A page or note with hidden instructions could make
 * Claude put note text into the links of one site, so several pages in a row on a site need the user's OK.
 * Claude Code waits for the answer, and opens nothing when there is none.
 */
export class WebPageReview {
  readonly #dependencies: WebPageReviewDependencies;
  /** Pages asked for at the same time are counted one after another, and share one card. */
  readonly #locks = new ChatLocks();
  readonly #runs = new Map<string, SiteRun>();

  constructor(dependencies: WebPageReviewDependencies) {
    this.#dependencies = dependencies;
  }

  /** The answer in the form `--permission-prompt-tool` expects. */
  async answer(turn: Turn, question: Record<string, unknown>): Promise<string> {
    const input = readRecord(question.input);
    const page = question.tool_name === WEB_PAGE_TOOL ? readWebPage(readText(input.url)) : null;
    const refusal = page
      ? await this.#locks.run(turn.chatId, () => this.#refusalFor(turn, page))
      : WEB_PAGE_REFUSAL.unavailable;
    return JSON.stringify(
      refusal === null ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: refusal },
    );
  }

  /** Why the page stays closed, or null when Claude may open it. */
  async #refusalFor(turn: Turn, page: WebPage): Promise<string | null> {
    const { chatId, signal } = turn;
    const { site } = page;
    if (signal.aborted) return WEB_PAGE_REFUSAL.unanswered(site);

    const chat = await this.#dependencies.store.get(chatId);
    const siteAnswer = chat?.webSites?.[site];
    if (siteAnswer) return siteAnswer === 'allowed' ? null : WEB_PAGE_REFUSAL.blocked(site);

    const run = this.#runs.get(chatId);
    const openedUrls = run?.site === site ? run.urls : [];

    if (openedUrls.length + 1 < PAGES_BEFORE_REVIEW) {
      this.#remember(chatId, { site, urls: [...openedUrls, page.url] });
      return null;
    }

    return this.#ask(turn, page, openedUrls);
  }

  async #ask(turn: Turn, page: WebPage, openedUrls: readonly string[]): Promise<string | null> {
    const { approvals, store } = this.#dependencies;
    const { chatId, turnId, signal } = turn;
    const { view, decision } = await approvals.request(chatId, turnId, webPageCard(page, openedUrls));
    const siteAnswer = siteAnswerOf(decision);
    if (siteAnswer) await this.#keepAnswer(store, chatId, { [page.site]: siteAnswer });

    const isAllowed = siteAnswer === 'allowed' && !signal.aborted;
    approvals.resolved(view, isAllowed ? 'applied' : 'rejected', WEB_PAGE_CARD[siteAnswer ?? 'unanswered']);
    if (isAllowed) return null;

    return WEB_PAGE_REFUSAL[siteAnswer === 'blocked' ? 'blocked' : 'unanswered'](page.site);
  }

  async #keepAnswer(
    store: WebPageReviewDependencies['store'],
    chatId: string,
    siteAnswers: Record<string, SiteAnswer>,
  ): Promise<void> {
    const chat = await store.get(chatId);
    await store.update(chatId, { webSites: { ...chat?.webSites, ...siteAnswers } });
    this.#runs.delete(chatId);
  }

  #remember(chatId: string, run: SiteRun): void {
    this.#runs.delete(chatId);
    this.#runs.set(chatId, run);
    const [oldest] = this.#runs.keys();
    if (this.#runs.size > MAX_TRACKED_CHATS && oldest !== undefined) this.#runs.delete(oldest);
  }
}

/** All that an agent beside the chat gets of the chat's own actions: Claude Code's question about each page. */
export function webPageActions(turn: Turn, webPages: WebPageReview): NonNullable<McpSession['chatActions']> {
  return {
    definitions: [WEB_PAGE_PERMISSION],
    planning: () => false,
    run: (_name, question) => webPages.answer(turn, question),
  };
}

/** Only a click counts for the whole chat. A closed panel, a timeout or Stop leaves the site undecided. */
function siteAnswerOf({ decision, reason }: ApprovalDecision): SiteAnswer | null {
  if (reason !== 'user') return null;

  return decision === 'apply' ? 'allowed' : 'blocked';
}

function readWebPage(address: string | undefined): WebPage | null {
  if (address === undefined || !URL.canParse(address)) return null;

  const { href, hostname } = new URL(address);
  return hostname === '' ? null : { url: href, site: siteOf(hostname) };
}

/** "docs.example.com" → "example.com": subdomains are one site, as they can carry text too. */
export function siteOf(hostname: string): string {
  const host = hostname.replace(TRAILING_DOT, '');
  if (IP_ADDRESS.test(host)) return host;

  const labels = host.split('.');
  const [secondLevel = '', topLevel = ''] = labels.slice(-SITE_LABELS);
  const isShared = topLevel.length === COUNTRY_CODE_CHARS && SHARED_SECOND_LEVELS.has(secondLevel);
  return labels.slice(isShared ? -SITE_LABELS - 1 : -SITE_LABELS).join('.');
}

function webPageCard({ url, site }: WebPage, openedUrls: readonly string[]): ApprovalRequest {
  return {
    tool: WEB_PAGE_CARD.tool,
    alwaysAsk: true,
    target: APPROVAL_TARGET,
    title: WEB_PAGE_CARD.title(site),
    body: {
      kind: 'text',
      text: [
        WEB_PAGE_CARD.opened,
        ...openedUrls.map((openedUrl, index) => `${index + 1}. ${readableUrl(openedUrl)}`),
        '',
        WEB_PAGE_CARD.requested,
        `${openedUrls.length + 1}. ${readableUrl(url)}`,
      ].join('\n'),
    },
    warnings: [WEB_PAGE_CARD.leakWarning, WEB_PAGE_CARD.scopeWarning(site)],
  };
}

/** The link with words like %D0%BD%D0%B5 readable. Decoded line breaks and hidden characters can't fake the card. */
function readableUrl(url: string): string {
  try {
    return decodeURI(url).replace(INVISIBLE_CHARACTERS, '').replace(WHITESPACE_RUN, ' ');
  } catch {
    return url; // Not valid UTF-8 inside, so show it as it is.
  }
}
