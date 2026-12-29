import { MENTION_PROMPT } from '../../../../core/src/contracts/mode-prompts.ts';
import type { ToolOutput } from '../../../../core/src/contracts/tool.ts';
import { GraphReadCollector, hiddenRefTargets, titleOf } from '../../../../core/src/tools/graph-read-rendering.ts';
import type { Locality } from '../../chats/chat-store/index.ts';
import { chainOf } from '../../graph/graph-entities/index.ts';
import type { Job, WorkerDeps } from './types.ts';

/** Keeps a word boundary on both sides, so an address like me@ai.dev doesn't count. */
const MENTION_RE = /(^|[\s([{"'])@ai(?![\w@.-]*\w)/i;

export function mentionsAi(text: string): boolean {
  return MENTION_RE.test(text);
}

export function workerPrompt(): string {
  return MENTION_PROMPT;
}

/** Isolated CLI replies. Only the visible request, without page, properties or children. */
export async function readQuestion(
  dependencies: Pick<WorkerDeps, 'reader' | 'policy' | 'ensureGraph'>,
  job: Job,
  locality: Locality,
): Promise<ToolOutput> {
  const [node] = await dependencies.reader.byUuids([job.block]);
  const collector = new GraphReadCollector(dependencies.policy, locality);
  if (!node || node.title !== job.text || !collector.canOpen(node, chainOf(node))) return collector.output('');

  const hidden = await hiddenRefTargets(dependencies, collector, [node]);
  collector.markSent(node);
  return collector.output(titleOf(node, hidden).replace(MENTION_RE, '$1').trim());
}
