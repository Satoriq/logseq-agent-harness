import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import { isLimitSwitch, WORK_DEFAULTS } from '../../../../core/src/contracts/work-limits.ts';
import type { LimitKey } from '../../../../core/src/contracts/work-limits.ts';
import { settingHeading } from './settings-sections.ts';

type SettingsPageLimit = Exclude<LimitKey, 'chatAnswersPerSearch' | `kraken${string}`>;
const fields: Record<SettingsPageLimit, [string, string]> = {
  apiToolRounds: [
    'Rounds before asking to continue',
    'A round is one request to the model. It may call several tools. After this many rounds, choose Continue for another group or Stop to end the reply. Set 0 to skip this pause.',
  ],
  apiTimeMinutes: [
    'Time limit per reply (minutes)',
    'Includes time spent using tools. Enter 1–1,440 minutes. Set 0 to use the Orchestrator limit, normally 60 minutes. The next setting determines what happens at the limit.',
  ],
  stopAtApiTimeout: [
    'Stop the reply when time runs out',
    'Leave off to show a notice and keep working. Turn on to stop at the limit unless you choose Continue. The warning appears 30 minutes before the limit, or immediately for shorter limits.',
  ],
  consultationWaitSeconds: [
    'Warn when a cloud model takes longer than (seconds)',
    'When a local model asks a cloud model for help, this warning lets you cancel the request. The request keeps running until you choose Stop. Set 0 to turn off the warning.',
  ],
  retryAttempts: [
    'Extra attempts after a temporary failure',
    'Applies to timed-out reads and temporary API errors before the reply starts. For example, 2 allows three attempts in total. Set 0 to try only once.',
  ],
  orchestratorWaitSeconds: [
    'Wait for the Orchestrator (seconds)',
    'How long the panel waits for a response before reporting a timeout. A timeout does not stop a model that is already working. Minimum 1 second.',
  ],
  graphWaitSeconds: [
    'Wait for a Logseq command (seconds)',
    'Set 0 to use the Logseq CLI timeout, normally 15 seconds. Commands that change notes are never retried automatically.',
  ],
  catalogWaitSeconds: [
    'Wait for the model list (seconds)',
    'Increase this if the model list times out before it loads. Set 0 to use each provider’s default.',
  ],
  cliWindowTokens: [
    'Claude and Codex context budget in tokens',
    'Use 0 for automatic detection. A smaller number reserves more space. This does not change the provider’s window.',
  ],
  toolPercent: [
    'Graph read result (% of CLI context)',
    'Maximum estimated share for each graph read in Claude or Codex. Use 0 to leave the size to the CLI. Several reads can fill the window and cause compaction.',
  ],
  attachedPercent: [
    'Attached notes (% of CLI context)',
    'Estimated share for selected pages and blocks. Set 0 to omit attached content. Keep room for history, instructions and replies.',
  ],
  cliMemoryWords: [
    'Claude and Codex memory words',
    '0 uses the Memory setting. A positive number replaces the word budget when memory is enabled. The context percentage still applies.',
  ],
  memoryPercent: [
    'Memory (% of CLI context)',
    'Additional ceiling on the memory word setting. Set 0 to omit automatic memory. The memory and attached notes percentages must total less than 100.',
  ],
  contextItems: [
    'Selected pages and blocks per message',
    '0 removes the count limit. The context budget still applies.',
  ],
  queueSize: [
    'Pending messages per chat',
    '0 removes the queue count limit. Queued attachments use memory and disk space.',
  ],
  resourceWarningGB: [
    'Orchestrator resource warning in GB',
    'Warn when the Orchestrator process or its chat files reach this size. Use 0 to disable warnings. No conversations are deleted.',
  ],
};

function controls(...keys: SettingsPageLimit[]): SettingSchemaDesc[] {
  return keys.map((key) => {
    const [title, description] = fields[key];
    const type = isLimitSwitch(key) ? 'boolean' : 'number';
    return { key, title, description, type, default: WORK_DEFAULTS[key] };
  });
}

export function workLimitSettings(): SettingSchemaDesc[] {
  return [
    settingHeading('headingWorkLimits', ['Limits: messages', 'These and the limits below apply to new messages.']),
    ...controls('queueSize', 'contextItems'),
    settingHeading('headingContextLimits', [
      'Limits: Claude and Codex context',
      'Choose how much space notes, graph results and memory can use.',
    ]),
    ...controls('cliWindowTokens', 'attachedPercent', 'toolPercent', 'cliMemoryWords', 'memoryPercent'),
    settingHeading('headingApiLimits', [
      'Paid API replies',
      'Round and time limits apply to models connected with an API key. Claude Code and Codex CLI have separate limits. Continuing or retrying can cost extra.',
    ]),
    ...controls('apiToolRounds', 'apiTimeMinutes', 'stopAtApiTimeout', 'consultationWaitSeconds'),
    settingHeading('headingConnectionLimits', [
      'Connection timeouts and retries',
      'These settings control how long the plugin waits for individual requests.',
    ]),
    ...controls('orchestratorWaitSeconds', 'graphWaitSeconds', 'catalogWaitSeconds', 'retryAttempts'),
    settingHeading('headingResources', ['Limits: Orchestrator memory and disk', '']),
    ...controls('resourceWarningGB'),
  ];
}
