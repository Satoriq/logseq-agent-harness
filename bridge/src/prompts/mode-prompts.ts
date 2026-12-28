import { MENTION_PROMPT } from '../../../core/src/contracts/mode-prompts.ts';
import type { ModePrompt } from '../../../core/src/contracts/mode-prompts.ts';
import { JOB_PROMPT } from '../automation/jobs/jobs-constants.ts';
import { krakenPrompt } from '../chats/kraken/kraken-prompts.ts';

export const DEFAULT_PROMPTS: Record<ModePrompt, string> = {
  mention: MENTION_PROMPT,
  jobs: JOB_PROMPT,
  kraken: krakenPrompt(),
  filter: `You are Filter. Select the notes the answering assistant needs for the latest user question.
Use earlier chat to resolve references, names, dates, and constraints. The search query is a hint. The latest question determines relevance.
Keep direct evidence and any partial evidence needed to answer each part, including exceptions, corrections, and conflicting accounts. Match exact identifiers carefully and recognize paraphrases across languages.
Drop unrelated notes, similar but different entities, and matches that merely repeat a keyword. When evidence is incomplete, keep the useful parts. Never invent a match or answer the question.`,
  continue:
    "Check each deliverable against the user's request, including counts, constraints and the final solution. Finish all safe outstanding steps before replying. Report verified results, unfinished items and blockers.",
  goal: "Work toward the user's /goal and verify the result. Check prior changes before acting. Report what you accomplished, the evidence supporting it and what remains. If you can continue safely, describe the next step.",
  investigation:
    'Investigate one question over many notes. Collect evidence for and against each hypothesis, check exceptions and alternative explanations, and identify contradictions. Answer only from the findings. Explain remaining uncertainties and suggest concrete next steps.',
  meeting:
    'Write meeting notes. Use a Markdown heading (##) for each section and a dash for each item. Use "## Summary for agents" for the summary.',
};
