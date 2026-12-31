import { GOALS_PAGE } from './goals.ts';
import { JOURNAL_SUMMARIES_PAGE } from './journal-summaries.ts';
import { PROJECTS_PAGE } from './projects.ts';
import { SKILLS_PAGE } from './skills.ts';
import type { ModelChoice } from './orchestrator-settings.ts';
/** Where lasting memories go unless config.json names another page. */
export const DEFAULT_MEMORY_PAGE = 'AI Memory';
export const CHAT_PAGE = 'AI chats memory';
/** Two headings on that page: over the topics of all chats, and over the messages of one chat. */
export const CHAT_TOPICS_HEADING = 'What was covered';
export const FULL_CHAT_HEADING = 'Full chat';
/** Stands before each message of the user there. Before an answer stands the name of its provider. */
export const USER_MESSAGE_LABEL = 'You: ';
/** Chat history, goals, skill instructions and the list of projects enter a turn through their dedicated paths. */
export const EXCLUDED_NOTE_PAGES: readonly string[] = [CHAT_PAGE, GOALS_PAGE, SKILLS_PAGE, PROJECTS_PAGE];
/** What a search for past chats leaves out: the same pages, but not the one with the chats. */
export const PAGES_WITHHELD_FROM_CHATS: readonly string[] = EXCLUDED_NOTE_PAGES.filter((page) => page !== CHAT_PAGE);
/** The panel's own memory and saved chats. Of the connected apps, only one that reads like a chat gets them. */
export const PANEL_ONLY_PAGES: readonly string[] = [DEFAULT_MEMORY_PAGE, CHAT_PAGE];
/** Pages the AI features keep for themselves. None of them can be a project. */
export const AI_PAGES: readonly string[] = [
  ...PANEL_ONLY_PAGES,
  ...[GOALS_PAGE, SKILLS_PAGE, PROJECTS_PAGE, JOURNAL_SUMMARIES_PAGE],
];
export const OWN_MODEL = "The chat's own model";
const DEFAULT_LIMIT = 2000;
const MEDIUM_LIMIT = 1500;
const SMALL_LIMIT = 1000;
const MIN_LIMIT = 500;
export const SIZE_LIMITS = [DEFAULT_LIMIT, MEDIUM_LIMIT, SMALL_LIMIT, MIN_LIMIT, 0];
export type MemoryOptions = { cloud: boolean; local: boolean; model: ModelChoice | null; limit: number };
export const DEFAULT_OPTIONS: MemoryOptions = { cloud: true, local: false, model: null, limit: DEFAULT_LIMIT };
export type MemoryCard = {
  id: string;
  kind: 'add' | 'update' | 'remove' | 'compact';
  before: string;
  after: string;
  local: boolean;
  topic: string;
  graph: string;
  /** The project whose page it goes on. Without it the memory counts in every chat. */
  home?: string;
  why?: string;
};
