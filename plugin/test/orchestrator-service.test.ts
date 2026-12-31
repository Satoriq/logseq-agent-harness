import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { ORCHESTRATOR_VERSION } from '../../core/src/contracts/orchestrator-version.ts';
import { isPairingSecret, parsePairingRequest } from '../../core/src/contracts/orchestrator-pairing.ts';
import {
  ORCHESTRATOR_SERVICE_LIMIT,
  ORCHESTRATOR_SERVICE_TEXT,
} from '../src/app/orchestrator-service/orchestrator-service-constants.ts';
import {
  anyFileExists,
  fileExists,
  findDesktopApi,
  loginServiceFiles,
  readSetupResult,
} from '../src/app/orchestrator-service/desktop-api.ts';
import { OrchestratorService } from '../src/app/orchestrator-service/index.ts';
import { createPairingSecret } from '../src/app/orchestrator-service/pairing-secret.ts';
import type { OrchestratorServiceOptions } from '../src/app/orchestrator-service/types.ts';

const APPS = {
  setup: '/plugin/scripts/logseq-ai-setup.app',
  uninstall: '/plugin/scripts/logseq-ai-uninstall.app',
  resultFile: '/plugin/orchestrator/setup-result.txt',
};
const FILES = { pairingFile: '/plugin/orchestrator/pairing-request.json', apps: APPS };
const SETUP_COMMAND = { platform: 'macos', terminal: 'Terminal', text: "bash '/plugin/install'" } as const;
const TOKEN = 'fixture-token';

/** A pretend computer: opening an app installs or removes the Orchestrator, and it needs three polls for that. */
class FakeComputer {
  isInstalled = false;
  isOn = false;
  hasToken = false;
  /** The graph of another window that has the Orchestrator. */
  otherGraph: string | null = null;
  readonly events: string[] = [];
  readonly files = new Map<string, string>();
  readonly secrets = new Set<string>();
  /** The token of each request to move the Orchestrator to this window. */
  readonly takenWith: (string | undefined)[] = [];
  #pendingPolls = 0;
  #finish: () => void = () => undefined;

  get options(): OrchestratorServiceOptions {
    return {
      files: FILES,
      setupCommand: SETUP_COMMAND,
      copyCommand: async () => void this.events.push('copied'),
      openApp: async (path) => this.#openApp(path),
      writeFile: (path, text) => void this.files.set(path, text),
      readResult: async () => {
        this.#pendingPolls -= 1;
        if (this.#pendingPolls === 0) this.#finish();
        return this.files.get(APPS.resultFile) ?? '';
      },
      isInstalled: async () => this.isInstalled,
      probe: async () => ({ state: this.isOn ? 'online' : 'offline', url: null }),
      report: async () =>
        this.hasToken
          ? {
              version: '1.0',
              agent: { ...AGENT, installed: this.isInstalled },
              ...(this.otherGraph === null ? {} : { otherWindow: { graph: this.otherGraph } }),
            }
          : 'refused',
      takeWindow: async (token) => {
        this.takenWith.push(token);
        this.otherGraph = null;
      },
      moveToWindow: async (id) => {
        if (id === 'closed') throw new Error('That Logseq window is closed. Choose another one');
        this.otherGraph = id;
      },
      control: async (action) => {
        this.events.push(action);
        if (action === 'uninstall') Object.assign(this, { isInstalled: false, isOn: false });
        if (action === 'install') this.isInstalled = true;
      },
      requestToken: async (secret) => {
        this.secrets.add(secret);
        const request = parsePairingRequest(JSON.parse(this.files.get(FILES.pairingFile) ?? '{}'));
        const isKnown = request?.secretSha256 === createHash('sha256').update(secret).digest('hex');
        return this.isOn && isKnown ? TOKEN : null;
      },
      saveToken: (token) => {
        this.events.push(`saved ${token}`);
        this.hasToken = true;
      },
      notify: (message) => void this.events.push(message),
      onChanged: () => void this.events.push('changed'),
      wait: async () => undefined,
    };
  }

  #openApp(path: string): void {
    this.events.push(`open ${path}`);
    this.files.set(APPS.resultFile, 'started');
    this.#pendingPolls = 3;
    this.#finish = () => {
      this.isInstalled = path === APPS.setup;
      this.isOn = this.isInstalled;
      this.files.set(APPS.resultFile, 'ok');
    };
  }
}

const AGENT = {
  supported: true,
  installed: true,
  loaded: true,
  state: 'running',
  pid: 1,
  lastExit: null,
  orchestratorHealthy: true,
};

test('the state decides the buttons: Install, then Turn on when it is off, then Reinstall when it is on', async () => {
  const mac = new FakeComputer();
  const service = new OrchestratorService(mac.options);
  const buttonsNow = async (): Promise<unknown> => {
    await service.refresh();
    return service.snapshot.actions;
  };
  assert.deepEqual(await buttonsNow(), ['start', 'install']);
  mac.isInstalled = true;
  assert.deepEqual(await buttonsNow(), ['turnOn', 'uninstall']);
  mac.isOn = true;
  assert.deepEqual(await buttonsNow(), ['connect', 'reinstall', 'uninstall']);
  mac.hasToken = true;
  assert.deepEqual(await buttonsNow(), ['reinstall', 'restart', 'uninstall']);
  mac.isInstalled = false;
  assert.deepEqual(await buttonsNow(), ['install'], 'an Orchestrator in a Terminal window is not installed');
});

test('Install opens the setup app once, then gets and saves the token', async () => {
  const mac = new FakeComputer();
  const service = new OrchestratorService(mac.options);
  await service.run('install');
  assert.deepEqual(mac.events, [
    `open ${APPS.setup}`,
    `saved ${TOKEN}`,
    ORCHESTRATOR_SERVICE_TEXT.finished.install,
    'changed',
  ]);
  assert.deepEqual(service.snapshot, {
    state: 'running',
    version: '1.0',
    isOutdated: false,
    actions: ['reinstall', 'restart', 'uninstall'],
    running: null,
    error: null,
    windows: [],
  });
});

test('an Orchestrator that works for another window offers one button, which moves it here', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isInstalled: true, isOn: true, hasToken: true, otherGraph: 'Demo' });
  const service = new OrchestratorService(mac.options);
  await service.refresh();
  assert.deepEqual([service.snapshot.state, service.snapshot.actions], ['elsewhere', ['take']]);
  assert.deepEqual(service.snapshot.otherWindow, { graph: 'Demo' });
  await service.maintain();
  assert.deepEqual(mac.takenWith, [], 'nothing but a click moves it');

  await service.run('take');
  assert.equal(service.snapshot.state, 'running');
  assert.deepEqual(mac.takenWith, [undefined]);
  assert.deepEqual(mac.events, [ORCHESTRATOR_SERVICE_TEXT.finished.take, 'changed']);
});

test('the graph of another open window can be chosen, and a closed one says so', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isInstalled: true, isOn: true, hasToken: true });
  const service = new OrchestratorService(mac.options);
  await service.useWindow('closed');
  assert.deepEqual(
    [service.snapshot.state, service.snapshot.running, service.snapshot.error],
    ['running', null, 'Could not move the Orchestrator: That Logseq window is closed. Choose another one.'],
  );
  await service.useWindow('Notes');
  assert.deepEqual([service.snapshot.state, service.snapshot.error], ['elsewhere', null]);
  assert.deepEqual(service.snapshot.otherWindow, { graph: 'Notes' });
});

test('Install and Connect also bring the Orchestrator to the window where they were clicked', async () => {
  const mac = new FakeComputer();
  const service = new OrchestratorService(mac.options);
  await service.run('install');
  assert.deepEqual(mac.takenWith, [TOKEN], 'with the new token, which the settings may not hold yet');
  mac.hasToken = false;
  await service.run('connect');
  assert.deepEqual(mac.takenWith, [TOKEN, TOKEN]);
});

test('a window without a graph can still start the Orchestrator, but a click to move it there says why not', async () => {
  const mac = new FakeComputer();
  const takeWindow = () => Promise.reject(new Error('Open a graph in this window first'));
  const service = new OrchestratorService({ ...mac.options, takeWindow });
  await service.run('install');
  assert.deepEqual([service.snapshot.state, service.snapshot.error], ['running', null]);
  mac.otherGraph = 'Demo';
  await service.run('take');
  assert.deepEqual(
    [service.snapshot.state, service.snapshot.error],
    ['elsewhere', 'Could not use the Orchestrator here: Open a graph in this window first.'],
  );
});

test('Reinstall does not spend its secret on the old Orchestrator, which stops during the installation', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isInstalled: true, isOn: true, hasToken: true });
  const { requestToken, ...options } = mac.options;
  let asked = 0;
  const service = new OrchestratorService({
    ...options,
    requestToken: async (secret) => {
      asked += 1;
      assert.equal(mac.files.get(APPS.resultFile), 'ok', 'asked only after the app finished');
      return requestToken(secret);
    },
  });
  await service.run('reinstall');
  assert.equal(asked, 1);
  assert.equal(service.snapshot.state, 'running');
});

test('a running Orchestrator older than the plugin’s own is outdated until it is reinstalled', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isInstalled: true, isOn: true, hasToken: true });
  let version = '0.1.0';
  const service = new OrchestratorService({ ...mac.options, report: async () => ({ version, agent: AGENT }) });
  await service.refresh();
  assert.equal(service.snapshot.isOutdated, true);
  version = ORCHESTRATOR_VERSION;
  await service.run('reinstall');
  assert.equal(service.snapshot.isOutdated, false);
});

test('Connect needs no app when the Orchestrator can pair, and never registers login on a failed pairing', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isInstalled: true, isOn: true });
  await new OrchestratorService(mac.options).run('connect');
  assert.equal(
    mac.events.some((event) => event.startsWith('open')),
    false,
  );

  const { requestToken, ...options } = mac.options;
  let asked = 0;
  const old = new OrchestratorService({
    ...options,
    requestToken: async (secret) => ((asked += 1) === 1 ? null : requestToken(secret)),
  });
  await old.run('connect');
  assert.equal(mac.events.filter((event) => event === `open ${APPS.setup}`).length, 0);
  assert.match(old.snapshot.error ?? '', /could not pair/);
});

test('Uninstall opens only the uninstall app and leaves the token alone', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isInstalled: true, isOn: true, hasToken: true });
  const service = new OrchestratorService(mac.options);
  await service.run('uninstall');
  assert.deepEqual(mac.events, [`open ${APPS.uninstall}`, ORCHESTRATOR_SERVICE_TEXT.finished.uninstall, 'changed']);
  assert.equal(service.snapshot.state, 'missing');
  assert.equal(mac.files.has(FILES.pairingFile), false);
});

test('Restart asks the Orchestrator itself and reports one that does not come back', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isInstalled: true, isOn: true, hasToken: true });
  const service = new OrchestratorService(mac.options);
  await service.run('restart');
  assert.deepEqual(mac.events, ['restart', ORCHESTRATOR_SERVICE_TEXT.finished.restart, 'changed']);

  mac.isOn = false;
  await service.run('restart');
  assert.match(service.snapshot.error ?? '', /did not answer/);
  assert.equal(service.snapshot.state, 'stopped');
});

test('a second click during an action is ignored', async () => {
  const mac = new FakeComputer();
  const service = new OrchestratorService(mac.options);
  await Promise.all([service.run('install'), service.run('install'), service.run('uninstall')]);
  assert.equal(mac.events.filter((event) => event.startsWith('open')).length, 1);
});

test('an app that cannot open, never starts, fails or hangs is reported, and no token is saved', async () => {
  const cases: [Partial<OrchestratorServiceOptions>, RegExp][] = [
    [{ openApp: async () => Promise.reject(new Error('no such app')) }, /no such app/],
    [{ openApp: async () => undefined }, /did not start/],
    [{ readResult: async () => 'failed' }, /setup\.log/],
    [{ readResult: async () => 'started' }, /in time/],
    [
      {
        writeFile: () => {
          throw new Error('EACCES');
        },
      },
      /EACCES/,
    ],
  ];
  for (const [overrides, expected] of cases) {
    const mac = new FakeComputer();
    const service = new OrchestratorService({ ...mac.options, ...overrides });
    await service.run('install');
    assert.match(service.snapshot.error ?? '', expected);
    assert.equal(service.snapshot.running, null);
    assert.equal(mac.hasToken, false);
    assert.deepEqual(service.snapshot.actions, ['start', 'install', 'command'], 'the copied command is always left');
  }
});

test('only the hash of a new secret reaches the disk', async () => {
  const mac = new FakeComputer();
  const service = new OrchestratorService(mac.options);
  await service.run('install');
  await service.run('reinstall');
  assert.equal(mac.secrets.size, 2);
  const onDisk = [...mac.files.values()].join('\n');
  for (const secret of mac.secrets) assert.equal(onDisk.includes(secret), false);

  const secrets = Array.from({ length: 200 }, createPairingSecret);
  assert.equal(new Set(secrets).size, secrets.length);
  assert.equal(secrets.every(isPairingSecret), true);
  assert.equal(
    secrets.every((secret) => secret.length > ORCHESTRATOR_SERVICE_LIMIT.secretBytes),
    true,
  );
});

test('the buttons need all of Logseq’s desktop functions', () => {
  const apis = {
    openPath: async () => undefined,
    writeFileBytes: () => undefined,
    doAction: async () => null,
  };
  assert.ok(findDesktopApi({ apis }));
  for (const name of Object.keys(apis))
    assert.equal(findDesktopApi({ apis: { ...apis, [name]: undefined } }), undefined);
  for (const logseqWindow of [undefined, null, {}, { apis: null }]) {
    assert.equal(findDesktopApi(logseqWindow), undefined);
  }
});

test('the login files are looked up in the home folder Logseq reports', async () => {
  const windowWith = (dotConfigRoot: unknown): unknown => ({ LSPluginCore: { options: { dotConfigRoot } } });
  const file = '/Users/Alice/Library/LaunchAgents/local.logseq-ai.orchestrator.plist';
  assert.deepEqual(loginServiceFiles(windowWith('/Users/Alice/.logseq'), 'macos'), [file]);
  assert.deepEqual(loginServiceFiles(windowWith('/home/alice/.logseq'), 'linux'), [
    '/home/alice/.config/systemd/user/logseq-ai-orchestrator.service',
    '/home/alice/.config/autostart/logseq-ai-orchestrator.desktop',
  ]);
  const startup =
    'C:/Users/Alice/AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup/logseq-ai-orchestrator.cmd';
  for (const root of ['C:/Users/Alice/.logseq', 'C:\\Users\\Alice\\.logseq']) {
    assert.deepEqual(loginServiceFiles(windowWith(root), 'windows'), [startup]);
  }

  for (const root of [undefined, '', '/.logseq', '/Users/Alice/other']) {
    assert.deepEqual(loginServiceFiles(windowWith(root), 'macos'), []);
  }

  const apiAnswering = (doAction: () => Promise<unknown>) => ({
    openPath: async () => undefined,
    writeFileBytes: () => undefined,
    doAction,
  });
  assert.equal(
    await fileExists(
      apiAnswering(async () => '{"size":1}'),
      file,
    ),
    true,
  );
  assert.equal(
    await fileExists(
      apiAnswering(async () => null),
      file,
    ),
    false,
  );
  assert.equal(
    await fileExists(
      apiAnswering(async () => Promise.reject(new Error('ENOENT'))),
      file,
    ),
    false,
  );
  const onlyAutostart = { ...apiAnswering(async () => null) };
  onlyAutostart.doAction = async (...[action]: unknown[]) => (String(action).endsWith('.desktop') ? '{}' : null);
  assert.equal(await anyFileExists(onlyAutostart, ['/a.service', '/b.desktop']), true);
  assert.equal(await anyFileExists(onlyAutostart, []), false);
});

/** On Linux every opened program is a question for the user, so it must stay rare. */
function linuxService(linux: FakeComputer, overrides: Partial<OrchestratorServiceOptions> = {}): OrchestratorService {
  return new OrchestratorService({
    ...linux.options,
    setupCommand: { ...SETUP_COMMAND, platform: 'linux' },
    ...overrides,
  });
}

test('Linux: Install, Turn on and Uninstall work without a running Orchestrator', async () => {
  const linux = new FakeComputer();
  const service = linuxService(linux);
  await service.refresh();
  assert.deepEqual(service.snapshot.actions, ['start', 'install']);
  await service.run('install');
  assert.equal(service.snapshot.state, 'running');

  linux.isOn = false;
  await service.refresh();
  assert.deepEqual(service.snapshot.actions, ['turnOn', 'uninstall']);
  await service.run('uninstall');
  assert.equal(service.snapshot.state, 'missing');
  assert.deepEqual(
    linux.events.filter((event) => event.startsWith('open')),
    [`open ${APPS.setup}`, `open ${APPS.uninstall}`],
  );
});

test('Linux: a setup that never starts offers the command, and can no longer start late', async () => {
  const linux = new FakeComputer();
  const service = linuxService(linux, { openApp: async () => undefined });
  await service.refresh();
  await service.run('install');
  assert.match(service.snapshot.error ?? '', /did not start/);
  assert.deepEqual(service.snapshot.actions, ['start', 'install', 'command']);
  assert.equal(linux.files.get(APPS.resultFile), 'failed');
});

test('Copy setup command connects by itself once the user has run it', async () => {
  const linux = new FakeComputer();
  let polls = 0;
  const { requestToken } = linux.options;
  const service = linuxService(linux, {
    requestToken: async (secret) => {
      polls += 1;
      if (polls === 5) Object.assign(linux, { isInstalled: true, isOn: true });
      return requestToken(secret);
    },
  });
  await service.run('command');
  assert.deepEqual(linux.events, ['copied', `saved ${TOKEN}`, ORCHESTRATOR_SERVICE_TEXT.finished.command, 'changed']);
  assert.equal(service.snapshot.state, 'running');
  assert.equal(linux.secrets.size, 1);
});

test('the command waits for the new Orchestrator while an old one still answers', async () => {
  const linux = new FakeComputer();
  Object.assign(linux, { isInstalled: true, isOn: true });
  let version = '0.1.0';
  let waits = 0;
  const service = linuxService(linux, {
    report: async () => (linux.hasToken ? { version, agent: AGENT } : 'refused'),
    wait: async () => {
      waits += 1;
      if (waits === 4) version = ORCHESTRATOR_VERSION;
    },
  });
  await service.run('command');
  assert.equal(waits, 4);
  assert.equal(service.snapshot.isOutdated, false);
  assert.equal(service.snapshot.error, null);
});

test('waiting for the command can be stopped, and ends by itself without an Orchestrator', async () => {
  const linux = new FakeComputer();
  let waits = 0;
  const service: OrchestratorService = linuxService(linux, {
    wait: async () => {
      waits += 1;
      if (waits === 3) service.cancel();
    },
  });
  await service.run('command');
  assert.equal(service.snapshot.error, null);
  assert.deepEqual(linux.events, ['copied', 'changed'], 'no success is reported');

  const impatient = linuxService(linux);
  await impatient.run('command');
  assert.match(impatient.snapshot.error ?? '', /no Orchestrator answered/);
  assert.equal(impatient.snapshot.running, null);
});

test('Linux: a running Orchestrator reinstalls, restarts and uninstalls itself', async () => {
  const linux = new FakeComputer();
  Object.assign(linux, { isInstalled: true, isOn: true, hasToken: true });
  const service = linuxService(linux);
  await service.refresh();
  for (const action of ['reinstall', 'restart', 'uninstall'] as const) await service.run(action);
  assert.deepEqual(
    linux.events.filter((event) => ['install', 'restart', 'uninstall'].includes(event)),
    ['install', 'restart', 'uninstall'],
  );
  assert.equal(service.snapshot.state, 'missing');
  assert.equal(
    linux.events.some((event) => event.startsWith('open')),
    false,
  );
});

test('Linux: an Orchestrator too old to reinstall itself leaves the command', async () => {
  const linux = new FakeComputer();
  Object.assign(linux, { isInstalled: true, isOn: true, hasToken: true });
  const service = linuxService(linux, { control: async () => Promise.reject(new Error('macOS only')) });
  await service.refresh();
  await service.run('reinstall');
  assert.match(service.snapshot.error ?? '', /macOS only/);
  assert.deepEqual(service.snapshot.actions, ['reinstall', 'restart', 'uninstall', 'command']);
});

const LAUNCHERS = {
  ...APPS,
  start: 'silent-start',
  terminal: { start: 'visible-start', setup: 'visible-setup', uninstall: 'visible-uninstall' },
};
const LAUNCH_FILES = { ...FILES, apps: LAUNCHERS };

test('Reinstall reads Logseq Desktop status without launching Terminal again or overwriting success', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isInstalled: true, isOn: true, hasToken: true });
  const options = mac.options;
  const api = {
    doAction: async (action: readonly string[]) => {
      assert.deepEqual(action, ['readFile', APPS.resultFile]);
      return JSON.stringify(["~#'", await options.readResult()]);
    },
  };
  const service = new OrchestratorService({
    ...options,
    files: LAUNCH_FILES,
    readResult: () => readSetupResult(api, APPS.resultFile, async () => assert.fail('unexpected resource read')),
  });

  await service.run('reinstall');

  assert.equal(service.snapshot.error, null);
  assert.equal(mac.files.get(APPS.resultFile), 'ok');
  assert.deepEqual(mac.events, [
    `open ${APPS.setup}`,
    `saved ${TOKEN}`,
    ORCHESTRATOR_SERVICE_TEXT.finished.reinstall,
    'changed',
  ]);
});

test('the installer reads plain and Transit status words and falls back for a missing desktop file', async () => {
  const read = (result: unknown) =>
    readSetupResult({ doAction: async () => result }, APPS.resultFile, async () => ' pending\n');
  for (const word of ['pending', 'pending-terminal', 'started', 'ok', 'failed']) {
    assert.equal(await read(`${word}\r\n`), word);
    assert.equal(await read(JSON.stringify(["~#'", `${word}\r\n`])), word);
  }
  assert.equal(await read(`["~#'",null]`), 'pending');
  assert.equal(await read(null), 'pending');
  assert.notEqual(await read(`["other","ok"]`), 'ok');
  assert.notEqual(await read(`["~#'","ok","failed"]`), 'ok');
});

test('all platforms retry once in a terminal when the first launcher fails or never starts', async () => {
  for (const platform of ['macos', 'windows', 'linux'] as const) {
    for (const mode of ['reject', 'pending', 'failed', 'ok']) {
      const computer = new FakeComputer();
      const opened: string[] = [];
      const service = new OrchestratorService({
        ...computer.options,
        files: LAUNCH_FILES,
        setupCommand: { ...SETUP_COMMAND, platform },
        openApp: async (path, visible) => {
          opened.push(path);
          if (!visible) {
            if (mode === 'reject') throw new Error('execution unavailable');
            computer.files.set(APPS.resultFile, mode);
            return;
          }
          assert.equal(computer.files.get(APPS.resultFile), 'pending-terminal');
          await computer.options.openApp(APPS.setup, true);
        },
      });
      await service.run('install');
      assert.deepEqual(opened, [APPS.setup, 'visible-setup']);
      assert.equal(service.snapshot.error, null);
      assert.equal(service.snapshot.state, 'running');
      assert.equal(computer.secrets.size, 1);
    }
  }
});

test('never overlaps a slow launcher or retries after cancellation', async () => {
  for (const cancel of [false, true]) {
    const mac = new FakeComputer();
    let launches = 0;
    const service: OrchestratorService = new OrchestratorService({
      ...mac.options,
      files: LAUNCH_FILES,
      openApp: async () => {
        launches += 1;
        if (cancel) service.cancel();
        else mac.files.set(APPS.resultFile, 'started');
      },
    });
    await service.run('install');
    assert.equal(launches, 1);
    assert.equal(mac.hasToken, false);
    if (cancel) assert.equal(service.snapshot.error, null);
    else assert.match(service.snapshot.error ?? '', /in time/);
  }
});

test('the final copyable command preserves Start and Uninstall intent', async () => {
  for (const action of ['start', 'uninstall'] as const) {
    const mac = new FakeComputer();
    mac.isInstalled = action === 'uninstall';
    const commands = { start: 'run session', uninstall: 'remove service' };
    let copied = '';
    const service = new OrchestratorService({
      ...mac.options,
      commands,
      files: LAUNCH_FILES,
      openApp: async () => {
        throw new Error('blocked');
      },
      copyCommand: async (text) => {
        copied = text;
        service.cancel();
      },
    });
    await service.run(action);
    assert.ok(service.snapshot.actions.includes('command'));
    await service.run('command');
    assert.equal(copied, commands[action]);
    if (action === 'uninstall') assert.equal(mac.files.has(FILES.pairingFile), false);
  }
});

test('two windows share a single session, which can be stopped without registration', async () => {
  const mac = new FakeComputer();
  let launches = 0;
  const options: OrchestratorServiceOptions = {
    ...mac.options,
    files: LAUNCH_FILES,
    openApp: async (path) => {
      assert.equal(path, 'silent-start');
      launches += 1;
      mac.isOn = true;
      mac.files.set(APPS.resultFile, 'ok');
    },
    report: async () =>
      mac.hasToken
        ? { agent: { ...AGENT, session: true, installed: false }, version: ORCHESTRATOR_VERSION }
        : 'refused',
    control: async (action) => {
      assert.equal(action, 'stop');
      mac.isOn = false;
    },
  };
  const left = new OrchestratorService(options);
  const right = new OrchestratorService(options);
  await Promise.all([left.run('start'), right.run('start')]);
  assert.equal(launches, 1);
  assert.equal(right.snapshot.state, 'session');
  await right.run('stop');
  await left.maintain();
  assert.equal(left.snapshot.state, 'missing');
  assert.equal(launches, 1);
});

test('maintenance waits for idle, verifies bundle ownership and checks for a new process and version', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isOn: true, hasToken: true });
  let busy = true;
  let managed = false;
  let paired = false;
  let replacement = false;
  let calls = 0;
  let checks = 0;
  const service = new OrchestratorService({
    ...mac.options,
    requestToken: async () => (paired ? TOKEN : null),
    report: async () => {
      if (replacement) checks += 1;
      return {
        agent: { ...AGENT, managed, busy },
        version: checks >= 3 ? ORCHESTRATOR_VERSION : '0.1.0',
        epoch: checks >= 2 ? 'new' : 'old',
      };
    },
    control: async (action) => {
      assert.equal(action, 'restart');
      calls += 1;
      replacement = true;
    },
  });
  await service.maintain();
  managed = true;
  await service.maintain();
  busy = false;
  await service.maintain();
  assert.equal(calls, 0);
  paired = true;
  await service.maintain();
  assert.equal(calls, 1);
  assert.equal(service.snapshot.error, null);
  assert.equal(service.snapshot.version, ORCHESTRATOR_VERSION);
  await service.maintain();
  assert.equal(calls, 1);
});

test('restarting into the same process never counts as a successful handoff', async () => {
  const mac = new FakeComputer();
  Object.assign(mac, { isOn: true, hasToken: true });
  const service = new OrchestratorService({
    ...mac.options,
    report: async () => ({ agent: AGENT, epoch: 'original', version: ORCHESTRATOR_VERSION }),
  });
  await service.run('restart');
  assert.match(service.snapshot.error ?? '', /did not answer/);
});

test('a cancelled OS launch never opens a second prompt or reports success', async () => {
  const mac = new FakeComputer();
  const service = new OrchestratorService({
    ...mac.options,
    files: LAUNCH_FILES,
    openApp: async (path) => {
      mac.events.push(path);
      throw new Error('Operation canceled by user');
    },
  });
  await service.run('start');
  assert.deepEqual(mac.events, ['silent-start', 'changed']);
  assert.equal(service.snapshot.error, null);
});
