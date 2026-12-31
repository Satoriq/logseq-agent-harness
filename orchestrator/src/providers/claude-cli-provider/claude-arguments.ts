import { DELEGATE_PROMPT, isSubagentTool } from '../subagents.ts';
import { CLAUDE_BLOCKED_TOOLS, deniedCapability } from '../../../../core/src/contracts/capability-policy.ts';
import { anthropicBlock } from '../anthropic-block.ts';
import type { ImageAttachment, PdfAttachment } from '../../chats/chat-store/index.ts';
import { CONSULT_PROMPT } from '../consultation-prompt.ts';
import { MCP_SERVER_NAME } from '../../mcp/mcp-endpoint/index.ts';
import { AGENT_MESSAGE_TOOL } from './agent-message-review.ts';
import { CHAT_ACTIONS } from './chat-actions-constants.ts';
import { effortArguments, WORKFLOW_SETTINGS, WORKFLOW_TOOL } from './claude-effort.ts';
import { PERMISSION_TOOL } from './permission-tool.ts';
import type { ClaudeArgsOptions } from './types.ts';
import { WEB_PAGE_TOOL } from './web-page-review-constants.ts';

export const DELEGATE = 'logseq-assistant';
/**
 * Claude Code's own agents are for programming. Only the one above may run, so the model should not read about
 * these either: a denied agent is not described to it. Verified with claude 2.1.358.
 */
const OTHER_AGENTS = ['claude', 'Explore', 'general-purpose', 'Plan', 'web-fetch'].map((name) => `Agent(${name})`);
/** What Claude Code puts before the name of an Orchestrator tool. */
export const MCP_TOOL_PREFIX = `mcp__${MCP_SERVER_NAME}__`;

const CHAT_ACTION_NAMES: ReadonlySet<string> = new Set(CHAT_ACTIONS.map(({ name }) => name));

function isDelegatedTool(name: string): boolean {
  if (!name.startsWith(MCP_TOOL_PREFIX)) return SUBAGENT_BUILTINS.has(name);

  const tool = name.slice(MCP_TOOL_PREFIX.length);
  return isSubagentTool(tool) && !CHAT_ACTION_NAMES.has(tool);
}

/**
 * Launch and event validation share the turn's explicit allowlist. No recursive Agent tool. Exact names and no
 * pattern: the Orchestrator does not see what the agents of a workflow call, so this list is one of its two limits.
 */
export function delegateTools(allowed: ReadonlySet<string>): string[] {
  if (!allowed.has('Agent')) return [];

  return [...allowed].filter(isDelegatedTool);
}

function delegateDefinition(allowed: string[]): string {
  return JSON.stringify({
    [DELEGATE]: {
      description: 'Does one task in the notes, with the permissions and the web setting of this chat.',
      prompt: DELEGATE_PROMPT,
      tools: delegateTools(new Set(allowed)),
      model: 'inherit',
    },
  });
}

// Explicit built-ins only. ToolSearch can load deferred definitions, never grant permissions.
type HelperLabels = readonly (readonly [name: string, label: string])[];
const DISCOVERY: HelperLabels = [
  ['ToolSearch', 'Find available tools'],
  ['WaitForMcpServers', 'Wait for Logseq tools'],
];
const TASKS: HelperLabels = [
  ['TaskStop', 'Stop background task'],
  ['TaskCreate', 'Create session task'],
  ['TaskGet', 'Check session task'],
  ['TaskList', 'List session tasks'],
  ['TaskUpdate', 'Update session task'],
  ['TodoWrite', 'Update session checklist'],
];
/**
 * To go on with a subagent, whose id the Agent tool returns. `ListAgents` stays out: every answer is a process of its
 * own, so all it could add are the titles of the user's other Claude sessions on this computer.
 */
const MESSAGING: HelperLabels = [[AGENT_MESSAGE_TOOL, 'Message agent']];
export const HELPER_LABELS = new Map([
  ...DISCOVERY,
  ...TASKS,
  ...MESSAGING,
  [WEB_PAGE_TOOL, 'Fetch web page'] as const,
]);

export function claudeHelpers(isLimited: boolean, subagents: boolean): string[] {
  const offered = isLimited ? DISCOVERY : [...DISCOVERY, ...TASKS, ...(subagents ? MESSAGING : [])];
  return offered.map(([name]) => name);
}

export const WEB_TOOL = 'WebSearch';

/** Claude Code's own tools for a subagent. No session tasks or messages: it has one task, and only reports back. */
const SUBAGENT_BUILTINS: ReadonlySet<string> = new Set([...DISCOVERY.map(([name]) => name), WEB_PAGE_TOOL, WEB_TOOL]);

/** The one model here with a fast mode. */
const FAST_MODEL = 'opus';

/** The exact argv (no shell). Exported for tests and for `docs`. */
export function claudeArgs(options: ClaudeArgsOptions): string[] {
  if (options.allowedTools.some(deniedCapability)) throw new Error('Restricted tool in Claude launch configuration');

  return [
    '-p',
    '--verbose',
    '--input-format',
    options.inputFormat ?? 'text',
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    // Without it Claude Code asks for no summary of the thinking, so the panel has none to show. The flag is not in
    // `--help`; the VS Code extension passes it too. Verified with claude 2.1.317.
    '--thinking-display',
    'summarized',
    ...(options.restricted ? ['--restricted'] : []),
    ...(options.subagents ? ['--agents', delegateDefinition(options.allowedTools)] : []),
    '--tools',
    [
      options.subagents && 'Agent',
      ...options.allowedTools.filter((name) => HELPER_LABELS.has(name)),
      options.web && WEB_TOOL,
      runsWorkflows(options) && WORKFLOW_TOOL,
    ]
      .filter(Boolean)
      .join(','),
    '--disallowedTools',
    [...CLAUDE_BLOCKED_TOOLS, ...(options.subagents ? OTHER_AGENTS : [])].join(','),
    '--strict-mcp-config',
    '--mcp-config',
    options.mcpConfigPath,
    ...permissionArguments(options.allowedTools),
    '--disable-slash-commands',
    '--system-prompt-file',
    options.systemPromptFile,
    // Otherwise claude keeps a chat's first system prompt for good, and edited instructions would never arrive.
    '--system-prompt-snapshot',
    'off',
    '--model',
    options.model,
    ...chosenArguments(options),
    ...(options.resume ? ['--resume', options.sessionId] : ['--session-id', options.sessionId]),
  ];
}

/** The right page or receiver is fine and another is not, so the Orchestrator decides about each use. */
const REVIEWED_TOOLS: ReadonlySet<string> = new Set([WEB_PAGE_TOOL, AGENT_MESSAGE_TOOL]);

/**
 * Nothing outside the list runs. The reviewed tools are left off the list, so Claude Code asks the Orchestrator about
 * each use (permission-tool.ts); the Orchestrator refuses anything else it is asked. Verified with claude 2.1.317.
 */
function permissionArguments(allowedTools: readonly string[]): string[] {
  const approvedTools = allowedTools
    .filter((name) => !REVIEWED_TOOLS.has(name))
    .map((name) => (name === 'Agent' ? `Agent(${DELEGATE})` : name));
  const asksOrchestrator = allowedTools.some((name) => REVIEWED_TOOLS.has(name));
  return [
    '--allowedTools',
    approvedTools.join(','),
    '--permission-mode',
    asksOrchestrator ? 'manual' : 'dontAsk',
    '--permission-prompts',
    ...(asksOrchestrator
      ? ['host', '--permission-prompt-tool', `${MCP_TOOL_PREFIX}${PERMISSION_TOOL.name}`]
      : ['none']),
  ];
}

const runsWorkflows = ({ allowedTools }: ClaudeArgsOptions): boolean => allowedTools.includes(WORKFLOW_TOOL);

/** Flags for what the user picked. Without a choice claude uses its own default. */
function chosenArguments(options: ClaudeArgsOptions): string[] {
  const { effort, compact } = options;
  return [
    ...effortArguments(effort, runsWorkflows(options)),
    ...(compact ? ['--autocompact', compact] : []),
    ...settingsArguments(cliSettings(options)),
  ];
}

/**
 * Every claude process takes messages from the user's other Claude sessions on this computer. Refused here: what
 * they write would be a request that the user of the panel never made. Verified with claude 2.1.358.
 */
export function settingsArguments(settings: Record<string, unknown> = {}): string[] {
  return ['--settings', JSON.stringify({ crossSessionInbound: 'refuse', ...settings })];
}

function cliSettings(options: ClaudeArgsOptions): Record<string, unknown> {
  const { fast, model, sandbox, allowedTools } = options;
  return {
    // Claude Code lets a message to a session pass without a question, unless a rule asks for one.
    ...(allowedTools.includes(AGENT_MESSAGE_TOOL) ? { permissions: { ask: [AGENT_MESSAGE_TOOL] } } : {}),
    ...(runsWorkflows(options) ? WORKFLOW_SETTINGS : {}),
    ...(fast && model === FAST_MODEL ? { fastMode: true } : {}),
    ...(sandbox?.enabled ? { sandbox } : {}),
  };
}

/**
 * One locked-down call that compresses a chat's Claude session: `claude -p --resume <session>`
 * with the fixed input "/compact". No tools and no MCP servers. Slash commands stay on only for
 * this call (the turn's --disable-slash-commands makes claude answer "/compact isn't available"),
 * and the input is never your text, so nothing else can run. Verified with claude 2.1.317.
 */
export function claudeCompactArgs(options: { sessionId: string; model: string; restricted?: boolean }): string[] {
  return [
    '-p',
    '--verbose',
    '--input-format',
    'text',
    '--output-format',
    'stream-json',
    ...(options.restricted ? ['--restricted'] : []),
    '--tools',
    '',
    '--disallowedTools',
    CLAUDE_BLOCKED_TOOLS.join(','),
    '--strict-mcp-config',
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
    ...settingsArguments(),
    '--model',
    options.model,
    '--resume',
    options.sessionId,
  ];
}

export const COMPACT_INPUT = '/compact';

// Keep binary attachments on structured stdin, out of command arguments and temporary files.
export function claudeInput(userPrompt: string, media: readonly (ImageAttachment | PdfAttachment)[]): string {
  if (media.length === 0) return userPrompt;

  return `${JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'text', text: userPrompt }, ...media.map(anthropicBlock)],
    },
    parent_tool_use_id: null,
  })}\n`;
}

/** One question, nothing else: no tools at all, no MCP servers, and no session kept. */
export function consultArgs(options: {
  systemPrompt?: string;
  systemPromptFile?: string;
  model: string;
  restricted: boolean;
  inputFormat?: 'stream-json';
}): string[] {
  return [
    '-p',
    '--verbose',
    '--input-format',
    options.inputFormat ?? 'text',
    '--output-format',
    'stream-json',
    ...(options.restricted ? ['--restricted'] : []),
    '--tools',
    '',
    '--disallowedTools',
    CLAUDE_BLOCKED_TOOLS.join(','),
    '--strict-mcp-config',
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
    ...settingsArguments(),
    '--disable-slash-commands',
    '--no-session-persistence',
    ...(options.systemPromptFile
      ? ['--system-prompt-file', options.systemPromptFile, '--system-prompt-snapshot', 'off']
      : ['--system-prompt', options.systemPrompt ?? CONSULT_PROMPT]),
    '--model',
    options.model,
  ];
}
