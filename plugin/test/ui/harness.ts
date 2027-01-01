import { prefStore } from '../../src/settings/persisted-preferences/index';
import { readSearchModes } from '../../src/settings/search-modes/index';
import { DEMO_CHATS } from '../../src/panel/panel-shell/demo-activity-constants.ts';
import type { ContinueStatus } from '../../../core/src/contracts/chat-records.ts';
import { watchMentionPrompt } from '../../src/settings/mention-prompt.ts';
import { MENTION_PROMPT } from '../../../core/src/contracts/mode-prompts.ts';
import { protectLogseqWindow } from '../../src/panel/panel-shell/panel-keys.ts';
import { showUnsavedChats, chatNotSavedMessage } from '../../src/app/chat-not-saved.ts';
import { openForgetDialog } from '../../src/chat/forget-dialog/index.ts';
import { watchHelperAppSettings } from '../../src/settings/helper-app-card/index.ts';
import type { InvestigationSummary } from '../../../core/src/contracts/investigations.ts';
import type { ProjectAppState } from '../../../core/src/contracts/project-access.ts';
import { DEFAULT_HELPER_SETTINGS } from '../../../core/src/contracts/helper-app.ts';
import { Suggestions } from '../../src/chat/memory-suggestions/index.ts';
import { convertPdfs } from '../../src/chat/pdf-attachment.ts';
import { onChatNotification, onContentLimit } from '../../src/chat/chat-view/limit-popup.ts';
import { limitReport } from '../../src/app/plugin-entry-constants.ts';
import { WarningLog, startWarningLog } from '../../src/shared/warning-log/index.ts';
import { ErrorReports, startErrorReports } from '../../src/shared/error-reports/index.ts';
import { parseOrchestratorEvent } from '../../../core/src/contracts/orchestrator-event-parser.ts';
import { askForTerms } from '../../src/app/terms-notice/index.ts';
import css from '../../src/styles/panel-theme.ts';
import { mountPanel } from '../../src/app/panel-mount/index.ts';
import { PANEL_MOUNT_CLASS, PANEL_MOUNT_STYLE } from '../../src/app/panel-mount/panel-mount-constants.ts';
import { Panel } from '../../src/panel/panel-shell/index';
import {
  OrchestratorClient,
  type CardAnswer,
  type ChatSubscriber,
  type ConnState,
} from '../../src/transport/orchestrator-client/index';
import type { ProjectsPort } from '../../src/chat/project-picker/types';
import type { McpServersPort } from '../../src/chat/mcp-picker/types';
import type { SkillsPort } from '../../src/chat/skill-picker/types';
import type { OrchestratorSetupCommands } from '../../src/app/orchestrator-setup';
import type { DictationPort } from '../../src/chat/dictation-button/types';
import type { OrchestratorServiceSnapshot } from '../../src/app/orchestrator-service/types';
import { OrchestratorServiceCard } from '../../src/settings/orchestrator-service-card/index';
import { createOrchestratorServiceFixture } from './orchestrator-service-fixture';
import { fakeJobs } from './jobs-fixture';
import { fakePins, fakeSummaries } from './watched-notes-fixture';
import { ApiKeyCard, type ApiKeySettingsOptions, type KnownApiKeys } from '../../src/settings/api-key-settings/index';
import type { McpServerStatus } from '../../../core/src/contracts/mcp-servers';
import { openConnectedAppsCard, type ConnectedAppsFixture } from './connected-apps-fixture';
import { openSystemPromptCard, type SystemPromptFixture } from './system-prompt-fixture';
import { McpServerCard } from '../../src/settings/mcp-server-settings/index';
import { ModelChecklist } from '../../src/settings/native-model-settings/model-checklist.ts';
import { NoteSearchCard } from '../../src/settings/native-model-settings/note-search-card.ts';
import { watchKeyboardSettings } from '../../src/settings/keyboard-card/index.ts';
import { NativePrivacySettings } from '../../src/settings/native-privacy-settings/index';
import type { PluginPrivacySnapshot } from '../../src/engine/privacy-store/index';
import { watchSettingsSection } from '../../src/settings/settings-section/index';
import { renderMarkdown } from '../../src/shared/markdown-renderer/index';
import { Inbox } from '../../src/chat/inbox-view/index';
import { ChangeCards } from '../../src/chat/approval-cards/index';
import { contextRing } from '../../src/shared/context-ring/index';
import { icon } from '../../src/shared/icon-library/index';
import type { LocalModelState, NativeModelStatus } from '../../src/settings/native-model-settings/index';
import type { PluginEngineChatClient } from '../../src/app/plugin-engine-chat-client';
import type {
  ApiKeyStatus,
  ApprovalView,
  OrchestratorAgentStatus,
  OrchestratorEvent,
  ChatMeta,
  ChatOptions,
  ChatState,
  CodexSource,
  CodexStatus,
  ContextPreferences,
  CitedBlockPlace,
  EditorPort,
  Job,
  Prefs,
  ProviderInfo,
  SettingsState,
} from '../../src/contracts/plugin-contracts';

type FixtureState =
  | 'empty'
  | 'starting'
  | 'midway'
  | 'working'
  | 'detailed'
  | 'review'
  | 'banned'
  | 'queued'
  | 'cancelling'
  | 'complete'
  | 'error';

onChatNotification((message) => {
  document.documentElement.dataset.chatPopup = message;
});
const query = new URLSearchParams(globalThis.location.search);
/** `errorLog=on` is an Orchestrator with an error log, `errorLog=off` one that does not answer. */
if (query.has('errorLog')) {
  const entries = [
    '- 2026-11-06T19:20:00.000Z · **ERROR** · Orchestrator 0.28.184 · turn failed · claude · rate-limit',
  ];
  const answer = <T>(value: () => T) =>
    query.get('errorLog') === 'on' ? Promise.resolve(value()) : Promise.reject(new Error('off'));
  startErrorReports(
    new ErrorReports(() => ({
      add: (errors) => answer(() => entries.push(...errors.map((error) => `- ${JSON.stringify(error)}`))),
      read: () => answer(() => entries.join('\n')),
    })),
  );
}
if (query.has('limitError')) {
  onContentLimit((message) => {
    document.documentElement.dataset.limitToast = limitReport(message);
  });
  const data = new Map<string, string>();
  startWarningLog(
    new WarningLog(
      {
        hasItem: async (key) => data.has(key),
        getItem: async (key) => data.get(key),
        setItem: async (key, value) => {
          data.set(key, value);
          document.documentElement.dataset.warningFile = key;
          document.documentElement.dataset.warningData = value;
        },
      },
      () => {
        throw new Error('warning log failed');
      },
    ),
    () => ({ settings: { orchestratorToken: 'private-token' } }),
  );
}
const fixture = (query.get('state') ?? 'working') as FixtureState;
/** `share=3` makes the model unseen by 3 earlier messages; `shareLocal` adds #private notes; `shareFails` fails one answer. */
const shareUnseen = Number(query.get('share') ?? 0);
let shareFailures = query.has('shareFails') ? 1 : 0;
const shareAnswers: string[] = [];
/** What each Send asked the Orchestrator for; each one is accepted as queued behind the fixture's turn. */
const sentTurns: unknown[] = [];
const branches: string[] = [];
const theme = query.get('theme') === 'light' ? 'light' : 'dark';

/** `mic=blocked` adds the mic button, with a microphone of exact zeros: what macOS gives Logseq opened from the Dock. */
const blockedMicrophone = query.get('mic') === 'blocked';
/** `launcher=orchestrator` lets the fake Orchestrator build Logseq + Mic, `launcher=failing` makes it fail; else it predates it. */
const launcherMode = query.get('launcher');
const launcherSetUps: string[] = [];
/** `chatAuto=all` opens a chat saved with auto-approval on for every kind of change. */
const savedOptions: ChatOptions | undefined =
  query.get('chatAuto') === 'all' ? { auto: { writes: true, edits: true, deletes: true } } : undefined;
protectLogseqWindow(document, new AbortController().signal);
const mount = mountPanel(document, {
  overlay: query.has('terms'),
  side: 'right',
  size: 420,
  onResize: () => undefined,
  activityDefaults: () => ({
    collapseFullActivity: query.has('foldFull'),
    collapseFloatingActivity: !query.has('expandFloat'),
  }),
  savedFloat: sessionStorage.getItem('float') ?? undefined,
  saveFloat: (value) => sessionStorage.setItem('float', value),
});
const { root } = mount;

document.documentElement.dataset.theme = theme;
document.body.style.margin = '0';
document.body.style.minHeight = '100vh';
document.body.style.background = theme === 'dark' ? '#17181c' : '#f7f7fb';
if (!query.has('mounted')) root.style.setProperty('--lsai-size', '100vw');

const style = document.createElement('style');
style.textContent = `${css}\nhtml, body { overflow: hidden; } #lsai-panel { position: relative !important; inset: auto !important; min-height: 100vh; border: 0 !important; border-radius: 0 !important; }`;
if (query.has('mounted')) style.textContent = css;
// Logseq's own base style: without it a text box that can't be scrolled in the app looks fine here.
style.textContent += '\n@layer base { textarea { overflow: hidden; } }';
document.head.appendChild(style);

const projectId = (index: number) => `00000000-0000-4000-8000-0000000006${String(index).padStart(2, '0')}`;
const epoch = 'fixture-epoch';
const now = 1_794_000_000_000;
const chat: ChatMeta = {
  id: 'fixture-chat',
  title: 'Review current page',
  createdAt: now - 60_000,
  updatedAt: now,
  // A chat's settings come back with the model it last used.
  ...(savedOptions ? { provider: 'claude', model: 'opus', options: savedOptions } : {}),
  ...(query.has('chatProject') ? { project: projectId(Number(query.get('chatProject'))) } : {}),
};
let providerReads = 0;
const providers: ProviderInfo[] = [
  {
    id: 'claude',
    label: 'Claude',
    pdfInput: true,
    imageInput: true,
    locality: 'cloud',
    webSearch: true,
    models: [
      {
        id: 'opus',
        label: query.has('versionedOpus') ? 'Opus 5.6' : 'Opus',
        efforts: ['auto', 'low', 'medium', 'high', 'ultracode'],
      },
    ],
  },
  {
    id: 'ollama',
    label: 'Ollama',
    locality: 'local',
    models: [{ id: 'gemma4:12b', label: 'gemma4:12b', efforts: ['auto', 'low', 'medium', 'high'] }],
  },
];
if (query.has('pdfModels')) {
  providers.push({
    id: 'codex',
    label: 'Codex',
    compact: true,
    locality: 'cloud',
    imageInput: true,
    pdfInput: !query.has('legacyPdf'),
    models: [{ id: 'default', label: 'Codex default', efforts: ['auto'] }],
  });
}
if (query.has('filterModels')) {
  for (const provider of providers) {
    if (provider.id === 'claude' || provider.id === 'codex') {
      const claude = provider.id === 'claude';
      provider.models = [
        ...provider.models,
        {
          id: claude ? 'claude-haiku-5-5' : 'gpt-6-luna',
          label: claude ? 'Haiku 5.5' : 'GPT-6 Luna',
          efforts: ['low', 'medium', 'high'],
        },
      ];
    }
  }
}
const browserLocalProviders: ProviderInfo[] = [
  {
    id: 'native-huggingface',
    label: 'Browser-local Hugging Face',
    locality: 'local',
    models: [{ id: 'onnx-community/Qwen3.5-0.8B-ONNX', label: 'Qwen3.5 0.8B', efforts: ['off'] }],
  },
];

const approval: ApprovalView = {
  id: 'fixture-approval',
  chatId: chat.id,
  turnId: 'fixture-turn',
  tool: 'update_blocks',
  title: 'Update current journal',
  target: 'Thursday, Nov 5th, 2026',
  body: { kind: 'diff', before: 'Project notes', after: 'Project notes\n- Follow up with the design review' },
  warnings: ['This changes an existing block.'],
  createdAt: now,
};

if (query.has('linkBlocks')) {
  approval.tool = 'insert_blocks';
  approval.offersLinks = true;
  approval.body = { kind: 'blocks', text: '- [Resource](https://example.org/guide)' };
  approval.warnings = ['Contains 1 web link(s): https://example.org/guide'];
}

if (query.has('cloudReaders')) {
  approval.alwaysAsk = true;
  approval.offersChat = true;
  approval.warnings = ['Cloud models can read this place.'];
}

if (query.has('mcpCall')) {
  approval.tool = 'call_mcp_tool';
  approval.alwaysAsk = true;
  approval.title = 'Use search from Tracker?';
  approval.target = 'Goes to example.com. Only the text below is sent.';
  approval.body = { kind: 'text', text: '{ "query": "plan" }' };
  approval.warnings = query.get('mcpCall') === 'warned' ? ['Contains words from your banned list: acme'] : [];
  if (query.get('mcpCall') !== 'warned') approval.offersChat = true;
}

if (query.has('limitAction')) {
  approval.tool = query.get('limitAction')!;
  approval.alwaysAsk = true;
  approval.title = 'Continue this reply?';
  approval.target = 'Paid API request';
  approval.body = { kind: 'text', text: 'Paid API limit reached.' };
}

const bannedApproval: ApprovalView = {
  id: 'fixture-banned',
  chatId: chat.id,
  turnId: 'fixture-turn',
  tool: 'banned_words',
  title: 'Review 2 blocks with banned words',
  target: 'the result of search_blocks',
  body: {
    kind: 'banned',
    items: [
      { id: '0', text: '- My bank is Monobank, card ends 4421', matches: ['bank'] },
      { id: '1', text: '- Passport renewal in March\n  where:: Kyiv', matches: ['/passport/', 'Kyiv'] },
    ],
  },
  warnings: ['Deny keeps a block from the model; Accept sends it. Abort stops this question and sends nothing more.'],
  createdAt: now,
  alwaysAsk: true,
};
const decisions: { id: string; decision: string; note?: string; accepted?: readonly string[] }[] = [];

const user = {
  id: 'fixture-user',
  role: 'user' as const,
  ts: now - 28_000,
  parts: [{ type: 'text' as const, text: 'Summarize this page and add the next action.' }],
};
const answer = {
  id: 'fixture-answer',
  role: 'assistant' as const,
  ts: now - 8_000,
  parts: [
    {
      type: 'text' as const,
      text: 'I found one clear next action: review the design proposal and capture any decisions on this page.',
    },
  ],
  meta: { provider: 'claude', model: 'opus', effort: 'high' as const },
};

const branchChat = { ...chat, id: 'branch-chat', title: `Branch: ${chat.title}` };

function stateFor(which: FixtureState): ChatState {
  if (which === 'complete' && query.has('reviewHistory')) {
    const activity = [
      event(1, 'approval.request', bannedApproval),
      event(2, 'approval.resolved', { id: bannedApproval.id, outcome: 'applied', detail: '1 accepted, 1 denied' }),
    ];
    if (query.get('reviewHistory') === 'group') {
      activity.push(
        event(3, 'approval.request', approval),
        event(4, 'approval.resolved', { id: approval.id, outcome: 'applied', detail: 'Updated' }),
      );
    }
    activity.push(event(5, 'turn.end', { stopReason: 'end', elapsedMs: 30_000 }));
    const reply = { ...answer, meta: { ...answer.meta, turnId: bannedApproval.turnId } };
    return { chat, messages: [user, reply], activity, busy: false, queue: [], lastSeq: 5, epoch };
  }
  if (which === 'empty') return { chat, messages: [], busy: false, queue: [], lastSeq: 0, epoch };
  if (which === 'starting') return { chat, messages: [user], busy: true, queue: [], lastSeq: 0, epoch };
  if (which === 'midway') {
    return { chat, messages: [user], busy: true, queue: [], lastSeq: 7, epoch, replyText: 'The first half and ' };
  }
  if (which === 'complete') return { chat, messages: [user, answer], busy: false, queue: [], lastSeq: 0, epoch };
  if (which === 'review') {
    return { chat, messages: [user], busy: true, queue: [], lastSeq: 0, epoch, approvals: [approval] };
  }
  if (which === 'banned') {
    return { chat, messages: [user], busy: true, queue: [], lastSeq: 0, epoch, approvals: [bannedApproval] };
  }
  if (which === 'queued') {
    return {
      chat,
      messages: [user],
      busy: true,
      queue: [
        {
          id: 'queued-1',
          queuedAt: now,
          text: 'Turn the findings into a task list',
          providerId: 'claude',
          model: 'opus',
          effort: 'high',
          contextUuids: [],
        },
        {
          id: 'queued-2',
          queuedAt: now + 500,
          text: 'Find related project pages',
          providerId: 'claude',
          model: 'opus',
          effort: 'medium',
          contextUuids: [],
        },
      ],
      lastSeq: 0,
      epoch,
    };
  }
  return { chat, messages: [user], busy: true, queue: [], lastSeq: 0, epoch };
}

/** A fixture event passes the same check as one from the Orchestrator, so a fixture can't drift from the contract. */
function event(seq: number, type: string, data: Record<string, unknown> = {}): OrchestratorEvent {
  const checked = parseOrchestratorEvent({ seq, epoch, type, ts: now + seq * 100, turnId: 'fixture-turn', data });
  if (!checked) throw new Error(`fixture event ${type} does not match the event contract`);
  return checked;
}

function fixtureEvents(which: FixtureState): OrchestratorEvent[] {
  if (query.has('repeats')) {
    return [
      'reading a block',
      'reading a block',
      'searching pages',
      'searching pages',
      'reading a block',
      'reading a block',
      'listing doing tasks',
      'listing todo tasks',
      'listing in-review tasks',
      'listing backlog tasks',
      'reading page "One"',
      'reading page "Two"',
      ...Array<string>(5).fill('reading a block'),
      'reading page "Three"',
      'reading pages "Four", "Five"',
      'searching your notes for "picture of a woman"',
      'searching your notes for "female portrait"',
      'searching your notes for "picture of a woman"',
      'searching your notes for "lady smiling in photo"',
      'finding references',
      'searching your notes for "female portrait"',
      'listing todo tasks',
      'reading page "One"',
    ].flatMap((label, index) => {
      const callId = String(index);
      const name = label.startsWith('reading page ')
        ? 'get_page'
        : label.startsWith('reading pages ')
          ? 'get_pages'
          : label.startsWith('listing ')
            ? 'list_tasks'
            : label.split(' ')[0];
      return [
        event(2 * index + 1, 'tool.start', { callId, name, label }),
        event(2 * index + 2, 'tool.end', { callId, ok: index !== 5 }),
      ];
    });
  }
  if (query.has('receipt'))
    return [
      event(1, 'text.delta', { text: 'Ready' }),
      event(2, 'turn.end', {
        stopReason: 'end',
        messageId: 'live-reply',
        usage: { inputTokens: 8745, outputTokens: 115, cacheWriteTokens: 0 },
      }),
    ];
  if (query.get('limitError') === 'lines') {
    return [
      event(1, 'notice', { message: 'Search reached the result limit of 50 lines. More matches are available.' }),
    ];
  }
  if (which === 'error') {
    return [
      event(1, 'tool.start', { callId: 'read-1', name: 'reading', label: 'reading current page' }),
      event(2, 'tool.end', { callId: 'read-1', ok: true }),
      event(3, 'error', {
        message: query.has('limitError')
          ? 'The context window limit was reached. Reduce attachments.'
          : 'The page could not be refreshed. Try again.',
      }),
      event(4, 'turn.end', { stopReason: 'error' }),
    ].slice(query.has('earlyFailure') ? 2 : 0);
  }
  if (which === 'working' || which === 'detailed' || which === 'queued') {
    return [
      event(1, 'thinking.delta'),
      event(2, 'tool.start', { callId: 'search-1', name: 'searching', label: 'searching pages "design"' }),
      event(3, 'tool.end', { callId: 'search-1', ok: true }),
      event(4, 'tool.start', { callId: 'read-1', name: 'reading', label: 'reading page "Thursday, Nov 5th, 2026"' }),
    ];
  }
  return [];
}

const listeners = new Set<(ev: OrchestratorEvent) => void>();
/** Beyond every `lastSeq` of the stored fixture chats. */
let lastPlace = 100;

/** Like the Orchestrator's event log, gives each event the next number: the panel skips one it has drawn. */
function inOrder(fixtureEvent: OrchestratorEvent): OrchestratorEvent {
  if (fixtureEvent.seq === 0) return fixtureEvent;

  lastPlace += 1;
  return { ...fixtureEvent, seq: lastPlace };
}
const managedAgent: OrchestratorAgentStatus = {
  supported: true,
  installed: true,
  loaded: true,
  state: 'running',
  pid: 4242,
  lastExit: null,
  orchestratorHealthy: true,
};
// The picked standalone CLI is missing, so the Engine dialog shows both Codex choices and the install commands.
let codexStatus: CodexStatus = {
  source: 'cli',
  picked: true,
  path: null,
  extension: { path: '/Applications/Fixture.app/codex', version: '26.5.1' },
  cli: null,
  install: ['npm install --global @openai/codex'],
};
const settingsState = (): SettingsState => ({
  graph: null,
  writable: false,
  autoApprove: { writes: false, edits: false, deletes: false },
  codex: codexStatus,
});
let claudeSource: 'desktop' | 'cli' | 'extra-12345678901234567890' = 'desktop';
const jobCalls: string[] = [];
const demoActivity = query.get('continuous') === 'demo' ? DEMO_CHATS.map(({ prompt, ...status }) => status) : [];

const modePrompts = new Map<string, string>();
const fakeOrchestrator = {
  modePrompt: async (key: string) => modePrompts.get(key) ?? 'Default ' + key,
  saveModePrompt: async (key: string, text: string) => {
    modePrompts.set(key, text);
  },
  jobs: fakeJobs(query.get('jobs'), jobCalls),
  pins: fakePins(query.get('pins')),
  journalSummaries: fakeSummaries(),
  codexStatus: async () => ({ ...codexStatus, login: 'chatgpt', plan: 'Plus' }),
  claudeStatus: async () => ({
    source: claudeSource,
    desktop: { path: '/desktop/claude', version: '2.1.347' },
    cli: { path: '/bin/claude', version: '2.1.317' },
    ...(query.has('extraSources')
      ? {
          'extra-12345678901234567890': {
            path: '/editor/claude',
            label: 'VS Code Insiders extension',
            version: '2.1.348',
          },
        }
      : {}),
    signedIn: claudeSource === 'desktop',
    plan: 'pro',
  }),
  saveClaudeSource: async (source: typeof claudeSource) => {
    claudeSource = source;
    return settingsState();
  },
  mode: 'direct' as const,
  health: async () => ({ ok: true, version: 'fixture' }),
  agentStatus: async () => managedAgent,
  agentAction: async () => ({ status: managedAgent, scheduled: false, message: 'The orchestrator is restarting.' }),
  microphoneLauncherStatus: async () => {
    if (!launcherMode) throw new Error('not found');
    return { supported: true, installed: false };
  },
  setUpMicrophoneLauncher: async () => {
    launcherSetUps.push('set up');
    if (launcherMode === 'failing') throw new Error('Logseq was not found at /Applications/Logseq.app.');
    return { dock: 'replaced' as const, app: '/Users/me/Applications/Logseq + Mic.app' };
  },
  prepareFilter: async (_provider: string, search: { settings: { filterProvider: string } }) => {
    const data = document.documentElement.dataset;
    data.warmed = (data.warmed ?? '') + search.settings.filterProvider;
  },
  providers: async () => {
    if (!query.has('newModel') || providerReads++ < (query.get('newModel') === 'later' ? 2 : 1)) return providers;
    return providers.map((provider) =>
      provider.id === 'ollama'
        ? { ...provider, models: [...provider.models, { id: 'fresh', label: 'Fresh', efforts: ['auto'] }] }
        : provider,
    );
  },
  continuous: async () =>
    demoActivity.length
      ? demoActivity
      : query.has('continuous')
        ? [
            { id: chat.id, title: 'Project work', state: 'running', summary: 'Waiting for a reset.', limited: true },
            { id: 'other', title: 'Missing input', state: 'warning', summary: 'Select a project.' },
            { id: 'done', title: 'Done', state: 'finished', summary: 'Finished the list.' },
          ]
        : (window.__lsaiFixture?.continueChats ?? []),
  chats: async () =>
    fixture === 'empty' ? [] : [chat, ...demoActivity.map(({ id, title }) => ({ ...chat, id, title }))],
  deleteChat: (id: string, remove: boolean) =>
    new OrchestratorClient({
      baseUrl: 'http://127.0.0.1:47615',
      token: 'fixture',
      fetchImpl: async (url, init) => {
        document.documentElement.dataset.chatDeletion = init?.method + ' ' + new URL(String(url)).pathname;
        return new Response(JSON.stringify({ deleted: true }));
      },
    }).deleteChat(id, remove),
  createChat: async () => chat,
  branchChat: async (_id: string, messageId: string) => {
    if (query.has('failBranch')) throw new Error('not found');
    branches.push(messageId);
    return branchChat;
  },
  chat: async (id: string) => {
    const demo = demoActivity.find((item) => item.id === id);
    if (demo)
      return {
        ...stateFor('complete'),
        chat: { ...chat, id, title: demo.title },
        messages: [
          { ...user, parts: [{ type: 'text', text: demo.title }] },
          { ...answer, parts: [{ type: 'text', text: demo.summary }] },
        ],
      };
    return id === branchChat.id ? { ...stateFor('complete'), chat: branchChat } : stateFor(fixture);
  },
  settings: async () => settingsState(),
  saveCodexSource: async (source: CodexSource) => {
    const found = source === 'extension' ? codexStatus.extension : codexStatus.cli;
    codexStatus = { ...codexStatus, source, picked: true, path: found?.path ?? null };
    return settingsState();
  },
  instructions: async () => ({
    text: '',
    maxChars: 8_000,
    rules: 'Use the graph carefully.',
    rulesEdited: false,
    systemPrompt: 'tasks',
    maxRules: 20_000,
    updatedAt: null,
    memoryPage: null,
  }),
  saveInstructions: async (text: string) => ({ text, updatedAt: now }),
  saveRules: async (rules: string | null, systemPrompt?: string) => {
    document.documentElement.dataset.savedRules = `${systemPrompt}: ${rules}`;
    return { rules: rules ?? 'Use the graph carefully.', rulesEdited: rules !== null, systemPrompt };
  },
  cancel: async () => {
    if (query.has('failStop')) throw new Error('Stop unavailable');
    return { cancelled: true };
  },
  decide: async (id: string, decision: string, { accepted }: CardAnswer = {}) => {
    decisions.push({ id, decision, ...(accepted ? { accepted } : {}) });
    return { ok: true };
  },
  inbox: async (): Promise<Job[]> => [],
  compact: async (chatId: string, provider: string, model: string) => {
    document.documentElement.dataset.compacted = JSON.stringify({ chatId, provider, model });
    if (query.has('compactError')) throw new Error('Codex could not compact this chat.');
    return {};
  },
  preview: async () => ({
    model: 'Preview model',
    resumed: false,
    sections: [{ label: 'Global prompt', text: 'Use <safe> text.' }],
    warnings: [],
  }),
  prompt: async () => ({
    model: 'Receipt model',
    resumed: true,
    sections: [
      { label: 'System rules', text: 'a'.repeat(5468) },
      { label: 'AI Memory', text: 'a'.repeat(264) },
      { label: 'Provider instructions', text: 'a'.repeat(2416) },
      { label: 'Time and web', text: 'a'.repeat(68) },
      { label: 'Selected pages and blocks', text: 'a'.repeat(308) },
      { label: 'Retrieved notes', text: 'a'.repeat(2460) },
      { label: 'Message and attachments', text: 'a'.repeat(64) },
    ],
    warnings: [],
  }),
  send: async (_id: string, input: unknown) => {
    if (query.has('rejectSend')) throw new Error('Unknown model.');
    sentTurns.push(input);
    if (query.has('slowSend')) {
      await new Promise((resolve) => window.setTimeout(resolve, 5000));
      return { turnId: 'slow', queued: false, queuePosition: 0 };
    }
    if (projectsMode) return { turnId: `sent-${sentTurns.length}`, queued: false, queuePosition: 0 };
    return { turnId: `sent-${sentTurns.length}`, queued: true, queuePosition: sentTurns.length };
  },
  shareState: async () => ({ ask: shareUnseen > 0, unseen: shareUnseen, local: query.has('shareLocal') }),
  share: async (_id: string, provider: string, yes: boolean) => {
    if (shareFailures-- > 0) throw new Error('The orchestrator is offline.');
    shareAnswers.push(`${provider} ${yes ? 'yes' : 'no'}`);
  },
  subscribe: (_id: string, _after: number, { onEvent, onState }: ChatSubscriber) => {
    listeners.add(onEvent);
    onState({ state: 'live', mode: 'direct' });
    const timer = window.setTimeout(() => fixtureEvents(fixture).map(inOrder).forEach(onEvent), 20);
    return () => {
      listeners.delete(onEvent);
      window.clearTimeout(timer);
    };
  },
} as unknown as OrchestratorClient;

// The fixture has one browser-local option as well as Orchestrator options so the
// single picker exercises its real route switch without downloading a model.
const fakePluginEngine = {
  prepare: async () => undefined,
  providers: async () => browserLocalProviders,
  chats: async () => [],
  asOrchestratorClient: () => fakeOrchestrator,
  nativeQwenStatus: () => 'not-prepared' as const,
  restartNativeQwen: async () => undefined,
};

const layout = JSON.stringify({
  kind: 'group',
  id: 'fixture-group',
  tabs: [{ id: 'fixture-tab', chatId: fixture === 'empty' ? null : chat.id }],
  active: 'fixture-tab',
});
let context: ContextPreferences = {
  leftMetadata: true,
  leftText: false,
  rightMetadata: true,
  rightText: false,
  rightCollapsed: false,
};
let jobsSeenAt = 0;
let searchModes = readSearchModes({});
if (query.has('warmFilter')) {
  searchModes = {
    ...searchModes,
    list: searchModes.list.map((mode) => ({
      ...mode,
      settings: { ...mode.settings, filterProvider: 'claude', filterModel: 'opus' },
    })),
  };
}
const ACTIVITY_PREFERENCES: ReadonlySet<string> = new Set([
  ...['showThinking', 'showActions', 'activityDetail', 'showTurnInspector', 'showTokenUsage'],
  ...['collapseFullActivity', 'collapseFloatingActivity', 'autoFoldActivity'],
]);
/** What the gear of a reply's card changed. */
let changedPreferences: Partial<Prefs> = {};
const prefs = {
  get: (): Prefs => ({
    jobsSeenAt,
    chatApprovalDefaults: { writes: query.has('autoWrites'), edits: false, deletes: false },
    ...(query.has('customClose') ? { keys: { closeTab: 'Cmd+J', prevTab: 'Off' } } : {}),
    provider: 'claude',
    model: 'opus',
    includePage: true,
    context,
    showTurnInspector: query.has('inspector'),
    autoFoldActivity: !query.has('keepOpen'),
    activityDetail: fixture === 'detailed' ? 'detailed' : 'summary',
    appearance: {
      fontFamily: '',
      fontSize: 14,
      ...(query.has('fonts')
        ? {
            fontFamily: 'serif',
            fontSize: 18,
            floatingFont: 'monospace',
            floatingSize: 21,
            floatingLabelSize: 12,
            appSize: 16,
            appLabelSize: 15,
          }
        : {}),
      lightBackground: '',
      lightText: '',
      darkBackground: '',
      darkText: '',
    },
    layout,
    searchModes,
    ...changedPreferences,
  }),
  set: (patch: Partial<Prefs>) => {
    const changed = Object.entries(patch).filter(([key]) => ACTIVITY_PREFERENCES.has(key));
    changedPreferences = { ...changedPreferences, ...Object.fromEntries(changed) };
    if (patch.chatTabModifier !== undefined) changedPreferences.chatTabModifier = patch.chatTabModifier;
    if (patch.numberedChatTabs !== undefined) changedPreferences.numberedChatTabs = patch.numberedChatTabs;
    if (patch.context) context = patch.context;
    jobsSeenAt = patch.jobsSeenAt ?? jobsSeenAt;
    if (patch.searchModes) {
      // As Logseq keeps them, so that the test sees what comes back after a restart.
      const store = prefStore(
        () => ({}),
        (saved) => {
          searchModes = readSearchModes(saved);
        },
      );
      store.set({ searchModes: patch.searchModes });
    }
  },
};
/** What rendered chips asked the editor to open, as "kind target". */
const editorCalls: string[] = [];

/** Pictures in the fixture graph. The second one has an address that the panel must refuse. */
const FIXTURE_PICTURE = '0a000000-0000-4000-8000-000000000001';
const REMOTE_PICTURE = '0a000000-0000-4000-8000-000000000002';
const SECOND_PICTURE = '0a000000-0000-4000-8000-000000000003';

async function drawnPicture(color: string): Promise<string> {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: 600, height: 400 });
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, 600, 400);
  const file = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  return URL.createObjectURL(file!);
}

async function fixtureBlock(uuid: string): Promise<CitedBlockPlace | null> {
  const pictures: Record<string, () => Promise<string>> = {
    [FIXTURE_PICTURE]: () => drawnPicture('#3b6ea5'),
    [SECOND_PICTURE]: () => drawnPicture('#a5553b'),
    [REMOTE_PICTURE]: async () => 'https://img.example/leak.png',
  };
  const picture = pictures[uuid];
  if (!picture) throw new Error('not in the fixture graph');

  return { openUuid: uuid, label: 'IMG_1 · Trip', pictureUrl: await picture() };
}

const editor: EditorPort = {
  citedBlock: fixtureBlock,
  openPage: (page) => editorCalls.push(`page ${page}`),
  openBlock: (uuid) => editorCalls.push(`block ${uuid}`),
  renamePage: async () => undefined,
  openExternal: (url) => editorCalls.push(`external ${url}`),
  openPluginSettings: () => undefined,
  openGoals: async () => void editorCalls.push('goals'),
  currentPage: async () => ({ uuid: 'fixture-page', title: 'Thursday, Nov 5th, 2026', kind: 'page', isJournal: true }),
  rightSidebarPages: async () => [
    { uuid: '00000000-0000-4000-8000-000000000101', title: 'Open side page', collapsed: false },
    { uuid: '00000000-0000-4000-8000-000000000102', title: 'Collapsed side page', collapsed: true },
  ],
};

const orchestratorSetup: OrchestratorSetupCommands = {
  platform: 'macos',
  terminal: 'Terminal',
  install: "bash '/plugin/scripts/install-macos.sh'",
  uninstall: "bash '/plugin/scripts/uninstall-macos.sh'",
  microphoneLauncher: "bash '/plugin/orchestrator/scripts/make-logseq-launcher-macos.sh'",
};

/** `?service=missing` gives the panel the one-click Orchestrator buttons, as on macOS; `&system=linux` those of Linux. */
const serviceState = query.get('service') as OrchestratorServiceSnapshot['state'] | null;
const orchestratorService = createOrchestratorServiceFixture(
  serviceState ?? 'checking',
  query.get('system') === 'linux',
);

const dictation: DictationPort = {
  isInstalled: async () => true,
  prepare: async () => undefined,
  transcribe: async () => '',
  cancel: () => undefined,
};
if (blockedMicrophone) {
  // A stream nobody feeds: every sample is exactly zero.
  navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
}

const skillId = (index: number) => `00000000-0000-4000-8000-0000000005${String(index).padStart(2, '0')}`;
const skillPage: [name: string, description: string][] = [
  ['Meeting notes to tasks', 'Turns rough meeting notes into decisions and tasks'],
  ['Draft reply', 'Writes a short answer to the message I paste'],
  ['Weekly review', 'What got done this week, what is stuck and what is next, with links to the pages'],
  ['Haiku', ''],
  ['Devil’s advocate', 'Argues against my plan and names the weakest point'],
];
/** `skills=none` starts without the page, `skills=app` can't make it either, `skills=failing` can't be read. */
const skillsMode = query.get('skills');
let skillsExist = skillsMode === 'full';
const skills: SkillsPort = {
  list: async () => {
    if (skillsMode === 'failing') throw new Error('Open a graph in Logseq first.');
    return skillsExist
      ? skillPage.map(([name, description], index) => ({ uuid: skillId(index), name, description }))
      : null;
  },
  openPage: () => editorCalls.push('skills page'),
  ...(skillsMode === 'app'
    ? {}
    : {
        add: async ({ name, description }) => {
          if (name === 'Broken') throw new Error('Open a graph in Logseq first.');
          skillsExist = true;
          skillPage.unshift([name, description]);
          editorCalls.push(`add skill ${name}`);
        },
      }),
};

/**
 * MCP servers in memory. A server named "Broken" fails as the Orchestrator would say it, and one named "Linear" wants
 * a sign-in, which ends at the second question about it. `mcp=ended` starts with a sign-in that is over.
 */
let signInChecks = 0;
let mcpServerList: McpServerStatus[] = [
  { id: '1', name: 'Tracker', url: 'https://example.com/mcp', enabled: true, hasToken: true, tools: ['find', 'add'] },
  ...(query.get('mcp') === 'ended'
    ? [
        {
          ...{ id: '3', name: 'Notes', url: 'https://notes.example/mcp', enabled: true, hasToken: true },
          ...{ hasSignIn: true, needsSignIn: true },
        },
      ]
    : []),
];
const signInStep = { id: 's1', url: 'https://sign-in.example/authorize?state=x' };
const mcpServers: McpServersPort = {
  list: async () => mcpServerList,
  add: async ({ name, url, token }) => {
    if (name === 'Broken') throw new Error('The server refused access.');
    if (name === 'Linear') return { servers: mcpServerList, signIn: signInStep };
    mcpServerList = [
      ...mcpServerList,
      { id: '2', name, url, enabled: true, hasToken: Boolean(token), tools: ['echo'] },
    ];
    return { servers: mcpServerList };
  },
  change: async (id, action) => {
    decisions.push({ id, decision: action });
    if (action === 'sign-in') return { servers: mcpServerList, signIn: signInStep };
    if (action === 'remove') mcpServerList = mcpServerList.filter((server) => server.id !== id);
    if (action === 'disable' || action === 'enable') {
      mcpServerList = mcpServerList.map((server) =>
        server.id === id ? { ...server, enabled: action === 'enable' } : server,
      );
    }
    return { servers: mcpServerList };
  },
  signInProgress: async () => {
    signInChecks += 1;
    if (signInChecks < 2) return { state: 'waiting', servers: mcpServerList };
    mcpServerList = [
      ...mcpServerList.map((server) => ({ ...server, needsSignIn: false })),
      { id: '4', name: 'Linear', url: 'https://mcp.linear.app/mcp', enabled: true, hasToken: true, hasSignIn: true },
    ];
    return { state: 'done', servers: mcpServerList };
  },
  cancelSignIn: async (id) => void editorCalls.push(`cancel sign-in ${id}`),
  openLink: (url) => editorCalls.push(`browser ${url}`),
  openSettings: () => editorCalls.push('settings'),
};

/**
 * `projects=none` starts without the page, `projects=app` can't make a project, `projects=failing` can't be read.
 * `chatProject=0` opens a chat that belongs to the first one; the list has no 7.
 */
const projectsMode = query.get('projects');
let projectRule = query.get('projectRule') ?? '';
let projectList =
  projectsMode === 'none'
    ? null
    : ['Garden 2027', 'Logseq AI', 'Move to Lviv'].map((name, index) => ({ uuid: projectId(index), name }));
const listProject = (project: { uuid: string; name: string }, call: string) => {
  projectList = [...(projectList ?? []), project];
  editorCalls.push(`${call} ${project.name}`);
  return project;
};
let appState: ProjectAppState = {
  ...{ isLimited: true, savedChats: 'project' },
  apps: {
    'claude-code': {
      isConnected: false,
      command:
        'claude mcp add logseq-ai --scope local -- node "/Users/me/logseq ai/orchestrator.ts" mcp claude-code --project 1',
    },
    codex: {
      isConnected: false,
      command: 'codex mcp add logseq-ai-1 -- node "/Users/me/logseq ai/orchestrator.ts" mcp codex --project 1',
    },
  },
};
const projectReview: NonNullable<ProjectsPort['review']> = {
  overview: async () => ({
    decisions: [
      {
        ...{ uuid: projectId(20), text: 'No peat in the beds', since: '2026-11-03' },
        ...{ why: 'Peat bogs do not grow back', assumes: 'Compost is enough' },
      },
    ],
    question: { uuid: projectId(21), text: 'Which compost for the tomatoes?' },
    unmarkedPages: query.get('review') === 'private' ? ['Garden 2027 meetings'] : [],
  }),
  markPrivate: async (uuid) => editorCalls.push(`private ${uuid}`),
  newerNotes: async () => [{ uuid: projectId(22), text: 'Compost ran out in one bed', day: '2026-12-02' }],
};
let investigations: InvestigationSummary[] = [
  {
    ...{ uuid: projectId(40), question: 'Why do seedlings die in May?', state: 'stopped' },
    ...{ read: 120, total: 180, findings: 14, model: 'Sonnet 5' },
    problem: 'The model did not keep to the answer format. A larger one usually does.',
  },
];
const changeInvestigation = async (uuid: string, state: InvestigationSummary['state']): Promise<void> => {
  investigations = investigations.map(({ problem: _problem, ...entry }) =>
    entry.uuid === uuid ? { ...entry, state } : entry,
  );
};
const projects: ProjectsPort = {
  ...(query.has('review') ? { review: projectReview } : {}),
  apps: {
    state: async () => appState,
    change: async (_uuid, change) => {
      if (change.action === 'save') {
        const { isLimited = appState.isLimited, savedChats = appState.savedChats } = change;
        appState = { ...appState, isLimited, savedChats };
      } else if (change.action !== 'remove') {
        const connection = { ...appState.apps[change.app], isConnected: change.action === 'connect' };
        appState = { ...appState, apps: { ...appState.apps, [change.app]: connection } };
      }
      return appState;
    },
  },
  investigations: {
    list: async () => investigations,
    estimate: async () => ({ notes: 312, tokens: 184_000 }),
    start: async (_project, { question }) => {
      investigations = [
        { ...{ uuid: projectId(41), question, state: 'running', read: 24, total: 312, findings: 3 }, model: 'Opus 5' },
        ...investigations,
      ];
    },
    stop: async (uuid) => changeInvestigation(uuid, 'stopped'),
    goOn: async (uuid) => changeInvestigation(uuid, 'running'),
  },
  files: {
    markPrivate: async () => undefined,
    generate: async (_project, request) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return {
        journal: projectId(42),
        answer: `${request.prompt} · ${request.choice.model} · ${request.saveChat}\nMeeting date: 2026-11-03 · [[${projectId(42)}]]`,
      };
    },
    notify: (message) => editorCalls.push(message),
    importFile: async (_uuid, { name, text = '' }, apply) => ({
      ...{ name, title: name.replace(/\.\w+$/, ''), page: 'Garden 2027 meetings', removed: 0 },
      ...{ uuid: apply ? projectId(30) : null, added: text.split('\n').length, state: text ? 'new' : 'failed' },
      ...(text
        ? { sample: `- ${name}\n  - ${text}` }
        : { sample: '', error: `“${name}” has no text that can be imported.` }),
    }),
  },
  list: async () => {
    if (projectsMode === 'failing') throw new Error('Open a graph in Logseq first.');
    return projectList;
  },
  openProject: (uuid) => editorCalls.push(`project ${uuid}`),
  ...(projectsMode === 'app'
    ? {}
    : {
        instructions: {
          read: async () => projectRule,
          save: async (uuid, text) => {
            projectRule = text;
            editorCalls.push(`instructions ${uuid} ${text}`);
          },
        },
        edit: {
          create: async (name) => {
            if (name.includes('/')) throw new Error('The name can’t have / # [ or ] in it.');
            return listProject({ uuid: projectId(9), name }, 'create project');
          },
          candidate: async () => {
            if (query.has('holdCandidate')) {
              await new Promise<void>((resolve) =>
                window.addEventListener('candidateReady', () => resolve(), { once: true }),
              );
            }
            return {
              uuid: projectId(8),
              name: query.get('candidateName') ?? 'Shed notes',
              hasInstructions: !query.has('noInstructions'),
            };
          },
          remove: async ({ name }) => {
            projectList = (projectList ?? []).filter((project) => project.name !== name);
            editorCalls.push(`remove project ${name}`);
          },
          adopt: async ({ uuid, name }) => listProject({ uuid, name }, 'adopt project'),
        },
      }),
};

const panel = new Panel(mount, {
  archivePreference: {
    read: () => query.get('deleteArchive') ?? undefined,
    save: (value) => {
      document.documentElement.dataset.archiveChoice = String(value);
    },
  },
  doc: document,
  orchestrator: fakeOrchestrator,
  showsGraph: async (name) => name === query.get('graph'),
  orchestratorSetup,
  orchestratorControls: serviceState ? orchestratorService.controls : undefined,
  orchestratorProbe: async () => ({ state: 'online', url: 'http://127.0.0.1:47615' }),
  prepareSearch: () => (document.documentElement.dataset.searchPrepared = 'yes'),
  editor,
  prefs,
  pluginEngine: fakePluginEngine as unknown as PluginEngineChatClient,
  ...(blockedMicrophone ? { dictation } : {}),
  ...(skillsMode ? { skills } : {}),
  ...(query.has('mcp') ? { mcpServers } : {}),
  ...(projectsMode ? { projects } : {}),
  onClose: () => undefined,
});
if (new URLSearchParams(location.search).has('memoryReview')) {
  let pending = true;
  const popup = new Suggestions({
    doc: document,
    client: () => ({
      memorySuggestions: async () =>
        pending
          ? [
              {
                graph: 'AI Sandbox',
                kind: 'update',
                id: 'm',
                before: 'Tea',
                after: 'Green tea',
                local: true,
                topic: 'Drinks',
              },
            ]
          : [],
      decideMemory: async (_id, decision) => {
        document.documentElement.dataset.memoryDecision = decision;
        pending = false;
      },
    }),
    showsGraph: async () => true,
    badge: (count, open) => panel.memoryBadge(count, open),
  });
  void popup.refresh();
}
panel.setCurrentPage({ uuid: 'fixture-page', title: 'Thursday, Nov 5th, 2026', kind: 'page', isJournal: true });
void panel.start().then(async () => {
  // A new tab intentionally loads asynchronously. Do not let a screenshot race the empty-state
  // render just because Panel.start() itself has completed.
  const ready = (): void => {
    const selector =
      fixture === 'empty' ? '.lsai-empty' : fixture === 'review' || fixture === 'banned' ? '.lsai-card' : '.lsai-view';
    if (!root.querySelector(selector)) {
      window.requestAnimationFrame(ready);
      return;
    }
    if (fixture === 'cancelling') {
      // Stop only exists for a running reply, so press it once the chat has loaded.
      const stop = root.querySelector<HTMLButtonElement>('.lsai-stop');
      if (!stop || stop.hidden) {
        window.requestAnimationFrame(ready);
        return;
      }
      stop.click();
    }
    window.requestAnimationFrame(() => {
      document.documentElement.dataset.uiReady = 'true';
    });
  };
  ready();
});

declare global {
  interface Window {
    __lsaiFixture?: {
      panel: Panel;
      continueChats: ContinueStatus[];
      dispatch: (raw: unknown) => void;
      decisions: typeof decisions;
      shareAnswers: typeof shareAnswers;
      convertPdfs: typeof convertPdfs;
      sentTurns: typeof sentTurns;
      jobCalls: typeof jobCalls;
      branches: typeof branches;
      launcherSetUps: typeof launcherSetUps;
      inspectPanelMount: () => {
        initial: { parent: string; className: string; role: string | null; label: string | null; size: string };
        hidden: { className: string; pageOpenRight: boolean };
        top: { parent: string; className: string; size: string };
        destroyed: { parent: string | null; pageOpenRight: boolean; pageSize: string };
      };
      serviceActions: string[];
      finishService: (change: Partial<OrchestratorServiceSnapshot>) => void;
      openOrchestratorServiceCard: () => void;
      openApiKeyCard: (scenario: ApiKeyCardScenario) => void;
      answerApiKeyList: () => Promise<void>;
      openMcpServerCard: (hasOrchestrator: boolean) => void;
      openConnectedAppsCard: (hasOrchestrator: boolean) => void;
      connectedApps?: ConnectedAppsFixture;
      openSystemPromptCard: (start?: Partial<SystemPromptFixture>) => void;
      systemPrompt?: SystemPromptFixture;
      openNativeModelCard: () => void;
      showNativeModelState: (state: NativeModelCardState) => void;
      openPrivacyCard: (scenario: PrivacyCardScenario) => void;
      privacySaves: unknown[];
      inspectSettingsSection: () => Promise<SettingsSectionInspection>;
      showMarkdown: (
        markdown: string,
        sources?: { uuid: string; label: string }[],
        imagePreferences?: { chatId: string; allowInternetImages: boolean },
      ) => void;
      showGraphics: () => void;
      editorCalls: string[];
      openInbox: () => Promise<void>;
      inboxEvents: string[];
      openApprovalCards: () => void;
      approvalCardEvent: (type: string, data: Record<string, unknown>) => boolean;
      approvalCardCalls: { applyWaiting: () => boolean; drop: (id: string) => void };
      approvalCardLog: string[];
    };
  }
}

function inspectPanelMount(): {
  initial: { parent: string; className: string; role: string | null; label: string | null; size: string };
  hidden: { className: string; pageOpenRight: boolean };
  top: { parent: string; className: string; size: string };
  destroyed: { parent: string | null; pageOpenRight: boolean; pageSize: string };
} {
  const testDocument = document.implementation.createHTMLDocument('Panel mount fixture');
  const container = testDocument.createElement('div');
  container.id = 'app-container';
  testDocument.body.appendChild(container);
  const mount = mountPanel(testDocument, { side: 'right', size: 320, onResize: () => undefined });
  const initial = {
    parent: mount.root.parentElement?.id ?? '',
    className: mount.root.className,
    role: mount.root.getAttribute('role'),
    label: mount.root.getAttribute('aria-label'),
    size: mount.root.style.getPropertyValue(PANEL_MOUNT_STYLE.size),
  };
  mount.setVisible(false);
  const hidden = {
    className: mount.root.className,
    pageOpenRight: testDocument.documentElement.classList.contains(PANEL_MOUNT_CLASS.openRight),
  };
  mount.setSide('top', 410);
  const top = {
    parent: mount.root.parentElement?.tagName ?? '',
    className: mount.root.className,
    size: mount.root.style.getPropertyValue(PANEL_MOUNT_STYLE.size),
  };
  mount.destroy();
  return {
    initial,
    hidden,
    top,
    destroyed: {
      parent: mount.root.parentElement?.tagName ?? null,
      pageOpenRight: testDocument.documentElement.classList.contains(PANEL_MOUNT_CLASS.openRight),
      pageSize: testDocument.documentElement.style.getPropertyValue(PANEL_MOUNT_STYLE.pageOffset),
    },
  };
}

function openOrchestratorServiceCard(): void {
  const card = new OrchestratorServiceCard({
    doc: document,
    service: orchestratorService.controls,
    look: 'settings',
    openErrorLogs: () => {
      document.documentElement.dataset.openedLogs = 'yes';
    },
  });
  card.root.dataset.fixture = 'orchestrator-service-card';
  document.body.append(card.root);
}

/**
 * The API-keys card from Logseq's settings page. `saved` lists one key that is set and one that is not; Save
 * and Remove succeed. `failing` lists the same keys, but Save and Remove fail. `waiting` lists them once
 * `answerApiKeyList` is called. The others fail the list call.
 */
type ApiKeyCardScenario =
  | 'no-orchestrator'
  | 'saved'
  | 'failing'
  | 'waiting'
  | 'unencrypted'
  | 'outdated-orchestrator'
  | 'offline-orchestrator';

/** Shared by the cards a test opens one after another, as on the real settings page. */
const knownApiKeys: KnownApiKeys = { current: [] };
let sendApiKeyList: () => void = () => undefined;

async function answerApiKeyList(): Promise<void> {
  sendApiKeyList();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const apiKeys: ApiKeyStatus[] = (
  [
    ['anthropic', 'Anthropic', 'https://console.anthropic.com/settings/keys', true],
    ['openai', 'OpenAI', 'https://platform.openai.com/api-keys', false],
  ] as const
).map(([id, name, keysPage, set]) => ({ id, label: name, keysPage, set }));

function apiKeyListFor(scenario: ApiKeyCardScenario): (() => Promise<ApiKeyStatus[]>) | null {
  if (scenario === 'no-orchestrator') return null;
  if (scenario === 'outdated-orchestrator') return async () => Promise.reject(new Error('404 Not found'));
  if (scenario === 'offline-orchestrator') return async () => Promise.reject(new TypeError('Failed to fetch'));
  if (scenario === 'waiting') {
    return async () =>
      new Promise((resolve) => {
        sendApiKeyList = () => resolve(structuredClone(apiKeys));
      });
  }
  return async () => apiKeys;
}

function openApiKeyCard(scenario: ApiKeyCardScenario): void {
  const isFailing = scenario === 'failing';
  const options: ApiKeySettingsOptions = {
    list: apiKeyListFor(scenario),
    save: async (id) =>
      isFailing
        ? Promise.reject(new Error('The Keychain is locked.'))
        : apiKeys.map((key) => (key.id === id ? { ...key, set: true, unencrypted: scenario === 'unencrypted' } : key)),
    remove: async (id) =>
      isFailing ? Promise.reject(new Error('')) : apiKeys.map((key) => (key.id === id ? { ...key, set: false } : key)),
    openLink: (url) => decisions.push({ id: url, decision: 'open-link' }),
  };
  const card = new ApiKeyCard(document, options, knownApiKeys);
  card.root.dataset.fixture = 'api-key-card';
  document.querySelector('[data-fixture="api-key-card"]')?.remove();
  document.body.append(card.root);
}

/** The MCP servers card over an in-memory list. */
function openMcpServerCard(hasOrchestrator: boolean): void {
  const card = new McpServerCard(document, {
    list: hasOrchestrator ? mcpServers.list : null,
    change: async (id, action) => (await mcpServers.change(id, action)).servers,
  });
  card.root.dataset.fixture = 'mcp-server-card';
  document.querySelector('[data-fixture="mcp-server-card"]')?.remove();
  document.body.append(card.root);
}

/** The browser-local models card: the chat-model checklist and the note-search index. */
type NativeModelCardState = {
  rag: NativeModelStatus['rag'];
  models: Record<string, LocalModelState>;
};

const nativeModelListeners = {
  status: new Set<(status: NativeModelStatus) => void>(),
  models: new Set<(states: ReadonlyMap<string, LocalModelState>) => void>(),
};

function openNativeModelCard(): void {
  const record = (decision: string) => (id: string) => decisions.push({ id, decision });
  const models = ['missing', 'installed', 'partial', 'installing', 'removing', 'error'].map((id, index) => ({
    id: `fixture/${id}-model`,
    label: `Model ${id}`,
    note: `Note ${index}`,
    bytes: (index + 1) * 700_000_000,
  }));
  const options = {
    subscribe: (listener: (status: NativeModelStatus) => void) => {
      nativeModelListeners.status.add(listener);
      return () => nativeModelListeners.status.delete(listener);
    },
    pieceSize: undefined,
    savePieceSize: (size: number) => record('pieceSize')(String(size)),
    buildRag: async () => {
      decisions.push({ id: 'rag', decision: 'build' });
    },
    reinstallRag: async () => {
      decisions.push({ id: 'rag', decision: 'reinstall' });
    },
    subscribeModels: (listener: (states: ReadonlyMap<string, LocalModelState>) => void) => {
      nativeModelListeners.models.add(listener);
      return () => nativeModelListeners.models.delete(listener);
    },
    install: record('install'),
    cancel: record('cancel'),
    remove: record('remove'),
  };
  const host = document.createElement('div');
  host.dataset.fixture = 'native-model-card';
  host.append(
    new ModelChecklist(document, options, { models, credits: 'Fixture credits.' }).root,
    new NoteSearchCard(document, options).root,
  );
  document.querySelector('[data-fixture="native-model-card"]')?.remove();
  document.body.append(host);
}

function showNativeModelState(state: NativeModelCardState): void {
  const status: NativeModelStatus = { chat: state.rag, rag: state.rag };
  nativeModelListeners.status.forEach((listener) => listener(status));
  const models = new Map(Object.entries(state.models).map(([id, value]) => [`fixture/${id}-model`, value]));
  nativeModelListeners.models.forEach((listener) => listener(models));
}

/**
 * The privacy-rules card for the graph "Demo", over an in-memory policy. `save-fails` and `graph-changed`
 * load normally, then fail every save: the first with a blank error, the second because the active graph moved on.
 */
type PrivacyCardScenario = 'loaded' | 'private-off' | 'load-fails' | 'save-fails' | 'graph-changed';

const privacySaves: unknown[] = [];

function openPrivacyCard(scenario: PrivacyCardScenario): void {
  let snapshot: PluginPrivacySnapshot = {
    version: 3,
    graph: 'Demo',
    updatedAt: now,
    staticRules: { deny: ['#secret'], allow: [] },
    pills: {
      local: scenario === 'private-off' ? ['#journal'] : ['#private', '#journal'],
      cloud: ['work'],
      none: [],
    },
    bannedWords: ['password'],
  };
  const card = new NativePrivacySettings(document, 'Demo', {
    activeGraph: async () => (scenario === 'graph-changed' ? 'Other' : 'Demo'),
    loadPolicy: async () =>
      scenario === 'load-fails' ? Promise.reject(new Error('Plugin storage is unavailable.')) : snapshot,
    updatePolicy: async (_graph, update) => {
      if (scenario === 'save-fails') throw new Error(' ');
      const edited = await update(snapshot);
      privacySaves.push(edited);
      snapshot = { ...snapshot, ...edited, updatedAt: snapshot.updatedAt + 1 };
      return snapshot;
    },
  });
  card.root.dataset.fixture = 'privacy-card';
  document.querySelector('[data-fixture="privacy-card"]')?.remove();
  document.body.append(card.root);
}

/** Where the watched card is after each step: shown for which graph, and how many cards were destroyed. */
type SettingsSectionStep = { shownFor: string | null; isAfterHeading: boolean; destroyed: number };
type SettingsSectionInspection = Record<
  'opened' | 'rerendered' | 'closed' | 'graphChanged' | 'noGraph' | 'stopped',
  SettingsSectionStep
>;

async function inspectSettingsSection(): Promise<SettingsSectionInspection> {
  const testDocument = document.implementation.createHTMLDocument('Settings section fixture');
  const page = testDocument.createElement('div');
  page.className = 'cp__plugins-settings-inner';
  testDocument.body.append(page);
  const addHeading = (): HTMLElement => {
    const heading = testDocument.createElement('div');
    heading.dataset.key = 'headingFixture';
    page.append(heading);
    return heading;
  };
  let heading = addHeading();
  let graph: string | null = 'Demo';
  let destroyed = 0;
  const section = watchSettingsSection({
    doc: testDocument,
    headingKey: 'headingFixture',
    identity: async () => graph,
    create: (shownGraph) => {
      const root = testDocument.createElement('section');
      root.dataset.graph = shownGraph;
      return {
        root,
        destroy: () => {
          destroyed += 1;
        },
      };
    },
  });
  const nextFrame = async (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const step = (): SettingsSectionStep => {
    const card = page.querySelector('section');
    return {
      shownFor: card?.dataset.graph ?? null,
      isAfterHeading: card !== null && heading.nextElementSibling === card,
      destroyed,
    };
  };
  await nextFrame();
  const opened = step();
  // Logseq re-renders the settings page: our card and the old heading are gone, a new heading appears.
  page.replaceChildren();
  heading = addHeading();
  await nextFrame();
  const rerendered = step();
  page.remove();
  await nextFrame();
  const closed = step();
  testDocument.body.append(page);
  await nextFrame();
  graph = 'Other';
  section.remount();
  await nextFrame();
  const graphChanged = step();
  graph = null;
  section.remount();
  await nextFrame();
  const noGraph = step();
  graph = 'Demo';
  section.remount();
  await nextFrame();
  // A plugin reload: Logseq re-renders the page, which queues a check, and the plugin stops before that frame.
  page.append(testDocument.createElement('p'));
  await Promise.resolve();
  section.stop();
  await nextFrame();
  return { opened, rerendered, closed, graphChanged, noGraph, stopped: step() };
}

function showFixture(name: string, children: Node[]): void {
  document.querySelector(`[data-fixture="${name}"]`)?.remove();
  const container = document.createElement('div');
  container.dataset.fixture = name;
  container.append(...children);
  document.body.append(container);
}

/** Model output rendered the way chat messages render it. */
function showMarkdown(
  markdown: string,
  sources?: { uuid: string; label: string }[],
  imagePreferences?: { chatId: string; allowInternetImages: boolean },
): void {
  showFixture('markdown', [renderMarkdown({ doc: document, editor, sources, imagePreferences }, markdown)]);
}

/** The shared SVG graphics: two icons and the context ring at empty, filling and full. */
function showGraphics(): void {
  showFixture('graphics', [
    icon(document, 'plus'),
    icon(document, 'close', 12),
    contextRing(document, null),
    contextRing(document, { used: 60, window: 100 }, 18),
    contextRing(document, { used: 95, window: 100 }),
  ]);
}

/** One @ai request in each state the Inbox shows, plus an old-style card and a failing decision. */
const inboxJob = (id: string, state: Job['state'], extra: Partial<Job> = {}): Job => ({
  id,
  block: `00000000-0000-4000-8000-0000000002${id.slice(-2)}`,
  page: 'Inbox page',
  text: `  Request   ${id}\n  with spacing `,
  state,
  ...extra,
});

const inboxJobs: Job[] = [
  inboxJob('job-01', 'queued', { chatId: 'chat-q' }),
  inboxJob('job-02', 'working', { chatId: 'chat-w' }),
  inboxJob('job-03', 'applying'),
  inboxJob('job-04', 'backlog', { page: '' }),
  inboxJob('job-05', 'failed', { note: 'The model stopped early.' }),
  inboxJob('job-06', 'draft', {
    chatId: 'chat-d',
    reply: 'A **draft** reply with [[Some page]].',
    warnings: ['It mentions a hidden page.', 'It is long.'],
  }),
  inboxJob('job-07', 'draft', { reply: 'A failing draft.' }),
  inboxJob('job-08', 'working', { chatId: 'chat-c', card: { ...approval, id: 'inbox-card' } }),
];

/** What the Inbox asked of the panel: list changes, collapsing, chats to open. */
const inboxEvents: string[] = [];

async function openInbox(): Promise<void> {
  let jobs = inboxJobs;
  let unavailable = false;
  const inboxOrchestrator = {
    inbox: async () => {
      if (unavailable) throw new Error('Offline');
      return jobs;
    },
    decideInbox: async (id: string, decision: string) => {
      decisions.push({ id, decision });
      if (id === 'job-07') throw new Error('The Orchestrator could not save the reply.');
      jobs = jobs.filter((job) => job.id !== id);
      return jobs;
    },
    decide: async () => ({ ok: true }),
  } as unknown as OrchestratorClient;
  const inbox = new Inbox({
    doc: document,
    orchestrator: () => inboxOrchestrator,
    editor,
    openChat: (id) => inboxEvents.push(`open ${id}`),
    onChange: () => inboxEvents.push('changed'),
    onWarning: (message) => inboxEvents.push(message),
    closed: () => false,
    setClosed: (closed) => inboxEvents.push(`closed ${String(closed)}`),
  });
  inbox.root.dataset.fixture = 'inbox';
  document.querySelector('[data-fixture="inbox"]')?.remove();
  document.body.append(inbox.root);
  await inbox.refresh();
  if (query.has('failRefresh')) {
    unavailable = true;
    await inbox.refresh();
  }
}

/** Every card kind in two groups: what each shows, how it answers, and how each outcome reads. */
const approvalCardLog: string[] = [];
let approvalCards: ChangeCards | null = null;
let approvalCardHost: HTMLElement | null = null;

const card = (id: string, title: string, extra: Partial<ApprovalView> = {}): ApprovalView => ({
  ...approval,
  ...extra,
  id,
  title,
});
const textBody = (kind: 'blocks' | 'remove' | 'text', text: string): ApprovalView['body'] => ({ kind, text });
const bannedItem = (id: string, text: string, matches: string[]) => ({ id, text, matches });

const approvalCardViews: [group: 'first' | 'second', view: ApprovalView][] = [
  ['first', card('card-diff', approval.title)],
  [
    'first',
    card('card-batch', 'Update 2 blocks', {
      body: {
        kind: 'diffs',
        items: [
          { before: 'one', after: 'one!' },
          { before: 'two', after: 'two!' },
        ],
      },
      warnings: [],
    }),
  ],
  [
    'first',
    card('card-blocks', 'Add 3 blocks', {
      tool: 'add_blocks',
      body: textBody('blocks', '- first\n  - nested\n      - deeper\nplain line'),
      alwaysAsk: true,
    }),
  ],
  ['first', card('card-remove', 'Delete 1 block', { tool: 'remove_blocks', body: textBody('remove', '- old') })],
  ['first', card('card-text', 'Rename a page', { tool: 'rename_page', body: textBody('text', 'Old → New') })],
  [
    'second',
    card('card-consult', 'Ask the cloud model', {
      tool: 'consult_cloud',
      body: textBody('text', 'What is the capital of Ukraine?'),
      warnings: [],
    }),
  ],
  [
    'second',
    card('card-banned-one', 'Review 1 block with banned words', {
      ...bannedApproval,
      body: { kind: 'banned', items: [bannedItem('b0', '- bank', ['bank'])] },
    }),
  ],
  ['second', { ...bannedApproval, id: 'card-banned-two' }],
  [
    'second',
    card('card-auto', 'Delete 2 pages', {
      tool: 'remove_pages',
      body: textBody('remove', '- A\n- B'),
      auto: true,
      graceMs: 3000,
    }),
  ],
  [
    'second',
    card('card-memory', 'Remember', {
      tool: 'remember',
      body: textBody('text', 'Likes short answers'),
      warnings: [],
      auto: true,
      undoable: true,
    }),
  ],
  ['second', card('card-fail', 'Update a failing block', { warnings: [] })],
];

function openApprovalCards(): void {
  const host = document.createElement('div');
  host.dataset.fixture = 'approval-cards';
  const groups = { first: document.createElement('div'), second: document.createElement('div') };
  host.append(groups.first, groups.second);
  document.querySelector('[data-fixture="approval-cards"]')?.remove();
  document.body.append(host);
  approvalCardHost = host;
  const cardsOrchestrator = {
    decide: async (id: string, decision: string, { note, accepted }: CardAnswer = {}) => {
      decisions.push({ id, decision, ...(note === undefined ? {} : { note }), ...(accepted ? { accepted } : {}) });
      if (id === 'card-fail') throw new Error('The Orchestrator went away.');
      return { ok: true };
    },
    undoChange: async (id: string) => {
      undoCount += 1;
      if (undoCount === 1) throw new Error('This memory was changed since.');
      decisions.push({ id, decision: 'undo' });
      return { ok: true };
    },
  } as unknown as OrchestratorClient;
  let undoCount = 0;
  approvalCards = new ChangeCards({
    doc: document,
    orchestrator: () => cardsOrchestrator,
    onChange: () => approvalCardLog.push('changed'),
    onPendingChange: (pending) =>
      approvalCardLog.push(
        pending.map((item) => `${item.id}:${item.kind}:${item.state}:${String(item.reviewable)}`).join(','),
      ),
    dismissFinished: true,
  });
  for (const [group, view] of approvalCardViews) approvalCards.show(view, groups[group]);
}

function approvalCardEvent(type: string, data: Record<string, unknown>): boolean {
  const host = approvalCardHost;
  const checked = parseOrchestratorEvent({ seq: 1, epoch, type, ts: now, turnId: 'fixture-turn', data });
  if (!checked || !approvalCards || !host) return false;
  return approvalCards.onEvent(checked, () => host);
}

const approvalCardCalls = {
  applyWaiting: () => approvalCards?.applyWaiting() ?? false,
  drop: (id: string) => approvalCards?.removeFinished(id),
};

window.__lsaiFixture = {
  panel,
  continueChats: [],
  dispatch: (raw) => {
    // A fixture event takes the panel's real path: checked at the boundary, then delivered.
    const checked = parseOrchestratorEvent(raw);
    if (!checked) return;

    const placed = inOrder(checked);
    listeners.forEach((listener) => listener(placed));
  },
  decisions,
  shareAnswers,
  convertPdfs,
  sentTurns,
  jobCalls,
  branches,
  inspectPanelMount,
  serviceActions: orchestratorService.actions,
  finishService: (change) => orchestratorService.show({ running: null, ...change }),
  openOrchestratorServiceCard,
  openApiKeyCard,
  answerApiKeyList,
  openMcpServerCard,
  openConnectedAppsCard: (hasOrchestrator) => {
    if (window.__lsaiFixture) window.__lsaiFixture.connectedApps = openConnectedAppsCard(hasOrchestrator);
  },
  openSystemPromptCard: (start) => {
    if (window.__lsaiFixture) window.__lsaiFixture.systemPrompt = openSystemPromptCard(start);
  },
  openNativeModelCard,
  showNativeModelState,
  openPrivacyCard,
  privacySaves,
  inspectSettingsSection,
  showMarkdown,
  showGraphics,
  editorCalls,
  launcherSetUps,
  openInbox,
  inboxEvents,
  openApprovalCards,
  approvalCardEvent,
  approvalCardCalls,
  approvalCardLog,
};

if (query.has('appShortcut')) {
  const host = document.createElement('section');
  host.dataset.fixture = 'app-shortcut';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:white';
  host.className = 'cp__plugins-settings-inner';
  for (const key of ['headingHelperApp', 'headingKeys', 'headingAppearance', 'headingWorker']) {
    const heading = document.createElement('div');
    heading.dataset.key = key;
    host.append(heading);
  }
  document.body.append(host);
  let settings = DEFAULT_HELPER_SETTINGS;
  const client = {
    helperStatus: async () => ({
      supported: true,
      installed: true,
      progress: null,
      run: { running: true, report: null },
      settings,
    }),
    saveHelperSettings: async (change: typeof settings) => {
      host.dataset.saved = `${change.shortcut} ${change.voiceShortcut}`;
      host.dataset.combination = String(change.shortcutCombination);
      settings = change;
      return settings;
    },
  } as unknown as OrchestratorClient;
  watchMentionPrompt(
    document,
    () => host.dataset.mention || MENTION_PROMPT,
    (text) => {
      host.dataset.mention = text;
    },
  );
  watchHelperAppSettings({ doc: document, orchestrator: () => client });
  watchKeyboardSettings({
    ...{ doc: document, orchestrator: () => client, prefs },
    saveKey: (setting, text) => {
      host.dataset.savedKey = `${setting}=${text}`;
    },
  });
}

if (query.has('forget')) {
  const host = document.querySelector<HTMLElement>('#lsai-panel');
  const preview = {
    ...{ text: 'Use red for every draft', children: 1, suggestions: 1, findings: 0 },
    copies: [
      { id: 'chat:1', kind: 'chat' as const, title: 'Colors' },
      { id: 'refused', kind: 'refused' as const },
    ],
  };
  const forget = async (uuid: string, copies: readonly string[]) => editorCalls.push(`forget ${uuid} ${copies.join()}`);
  if (host) openForgetDialog({ doc: document, host, uuid: 'n1', port: { preview: async () => preview, forget } });
}

if (query.has('terms')) {
  const host = document.querySelector<HTMLElement>('#lsai-panel');
  const { dataset } = document.documentElement;
  const environment = { pluginVersion: '1', panelVersion: '1', logseqVersion: null, platform: 'test' };
  const setItem = async (_key: string, record: string) => {
    if (query.get('terms') === 'unsaved') throw new Error('disk full');

    dataset.termsRecord = record;
  };
  if (host) {
    void askForTerms({
      doc: document,
      host,
      ...(query.get('terms') === 'app'
        ? {
            onClose: () => (dataset.termsHidden = 'yes'),
            saveAcceptance: async () => setItem('', 'app'),
          }
        : {
            environment: async () => environment,
            storage: { getItem: async () => null, hasItem: async () => false, setItem },
            onDelete: () => (dataset.termsDeleted = 'yes'),
          }),
      openLink: (url) => (dataset.termsLink = url),
      onSaveFailed: () => (dataset.termsUnsaved = 'yes'),
    }).then(() => {
      mount.destroy();
      dataset.termsAccepted = 'yes';
    });
  }
}

if (query.has('unsaved')) {
  const chats = [{ id: 'first', graph: 'AI Sandbox', title: 'Plans' }];
  if (query.has('batch')) chats.push({ id: 'second', graph: 'AI Sandbox', title: 'Trips' });
  showUnsavedChats(document, {
    message: chatNotSavedMessage({ count: chats.length, removed: 0, title: 'Plans' }),
    chats,
    signal: new AbortController().signal,
    review: async ({ id }) => {
      document.documentElement.dataset.reviewChat = id;
      if (query.has('failed')) throw new Error('Reopen the original graph to save this chat.');
      return 2;
    },
  });
}
