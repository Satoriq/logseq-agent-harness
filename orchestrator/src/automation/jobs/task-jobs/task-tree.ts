import type { GraphPort } from '../../../../../core/src/contracts/graph-port.ts';
import { compareByOrder } from '../../../../../core/src/graph/block-order.ts';
import { chainOf, isPage } from '../../../../../core/src/graph/graph-entities.ts';
import type { GNode, PropertyInfo } from '../../../../../core/src/graph/graph-entities.ts';
import { isClosed, JOB_STATUS } from '../../../../../core/src/jobs/task-jobs.ts';
import { visibleTo } from '../../../policy/privacy-policy/index.ts';
import type { Locality, Policy } from '../../../policy/privacy-policy/index.ts';

/** A task with its subtasks, which are part of the same job without a tag of their own. */

type Reader = Pick<GraphPort<GNode, PropertyInfo>, 'byUuids' | 'pageBlocksWithChains'>;
/** `steps` are the tasks at any depth under `root`, in the order of the page. */
export type TaskTree = { root: GNode; steps: GNode[] };
type StatusCounts = { open: number; forUser: number };

function inPageOrder(parentId: number, childrenByParent: ReadonlyMap<number | null, GNode[]>): GNode[] {
  const children = (childrenByParent.get(parentId) ?? []).toSorted(compareByOrder);
  return children.flatMap((child) => [child, ...inPageOrder(child.id, childrenByParent)]);
}

/** Null when the task is gone. */
export async function readTaskTree(reader: Reader, uuid: string): Promise<TaskTree | null> {
  const [root] = await reader.byUuids([uuid]);
  const page = root && chainOf(root).at(-1);
  if (!root || !page || isPage(root)) return null;

  const blocks = (await reader.pageBlocksWithChains(page.id)).filter((node) => node.createdFromProperty === null);
  const below = inPageOrder(
    root.id,
    Map.groupBy(blocks, ({ parentId }) => parentId),
  );
  return { root, steps: below.filter(({ status }) => status !== null) };
}

export function visibleSteps({ steps }: TaskTree, policy: Policy, locality: Locality): GNode[] {
  return steps.filter((node) => visibleTo(policy.evaluate({ node, chain: chainOf(node) }).visibility, locality));
}

export function isOpenStep({ status }: GNode): boolean {
  return !isClosed(status) && status !== JOB_STATUS.forUser;
}

/** What is left: steps nobody has finished, and those that wait for the user. */
export function countLeft(steps: readonly GNode[]): StatusCounts {
  return {
    open: steps.filter(isOpenStep).length,
    forUser: steps.filter(({ status }) => status === JOB_STATUS.forUser).length,
  };
}

/** The steps a run began and did not end, to put back: those that were in progress before it are the user's. */
export function abandonedSteps(before: TaskTree, after: TaskTree): GNode[] {
  const started = new Set(before.steps.filter(({ status }) => status === JOB_STATUS.working).map(({ id }) => id));
  return after.steps.filter(({ id, status }) => status === JOB_STATUS.working && !started.has(id));
}
