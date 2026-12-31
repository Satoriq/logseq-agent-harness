import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatStore } from '../src/chats/chat-store/index.ts';
import { TurnRunner, type StartTurnInput } from '../src/chats/turn-runner/index.ts';
import { queuedTurnFrom, turnInputFrom } from '../src/chats/turn-runner/turn-queue.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import type { ConsultRequest, Provider, TurnRequest } from '../src/providers/provider-types.ts';
import { firstUnseenIndex } from '../src/providers/provider-utils.ts';
import { isTemporaryFailure } from '../src/providers/temporary-failure.ts';
import { parseVerdict } from '../src/chats/turn-runner/continue-mode/completion-check.ts';
import { growingDelay } from '../src/chats/turn-runner/continue-mode/waits.ts';
import { CompletionLimit, claudeLimit, codexLimit, quotaError } from '../src/providers/usage-limit.ts';

const request: StartTurnInput = {
  text: 'Finish all ten items',
  providerId: 'claude',
  model: 'opus',
  effort: 'auto',
  contextUuids: [],
  continueMode: { second: { provider: 'codex', model: 'gpt', effort: 'high', shareContext: false } },
};
const limit = (ms = 60000) => ({
  stopReason: 'error' as const,
  error: 'quota',
  usageLimit: { resetAtMs: Date.now() + ms },
});
function reply(req: TurnRequest, text: string) {
  req.emit({ type: 'text.delta', text });
  return { stopReason: 'end' as const };
}

type Check = NonNullable<Provider['complete']>;

async function setup(
  run: Provider['runTurn'],
  check: Check = async () => 'DONE',
  before?: { dir: string; id: string },
) {
  const dir = before?.dir ?? (await mkdtemp(join(tmpdir(), 'lsai-continue-')));
  const store = new ChatStore(dir);
  const id = before?.id ?? (await store.create('Continue')).id;
  const calls: TurnRequest[] = [];
  const providers: Provider[] = ['claude', 'codex'].map((provider) => ({
    id: provider,
    label: provider,
    locality: 'cloud',
    models: async () => [{ id: provider === 'claude' ? 'opus' : 'gpt', label: provider, efforts: ['auto', 'high'] }],
    runTurn: async (req) => {
      calls.push(req);
      return run(req);
    },
    complete: check,
  }));
  const turns = new TurnRunner({
    modePrompt: async () => 'Check every count.',
    store,
    providers,
    epoch: 'test',
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    continueRetryMs: 5,
  });
  const send = async (input = request) => {
    await (
      await turns.start(id, input)
    ).done;
  };
  return { dir, store, id, turns, calls, send };
}

/** The question of a completion check, as data. */
const evidence = (question: string) => JSON.parse(question);
const notices = (s: Awaited<ReturnType<typeof setup>>) =>
  s.turns
    .eventLog(s.id)
    .since(0)
    .events.flatMap((event) => (event.type === 'notice' ? [event.data.message] : []));

async function until(isReady: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 400 && !(await isReady()); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(await isReady());
}

test('only exhausted quota windows count, and all must reset', () => {
  assert.deepEqual(
    codexLimit({ primary: { usedPercent: 100, resetsAt: 1 }, secondary: { usedPercent: 100, resetsAt: 2 } }),
    { resetAtMs: 2000 },
  );
  assert.deepEqual(codexLimit({ primary: { usedPercent: 90, resetsAt: 3 } }), {});
  assert.equal(claudeLimit({ status: 'allowed_warning', resetsAt: 3 }), undefined);
  assert.equal(claudeLimit({ status: 'rejected', errorCode: 'credits_required' }), undefined);
  assert.deepEqual(claudeLimit({ status: 'rejected', resetsAt: 4 }), { resetAtMs: 4000 });
  assert.ok(quotaError({ codexErrorInfo: 'usageLimitExceeded' }));
  assert.ok(!quotaError('tool limit reached'));
  assert.ok(!quotaError('HTTP 429 insufficient_quota'));
});

for (const shareContext of [false, true]) {
  test(`backup has an isolated session, sharing = ${shareContext}`, async () => {
    const s = await setup(async (req) => {
      if (req.model === 'gpt') return reply(req, 'All ten finished');
      reply(req, 'Completed item one');
      return limit();
    });
    for (const provider of ['claude', 'local']) {
      await s.store.append(s.id, {
        role: 'user',
        parts: [{ type: 'text', text: provider + ' history' }],
        meta: { provider, locality: provider === 'local' ? 'local' : 'cloud' },
      });
    }
    const input = structuredClone(request);
    const second = input.continueMode?.second;
    assert.ok(second);
    second.shareContext = shareContext;
    await s.send(turnInputFrom(queuedTurnFrom(input)));
    assert.equal(s.calls.length, 2);
    const backup = s.calls[1];
    assert.ok(backup?.separateSession);
    assert.equal(backup.effort, 'high');
    assert.equal(backup.continuing?.previous, 'claude');
    assert.equal(backup.continuing?.progress, shareContext ? 'Completed item one' : '');
    assert.equal(JSON.stringify(backup.messages).includes('claude history'), shareContext);
    assert.doesNotMatch(JSON.stringify(backup.messages), /local history/);
    assert.equal(backup.messages.at(-1)?.parts[0]?.type, 'text');
    const messages = await s.store.messages(s.id);
    assert.deepEqual(
      messages.slice(-2).map((item) => item.meta?.provider),
      ['claude', 'codex'],
    );
    assert.equal((await s.store.get(s.id))?.provider, 'claude');
  });
}

test('both limited, the earlier reset wins, in either direction', async () => {
  for (const winner of ['opus', 'gpt']) {
    let count = 0;
    const s = await setup(async (req) =>
      ++count <= 2 ? limit(req.model === winner ? 180 : 60000) : reply(req, 'Finished'),
    );
    await s.send();
    assert.deepEqual(
      s.calls.map((call) => call.model),
      ['opus', 'gpt', winner],
    );
  }
});

test('Stop interrupts a wait without sending another request', async () => {
  const s = await setup(async () => limit());
  const events = s.turns.eventLog(s.id);
  events.subscribe((event) => {
    if (event.type === 'notice' && event.data.message.includes('will retry')) s.turns.cancel(s.id);
  });
  await s.send({ ...request, continueMode: {} });
  assert.equal(s.calls.length, 1);
  assert.equal(s.turns.isBusy(s.id), false);
  assert.ok(events.since(0).events.some((e) => e.type === 'turn.end' && e.data.stopReason === 'cancelled'));
});

test('a separate completion check continues missing work on the same model and finishes on verification', async () => {
  const checks: string[] = [];
  const s = await setup(
    async (req) => reply(req, req.continuing?.attempt === 1 ? '5 out of 10' : '6 out of 10'),
    async (req) => {
      checks.push(req.question);
      return checks.length === 3 ? 'DONE' : 'MORE';
    },
  );
  await s.send();
  assert.deepEqual(
    s.calls.map((call) => call.model),
    ['opus', 'opus', 'opus'],
  );
  assert.match(checks[0] ?? '', /Finish all ten items/);
  assert.match(s.calls[1]?.continuing?.progress ?? '', /5 out of 10/);
});

test('no retries for errors, ambiguity, blocked goals, denied approvals or disabled mode', async () => {
  for (const status of ['error', 'unclear', 'BLOCKED', 'denied', 'off']) {
    const s = await setup(
      async (req) => {
        if (status === 'error') return { stopReason: 'error', error: 'login failed' };
        if (status === 'denied')
          s.turns
            .eventLog(s.id)
            .append('approval.resolved', { id: 'card', outcome: 'rejected', detail: '' }, req.turnId);
        return reply(req, 'usage limit reached');
      },
      async () => (['off', 'denied'].includes(status) ? 'MORE' : status),
    );
    await s.send(status === 'off' ? { ...request, continueMode: undefined } : request);
    assert.equal(s.calls.length, 1);
  }
});

test('backup model and effort are validated before the primary runs', async () => {
  const s = await setup(async () => limit());
  await assert.rejects(
    s.send({
      ...request,
      continueMode: { second: { provider: 'codex', model: 'gpt', effort: 'max', shareContext: true } },
    }),
    /effort/,
  );
  assert.equal(s.calls.length, 0);
});

test('a limit after a partial answer does not send earlier replies through the completion check', async () => {
  const reviews: string[] = [];
  let passes = 0;
  const s = await setup(
    async (req) => {
      if (req.model === 'gpt') return reply(req, 'Second provider answer');
      if (++passes === 1) return reply(req, 'Private progress');
      return limit();
    },
    async (req) => {
      reviews.push(req.question);
      return req.model === 'opus' ? 'MORE' : 'DONE';
    },
  );
  await s.send();
  assert.equal(reviews.length, 2);
  assert.doesNotMatch(reviews[1] ?? '', /Private progress/);
});

test('the completion check continues past five distinct incomplete answers', async () => {
  let calls = 0;
  const s = await setup(
    async (req) => reply(req, `Finished item ${req.continuing?.attempt}`),
    async () => (calls++ === 6 ? 'DONE\nFinished all items. Checked the results.' : 'MORE'),
  );
  await s.send();
  assert.equal(s.calls.length, 7);
  assert.equal(s.turns.continuous.get(s.id)?.state, 'finished');
});

test('a lone provider resumes its own task after a reset without changing the turn ID', async () => {
  let count = 0;
  const s = await setup(async (req) => (++count === 1 ? limit(150) : reply(req, 'All done')));
  await s.send({ ...request, continueMode: {} });
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[0]?.turnId, s.calls[1]?.turnId);
  assert.equal(s.calls[1]?.model, 'opus');
  assert.equal(s.calls[1]?.continuing?.previous, 'claude');
});

test('limited reviews restart with identical evidence without repeating the work', async () => {
  const checks: string[] = [];
  const s = await setup(
    async (req) => reply(req, 'Saved answer'),
    async (req) => {
      checks.push(req.question);
      if (checks.length === 1) throw new CompletionLimit({ resetAtMs: Date.now() + 100 });
      return 'DONE';
    },
  );
  await s.send();
  assert.equal(s.calls.length, 1);
  assert.equal(checks.length, 2);
  assert.equal(checks[0], checks[1]);
  assert.equal((await s.store.messages(s.id)).length, 2);
});

test('Continue retries past eight quota failures and retains the verified summary', async () => {
  let attempts = 0;
  const s = await setup(
    async (req) => (++attempts <= 9 ? limit(120) : reply(req, 'Done')),
    async () => 'DONE\nAll ten complete. Checked the list.',
  );
  await s.send({ ...request, continueMode: {} });
  assert.equal(attempts, 10);
  assert.equal(s.turns.continuous.get(s.id)?.summary, 'All ten complete. Checked the list.');
});
test('stalled work remains active with a warning until stopped', async () => {
  const s = await setup(
    async (req) => reply(req, 'Trying again'),
    async () => 'STALLED\nNothing changed. Checking again.',
  );
  const started = await s.turns.start(s.id, request);
  try {
    for (let i = 0; i < 100 && s.turns.continuous.get(s.id)?.state !== 'warning'; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(s.turns.continuous.get(s.id)?.state, 'warning');
    assert.equal(s.turns.isBusy(s.id), true);
  } finally {
    s.turns.cancel(s.id);
    await started.done;
  }
  assert.equal(s.turns.continuous.has(s.id), false);
});

test('Continue prompt reaches the worker and the verifier without changing verdict parsing', async () => {
  let review = '';
  const s = await setup(
    async (req) => reply(req, 'Completed.'),
    async (req) => {
      review = req.systemPrompt ?? '';
      return 'DONE';
    },
  );
  await s.send();
  assert.equal(s.calls[0]?.continuePrompt, 'Check every count.');
  assert.match(review, /Check every count/);
  assert.match(review, /DONE/);
});

const withCodex = (shareContext: boolean): StartTurnInput => ({
  ...request,
  continueMode: { second: { provider: 'codex', model: 'gpt', effort: 'high', shareContext } },
});

test('sharing keeps out local messages shared with the first provider only, and what the user refused', async () => {
  const s = await setup(async (req) => (req.model === 'gpt' ? reply(req, 'Finished') : limit()));
  const say = (text: string, provider: string) =>
    s.store.append(s.id, {
      role: 'user',
      parts: [{ type: 'text', text }],
      meta: { provider, locality: provider === 'ollama' ? 'local' : 'cloud' },
    });
  await say('LOCAL_NOTE', 'ollama');
  await say('REFUSED_NOTE', 'claude');
  await s.store.update(s.id, { shares: { claude: { asked: 2, upTo: 2 }, codex: { asked: 2, upTo: 0 } } });
  await say('LATER_NOTE', 'claude');
  await say('OWN_NOTE', 'codex');
  await s.send(withCodex(true));

  const [first, backup] = s.calls.map((call) => JSON.stringify(call.messages));
  assert.match(first ?? '', /LOCAL_NOTE.*REFUSED_NOTE.*LATER_NOTE/);
  assert.match(backup ?? '', /LATER_NOTE.*OWN_NOTE/);
  assert.doesNotMatch(backup ?? '', /LOCAL_NOTE|REFUSED_NOTE/);
  assert.ok(notices(s).some((message) => message.startsWith('2 earlier message(s) were not passed to codex')));
});

test('a verdict is read through Markdown, labels and a summary on its line, but never out of a sentence', () => {
  for (const text of ['DONE', 'DONE.', '**DONE**', '```\nDONE', 'Verdict: DONE', 'Final status: **DONE**']) {
    assert.equal(parseVerdict(text)?.status, 'DONE', text);
  }
  assert.deepEqual(parseVerdict('DONE: All ten are there.'), {
    status: 'DONE',
    summary: 'All ten are there.',
    checklist: [],
  });
  for (const text of ['Not DONE', 'Не DONE', 'NOT DONE', 'I think it is done', 'UNDONE', '']) {
    assert.equal(parseVerdict(text), undefined, text);
  }
});

test('an open item on the checklist outranks a DONE', () => {
  const verdict = parseVerdict('DONE\nAll good. Checked.\n- [x] Page one\n1. [ ] Page two');
  assert.equal(verdict?.status, 'MORE');
  assert.equal(verdict?.summary, 'All good. Checked.');
  assert.deepEqual(verdict?.checklist, [
    { text: 'Page one', isDone: true },
    { text: 'Page two', isDone: false },
  ]);
});

test('a check that fails or answers in the wrong form runs again without repeating the work', async () => {
  let checks = 0;
  const s = await setup(
    async (req) => reply(req, 'Saved answer'),
    async () => {
      checks++;
      if (checks === 1) throw new Error('timed out');
      return checks === 2 ? 'I am not sure' : 'DONE\nAll done. Checked.';
    },
  );
  await s.send();
  assert.equal(s.calls.length, 1);
  assert.equal(checks, 3);
  assert.equal(s.turns.continuous.get(s.id)?.state, 'finished');
});

test('a check that never works keeps the answer and asks for attention', async () => {
  const s = await setup(
    async (req) => reply(req, 'Saved answer'),
    async () => 'unclear',
  );
  await s.send();
  assert.equal(s.calls.length, 1);
  assert.equal(s.turns.continuous.get(s.id)?.state, 'warning');
});

test('an outage is waited out on the same provider, and other errors still end the run', async () => {
  let tries = 0;
  const s = await setup(async (req) =>
    ++tries <= 4 ? { stopReason: 'error', error: 'claude: API Error: 529 overloaded_error' } : reply(req, 'Done'),
  );
  await s.send(withCodex(false));
  assert.deepEqual(new Set(s.calls.map((call) => call.model)), new Set(['opus']));
  assert.equal(s.calls.length, 5);
  assert.equal(s.turns.continuous.get(s.id)?.state, 'finished');
  assert.ok(
    !s.turns
      .eventLog(s.id)
      .since(0)
      .events.some((event) => event.type === 'error'),
  );

  for (const text of ['API Error: Connection error.', 'read ECONNRESET', 'unexpected status 503 Service Unavailable']) {
    assert.ok(isTemporaryFailure(text), text);
  }
  for (const text of ['Not logged in', 'could not start claude: spawn ENOENT', 'API Error: 400 bad request']) {
    assert.ok(!isTemporaryFailure(text), text);
  }
});

function card(
  s: Awaited<ReturnType<typeof setup>>,
  req: TurnRequest,
  outcome: 'applied' | 'failed' | 'rejected',
  tool = 'update_blocks',
) {
  const events = s.turns.eventLog(s.id);
  const id = `${outcome}-${Math.random()}`;
  const view = { id, chatId: s.id, turnId: req.turnId, createdAt: 0, tool, title: 'TITLE_CANARY' };
  events.append(
    'approval.request',
    { ...view, target: '', body: { kind: 'text', text: '' }, warnings: [] },
    req.turnId,
  );
  events.append('approval.resolved', { id, outcome, detail: 'DETAIL_CANARY' }, req.turnId);
}

test('a failed change does not end the run, and the check gets counts of what really happened', async () => {
  const questions: string[] = [];
  const s: Awaited<ReturnType<typeof setup>> = await setup(
    async (req) => {
      const events = s.turns.eventLog(s.id);
      events.append('tool.start', { callId: 'a', name: 'get_page', label: 'LABEL_CANARY' }, req.turnId);
      events.append('tool.end', { callId: 'a', ok: true, summary: '1 item' }, req.turnId);
      card(s, req, 'failed');
      card(s, req, 'applied');
      return reply(req, 'Fixed it on the second try');
    },
    async (req) => {
      questions.push(req.question);
      return 'DONE';
    },
  );
  await s.send();
  assert.equal(s.turns.continuous.get(s.id)?.state, 'finished');
  assert.deepEqual(evidence(questions[0] ?? '').recorded, {
    calls: { get_page: { succeeded: 1 } },
    changes: { update_blocks: { failed: 1, applied: 1 } },
  });
  assert.doesNotMatch(questions[0] ?? '', /CANARY/);
});

test('a declined change still ends the run', async () => {
  const s: Awaited<ReturnType<typeof setup>> = await setup(
    async (req) => {
      card(s, req, 'rejected');
      return reply(req, 'The user said no');
    },
    async () => 'MORE',
  );
  await s.send();
  assert.equal(s.calls.length, 1);
  assert.equal(s.turns.continuous.get(s.id)?.state, 'warning');
});

test('the check sees attached text files', async () => {
  let question = '';
  const s = await setup(
    async (req) => reply(req, 'Did all'),
    async (req) => {
      question = req.question;
      return 'DONE';
    },
  );
  await s.send({ ...request, text: '', attachments: [{ type: 'file', name: 'tasks.md', text: 'Task seven' }] });
  assert.match(evidence(question).request, /tasks\.md.*\n.*Task seven/);
});

test('the next attempt gets the open results, and the next check its own checklist', async () => {
  const questions: string[] = [];
  const s = await setup(
    async (req) => reply(req, `Attempt ${req.continuing?.attempt}`),
    async (req) => {
      questions.push(req.question);
      return questions.length === 1
        ? 'MORE\nOne is done. Two is missing.\n- [x] Page one\n- [ ] Page two'
        : 'DONE\nBoth are done. Checked.\n- [x] Page one\n- [x] Page two';
    },
  );
  await s.send();
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1]?.continuing?.openWork, 'One is done. Two is missing.\n- Page two');
  assert.equal(evidence(questions[0] ?? '').checklist, undefined);
  assert.equal(evidence(questions[1] ?? '').checklist.length, 2);
});

for (const share of [false, true]) {
  test(`what a check found open crosses to the second provider only when sharing, sharing = ${share}`, async () => {
    const lists: unknown[] = [];
    let passes = 0;
    const s = await setup(
      async (req) => (req.model === 'gpt' || ++passes === 1 ? reply(req, `Reply ${req.model}`) : limit()),
      async (req) => {
        if (req.model === 'gpt') lists.push(evidence(req.question).checklist);
        return req.model === 'gpt' ? 'DONE' : 'MORE\nFIRST_CANARY\n- [ ] ITEM_CANARY';
      },
    );
    await s.send(withCodex(share));
    const backup = s.calls.at(-1);
    assert.equal(backup?.model, 'gpt');
    assert.equal(JSON.stringify(backup?.continuing).includes('CANARY'), share);
    assert.deepEqual(lists, [undefined]);
  });
}

test('work that stays stuck gets a new session, whose replies are news to the chat session', async () => {
  const s = await setup(
    async (req) => reply(req, `Attempt ${req.continuing?.attempt}`),
    async (req) => (evidence(req.question).reply === 'Attempt 4' ? 'DONE' : 'STALLED\nNothing moved. Still open.'),
  );
  await s.send({ ...request, continueMode: {} });
  const sessions = s.calls.map((call) => call.separateSession);
  assert.equal(sessions[0], undefined);
  assert.equal(sessions[1], undefined);
  assert.ok(sessions[2]);
  assert.equal(sessions[2], sessions[3]);

  const messages = await s.store.messages(s.id);
  assert.deepEqual(
    messages.map((message) => message.meta?.separate),
    [undefined, undefined, undefined, true, true],
  );
  const asked = [...messages, { id: 'new', role: 'user' as const, ts: 0, parts: [], meta: { turnId: 'new' } }];
  assert.equal(firstUnseenIndex(asked, 'claude'), 3);
  assert.equal(firstUnseenIndex(asked, 'codex', messages[0]?.meta?.turnId), 3);
});

test('a checklist that ticks nothing new counts as stuck, whatever the replies say', async () => {
  let checks = 0;
  const s = await setup(
    async (req) => reply(req, `Great progress ${req.continuing?.attempt}`),
    async () => (++checks === 8 ? 'DONE' : 'MORE\nMoving on. More to do.\n- [x] One\n- [ ] Two'),
  );
  await s.send();
  assert.equal(checks, 8);
  assert.ok(notices(s).some((message) => message.includes('new session')));
});

test('delays double up to half an hour', () => {
  assert.deepEqual(
    [1, 2, 3, 50].map((failures) => growingDelay(failures, 15_000)),
    [15_000, 30_000, 60_000, 1_800_000],
  );
});

test('a wait survives a restart of the Orchestrator with the same request, and runs once', async () => {
  const before = await setup(async () => limit(400));
  const started = await before.turns.start(before.id, { ...request, continueMode: {} });
  await until(async () => (await before.store.get(before.id))?.continuing?.wait !== undefined);
  before.turns.close();
  await started.done;

  const after = await setup(async (req) => reply(req, 'Finished after the restart'), undefined, before);
  await after.turns.resumeQueues();
  assert.equal(after.turns.isBusy(after.id), true);
  assert.equal(after.turns.continuous.get(after.id)?.limited, true);
  await until(() => !after.turns.isBusy(after.id));

  assert.equal(after.calls.length, 1);
  assert.equal(after.calls[0]?.turnId, started.turnId);
  assert.equal(after.calls[0]?.continuing?.attempt, 2);
  assert.deepEqual(
    (await after.store.messages(after.id)).map((message) => message.role),
    ['user', 'assistant'],
  );
  assert.equal((await after.store.get(after.id))?.continuing, undefined);
});

test('after a restart the next attempt still gets the results that the last check found open', async () => {
  const check = async () => 'MORE\nOne is done. Two is missing.\n- [x] Page one\n- [ ] Page two';
  const before = await setup(async (req) => (req.continuing?.attempt === 1 ? reply(req, 'One') : limit(300)), check);
  const started = await before.turns.start(before.id, { ...request, continueMode: {} });
  await until(async () => (await before.store.get(before.id))?.continuing?.wait !== undefined);
  before.turns.close();
  await started.done;

  const after = await setup(async (req) => reply(req, 'Two'), undefined, before);
  await after.turns.resumeQueues();
  await until(() => !after.turns.isBusy(after.id));
  assert.equal(after.calls[0]?.continuing?.openWork, '- Page two');
});

test('Stop during a wait leaves nothing to resume', async () => {
  const s = await setup(async () => limit());
  const started = await s.turns.start(s.id, { ...request, continueMode: {} });
  await until(async () => (await s.store.get(s.id))?.continuing?.wait !== undefined);
  s.turns.cancel(s.id);
  await started.done;
  assert.equal((await s.store.get(s.id))?.continuing, undefined);
});

test('work cut off by a restart is not repeated by itself', async () => {
  const before = await setup(
    (req) => new Promise((resolve) => req.signal.addEventListener('abort', () => resolve({ stopReason: 'cancelled' }))),
  );
  const started = await before.turns.start(before.id, request);
  await until(() => before.calls.length === 1);
  before.turns.close();
  await started.done;

  const after = await setup(async (req) => reply(req, 'never'), undefined, before);
  await after.turns.resumeQueues();
  assert.equal(after.calls.length, 0);
  assert.equal(after.turns.continuous.get(after.id)?.state, 'error');
  assert.equal((await after.store.get(after.id))?.continuing, undefined);
});

test('a queued message stays queued when the Orchestrator closes', async () => {
  const s = await setup(async () => limit());
  const started = await s.turns.start(s.id, { ...request, continueMode: {} });
  await until(async () => (await s.store.get(s.id))?.continuing?.wait !== undefined);
  await s.turns.start(s.id, { ...request, text: 'Next question', continueMode: undefined });
  s.turns.close();
  await started.done;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(s.calls.length, 1);
  assert.equal((await s.store.get(s.id))?.queue?.length, 1);
});

const checker = { provider: 'codex' as const, model: 'gpt', effort: 'high' as const };
const checked = { ...request, continueMode: { checker } };
const checkedBy = (checks: ConsultRequest[]) => checks.map((check) => check.model);

test('the chosen model checks the answers, and the current model does all of the work', async () => {
  const checks: ConsultRequest[] = [];
  const s = await setup(
    async (req) => reply(req, `Part ${req.continuing?.attempt}`),
    async (check) => {
      checks.push(check);
      return checks.length === 1 ? 'MORE\nOne left.\n- [x] a\n- [ ] b' : 'DONE';
    },
  );
  await s.send(turnInputFrom(queuedTurnFrom(checked)));
  assert.deepEqual(checkedBy(checks), ['gpt', 'gpt']);
  assert.equal(checks[0]?.effort, 'high');
  assert.equal(evidence(checks[1]?.question ?? '').reply, 'Part 2');
  assert.deepEqual(
    s.calls.map((call) => call.model),
    ['opus', 'opus'],
  );
  assert.match(s.calls[1]?.continuing?.openWork ?? '', /One left\.\n- b/, 'the worker gets what the other model found');
  assert.ok(notices(s).includes('Checking the answer with codex · gpt…'));
});

test('a limit of the chosen checker leaves the check to the current model until the limit resets', async () => {
  const checks: ConsultRequest[] = [];
  const s = await setup(
    async (req) => {
      if (req.continuing?.attempt === 3) await new Promise((resolve) => setTimeout(resolve, 320));
      return reply(req, `Part ${req.continuing?.attempt}`);
    },
    async (check) => {
      checks.push(check);
      if (checks.length === 1) throw new CompletionLimit({ resetAtMs: Date.now() + 300 });
      return checks.length === 4 ? 'DONE' : 'MORE';
    },
  );
  await s.send(checked);
  assert.deepEqual(checkedBy(checks), ['gpt', 'opus', 'opus', 'gpt']);
  assert.equal(checks[0]?.question, checks[1]?.question);
  assert.equal(s.calls.length, 3, 'no work is repeated');
  assert.ok(notices(s).includes('codex reached a usage limit.'));
});

test('when both checkers are limited, the one that resets first checks', async () => {
  for (const winner of ['gpt', 'opus']) {
    const checks: ConsultRequest[] = [];
    const s = await setup(
      async (req) => reply(req, 'Saved answer'),
      async (check) => {
        checks.push(check);
        if (checks.length > 2) return 'DONE';
        throw new CompletionLimit({ resetAtMs: Date.now() + (check.model === winner ? 150 : 60_000) });
      },
    );
    await s.send(checked);
    assert.deepEqual(checkedBy(checks), ['gpt', 'opus', winner]);
    assert.equal(s.calls.length, 1);
  }
});

test('a chosen checker that fails or answers in the wrong form hands the check over at once', async () => {
  for (const problem of ['throws', 'chatters']) {
    const checks: ConsultRequest[] = [];
    const s = await setup(
      async (req) => reply(req, 'Saved answer'),
      async (check) => {
        checks.push(check);
        if (check.model === 'opus') return 'DONE';
        if (problem === 'throws') throw new Error('not signed in');
        return 'I would say that it looks fine.';
      },
    );
    await s.send(checked);
    assert.deepEqual(checkedBy(checks), ['gpt', 'opus']);
    assert.equal(s.turns.continuous.get(s.id)?.state, 'finished');
    assert.ok(notices(s).includes('codex could not check the answer.'));
  }
});

test('the chosen checker is validated before any work, and must be the other provider', async () => {
  const s = await setup(async (req) => reply(req, 'Done'));
  for (const wrong of [
    { ...checker, model: 'missing' },
    { ...checker, effort: 'max' as const },
    { ...checker, provider: 'claude' as const, model: 'opus' },
  ]) {
    await assert.rejects(s.turns.start(s.id, { ...request, continueMode: { checker: wrong } }));
  }
  assert.equal(s.calls.length, 0);
});

test('denying text at a banned-words card is not a declined change', async () => {
  const questions: string[] = [];
  const s: Awaited<ReturnType<typeof setup>> = await setup(
    async (req) => {
      card(s, req, 'rejected', 'banned_words');
      return reply(req, 'Answered without that note');
    },
    async (req) => {
      questions.push(req.question);
      return 'DONE';
    },
  );
  await s.send();
  assert.equal(s.turns.continuous.get(s.id)?.state, 'finished');
  assert.deepEqual(evidence(questions[0] ?? '').recorded.changes, {});
});
