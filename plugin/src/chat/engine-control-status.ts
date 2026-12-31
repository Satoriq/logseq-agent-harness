import type { ClaudeSource, ClaudeStatus, ExtraSource } from '../../../core/src/contracts/orchestrator-api';
import type { CodexSource, CodexStatus, ProviderInfo } from '../contracts/plugin-contracts';
import type { StatusMessage } from '../shared/dom/status-line.ts';
import {
  CODEX_LOGIN_TEXT,
  CODEX_SOURCE_LABEL,
  CODEX_SOURCES,
  ENGINE_CONTROL_LIMIT,
  ENGINE_CONTROL_STATUS,
  ENGINE_CONTROL_TEXT,
} from './engine-control-dialog-constants.ts';

export type NativeModelState = 'unavailable' | 'not-prepared' | 'preparing' | 'ready';

/** One runtime's short status word and its explanation. */
export type RuntimeStatus = { status: string; detail: string; isMissing?: boolean };

/** The runtimes the Orchestrator serves, as the dialog last saw them. */
export type OrchestratorRuntimes = { orchestrator: RuntimeStatus; ollama: RuntimeStatus; claude: RuntimeStatus };

/** What the Orchestrator said about Codex: nothing yet, nothing at all (an older Orchestrator), or its status. */
export type CodexState = { kind: 'checking' } | { kind: 'unreported' } | { kind: 'reported'; status: CodexStatus };

export type CodexChoice = {
  source: CodexSource;
  label: string;
  note: string;
  title: string;
  isFound: boolean;
  isSelected: boolean;
};

export type ClaudeChoice = Omit<CodexChoice, 'source'> & { source: ClaudeSource };

const OLLAMA_PROVIDER_ID = 'ollama';
const CLAUDE_VERSION_PATH = /\/claude\/versions\/([\w.-]+)$/u;
const CHATGPT_APP_PATH =
  /\/(?:chatgpt(?:\.app\/contents)?|openai\.chatgpt_[^/]+\/app)\/resources\/(?:codex-cli\/bin\/|bin\/)?codex(?:\.exe)?$/iu;

export const UNCONFIGURED_ORCHESTRATOR_RUNTIMES: OrchestratorRuntimes = {
  orchestrator: { status: ENGINE_CONTROL_STATUS.notConfigured, detail: ENGINE_CONTROL_TEXT.orchestratorNotConfigured },
  ollama: { status: ENGINE_CONTROL_STATUS.notConfigured, detail: ENGINE_CONTROL_TEXT.requiresOrchestrator },
  claude: { status: ENGINE_CONTROL_STATUS.notConfigured, detail: ENGINE_CONTROL_TEXT.requiresOrchestrator },
};

export const CHECKING_ORCHESTRATOR_RUNTIMES: OrchestratorRuntimes = {
  orchestrator: { status: ENGINE_CONTROL_STATUS.checking, detail: ENGINE_CONTROL_TEXT.orchestratorChecking },
  ollama: { status: ENGINE_CONTROL_STATUS.checking, detail: ENGINE_CONTROL_TEXT.viaOrchestratorChecking },
  claude: { status: ENGINE_CONTROL_STATUS.checking, detail: ENGINE_CONTROL_TEXT.viaOrchestratorChecking },
};

export const OFFLINE_ORCHESTRATOR_RUNTIMES: OrchestratorRuntimes = {
  orchestrator: { status: ENGINE_CONTROL_STATUS.offline, detail: ENGINE_CONTROL_TEXT.orchestratorOffline },
  ollama: { status: ENGINE_CONTROL_STATUS.unknown, detail: ENGINE_CONTROL_TEXT.ollamaOffline },
  claude: { status: ENGINE_CONTROL_STATUS.unknown, detail: ENGINE_CONTROL_TEXT.cliOffline },
};

export function nativeModelStatus(
  state: NativeModelState,
  modelLabel: string = ENGINE_CONTROL_TEXT.defaultNativeModel,
): RuntimeStatus {
  switch (state) {
    case 'ready':
      return { status: ENGINE_CONTROL_STATUS.ready, detail: ENGINE_CONTROL_TEXT.nativeReady(modelLabel) };
    case 'preparing':
      return { status: ENGINE_CONTROL_STATUS.preparing, detail: ENGINE_CONTROL_TEXT.nativePreparing(modelLabel) };
    case 'not-prepared':
      return { status: ENGINE_CONTROL_STATUS.notLoaded, detail: ENGINE_CONTROL_TEXT.nativeNotLoaded };
    case 'unavailable':
      return { status: ENGINE_CONTROL_STATUS.unavailable, detail: ENGINE_CONTROL_TEXT.nativeUnavailable };
  }
}

function ollamaStatus(providers: readonly ProviderInfo[]): RuntimeStatus {
  const ollama = providers.find((provider) => provider.id.toLowerCase() === OLLAMA_PROVIDER_ID);
  if (!ollama) return { status: ENGINE_CONTROL_STATUS.unavailable, detail: ENGINE_CONTROL_TEXT.ollamaMissing };

  const names = ollama.models
    .slice(0, ENGINE_CONTROL_LIMIT.ollamaModelNamesShown)
    .map((model) => model.label || model.id)
    .join(ENGINE_CONTROL_TEXT.listSeparator);
  return {
    status: ENGINE_CONTROL_STATUS.connected,
    detail: ENGINE_CONTROL_TEXT.ollamaModels(ollama.models.length, names),
  };
}

function claudeStatus(providers: readonly ProviderInfo[]): RuntimeStatus {
  const claude = providers.find((provider) => provider.id === 'claude');
  if (!claude) return { status: ENGINE_CONTROL_STATUS.unavailable, detail: ENGINE_CONTROL_TEXT.claudeMissing };

  const target = claude.resolvedExecutable ?? claude.executablePath ?? '';
  const version = CLAUDE_VERSION_PATH.exec(target)?.[1];
  const source = version ? `Standalone Claude Code ${version}` : 'Claude Code CLI';
  return {
    status: ENGINE_CONTROL_STATUS.unknown,
    detail: [source, claude.executablePath, claude.catalogError]
      .filter(Boolean)
      .join(ENGINE_CONTROL_TEXT.listSeparator),
  };
}

export function claudeSummary(status: ClaudeStatus): RuntimeStatus {
  const active = status[status.source];
  if (!active) return { status: 'Unavailable', detail: 'Select an installed Claude source.', isMissing: true };

  return { status: claudeLogin(status), detail: active.path };
}

function claudeLogin({ signedIn, plan = '' }: ClaudeStatus): string {
  if (signedIn === null) return ENGINE_CONTROL_TEXT.signInUnknown;
  if (!signedIn) return ENGINE_CONTROL_TEXT.signedOut;

  return ENGINE_CONTROL_TEXT.signedIn(`${plan.charAt(0).toUpperCase()}${plan.slice(1)}`);
}

function claudeSourceLabel(status: ClaudeStatus, source: ClaudeSource): string {
  if (source === 'desktop') return ENGINE_CONTROL_TEXT.claudeDesktop;
  if (source === 'cli') return CODEX_SOURCE_LABEL.cli;

  return status[source]?.label ?? ENGINE_CONTROL_TEXT.otherInstallation;
}

export function claudeChoices(status: ClaudeStatus): ClaudeChoice[] {
  const sources: ClaudeSource[] = ['desktop', 'cli', ...additionalSources(status)];
  return sources.map((source) => {
    const found = status[source];
    return {
      source,
      label: claudeSourceLabel(status, source),
      title: found?.path ?? ENGINE_CONTROL_TEXT.codexNotFound,
      note: found ? (found.version ?? ENGINE_CONTROL_TEXT.codexFound) : ENGINE_CONTROL_TEXT.codexNotFound,
      isSelected: status.source === source,
      isFound: Boolean(found),
    };
  });
}

export function additionalSources(status: ClaudeStatus | CodexStatus): ExtraSource[] {
  return Object.keys(status).filter((key): key is ExtraSource => key.startsWith('extra-'));
}

function isChatGptApp({ cli }: CodexStatus): boolean {
  return CHATGPT_APP_PATH.test(cli?.path.replaceAll('\\', '/') ?? '');
}

function sourceLabel(status: CodexStatus, source: CodexSource): string {
  if (source === 'extension') return status.extension?.label ?? CODEX_SOURCE_LABEL.extension;
  if (source === 'cli') return isChatGptApp(status) ? ENGINE_CONTROL_TEXT.chatGptApp : CODEX_SOURCE_LABEL.cli;

  return status[source]?.label ?? ENGINE_CONTROL_TEXT.otherInstallation;
}

/** The runtimes after a successful health check, from the Orchestrator's version and provider list. */
export function connectedOrchestratorRuntimes(report: {
  version?: string;
  providers: readonly ProviderInfo[];
}): OrchestratorRuntimes {
  return {
    orchestrator: {
      status: ENGINE_CONTROL_STATUS.connected,
      detail: ENGINE_CONTROL_TEXT.orchestratorConnected(
        report.version ?? ENGINE_CONTROL_TEXT.orchestratorRunningVersion,
      ),
    },
    ollama: ollamaStatus(report.providers),
    claude: claudeStatus(report.providers),
  };
}

export function codexStateFromSettings(settings: { codex?: CodexStatus } | null): CodexState {
  return settings?.codex ? { kind: 'reported', status: settings.codex } : { kind: 'unreported' };
}

/** Picking the source that is already the user's explicit choice changes nothing. */
export function isPickedCodexSource(codex: CodexState, source: CodexSource): boolean {
  return codex.kind === 'reported' && codex.status.source === source && codex.status.picked;
}

export function codexSummary(codex: CodexState): RuntimeStatus {
  if (codex.kind === 'checking') {
    return { status: ENGINE_CONTROL_STATUS.checking, detail: ENGINE_CONTROL_TEXT.viaOrchestratorChecking };
  }

  if (codex.kind === 'unreported') {
    return { status: ENGINE_CONTROL_STATUS.unknown, detail: ENGINE_CONTROL_TEXT.codexUnknownSource };
  }

  const { status } = codex;

  if (!status.path) {
    return {
      status: ENGINE_CONTROL_STATUS.programMissing,
      detail: ENGINE_CONTROL_TEXT.codexProgramMissing(status.source),
      isMissing: true,
    };
  }

  const detail = status.picked
    ? ENGINE_CONTROL_TEXT.codexPicked(status.path)
    : ENGINE_CONTROL_TEXT.codexPickedAutomatically(status.path);
  const label = CODEX_LOGIN_TEXT[status.login ?? 'unknown'];
  return { status: status.login === 'chatgpt' && status.plan ? `${label} · ${status.plan}` : label, detail };
}

/** True or false once it is known whether Codex can be used, for the dot next to its name. */
export function isCodexSignedIn(codex: CodexState): boolean | null {
  if (codex.kind !== 'reported') return null;

  const { login, path } = codex.status;
  if (!path || login === 'signed-out') return false;

  return login === 'chatgpt' || login === 'api-key' ? true : null;
}

function codexChoiceNote(status: CodexStatus, source: CodexSource): string {
  if (!status[source]) return ENGINE_CONTROL_TEXT.codexNotFound;

  const { version, appVersion } = status[source];

  if (source !== 'extension' && (version || appVersion)) {
    return [appVersion && `App ${appVersion}`, version && `Codex ${version}`].filter(Boolean).join(' · ');
  }

  return version ? ENGINE_CONTROL_TEXT.codexFoundVersion(version) : ENGINE_CONTROL_TEXT.codexFound;
}

/** Desktop apps first, then the other programs found, then what is missing. */
function sourcePriority(status: CodexStatus, source: CodexSource): number {
  if (!status[source]) return 2;

  return sourceLabel(status, source).includes(' app') ? 0 : 1;
}

export function codexChoices(status: CodexStatus): CodexChoice[] {
  const sources = isChatGptApp(status) ? [...CODEX_SOURCES].reverse() : CODEX_SOURCES;
  const keys = [...sources, ...additionalSources(status)];
  return keys
    .sort((first, second) => sourcePriority(status, first) - sourcePriority(status, second))
    .map((source) => {
      const found = status[source];
      return {
        source: source === 'cli' || source === 'extension' ? (status[source]?.id ?? source) : source,
        label: sourceLabel(status, source),
        note: codexChoiceNote(status, source),
        title: found ? ENGINE_CONTROL_TEXT.codexRun(found.path) : ENGINE_CONTROL_TEXT.codexAbsent(source),
        isFound: Boolean(found),
        isSelected: status.source === source,
      };
    });
}

/** The CLI keeps one path across updates: offer it when it is missing and either wanted or nothing works. */
export function shouldOfferCodexInstall(status: CodexStatus): boolean {
  return !status.cli && (status.source === 'cli' || !status.path);
}

/**
 * The notice after an action and the status reload that follows it. A failed action is the news; otherwise a
 * Orchestrator that stopped answering matters more than "finished".
 */
export function noticeAfterAction(outcome: StatusMessage, reloadFailure: StatusMessage | null): StatusMessage {
  if (outcome.tone === 'bad') return outcome;

  return reloadFailure ?? outcome;
}
