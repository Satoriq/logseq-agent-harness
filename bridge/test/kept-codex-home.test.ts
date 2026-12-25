import assert from 'node:assert/strict';
import { lstat, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { KeptCodexHome } from '../src/providers/codex-cli-provider/kept-codex-home.ts';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const INDEX = 'state.sqlite';

async function setup(t: TestContext) {
  const codexFolder = await mkdtemp(join(tmpdir(), 'lsai-kept-codex-'));
  const runDir = await mkdtemp(join(tmpdir(), 'lsai-kept-run-'));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = codexFolder;
  t.after(async () => {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
    await rm(codexFolder, { recursive: true, force: true });
    await rm(runDir, { recursive: true, force: true });
  });
  const login = join(codexFolder, 'auth.json');
  await writeFile(login, '{"account":1}');
  return { login, runDir, kept: new KeptCodexHome(runDir) };
}

async function borrowed(kept: KeptCodexHome) {
  const { home, release } = await kept.borrow();
  assert.ok(home);
  return { home, release };
}

test('turns share one private Codex folder, also when they start together', POSIX_ONLY, async (t) => {
  const { runDir, kept } = await setup(t);
  const [first, second] = await Promise.all([borrowed(kept), borrowed(kept)]);
  assert.equal(first.home, second.home);
  await writeFile(join(first.home, INDEX), 'index');
  await first.release();
  await second.release();

  const third = await borrowed(kept);
  assert.equal(third.home, first.home);
  assert.ok((await readdir(third.home)).includes(INDEX), 'Codex finds its index again');
  assert.equal((await readdir(runDir)).length, 1);
});

test('a retired folder goes after its last turn, and the next turn gets a new one', POSIX_ONLY, async (t) => {
  const { login, runDir, kept } = await setup(t);
  const running = await borrowed(kept);
  await writeFile(join(running.home, INDEX), 'text of a deleted chat');
  await kept.retire();
  assert.ok((await readdir(running.home)).includes(INDEX), 'the running turn keeps its folder');

  const next = await borrowed(kept);
  assert.notEqual(next.home, running.home);
  assert.ok(!(await readdir(next.home)).includes(INDEX));
  await running.release();
  await assert.rejects(lstat(running.home));

  await next.release();
  await kept.retire();
  assert.deepEqual(await readdir(runDir), [], 'an unused folder goes at once');
  assert.ok((await lstat(login)).isFile(), "the user's own login stays");
});

test('another login, or a login that is no longer a link, gets a new folder', POSIX_ONLY, async (t) => {
  const { login, runDir, kept } = await setup(t);
  const first = await borrowed(kept);
  await first.release();

  await writeFile(login, '{"account":2}');
  const second = await borrowed(kept);
  assert.notEqual(second.home, first.home);
  await second.release();

  await rm(join(second.home, 'auth.json'));
  await writeFile(join(second.home, 'auth.json'), 'a copy');
  const third = await borrowed(kept);
  assert.notEqual(third.home, second.home);
  await third.release();

  await rm(login);
  assert.equal((await kept.borrow()).home, null, 'signed out: no App Server');
  assert.deepEqual(await readdir(runDir), []);
});
