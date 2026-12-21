import { objectInput } from '../../../../core/src/tools/input-schema.ts';

/** Claude Code's own tool that opens one web page. */
export const WEB_PAGE_TOOL = 'WebFetch';

/** The page that makes this many in a row on one site waits for the user. */
export const PAGES_BEFORE_REVIEW = 5;
/** Chats whose last pages are remembered. The oldest is forgotten first. */
export const MAX_TRACKED_CHATS = 200;

/** Claude Code calls this before it opens a page. It hides the tool from the model. */
export const WEB_PAGE_PERMISSION = {
  name: 'web_page_permission',
  description: 'Decides whether Claude Code may open a web page.',
  inputSchema: objectInput({
    tool_name: { type: 'string' },
    input: { type: 'object' },
    tool_use_id: { type: 'string' },
  }),
};

export const WEB_PAGE_CARD = {
  tool: `claude_${WEB_PAGE_TOOL}`,
  title: (site: string) => `Allow more pages from ${site}?`,
  opened: 'Already opened:',
  requested: 'Wants to open now:',
  leakWarning: 'A link can carry text from your notes to the site. Check these links for anything private.',
  scopeWarning: (site: string) => `Your answer covers ${site} for the rest of this chat.`,
  allowed: 'Allowed for this chat',
  blocked: 'Blocked for this chat',
  unanswered: 'Not opened',
} as const;

/** What Claude is told instead of getting the page. */
export const WEB_PAGE_REFUSAL = {
  blocked: (site: string) =>
    `The user blocked ${site} for this chat. Do not try to reach it another way. Answer from what you have.`,
  unanswered: (site: string) =>
    `The user has not allowed more pages from ${site}, so this one was not opened. Answer from what you have.`,
  unavailable: 'Not available in this chat.',
} as const;

/** Second-level names that registries sell under, so "example.co.uk" is a site and "co.uk" is not. */
export const SHARED_SECOND_LEVELS: ReadonlySet<string> = new Set(['ac', 'co', 'com', 'edu', 'gov', 'net', 'org']);
