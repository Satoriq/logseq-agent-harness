import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { DEFAULT_MEMORY_PAGE } from '../../../../core/src/contracts/chat-memory.ts';
import { mergeConfig } from './config-parsers.ts';
import type { OrchestratorConfig, DataPaths } from './types.ts';
import { defaultProgram, findProgram } from '../../runtime/program-lookup.ts';
import { replaceFile } from '../../runtime/replace-file.ts';
import { OWNER_ONLY_DIRECTORY_MODE } from '../../security/file-modes.ts';

export { ORCHESTRATOR_VERSION } from '../../../../core/src/contracts/orchestrator-version.ts';
export { API_PROVIDER_IDS, MAX_PORT, MIN_PORT, mergeConfig } from './config-parsers.ts';
export type { AutoApplyMode, OrchestratorConfig, DataPaths, PolicyConfig, ReadPropertiesMode } from './types.ts';

export const ORCHESTRATOR_NAME = 'logseq-ai-orchestrator';

export const DEFAULT_PORT = 47615;
/** Logseq 2.0.4 brings Node 24; development uses Node 26. */
export const MIN_NODE_MAJOR = 24;

export function defaultDataDir(): string {
  const fromEnv = process.env.LOGSEQ_AI_DATA_DIR;
  if (fromEnv && fromEnv.trim() !== '') return fromEnv;

  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'logseq-ai');
  }

  return join(homedir(), '.local', 'share', 'logseq-ai');
}

export function dataPaths(root: string): DataPaths {
  const secrets = join(root, 'secrets');
  return {
    root,
    config: join(root, 'config.json'),
    secrets,
    tokens: join(secrets, 'tokens.json'),
    mcpClients: join(secrets, 'mcp-clients.json'),
    projectConnections: join(secrets, 'project-connections.json'),
    mcpServers: join(root, 'mcp-servers.json'),
    chatgptTunnel: join(root, 'chatgpt-tunnel.json'),
    tunnelProgram: join(root, 'tunnel-client'),
    chats: join(root, 'chats'),
    audit: join(root, 'audit.jsonl'),
    traces: join(root, 'traces.jsonl'),
    logs: join(root, 'logs'),
    run: join(root, 'run'),
    claudeCwd: join(root, 'claude-cwd'),
    codexCwd: join(root, 'codex-cwd'),
    doctor: join(root, 'doctor'),
    instructions: join(root, 'instructions.md'),
    rules: join(root, 'rules.md'),
    companionAndTasksRules: join(root, 'rules-companion-and-tasks.md'),
    tasksRules: join(root, 'rules-tasks.md'),
    privacy: join(root, 'privacy.json'),
    chatMemory: join(root, 'chat-memory.json'),
    memorySuggestions: join(root, 'memory-suggestions.json'),
    memoryBackup: join(root, 'memory-backup.json'),
    settings: join(root, 'settings.json'),
    jobs: join(root, 'jobs.json'),
    scheduledJobs: join(root, 'scheduled-jobs.json'),
    taskJobs: join(root, 'task-jobs.json'),
    imports: join(root, 'imports.json'),
    investigations: join(root, 'investigations'),
    pinnedAnswers: join(root, 'pinned-answers'),
    journalSummaries: join(root, 'journal-summaries.json'),
    panelState: join(root, 'panel-state.json'),
    connectedWindow: join(root, 'connected-window.json'),
  };
}

export function defaultConfig(): OrchestratorConfig {
  const home = homedir();
  return {
    port: DEFAULT_PORT,
    // Unpacked plugins load from lsp://logseq.com/external/... (same origin as the app).
    // Confirm in DevTools during step 2 and change here if it differs.
    allowedOrigins: ['lsp://logseq.com'],
    logseqBin: defaultProgram('logseq', { platform: process.platform, home }),
    claudeBin: defaultProgram('claude', { platform: process.platform, home }),
    codexBin: 'codex',
    graph: null,
    writeGraphs: [],
    autoApply: {},
    aiTag: 'ai',
    memoryPage: DEFAULT_MEMORY_PAGE,
    readProperties: 'names',
    cliTimeoutMs: 15000,
    cliConcurrency: 2,
    claudeRestricted: true,
    webSearch: true,
    ollamaUrl: 'http://127.0.0.1:11434',
    ollamaContext: 32768,
    apiModels: {},
    policy: { deny: [], allow: [] },
  };
}

/** Creates the data directory tree with owner-only permissions. */
export async function ensureDataDirs(paths: DataPaths): Promise<void> {
  for (const dir of [
    paths.root,
    paths.secrets,
    paths.chats,
    paths.logs,
    paths.run,
    paths.claudeCwd,
    paths.codexCwd,
    paths.doctor,
    paths.investigations,
    paths.pinnedAnswers,
  ]) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, OWNER_ONLY_DIRECTORY_MODE);
  }
}

/** Loads config.json, creating it with defaults (mode 0600) on first run. */
export async function loadConfig(paths: DataPaths): Promise<OrchestratorConfig> {
  const base = defaultConfig();
  let text: string;

  try {
    text = await readFile(paths.config, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;

    await writeFileAtomic(paths.config, `${JSON.stringify(base, null, 2)}\n`);
    return withInstalledPrograms(base);
  }

  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`config.json is not valid JSON (${paths.config})`);
  }

  return withInstalledPrograms(mergeConfig(base, raw));
}

/** Looked up at every start and not saved, so a program installed later is found too. */
function withInstalledPrograms(config: OrchestratorConfig): OrchestratorConfig {
  const place = { platform: process.platform, pathVariable: process.env.PATH, home: homedir() };
  return {
    ...config,
    logseqBin: findProgram('logseq', config.logseqBin, place),
    claudeBin: findProgram('claude', config.claudeBin, place),
  };
}

/** Writes a file via a temp file + rename, owner read/write only. */
export async function writeFileAtomic(path: string, content: string): Promise<void> {
  // Date.now() alone collides when two panel requests arrive in the same millisecond.
  // A collision lets one rename the other's temp file, turning a harmless pair of saves into 500s.
  const temporaryPath = `${path}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, content, { mode: 0o600 });
  await replaceFile(temporaryPath, path);
}
