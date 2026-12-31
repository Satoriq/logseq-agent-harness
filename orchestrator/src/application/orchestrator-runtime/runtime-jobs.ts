import { defaultModelFrom } from '../../../../core/src/contracts/default-model.ts';
import { Jobs } from '../../automation/jobs/index.ts';
import type { JobDependencies } from '../../automation/jobs/index.ts';
import { TaskJobs } from '../../automation/jobs/task-jobs/index.ts';
import type { TaskJobDependencies } from '../../automation/jobs/task-jobs/index.ts';
import { TASK_DEPTH } from '../../automation/jobs/task-jobs/task-jobs-constants.ts';
import type { TurnRunner } from '../../chats/turn-runner/index.ts';
import { APPS_CHAT_ID } from '../../mcp/client-connections/index.ts';
import type { RuntimeGraph, RuntimeStorage, RuntimeTools } from './runtime-services.ts';
import type { RuntimeOptions } from './types.ts';

type Services = RuntimeStorage & RuntimeGraph & RuntimeTools;
/** Without tools that write there are none. */
export type RuntimeJobs = {
  /** What the user set up in the Jobs window. */
  scheduled: Jobs | undefined;
  /** The user's own tasks with the tag #job. */
  tagged: TaskJobs | undefined;
  start: () => void;
  stop: () => void;
};

export function isGraphWritable({ config }: RuntimeOptions, { graph }: Pick<Services, 'graph'>): boolean {
  return graph.guard.graph !== null && config.writeGraphs.includes(graph.guard.graph);
}

/** Work that runs in a chat without anybody watching, one job at a time over both kinds. */
export function createJobs(options: RuntimeOptions, services: Services, turnRunner: TurnRunner): RuntimeJobs {
  const { scheduled, tagged } = createBothKinds(options, services, turnRunner);
  return {
    ...{ scheduled, tagged },
    start: () => [scheduled, tagged].forEach((jobs) => jobs?.start()),
    stop: () => [scheduled, tagged].forEach((jobs) => jobs?.stop()),
  };
}

function createBothKinds(
  options: RuntimeOptions,
  services: Services,
  turnRunner: TurnRunner,
): Pick<RuntimeJobs, 'scheduled' | 'tagged'> {
  const { store, settings, approvals, audit, graph } = services;
  const { actions } = graph;
  if (!actions?.memoryDependencies) return { scheduled: undefined, tagged: undefined };

  const shared: Omit<JobDependencies, 'file' | 'writable'> = {
    ...{ store, turns: turnRunner, approvals, audit, actions, writes: actions.memoryDependencies },
    ...{ reader: graph.reader, policy: graph.policy },
    ensureGraph: () => graph.guard.ensureGraphOpen(),
    graph: () => graph.guard.graph,
    aiTagNames: () => settings.aiTag.names(options.config.aiTag),
    // The plugin follows this channel while Logseq runs, so its index and the user's cards are there too.
    isLogseqOpen: () => approvals.hasUi(APPS_CHAT_ID),
  };
  const scheduled: Jobs = new Jobs({
    ...shared,
    file: options.paths.scheduledJobs,
    isOtherWorking: async (): Promise<boolean> => (await tagged?.isWorking()) === true,
    get writable() {
      return isGraphWritable(options, services);
    },
  });
  const taskRules = taskSettings(services);
  const tagged: TaskJobs | undefined =
    taskRules &&
    new TaskJobs({
      ...{ ...shared, settings: taskRules, scheduled, file: options.paths.taskJobs },
    });
  return { scheduled, tagged };
}

/** What the user chose elsewhere: the default model of new chats, and the rules for these tasks. */
function taskSettings({ graph, settings, panelState }: Services): TaskJobDependencies['settings'] | undefined {
  const getBlock = graph.tools.find(({ name }) => name === 'get_block');
  if (!getBlock) return undefined;

  return {
    defaultModel: async () => defaultModelFrom((await panelState.read()).preferences),
    rules: () => settings.taskJobs.rules(),
    saveRules: (value) => settings.taskJobs.save(value),
    read: (uuid, locality) => getBlock.run({ uuid, depth: TASK_DEPTH, include_ids: true }, { locality }),
  };
}
