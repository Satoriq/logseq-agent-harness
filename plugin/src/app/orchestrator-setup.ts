import { PAIRING_REQUEST_FILE_NAME } from '../../../core/src/contracts/orchestrator-pairing.ts';

const TRAILING_SLASHES = /\/+$/;
const SLASH_BEFORE_WINDOWS_DRIVE = /^\/([A-Za-z]:\/)/;

type SupportedPlatform = 'macos' | 'windows' | 'linux';
export type OrchestratorSetupPlatform = SupportedPlatform | 'unknown';

/** Scripts the system runs when Logseq opens them, on a button press. */
export type OrchestratorSetupApps = {
  start?: string;
  terminal?: Record<'start' | 'setup' | 'uninstall', string>;
  setup: string;
  uninstall: string;
  /** Where the two write how far they are. */
  resultFile: string;
};

/** The files behind the Orchestrator's one-click buttons. */
export type OrchestratorServiceFiles = {
  /** Where the panel leaves its pairing request, beside the bundled Orchestrator's code. */
  pairingFile: string;
  apps: OrchestratorSetupApps;
};

/** Commands the plugin shows and copies, and the files the one-click buttons use. */
export type OrchestratorSetupCommands = {
  platform: OrchestratorSetupPlatform;
  terminal: string;
  start?: string;
  cli?: string;
  install: string | null;
  uninstall: string | null;
  /** Only when the plugin folder has a safe local path. */
  serviceFiles?: OrchestratorServiceFiles;
  /**
   * macOS only: builds "Logseq + Mic", the launcher that lets Logseq use the microphone (Logseq's signature
   * lacks the entitlement), and puts it in the Dock in Logseq's place. Absent elsewhere, and when the plugin folder has no safe local path.
   */
  microphoneLauncher?: string;
  /** Shown when Logseq did not expose this plugin from a local file path. */
  reason?: string;
};

type ResourceResolver = (resource: string) => string;

const SCRIPT_BY_PLATFORM: Record<SupportedPlatform, { install: string; uninstall: string }> = {
  macos: { install: 'install-macos.sh', uninstall: 'uninstall-macos.sh' },
  windows: { install: 'install-windows.ps1', uninstall: 'uninstall-windows.ps1' },
  linux: { install: 'install-linux.sh', uninstall: 'uninstall-linux.sh' },
};

const PAIRING_REQUEST_FILE = `orchestrator/${PAIRING_REQUEST_FILE_NAME}`;
export const SETUP_RESULT_FILE = 'orchestrator/setup-result.txt';

/** Ships with the Orchestrator, which runs it for the one-click setup; staged into this plugin's `orchestrator/`. */
const MICROPHONE_LAUNCHER_SCRIPT = 'orchestrator/scripts/make-logseq-launcher-macos.sh';

export function orchestratorSetupPlatform(platform: string | undefined, userAgent = ''): OrchestratorSetupPlatform {
  const value = `${platform ?? ''} ${userAgent}`.toLowerCase();
  if (value.includes('mac') || value.includes('darwin')) return 'macos';
  if (value.includes('win')) return 'windows';
  if (value.includes('linux') || value.includes('x11')) return 'linux';

  return 'unknown';
}

/** Logseq 2.0 serves a local plugin's files as lsp://logseq.com/external/<percent-encoded folder>/<file>. */
const LOGSEQ_PLUGIN_HOST = 'logseq.com';
const LOGSEQ_EXTERNAL_PREFIX = '/external/';
const WINDOWS_DRIVE_PATH = /^\/?[A-Za-z]:\//;
const WINDOWS_FOLDER = /^[A-Za-z]:[\\/]/;
/** PowerShell reads the typographic ones as quotes too. */
const POWERSHELL_QUOTE = /['\u2018-\u201B]/g;
const PARENT_SEGMENT = /(^|[\\/])\.\.([\\/]|$)/;
const CONTROL_CHARACTER = /\p{Cc}/u;

function resourcePath(url: URL): string | null {
  if (url.protocol === 'file:') return decodeURIComponent(url.pathname);
  if (url.protocol !== 'lsp:' || url.host !== LOGSEQ_PLUGIN_HOST) return null;
  if (!url.pathname.startsWith(LOGSEQ_EXTERNAL_PREFIX)) return null;

  return decodeURIComponent(url.pathname.slice(LOGSEQ_EXTERNAL_PREFIX.length));
}

/** The command is pasted into a terminal: only an absolute path without `..` or control characters. */
function isPlainAbsolutePath(path: string): boolean {
  const isAbsolute = path.startsWith('/') || WINDOWS_DRIVE_PATH.test(path);
  return isAbsolute && !PARENT_SEGMENT.test(path) && !CONTROL_CHARACTER.test(path);
}

function localPath(resourceUrl: string, platform: OrchestratorSetupPlatform): string | null {
  try {
    const path = resourcePath(new URL(resourceUrl));
    if (path === null || !isPlainAbsolutePath(path)) return null;
    if (platform !== 'windows') return path;

    return path.replace(SLASH_BEFORE_WINDOWS_DRIVE, '$1').replaceAll('/', '\\');
  } catch {
    // A malformed URL or percent-encoding: no command rather than a wrong one.
    return null;
  }
}

function posixQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function powershellQuote(value: string): string {
  return `'${value.replace(POWERSHELL_QUOTE, '$&$&')}'`;
}

function commandFor(path: string, platform: SupportedPlatform): string {
  if (platform === 'windows') return `powershell -NoProfile -ExecutionPolicy Bypass -File ${powershellQuote(path)}`;

  return `bash ${posixQuote(path)}`;
}

function setupApps(resolveResource: ResourceResolver, platform: SupportedPlatform): OrchestratorSetupApps | null {
  const suffixes = {
    macos: ['.app', '.command'],
    windows: ['.cmd', '-terminal.cmd'],
    linux: ['.sh', '.sh'],
  } as const satisfies Record<SupportedPlatform, readonly [string, string]>;
  const [extension, visible] = suffixes[platform];

  const paths = (suffix: string) => {
    const path = (action: string) => localPath(resolveResource(`scripts/logseq-ai-${action}${suffix}`), platform);
    const start = path('start');
    const setup = path('setup');
    const uninstall = path('uninstall');
    return start && setup && uninstall ? { start, setup, uninstall } : null;
  };

  const primary = paths(extension);
  const terminal = paths(visible);
  const resultFile = localPath(resolveResource(SETUP_RESULT_FILE), platform);
  return primary && terminal && resultFile ? { ...primary, terminal, resultFile } : null;
}

function serviceFiles(resolveResource: ResourceResolver, platform: SupportedPlatform): OrchestratorServiceFiles | null {
  const pairingFile = localPath(resolveResource(PAIRING_REQUEST_FILE), platform);
  const apps = setupApps(resolveResource, platform);
  return pairingFile && apps ? { pairingFile, apps } : null;
}

function oneClickExtras(
  resolveResource: ResourceResolver,
  platform: SupportedPlatform,
): Pick<OrchestratorSetupCommands, 'serviceFiles' | 'microphoneLauncher'> {
  const files = serviceFiles(resolveResource, platform);
  const launcherPath = platform === 'macos' && localPath(resolveResource(MICROPHONE_LAUNCHER_SCRIPT), platform);
  return {
    ...(files ? { serviceFiles: files } : {}),
    ...(launcherPath ? { microphoneLauncher: commandFor(launcherPath, 'macos') } : {}),
  };
}

/**
 * A Marketplace install gets `lsp://logseq.com/plugins/…` URLs, which do not say where the files are. Logseq
 * gives the folder itself as the plugin's base URL, so that comes first when it is a local path.
 */
export function pluginResourceResolver(baseUrl: unknown, fallback: ResourceResolver): ResourceResolver {
  if (typeof baseUrl !== 'string') return fallback;

  const path = WINDOWS_FOLDER.test(baseUrl) ? `/${baseUrl.replaceAll('\\', '/')}` : baseUrl;
  if (!path.startsWith('/') || !isPlainAbsolutePath(path)) return fallback;

  const folder = path.replace(TRAILING_SLASHES, '').split('/').map(encodeURIComponent).join('/');
  return (resource) => `file://${folder}/${resource}`;
}

/**
 * Builds the commands from Logseq's own plugin-resource path, so they can only name files of this plugin.
 */
export function orchestratorSetupCommands(
  resolveResource: ResourceResolver,
  platformName?: string,
  userAgent?: string,
): OrchestratorSetupCommands {
  const platform = orchestratorSetupPlatform(platformName, userAgent);

  if (platform === 'unknown') {
    return {
      platform,
      terminal: 'a terminal',
      install: null,
      uninstall: null,
      reason: 'This operating system is not supported by the bundled orchestrator installer yet.',
    };
  }

  const files = SCRIPT_BY_PLATFORM[platform];
  const startPath = localPath(
    resolveResource(platform === 'windows' ? 'scripts/start-session.ps1' : 'scripts/start-session.sh'),
    platform,
  );
  const cli = localPath(
    resolveResource(platform === 'windows' ? 'scripts/orchestrator.ps1' : 'scripts/orchestrator.sh'),
    platform,
  );
  const installPath = localPath(resolveResource(`scripts/${files.install}`), platform);
  const uninstallPath = localPath(resolveResource(`scripts/${files.uninstall}`), platform);

  if (!startPath || !installPath || !uninstallPath) {
    return {
      platform,
      terminal: platform === 'windows' ? 'PowerShell' : 'Terminal',
      install: null,
      uninstall: null,
      reason: 'Logseq did not expose this plugin as a local folder, so it cannot provide a safe absolute script path.',
    };
  }

  return {
    platform,
    terminal: platform === 'windows' ? 'PowerShell' : 'Terminal',
    ...(cli ? { cli: commandFor(cli, platform) } : {}),
    start: commandFor(startPath, platform),
    install: commandFor(installPath, platform),
    uninstall: commandFor(uninstallPath, platform),
    ...oneClickExtras(resolveResource, platform),
  };
}
