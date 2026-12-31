#!/usr/bin/env node
import {
  ORCHESTRATOR_NAME,
  ORCHESTRATOR_VERSION,
  dataPaths,
  defaultDataDir,
  ensureDataDirs,
  loadConfig,
  MIN_NODE_MAJOR,
} from '../src/configuration/orchestrator-configuration/index.ts';
import { MCP_CLIENTS } from '../src/mcp/client-connections/index.ts';
import { forgetRunAsNode } from '../src/runtime/logseq-runtime.ts';
import { COMMANDS, SETUP_COMMANDS } from '../src/cli/commands.ts';

const HELP_FLAGS: readonly string[] = ['--help', '-h', 'help'];
const UNKNOWN_COMMAND_EXIT_CODE = 2;

const USAGE = `${ORCHESTRATOR_NAME} ${ORCHESTRATOR_VERSION}

Usage:
  node bin/logseq-ai-orchestrator.ts start [--port <n>]
  node bin/logseq-ai-orchestrator.ts session        start in the background until all clients are idle
  node bin/logseq-ai-orchestrator.ts doctor [--sample-page "<title>"] [--sample-search "<text>"]
  node bin/logseq-ai-orchestrator.ts check-claude [--page "<title>"] [--model sonnet] [--effort low] [--web]
                                               one real claude turn through the orchestrator (uses a little Pro usage);
                                               --web tests web search instead of the graph tools
  node bin/logseq-ai-orchestrator.ts check-codex [--page "<title>"]
                                               one real Codex CLI turn through the orchestrator (uses a little ChatGPT usage)
  node bin/logseq-ai-orchestrator.ts tools          list the graph tools models get
  node bin/logseq-ai-orchestrator.ts tool <name> ['<json args>'] [--as cloud|local]
                                               run one tool and print exactly what a model would see
  node bin/logseq-ai-orchestrator.ts agent install|restart|status|uninstall
                                               start the orchestrator at login: launchd on macOS, systemd or autostart on Linux,
                                               the Startup folder on Windows
  node bin/logseq-ai-orchestrator.ts helper status|install|remove [--yes]
                                               the Logseq AI helper app: downloads the pinned Electron from GitHub,
                                               checks its fingerprint and builds the app on this computer (asks first)
  node bin/logseq-ai-orchestrator.ts helper toggle   show or hide the helper's chat window (starts it when needed)
  node bin/logseq-ai-orchestrator.ts connect claude-desktop|codex
                                               let that app use the graph open in Logseq, as its own MCP server such as "logseq-Demo"
                                               (privacy-filtered; writes need your approval); changes its config file
  node bin/logseq-ai-orchestrator.ts disconnect ${MCP_CLIENTS.join('|')}
                                               cut that app off from every graph at once and clean its config file
  node bin/logseq-ai-orchestrator.ts token          print the plugin token (paste it into the plugin settings)
  node bin/logseq-ai-orchestrator.ts rotate-token   make new tokens (the old ones stop working)
  node bin/logseq-ai-orchestrator.ts keys           which API keys are set, and how to add one

Data dir: ${defaultDataDir()}  (override with LOGSEQ_AI_DATA_DIR)`;

function checkNode(): void {
  const major = Number(process.versions.node.split('.')[0]);

  if (major < MIN_NODE_MAJOR && process.env.LOGSEQ_AI_ALLOW_ANY_NODE !== '1') {
    process.stderr.write(
      `${ORCHESTRATOR_NAME} needs Node >= ${MIN_NODE_MAJOR}; this is ${process.version} (${process.execPath}).\n`,
    );
    process.exit(1);
  }
}

async function main(): Promise<void> {
  forgetRunAsNode();
  const [name = '', ...args] = process.argv.slice(2);

  if (name === '' || HELP_FLAGS.includes(name)) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }

  checkNode();
  const paths = dataPaths(defaultDataDir());
  await ensureDataDirs(paths);
  const setupCommand = SETUP_COMMANDS.get(name);
  if (setupCommand) return setupCommand(paths);

  const config = await loadConfig(paths);
  const command = COMMANDS.get(name);
  if (command) return command({ args, config, paths });

  process.stderr.write(`unknown command "${name}"\n\n${USAGE}\n`);
  process.exitCode = UNKNOWN_COMMAND_EXIT_CODE;
}

main().catch((error: unknown) => {
  process.stderr.write(`${ORCHESTRATOR_NAME}: ${(error as Error).message}\n`);
  process.exit(1);
});
