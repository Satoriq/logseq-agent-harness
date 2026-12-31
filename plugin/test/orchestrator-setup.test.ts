import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  orchestratorSetupCommands,
  orchestratorSetupPlatform,
  pluginResourceResolver,
} from '../src/app/orchestrator-setup.ts';

test('orchestrator setup commands use the installed plugin resource path on macOS', () => {
  const commands = orchestratorSetupCommands(
    (resource) => `file:///Users/Alice/Logseq%20AI/plugin/${resource}`,
    'MacIntel',
  );
  assert.equal(commands.platform, 'macos');
  assert.equal(commands.terminal, 'Terminal');
  assert.equal(commands.install, "bash '/Users/Alice/Logseq AI/plugin/scripts/install-macos.sh'");
  assert.equal(commands.uninstall, "bash '/Users/Alice/Logseq AI/plugin/scripts/uninstall-macos.sh'");
  assert.equal(
    commands.microphoneLauncher,
    "bash '/Users/Alice/Logseq AI/plugin/orchestrator/scripts/make-logseq-launcher-macos.sh'",
  );
  assert.deepEqual(commands.serviceFiles, {
    pairingFile: '/Users/Alice/Logseq AI/plugin/orchestrator/pairing-request.json',
    apps: {
      start: '/Users/Alice/Logseq AI/plugin/scripts/logseq-ai-start.app',
      terminal: {
        start: '/Users/Alice/Logseq AI/plugin/scripts/logseq-ai-start.command',
        setup: '/Users/Alice/Logseq AI/plugin/scripts/logseq-ai-setup.command',
        uninstall: '/Users/Alice/Logseq AI/plugin/scripts/logseq-ai-uninstall.command',
      },
      setup: '/Users/Alice/Logseq AI/plugin/scripts/logseq-ai-setup.app',
      uninstall: '/Users/Alice/Logseq AI/plugin/scripts/logseq-ai-uninstall.app',
      resultFile: '/Users/Alice/Logseq AI/plugin/orchestrator/setup-result.txt',
    },
  });
});

test('Windows and Linux open their own setup programs, and neither gets the microphone launcher', () => {
  const windows = orchestratorSetupCommands((resource) => `file:///C:/plugin/${resource}`, 'Win32');
  assert.deepEqual(windows.serviceFiles, {
    pairingFile: 'C:\\plugin\\orchestrator\\pairing-request.json',
    apps: {
      start: 'C:\\plugin\\scripts\\logseq-ai-start.cmd',
      terminal: {
        start: 'C:\\plugin\\scripts\\logseq-ai-start-terminal.cmd',
        setup: 'C:\\plugin\\scripts\\logseq-ai-setup-terminal.cmd',
        uninstall: 'C:\\plugin\\scripts\\logseq-ai-uninstall-terminal.cmd',
      },
      setup: 'C:\\plugin\\scripts\\logseq-ai-setup.cmd',
      uninstall: 'C:\\plugin\\scripts\\logseq-ai-uninstall.cmd',
      resultFile: 'C:\\plugin\\orchestrator\\setup-result.txt',
    },
  });
  const linux = orchestratorSetupCommands((resource) => `file:///plugin/${resource}`, 'Linux x86_64');
  assert.deepEqual(linux.serviceFiles, {
    pairingFile: '/plugin/orchestrator/pairing-request.json',
    apps: {
      start: '/plugin/scripts/logseq-ai-start.sh',
      terminal: {
        start: '/plugin/scripts/logseq-ai-start.sh',
        setup: '/plugin/scripts/logseq-ai-setup.sh',
        uninstall: '/plugin/scripts/logseq-ai-uninstall.sh',
      },
      setup: '/plugin/scripts/logseq-ai-setup.sh',
      uninstall: '/plugin/scripts/logseq-ai-uninstall.sh',
      resultFile: '/plugin/orchestrator/setup-result.txt',
    },
  });
  for (const { microphoneLauncher } of [windows, linux]) assert.equal(microphoneLauncher, undefined);
});

test('a Windows plugin folder is read with either slash, and every PowerShell quote in it is doubled', () => {
  const marketplace = (resource: string): string => `lsp://logseq.com/plugins/logseq-ai/${resource}`;
  for (const folder of ['C:\\Users\\Alice’s PC\\.logseq\\plugins\\ai', 'C:/Users/Alice’s PC/.logseq/plugins/ai']) {
    const { install } = orchestratorSetupCommands(pluginResourceResolver(folder, marketplace), 'Win32');
    assert.equal(
      install,
      "powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\\Users\\Alice’’s PC\\.logseq\\plugins\\ai\\scripts\\install-windows.ps1'",
    );
  }

  assert.equal(pluginResourceResolver('C:\\Users\\..\\x', marketplace), marketplace);
});

test('orchestrator setup commands quote Windows paths for PowerShell', () => {
  const commands = orchestratorSetupCommands(
    (resource) => `file:///C:/Users/Alice%20O%27Brien/Logseq%20AI/plugin/${resource}`,
    'Win32',
  );
  assert.equal(commands.platform, 'windows');
  assert.equal(
    commands.install,
    "powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\\Users\\Alice O''Brien\\Logseq AI\\plugin\\scripts\\install-windows.ps1'",
  );
  assert.equal(
    commands.uninstall,
    "powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\\Users\\Alice O''Brien\\Logseq AI\\plugin\\scripts\\uninstall-windows.ps1'",
  );
});

test('orchestrator setup labels common host platforms', () => {
  assert.equal(orchestratorSetupPlatform('Linux x86_64'), 'linux');
  assert.equal(orchestratorSetupPlatform('', 'Mozilla/5.0 (X11; Linux x86_64)'), 'linux');
  assert.equal(orchestratorSetupPlatform('UnknownOS'), 'unknown');
});

test('orchestrator setup commands read the plugin folder from the lsp:// URLs of Logseq 2.0', () => {
  const folder = encodeURIComponent('/Users/Alice/Logseq AI/plugin');
  const commands = orchestratorSetupCommands(
    (resource) => `lsp://logseq.com/external/${folder}/${resource}`,
    'MacIntel',
  );
  assert.equal(commands.install, "bash '/Users/Alice/Logseq AI/plugin/scripts/install-macos.sh'");
  assert.equal(commands.uninstall, "bash '/Users/Alice/Logseq AI/plugin/scripts/uninstall-macos.sh'");
  assert.equal(commands.reason, undefined);
});

test('orchestrator setup commands refuse a folder that is not a plain local path', () => {
  const unsafeResolvers = [
    (resource: string) => `lsp://example.com/external/${encodeURIComponent('/Users/Alice/plugin')}/${resource}`,
    (resource: string) => `lsp://logseq.com/external/${encodeURIComponent('/Users/Alice/../plugin')}/${resource}`,
    (resource: string) => `lsp://logseq.com/external/${encodeURIComponent('relative/plugin')}/${resource}`,
    (resource: string) => `lsp://logseq.com/external/${encodeURIComponent('/Users/Alice\nplugin')}/${resource}`,
    (resource: string) => `https://logseq.com/external/${encodeURIComponent('/Users/Alice/plugin')}/${resource}`,
  ];
  for (const resolveResource of unsafeResolvers) {
    const commands = orchestratorSetupCommands(resolveResource, 'MacIntel');
    assert.equal(commands.install, null);
    assert.equal(commands.serviceFiles, undefined);
    assert.match(commands.reason ?? '', /local folder/);
  }
});

test('a Marketplace install takes its folder from the plugin’s base URL, not from its lsp:// files', () => {
  const marketplace = (resource: string): string => `lsp://logseq.com/plugins/logseq-ai/${resource}`;
  const folder = '/Users/Alice/.logseq/plugins/logseq ai#1%20';
  const commands = orchestratorSetupCommands(pluginResourceResolver(`${folder}/`, marketplace), 'MacIntel');
  assert.equal(commands.install, `bash '${folder}/scripts/install-macos.sh'`);
  assert.equal(commands.serviceFiles?.apps?.setup, `${folder}/scripts/logseq-ai-setup.app`);

  for (const baseUrl of [
    undefined,
    '',
    '/Users/Alice/../x',
    'lsp://logseq.com/plugins/logseq-ai',
    'http://localhost:8080',
  ]) {
    assert.equal(pluginResourceResolver(baseUrl, marketplace), marketplace);
  }
});

test('the session command quotes apostrophes and never requests login installation', () => {
  const { start, platform } = orchestratorSetupCommands(
    (resource) => `file:///Users/O%27Brien/AI%20plugin/${resource}`,
    'darwin',
  );
  assert.equal(platform, 'macos');
  assert.equal(start, "bash '/Users/O'\\''Brien/AI plugin/scripts/start-session.sh'");
});

test('terminal help uses the bundled CLI with quoted paths on each platform', () => {
  const resolve = (resource: string) => `file:///C:/Logseq%20AI/${resource}`;
  for (const platform of ['MacIntel', 'Linux x86_64']) {
    assert.equal(orchestratorSetupCommands(resolve, platform).cli, "bash '/C:/Logseq AI/scripts/orchestrator.sh'");
  }
  assert.equal(
    orchestratorSetupCommands(resolve, 'Win32').cli,
    "powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\\Logseq AI\\scripts\\orchestrator.ps1'",
  );
  assert.equal(orchestratorSetupCommands(() => 'https://example.org/script', 'MacIntel').cli, undefined);
});
