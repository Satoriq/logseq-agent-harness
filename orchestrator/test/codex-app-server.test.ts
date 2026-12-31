import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppServerTurn, isolatedHome } from '../src/providers/codex-cli-provider/app-server.ts';
import { CodexEventReader } from '../src/providers/codex-cli-provider/codex-events.ts';
import type { CodexEventOptions } from '../src/providers/codex-cli-provider/codex-events.ts';
import type { CodexEvent } from '../src/providers/codex-cli-provider/types.ts';

const fake = String.raw`#!/usr/bin/env node
const {createInterface}=require('node:readline');
const threadId='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',turnId='active';
const send=(x)=>console.log(JSON.stringify(x));
const event=(method,params)=>send({method,params:{threadId,turnId,...params}});
const mode=process.env.MODE;
for(const flag of ['app-server','--stdio','shell_tool','plugins','apps','hooks'])if(!process.argv.includes(flag))process.exit(1);
if(process.argv.includes('private message'))process.exit(1);
createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,params}=JSON.parse(line);
 if(method==='initialize')send({id,result:{}});
 if(method==='model/list')send({id,result:{data:[{model:'other'},{model:'automatic',isDefault:true}]}});
 if(method==='thread/resume'&&(params.threadId!==threadId||params.model!=='automatic'||params.permissions!=='logseq'||params.approvalPolicy!=='never'))process.exit(1);
 if(method==='thread/start'&&mode==='resume')process.exit(1);
 if(method==='thread/start'||method==='thread/resume')send({id,result:{thread:{id:threadId},approvalPolicy:'never',instructionSources:[],activePermissionProfile:{id:'logseq'},sandbox:{type:'readOnly',networkAccess:mode==='unsafe'}}});
 if(method==='account/rateLimits/read')send({id,result:{rateLimits:{primary:{usedPercent:100,resetsAt:2000000000}}}});
 if(method==='turn/start'){
   if(params.input[0].text!=='private message')process.exit(1);
   send({id,result:{turn:{id:turnId}}});
   if(mode==='quota')return event('error',{error:{codexErrorInfo:'usageLimitExceeded'},willRetry:false});
   if(mode==='notes'||mode==='notes-only'){
     const say=(id,phase,...parts)=>{
       event('item/started',{item:{type:'agentMessage',id,text:'',phase}});
       for(const delta of parts)event('item/agentMessage/delta',{itemId:id,delta});
       event('item/completed',{item:{type:'agentMessage',id,text:parts.join(''),phase}});
     };
     say('n1','commentary','I will read ','the page.');say('n2','commentary','It links to two more.');
     if(mode==='notes')say('a','final_answer','The answer.');
     return event('turn/completed',{turn:{id:turnId,status:'completed'}});
   }
   if(mode==='thoughts'){
     const thought=(summaryIndex,delta)=>event('item/reasoning/summaryTextDelta',{itemId:'r',summaryIndex,delta});
     event('item/started',{item:{type:'reasoning',id:'r',summary:[],content:[]}});
     thought(0,'Look at ');thought(0,'the page.');thought(1,'Then answer.');thought(9,'lost');
     event('item/completed',{item:{type:'reasoning',id:'r',summary:['Look at the page.','Then answer.'],content:[]}});
     return event('turn/completed',{turn:{id:turnId,status:'completed'}});
   }
   if(mode==='blocked')return event('item/started',{item:{type:'commandExecution'}});
   if(mode==='foreign')return event('item/started',{item:{type:'mcpToolCall',server:'other',tool:'read'}});
   event('thread/tokenUsage/updated',{tokenUsage:{total:{inputTokens:89000},last:{inputTokens:7500},modelContextWindow:200000}});
   event('item/agentMessage/delta',{itemId:'a',delta:'first'});
 }
 if(method==='turn/steer'){
   if(params.expectedTurnId!==turnId||params.threadId!==threadId||params.input[0].text!=='short')process.exit(1);
   send({id,result:{turnId}});
   event('item/agentMessage/delta',{itemId:'a',delta:' second'});
   event('turn/completed',{turn:{id:turnId,status:'completed'}});
 }
});
`;

test(
  'App Server isolates config, streams snapshots, checks steering and rejects unsafe turns',
  { skip: process.platform === 'win32' },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'lsai-app-'));
    try {
      assert.equal((await isolatedHome(root, { CODEX_HOME: root })).home, null);
      await writeFile(join(root, 'auth.json'), '{}');
      await writeFile(join(root, 'config.toml'), 'untrusted');
      const { home } = await isolatedHome(root, { CODEX_HOME: root });
      assert.ok(home);
      assert.deepEqual((await readdir(home)).sort(), ['auth.json', 'sessions']);
      const binaryPath = join(root, 'server.cjs');
      await writeFile(binaryPath, fake, { mode: 0o700 });
      for (const mode of ['ok', 'resume', 'unsafe', 'blocked', 'foreign', 'quota']) {
        const server: AppServerTurn = new AppServerTurn(
          {
            binaryPath,
            cwd: root,
            name: 'codex',
            environment: { PATH: process.env.PATH, MODE: mode, CODEX_HOME: home },
            input: 'private message',
            signal: AbortSignal.timeout(5000),
            maxStderrCharacters: 200,
          },
          {
            orchestratorUrl: 'http://127.0.0.1',
            allowedTools: ['read'],
            model: 'default',
            ...(mode === 'resume' ? { resumeSessionId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', resetModel: true } : {}),
            effort: 'auto',
            web: false,
            systemPromptFile: 'test',
          },
        );
        const events: CodexEvent[] = [];
        let accepted: Promise<boolean> | undefined;
        await server.run((event) => {
          events.push(event);
          if (event.type === 'item.updated' && !accepted) accepted = server.steer('short');
        });
        if (mode === 'ok' || mode === 'resume') {
          assert.equal(server.failure, null);
          assert.equal(await accepted, true);
          assert.deepEqual(server.contextSize, { contextTokens: 7500, contextWindowTokens: 200000 });
          assert.deepEqual(
            events.map((e) => e.item?.text ?? e.type),
            ['thread.started', 'turn.started', 'first', 'first second', 'turn.completed'],
          );
        } else if (mode === 'quota') {
          assert.deepEqual(server.usageLimit, { resetAtMs: 2000000000000 });
          assert.match(server.failure ?? '', /usage limit/);
        } else {
          assert.match(server.failure ?? '', /privacy profile|unsupported action|Unapproved/);
          assert.equal(events.length, mode === 'unsafe' ? 0 : 2);
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

/** What the panel gets from a Codex turn that ends well. */
async function writtenBy(mode: string): Promise<{ thoughts: string[]; answer: string[] }> {
  const root = await mkdtemp(join(tmpdir(), 'lsai-thoughts-'));

  try {
    const binaryPath = join(root, 'server.cjs');
    await writeFile(binaryPath, fake, { mode: 0o700 });
    const server = new AppServerTurn(
      {
        ...{ binaryPath, cwd: root, name: 'codex', input: 'private message', maxStderrCharacters: 200 },
        environment: { PATH: process.env.PATH, MODE: mode, CODEX_HOME: root },
        signal: AbortSignal.timeout(5000),
      },
      {
        ...{
          orchestratorUrl: 'http://127.0.0.1',
          allowedTools: ['read'],
          model: 'default',
          effort: 'auto',
          web: false,
        },
        systemPromptFile: 'test',
      },
    );
    const thoughts: string[] = [];
    const answer: string[] = [];
    const reader = new CodexEventReader({
      request: {
        emit: (event: { type: string; text?: string }) => {
          if (event.type === 'thinking.delta') thoughts.push(event.text ?? '');
          if (event.type === 'text.delta') answer.push(event.text ?? '');
        },
      },
      reporter: { firstToken: () => undefined },
      ...{ subagents: false, allowedToolNames: [], sessionStarted: () => undefined, turnStarted: () => undefined },
      ...{ fail: assert.fail, stop: assert.fail },
    } as unknown as CodexEventOptions);
    await server.run((event) => reader.receive(event));
    reader.finishText();
    assert.equal(server.failure, null);
    return { thoughts, answer };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const skip = process.platform === 'win32';

test('a thought arrives as it is written, and the finished item does not repeat it', { skip }, async () => {
  assert.deepEqual(await writtenBy('thoughts'), { thoughts: ['Look at ', 'the page.', '\nThen answer.'], answer: [] });
});

test('what Codex says between its steps goes with the thinking, not into the answer', { skip }, async () => {
  const thoughts = ['I will read ', 'the page.', '\n\nIt links to two more.'];
  assert.deepEqual(await writtenBy('notes'), { thoughts, answer: ['The answer.'] });
  // Nothing else was said, so an empty reply would lose it.
  assert.deepEqual(await writtenBy('notes-only'), { thoughts, answer: [thoughts.join('')] });
});

test('only Windows refusing a link counts as blocked links, and nothing is left behind', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lsai-links-'));
  const runDir = await mkdtemp(join(tmpdir(), 'lsai-links-run-'));
  const failing = (code: string) => () => Promise.reject(Object.assign(new Error(code), { code }));
  const homeOn = (platform: NodeJS.Platform, code: string) =>
    isolatedHome(runDir, { CODEX_HOME: root }, { platform, link: failing(code) });

  try {
    const noLogin = { home: null, isLinkBlocked: false };
    assert.deepEqual(await homeOn('win32', 'EPERM'), noLogin, 'without a login file the links are not the reason');
    await writeFile(join(root, 'auth.json'), '{}');
    assert.deepEqual(await homeOn('win32', 'EPERM'), { home: null, isLinkBlocked: true });
    assert.deepEqual(await homeOn('win32', 'ENOSPC'), { home: null, isLinkBlocked: false });
    assert.deepEqual(await homeOn('linux', 'EPERM'), { home: null, isLinkBlocked: false });
    assert.deepEqual(await readdir(runDir), []);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(runDir, { recursive: true, force: true });
  }
});
