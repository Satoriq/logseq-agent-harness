import { CODEX_DISABLED_FEATURES } from '../../../../core/src/contracts/capability-policy.ts';
import type { CodexLogin } from '../../../../core/src/contracts/orchestrator-api.ts';
import { MAX_CATALOG_BYTES } from '../provider-constants.ts';
import { execFile } from 'node:child_process';
import type { ModelInfo } from '../provider-types.ts';
import { MCP_SERVER_NAME } from '../../mcp/mcp-endpoint/index.ts';
import { createLimitedProcessEnvironment } from '../../runtime/process-environment.ts';
import { modelsFromCatalog } from './codex-catalog.ts';
import type { CodexArgsOptions } from './types.ts';

/** For the quick version and model-list commands, not for turns. */
const PROBE_TIMEOUT_MS = 5_000;
const DELETE_TIMEOUT_MS = 10_000;
/** A subagent or an approval card can take far longer than Codex waits for a tool by itself. */
const TOOL_TIMEOUT_SECONDS = 3_600;
const PROMPT_FROM_STDIN = '-';
const VERSION_OUTPUT = /^(?:codex-cli )?(\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?)$/u;
const SIGNED_OUT = /^not logged in\s*$/imu;
const SIGNED_IN_CHATGPT = /^logged in (?:using|with) chatgpt\b/imu;
const SIGNED_IN_API_KEY = /^logged in (?:using|with) (?:an? )?api key\b/imu;

/**
 * Exact argv, with no shell. The MCP bearer token is intentionally absent: it lives only in the
 * child's short-lived environment. `--ignore-user-config` keeps any user-configured MCP servers,
 * hooks and model settings out of this orchestrator turn; Codex still reads its own login.
 *
 * Apply the same profile before the resume subcommand on every turn.
 */
export function codexArgs(options: CodexArgsOptions): string[] {
  return [
    'exec',
    // Input images are deliberate attachments, separate from Codex's image-generation tool below.
    // --image takes any number of values, so another option has to follow it.
    ...(options.imagePaths ?? []).flatMap((path) => ['--image', path]),
    '--json',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    // Never grant workspace writes or approval escalation to local model tools.
    // The only MCP server is the local orchestrator, which checks every operation itself.
    ...policyArgs(options),
    ...(options.model === 'default' ? [] : ['--model', options.model]),
    ...(options.resumeSessionId === undefined ? [] : ['resume', options.resumeSessionId, PROMPT_FROM_STDIN]),
  ];
}

export function appServerArgs(options: CodexArgsOptions): string[] {
  return [
    'app-server',
    '--stdio',
    ...['apps', 'plugins', 'hooks', 'memories', 'remote_plugin', 'skill_mcp_dependency_install'].flatMap((name) => [
      '--disable',
      name,
    ]),
    '-c',
    'project_doc_max_bytes=0',
    ...policyArgs(options),
  ];
}

/**
 * Codex's own subagents get every tool of the turn: a role's tool list is ignored, and the model can start one without
 * a role. So the Orchestrator runs them itself (codex-subagent.ts). The two features alone leave them on for newer models.
 * Verified with codex 0.179.0.
 */
export const OWN_AGENTS_OFF = [
  ...['-c', 'agents.enabled=false'],
  ...['-c', 'features.multi_agent=false'],
  ...['-c', 'features.multi_agent_v2=false'],
];

const COMPACT_TOKENS = { '200k': 200_000, '500k': 500_000, '1M': 1_000_000 } as const;

function policyArgs(options: CodexArgsOptions): string[] {
  const { compact } = options;
  const hasTools = !options.compactOnly && !options.toolFree;
  return [
    '-c',
    'default_permissions="logseq"',
    '-c',
    'permissions.logseq.filesystem={":root"="deny",":minimal"="read",":tmpdir"="deny",":slash_tmp"="deny"}',
    '-c',
    'permissions.logseq.network.enabled=false',
    '-c',
    'approval_policy="never"',
    ...(hasTools
      ? [
          '-c',
          `mcp_servers.${MCP_SERVER_NAME}.default_tools_approval_mode="approve"`,
          // Codex's own system prompt makes it a coding agent. In a resumed session Codex compares this file
          // with the last copy and sends it again only when it changed.
          '-c',
          `model_instructions_file=${JSON.stringify(options.systemPromptFile)}`,
          // Codex's own model list turns the summary of the thinking off for every model.
          '-c',
          'model_reasoning_summary="auto"',
        ]
      : []),
    // These orchestrator chats are for Logseq. A runtime guard below also stops a turn if one appears.
    ...CODEX_DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
    options.imageGeneration === false ? '--disable' : '--enable',
    'image_generation',
    ...OWN_AGENTS_OFF,
    // Codex's hosted search is separate from browser control and from the sandbox's network.
    // Set both values explicitly: `--ignore-user-config` must not let a prior chat's setting leak in.
    '-c',
    `web_search=${JSON.stringify(options.web ? 'live' : 'disabled')}`,
    ...(hasTools ? orchestratorToolArgs(options) : []),
    ...(compact && compact !== 'auto' ? ['-c', `model_auto_compact_token_limit=${COMPACT_TOKENS[compact]}`] : []),
    ...(options.effort === 'auto'
      ? []
      : ['-c', `model_reasoning_effort=${JSON.stringify(options.effort === 'off' ? 'none' : options.effort)}`]),
  ];
}

function orchestratorToolArgs({ orchestratorUrl, allowedTools }: CodexArgsOptions): string[] {
  const server = `mcp_servers.${MCP_SERVER_NAME}`;
  return [
    ...['-c', `${server}.url=${JSON.stringify(`${orchestratorUrl}/mcp`)}`],
    ...['-c', `${server}.bearer_token_env_var="LOGSEQ_AI_MCP_TOKEN"`],
    ...['-c', `${server}.enabled_tools=${JSON.stringify(allowedTools)}`],
    ...['-c', `${server}.tool_timeout_sec=${TOOL_TIMEOUT_SECONDS}`],
  ];
}

const CODEX_PROCESS_ENVIRONMENT_KEYS = [
  'HOME',
  'PATH',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TERM',
  'CODEX_HOME',
] as const;

export function createCodexProcessEnvironment(mcpToken?: string): NodeJS.ProcessEnv {
  // Do not pass API keys through. Codex authenticates through its own ChatGPT login.
  return createLimitedProcessEnvironment(CODEX_PROCESS_ENVIRONMENT_KEYS, {
    DISABLE_AUTOUPDATER: '1',
    ...(mcpToken ? { LOGSEQ_AI_MCP_TOKEN: mcpToken } : {}),
  });
}

/** The same environment, with a private folder in place of the user's own Codex folder. */
export function withCodexHome(environment: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  const isolated = { ...environment };
  isolated.HOME = home;
  isolated.CODEX_HOME = home;
  return isolated;
}

/** Asks Codex to delete one saved session. Best effort: the caller removes the file itself after this. */
export function deleteCodexSession(binaryPath: string, cwd: string, sessionId: string): Promise<void> {
  return new Promise((resolve) => {
    execFile(
      binaryPath,
      ['delete', '--force', sessionId],
      { cwd, env: createCodexProcessEnvironment(), shell: false, windowsHide: true, timeout: DELETE_TIMEOUT_MS },
      () => resolve(),
    );
  });
}

export function probeCodex(binaryPath: string, cwd: string, timeout = PROBE_TIMEOUT_MS): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      binaryPath,
      ['--version'],
      {
        cwd,
        env: createCodexProcessEnvironment(),
        shell: false,
        windowsHide: true,
        timeout,
        maxBuffer: 4096,
      },
      (error, stdout) => {
        const version = VERSION_OUTPUT.exec(stdout.trim())?.[1];
        resolve(error ? null : (version ?? 'unknown'));
      },
    );
  });
}

type CatalogResult = { models: ModelInfo[] } | { error: string };

/** A failed probe says nothing about which models the CLI supports. */
export function listCodexModels(binaryPath: string, cwd: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<CatalogResult> {
  return new Promise((resolve) => {
    execFile(
      binaryPath,
      ['debug', 'models', '--bundled'],
      {
        cwd,
        env: createCodexProcessEnvironment(),
        shell: false,
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: MAX_CATALOG_BYTES,
        encoding: 'utf8',
      },
      (error, output) => {
        if (error) {
          if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            resolve({ error: 'The Codex model listing exceeded the Orchestrator output limit.' });
          } else {
            resolve({
              error: error.killed ? 'The Codex model listing timed out.' : 'Codex could not list its models.',
            });
          }

          return;
        }

        const models = modelsFromCatalog(output);
        resolve(models.length ? { models } : { error: 'Codex returned no readable model choices.' });
      },
    );
  });
}

// The CLI may write status to stderr. Return only the login kind to the panel.
export function parseCodexLogin(output: string, success: boolean): CodexLogin {
  if (SIGNED_OUT.test(output)) return 'signed-out';
  if (!success) return 'unknown';
  if (SIGNED_IN_CHATGPT.test(output)) return 'chatgpt';
  if (SIGNED_IN_API_KEY.test(output)) return 'api-key';

  return 'unknown';
}

export function codexLogin(path: string, cwd: string): Promise<CodexLogin> {
  return new Promise((resolve) => {
    execFile(
      path,
      ['login', 'status'],
      { cwd, env: createCodexProcessEnvironment(), timeout: PROBE_TIMEOUT_MS, maxBuffer: 65536, windowsHide: true },
      (error, stdout, stderr) => resolve(parseCodexLogin(`${stdout}\n${stderr}`, !error)),
    );
  });
}
