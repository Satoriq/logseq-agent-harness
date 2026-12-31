import { plural } from '../../../core/src/shared/text-format.ts';
import type { CodexSource } from '../contracts/plugin-contracts';

export const ENGINE_CONTROL_INSTANCE_KEY = 'engine-controls';

export const ENGINE_CONTROL_CLASS = {
  wrapper: 'lsai-engine-modal-wrap',
  dialog: 'lsai-engine-modal',
  body: 'lsai-engine-body',
  summary: 'lsai-engine-summary',
  row: 'lsai-engine-row',
  codexSection: 'lsai-engine-row lsai-engine-codex',
  words: 'lsai-engine-words',
  status: 'lsai-engine-status',
  choices: 'lsai-engine-choices',
  choice: 'lsai-engine-choice',
  choiceLabel: 'lsai-engine-choice-label',
  choiceNote: 'lsai-engine-choice-note',
  install: 'lsai-engine-install',
  command: 'lsai-engine-command',
  code: 'lsai-code',
  actionButton: 'lsai-btn2',
  copyButton: 'lsai-btn2 lsai-engine-copy',
} as const;

export const CODEX_LOGIN_TEXT = {
  chatgpt: 'Signed in',
  'api-key': 'Signed in · API key',
  'signed-out': 'Signed out',
  unknown: 'Sign-in unknown',
} as const;

export const ENGINE_CONTROL_ROLE = { radioGroup: 'radiogroup', radio: 'radio' } as const;

export const ENGINE_CONTROL_LIMIT = {
  refreshHealthTimeoutMs: 3_000,
  restartHealthTimeoutMs: 1_000,
  restartPollIntervalMs: 500,
  restartPollAttempts: 8,
  copiedLabelMs: 1_200,
  ollamaModelNamesShown: 3,
} as const;

export const CODEX_SOURCES = ['extension', 'cli'] as const satisfies readonly CodexSource[];

export const CODEX_SOURCE_LABEL: Readonly<Record<CodexSource, string>> = {
  extension: 'ChatGPT extension',
  cli: 'Standalone CLI',
};

/** How the "program missing" message names each source. */
const CODEX_MISSING_PROGRAM: Readonly<Record<CodexSource, string>> = {
  extension: 'ChatGPT extension',
  cli: 'standalone Codex CLI',
};

export const ENGINE_CONTROL_STATUS = {
  checking: 'Checking',
  notConfigured: 'Not configured',
  connected: 'Connected',
  unavailable: 'Unavailable',
  offline: 'Offline',
  unknown: 'Unknown',
  ready: 'Ready',
  preparing: 'Preparing',
  notLoaded: 'Not loaded',
  programMissing: 'Program missing',
} as const;

export const ENGINE_CONTROL_TEXT = {
  dialogLabel: 'Engine status and controls',
  title: 'Engine',
  close: 'Close engine controls',
  summary: (engine: string): string =>
    `Current chat engine: ${engine}. Pick any available model from the single Model menu; this panel only shows engine status and controls.`,
  refresh: 'Refresh status',
  refreshHint: 'Check all available engine connections again',
  actionHint: (rowName: string, actionLabel: string): string => `${rowName}: ${actionLabel}`,

  nativeName: 'Browser-local Hugging Face',
  ollamaName: 'Ollama connection',
  orchestratorName: 'Orchestrator service',
  claudeName: 'Claude',
  chatGptApp: 'ChatGPT app',
  codexName: 'Codex',
  claudeDesktop: 'Claude Desktop',
  otherInstallation: 'Other installation',
  claudeChoicesLabel: 'Which Claude the Orchestrator runs',
  claudeSwitch: 'Switch Claude source',
  signInUnknown: 'Sign-in unknown',
  signedOut: 'Signed out',
  signedIn: (plan: string): string => `Signed in${plan === '' ? '' : ` · ${plan}`}`,

  restartModel: 'Restart model',
  restartOrchestrator: 'Restart Orchestrator',

  defaultNativeModel: 'the default browser-local model',
  nativeReady: (model: string): string => `${model} is loaded in this Logseq session.`,
  nativePreparing: (model: string): string => `Downloading or preparing ${model} in the browser worker.`,
  nativeNotLoaded: 'Install models in Logseq AI settings, then choose one from the Model menu.',
  nativeUnavailable: 'Browser-local Hugging Face is unavailable for this graph.',

  orchestratorChecking: 'Checking…',
  orchestratorNotConfigured: 'Orchestrator is not configured for this plugin.',
  viaOrchestratorChecking: 'Checking through Orchestrator…',
  requiresOrchestrator: 'Requires a configured Orchestrator.',
  orchestratorRunningVersion: 'running',
  orchestratorConnected: (version: string): string =>
    `Orchestrator ${version} is available. Its Ollama and CLI models appear in the same Model menu.`,
  ollamaModels: (count: number, names: string): string =>
    `${count} local ${plural(count, 'model')} via Orchestrator${names === '' ? '.' : `: ${names}.`}`,
  ollamaMissing: 'Orchestrator did not report a usable Ollama connection.',
  claudeMissing: 'Orchestrator did not report Claude Code.',
  listSeparator: ' · ',
  orchestratorOffline: 'Orchestrator did not answer its health check.',
  ollamaOffline: 'Orchestrator is offline, so Ollama cannot be checked here.',
  cliOffline: 'Orchestrator is offline, so CLI services cannot be checked here.',

  unknownError: 'unknown error',
  orchestratorMissingError: 'Orchestrator is not configured.',
  refreshFailed: (message: string): string => `Could not refresh Orchestrator status: ${message}`,
  actionRunning: (label: string): string => `${label}…`,
  actionFinished: (label: string): string => `${label} finished.`,
  actionFailed: (label: string, message: string): string => `Could not ${label.toLowerCase()}: ${message}`,
  codexSwitchFailed: (message: string): string => `Could not switch Codex: ${message}`,

  codexUnknownSource: 'This Orchestrator does not say where Codex comes from. Restart it after updating.',
  codexPicked: (path: string): string => `Your choice: ${path}`,
  codexPickedAutomatically: (path: string): string => `Picked automatically: ${path}`,
  codexProgramMissing: (source: CodexSource): string =>
    `Codex is set up but its program is missing: no ${CODEX_MISSING_PROGRAM[source] ?? 'selected Codex program'} was found.`,
  codexChoicesLabel: 'Which Codex the Orchestrator runs',
  codexFound: 'Found',
  codexFoundVersion: (version: string): string => `Found, ${version}`,
  codexNotFound: 'Not found',
  codexRun: (path: string): string => `Run ${path}`,
  codexAbsent: (source: CodexSource): string =>
    `No ${(CODEX_SOURCE_LABEL[source] ?? 'selected program').toLowerCase()} on this computer`,
  codexInstall:
    'No standalone Codex CLI was found. To install it, run one of these in a terminal, then press Refresh status:',
  copy: 'Copy',
  copied: 'Copied',
  copyHint: (command: string): string => `Copy “${command}”`,
} as const;
