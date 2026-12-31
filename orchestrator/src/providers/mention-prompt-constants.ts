/** Fallback when running a provider outside the Orchestrator runtime. */
export { MENTION_PROMPT as MENTION_INSTRUCTIONS } from '../../../core/src/contracts/mode-prompts.ts';

/** How the panel names the two parts of what was sent. Normal chats use the same names. */
export const MENTION_SECTION = { instructions: 'Provider instructions', question: 'Message and attachments' } as const;
