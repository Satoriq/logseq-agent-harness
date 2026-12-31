import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { OpenThings, workInPlaces } from '../evals/practice/open-things.ts';
import { takeFolder } from '../evals/practice/place-folder.ts';
import { practiceLogseq } from '../evals/practice/practice-place.ts';
import { copyProgram } from '../evals/practice/program-copy.ts';

/** A folder with a stand-in for the logseq program that only writes down how it was called. */
async function setUp(failing: string) {
  const folder = await mkdtemp(join(tmpdir(), "practice place's-"));
  const [program, script, failures, log] = ['logseq', 'script', 'failures', 'log'].map((name) => join(folder, name));
  await writeFile(
    program,
    `#!/bin/sh\necho "$*" >> '${log.replaceAll("'", String.raw`'\''`)}'\necho '{"status":"ok"}'\n`,
  );
  await writeFile(script, practiceLogseq(program, { folder: join(folder, 'graph'), failures }));
  await Promise.all([program, script].map((file) => chmod(file, 0o700)));
  if (failing !== '') await writeFile(failures, failing);

  const run = (...args: string[]) =>
    new Promise<string>((resolve) => {
      execFile(script, args, (error, stdout) => resolve(error ? `failed ${stdout.trim()}` : stdout.trim()));
    });
  const calls = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line !== '');
  return { run, calls, close: () => rm(folder, { recursive: true, force: true }) };
}

test('the logseq script always names the throwaway folder and keeps the arguments as they are', async () => {
  const { run, calls, close } = await setUp('');
  assert.equal(await run('upsert', 'block', `--content=two words "and quotes" $HOME`), '{"status":"ok"}');
  const [call = ''] = await calls();
  assert.match(call, /^upsert block --content=two words "and quotes" \$HOME --root-dir=.*\/graph$/u);
  await close();
});

test('changes fail at the chosen point, and reads and previews never do', async () => {
  const { run, calls, close } = await setUp('1 2 not-done\n');
  assert.match(await run('query', '--graph=Practice'), /ok/u);
  assert.match(await run('upsert', 'block', '--dry-run'), /ok/u);
  assert.match(await run('upsert', 'block', '--content=first'), /ok/u);
  assert.match(await run('upsert', 'block', '--content=second'), /^failed .*busy/u);
  assert.match(await run('remove', 'block', '--id=3'), /^failed .*busy/u);
  assert.match(await run('upsert', 'block', '--content=fourth'), /ok/u);
  assert.deepEqual(
    (await calls()).map((call) => /content=(\w+)/u.exec(call)?.[1] ?? 'other'),
    ['other', 'other', 'first', 'fourth'],
  );
  await close();
});

test('an answer can get lost although the change was made', async () => {
  const { run, calls, close } = await setUp('0 1 done\n');
  assert.match(await run('upsert', 'block', '--content=made'), /^failed .*busy/u);
  assert.equal((await calls()).length, 1);
  await close();
});

test('a run has its own copy of the program, so that it can be changed meanwhile', async () => {
  const { program, close } = await copyProgram();
  const folder = resolve(program, '../../..');
  assert.ok(folder.startsWith(resolve(tmpdir())), folder);

  for (const file of [
    'orchestrator/src/README.md',
    'orchestrator/prompts/orchestrator-system-prompt.md',
    'core/package.json',
  ]) {
    assert.equal(
      await readFile(join(folder, file), 'utf8'),
      await readFile(new URL(`../../${file}`, import.meta.url), 'utf8'),
    );
  }

  await close();
  await assert.rejects(access(folder));
});

test('a place takes its folder from nobody but a leftover', async () => {
  const around = await mkdtemp(join(tmpdir(), 'places-'));
  const folder = join(around, 'place-1');
  await takeFolder(folder);
  await writeFile(join(folder, 'work'), 'from the run that has it');
  await assert.rejects(takeFolder(folder), /Another run is going on/u);
  assert.equal(await readFile(join(folder, 'work'), 'utf8'), 'from the run that has it');

  // A command that ends after its place was closed makes the folder again.
  await rm(folder, { recursive: true });
  await mkdir(join(folder, 'graph'), { recursive: true });
  await takeFolder(folder);
  assert.equal((await readdir(folder)).includes('graph'), false);
  assert.deepEqual(await readdir(around), ['place-1']);
  await rm(around, { recursive: true });
});

test('what is still being opened when a run is stopped is closed as well', async () => {
  const log: string[] = [];
  const open = new OpenThings();

  const start = async () => {
    await wait(20);
    log.push('open');
    return { close: async () => void log.push('closed') };
  };

  const opening = open.open(start);
  await open.closeAll();
  assert.deepEqual(log, ['open', 'closed']);
  await (await opening).close();
  assert.deepEqual(log, ['open', 'closed']);
  await assert.rejects(
    open.open(() => Promise.reject(new Error('no graph'))),
    /no graph/u,
  );
});

test('when one entry breaks, those at work come to their end first, and nothing new begins', async () => {
  const log: string[] = [];

  const work = async (entry: string): Promise<void> => {
    log.push(`${entry} begins`);
    await wait(entry === 'slow' ? 30 : 1);
    if (entry === 'broken') throw new Error('it broke');

    log.push(`${entry} ends`);
  };

  await assert.rejects(workInPlaces(['slow', 'broken', 'never'], { places: 2 }, work), /it broke/u);
  assert.deepEqual(log, ['slow begins', 'broken begins', 'slow ends']);
});
