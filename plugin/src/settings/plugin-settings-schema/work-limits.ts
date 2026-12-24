import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import {
  isKrakenLevel,
  isLimitSwitch,
  KRAKEN_LEVEL_CHOICES,
  WORK_DEFAULTS,
} from '../../../../core/src/contracts/work-limits.ts';
import type { LimitKey } from '../../../../core/src/contracts/work-limits.ts';
import { enumSetting, settingHeading } from './settings-sections.ts';

const fields: Record<LimitKey, [string, string]> = {
  apiToolRounds: [
    'Paid API rounds per turn',
    'After this many rounds, choose Continue for another group or Stop. A round may call multiple tools. Set 0 for unlimited rounds. Additional rounds can incur charges.',
  ],
  apiTimeMinutes: [
    'Paid API timeout in minutes',
    'Use 0 for the existing Bridge setting (initially 60), or 1–1440. By default a warning lets the same reply keep running.',
  ],
  stopAtApiTimeout: [
    'Stop paid replies at the timeout',
    'When enabled, the reply stops unless you choose Continue. CLI replies have no overall deadline.',
  ],
  consultationWaitSeconds: [
    'Cloud consultation warning in seconds',
    'Warn while a cloud model is still answering a question from a local model. Set 0 for no warning. Stop cancels the request.',
  ],
  retryAttempts: [
    'Retries after temporary failures',
    'Additional attempts for timed-out reads and temporary API errors before streaming. Set 0 to disable. An ambiguous write is never automatically repeated.',
  ],
  bridgeWaitSeconds: [
    'Bridge response timeout in seconds',
    'Wait for a panel request. Read requests can retry. A running model continues independently.',
  ],
  graphWaitSeconds: [
    'Logseq CLI timeout in seconds',
    'Use 0 for the configured CLI timeout (normally 15 seconds). Graph mutations are never automatically retried.',
  ],
  catalogWaitSeconds: [
    'Model discovery timeout in seconds',
    'Use 0 for provider defaults. Raise this if loading a large model list takes too long.',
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
  krakenLevelsUp: [
    'Levels up (backlinks)',
    'How many levels of backlinks Kraken follows from the starting pages: 1 is what links to them, 2 is also what links to those pages. 0 skips backlinks. Infinite goes on until no unread page is left, which can use a very large number of tokens.',
  ],
  krakenLevelsDown: [
    'Levels down (links on the page)',
    'How many levels of outgoing links Kraken follows: 1 is the pages linked from the starting pages, 2 is also the links on those pages. 0 skips them. Infinite goes on until no unread page is left, which can use a very large number of tokens.',
  ],
  krakenReportTokens: [
    'Longest report in tokens',
    'A longer report goes back to the same Kraken agent to be shortened before your chat gets it. Use 0 for no limit of your own. It never takes more than half of the model’s context window.',
  ],
  krakenWeb: [
    'Search the web',
    'After the notes, Kraken also searches the web and opens pages, but only in chats where web search (the globe) is on. For Claude and Codex.',
  ],
  resourceWarningGB: [
    'Bridge resource warning in GB',
    'Warn when the Bridge process or its chat files reach this size. Use 0 to disable warnings. No conversations are deleted.',
  ],
};

/** The name of a setting, for a window in the panel that shows it too. */
export function limitTitle(key: LimitKey): string {
  return fields[key][0];
}

function controls(...keys: LimitKey[]): SettingSchemaDesc[] {
  return keys.map((key) => {
    if (isKrakenLevel(key)) {
      return { ...enumSetting(key, fields[key], KRAKEN_LEVEL_CHOICES), default: String(WORK_DEFAULTS[key]) };
    }

    const [title, description] = fields[key];
    const type = isLimitSwitch(key) ? 'boolean' : 'number';
    return { key, title, description, type, default: WORK_DEFAULTS[key] };
  });
}

export function workLimitSettings(): SettingSchemaDesc[] {
  return [
    settingHeading('headingWorkLimits', [
      'Limits and timeouts · Chat queue and selections',
      'Changes apply to new messages.',
    ]),
    ...controls('queueSize', 'contextItems'),
    settingHeading('headingContextLimits', [
      'Claude and Codex context',
      'Choose how much space notes, graph results and memory can use.',
    ]),
    ...controls('cliWindowTokens', 'attachedPercent', 'toolPercent', 'cliMemoryWords', 'memoryPercent'),
    settingHeading('headingKraken', [
      'Kraken mode',
      'The Kraken button under the prompt sends a separate agent on the same model through linked notes before the next message is answered. Each level can multiply the pages it reads, and so the tokens it uses. A right click on the button opens these settings too.',
    ]),
    ...controls('krakenWeb', 'krakenLevelsUp', 'krakenLevelsDown', 'krakenReportTokens'),
    settingHeading('headingApiLimits', [
      'Paid API calls',
      'Continuing a reply or retrying a request can incur additional charges.',
    ]),
    ...controls('apiToolRounds', 'apiTimeMinutes', 'stopAtApiTimeout', 'consultationWaitSeconds'),
    settingHeading('headingConnectionLimits', ['Connection timeouts and retries', '']),
    ...controls('bridgeWaitSeconds', 'graphWaitSeconds', 'catalogWaitSeconds', 'retryAttempts'),
    settingHeading('headingResources', ['Bridge memory and disk usage', '']),
    ...controls('resourceWarningGB'),
  ];
}
