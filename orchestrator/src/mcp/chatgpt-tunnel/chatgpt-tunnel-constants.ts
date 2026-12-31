import { toBytes, toMilliseconds } from '../../../../core/src/shared/units.ts';

/** OpenAI's program for Secure MCP Tunnel (github.com/openai/tunnel-client). The Orchestrator downloads it when the user connects ChatGPT. */
export const TUNNEL_PROGRAM = 'tunnel-client';
export const TUNNEL_PROGRAM_WINDOWS = 'tunnel-client.exe';

export function tunnelProgramFile(platform: NodeJS.Platform): string {
  return platform === 'win32' ? TUNNEL_PROGRAM_WINDOWS : TUNNEL_PROGRAM;
}

/** OpenAI's official releases. The pinned SHA-256 decides whether a download is used, not this host. */
export const TUNNEL_DOWNLOAD_BASE = 'https://github.com/openai/tunnel-client/releases/download';
/** Only the user's own account may start or replace the program. */
export const TUNNEL_PROGRAM_MODE = 0o700;

export const TUNNEL_INSTALL_LIMIT = {
  /** 30 MB at a slow 60 kB/s. The settings page waits a little longer than this. */
  downloadTimeoutMs: toMilliseconds({ minutes: 9 }),
  /** Release 0.0.23 unpacks to about 65 MB. */
  maxUnpackedBytes: toBytes({ mebibytes: 300 }),
  maxZipEntries: 100,
} as const;

export const TUNNEL_INSTALL_TEXT = {
  unsupported: 'OpenAI has no tunnel program for this computer.',
  notInZip: "OpenAI's zip does not hold the program. Nothing was installed.",
  offline: 'GitHub cannot be reached, or the connection was lost. Nothing was installed.',
  timeout: 'The download took too long. Nothing was installed.',
  failed: 'The install did not work.',
} as const;

/** The name the program reads its key from. A flag would show the key in the process list. */
export const TUNNEL_KEY_VARIABLE = 'CONTROL_PLANE_API_KEY';
/** Where the key is kept in the system's password store. */
export const TUNNEL_KEY_NAME = 'chatgpt-tunnel';

/**
 * How long the first request to OpenAI waits for a call from ChatGPT. Until it returns, nothing tells whether the
 * key works; the program's own 30 seconds is a long time to look at "Connecting…".
 */
export const FIRST_POLL_VARIABLE = 'CONTROL_PLANE_INITIAL_POLL_TIMEOUT';
export const FIRST_POLL_WAIT = '2s';

/** The part of the program's status page that says whether OpenAI answers it. */
export const HEALTH_PATH = '/health/control-plane';
export const HEALTH_TIMEOUT_MS = 2_000;

/** Waits before the tunnel starts again after it stopped by itself. The last one repeats. */
export const RESTART_WAITS_MS = [2_000, 15_000, 60_000, 300_000] as const;
/** A tunnel that ran this long worked, so the waits begin again. */
export const HEALTHY_RUN_MS = 60_000;
/** The program closes its connection to OpenAI first when it is asked to stop. */
export const STOP_GRACE_MS = 4_000;

/** The program's status page. Port 0 takes any free port, and only this computer can open it. */
export const TUNNEL_STATUS_ADDRESS = '127.0.0.1:0';

/**
 * The program also reads its settings from variables, and one of them logs whole requests with note text. It gets
 * only these, plus what the system needs.
 */
export const TUNNEL_ENVIRONMENT_KEYS = [
  ...['HOME', 'PATH', 'TMPDIR', 'LANG', 'LOGSEQ_AI_DATA_DIR'],
  ...['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'SSL_CERT_FILE'],
] as const;
