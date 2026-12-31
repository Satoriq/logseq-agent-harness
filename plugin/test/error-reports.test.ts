import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import type { PanelError } from '../../core/src/contracts/panel-errors.ts';
import { ErrorReports } from '../src/shared/error-reports/index.ts';
import { reportText, whenText } from '../src/chat/error-report-dialog/report-text.ts';
import { versionsLine } from '../src/shared/warning-log/details.ts';

test('what the Orchestrator gets has no text of the error, and repeats are one entry', async () => {
  const sent: PanelError[] = [];
  const reports = new ErrorReports(() => ({
    add: async (errors) => sent.push(...errors),
    read: async () => 'orchestrator log',
  }));
  const error = new TypeError('PRIVATE');
  error.stack = 'TypeError: PRIVATE\n    at send (/Users/PRIVATE/index.js:3:4)';
  for (let i = 0; i < 3; i++) reports.record({ source: 'send', message: 'timed out: PRIVATE', error });
  assert.deepEqual(await reports.view(), { log: 'orchestrator log', hasOrchestratorLog: true });
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0]?.reason, sent[0]?.exception, sent[0]?.frames], ['timeout', 'TypeError', ['index.js:3:4']]);
  assert.doesNotMatch(JSON.stringify(sent), /PRIVATE/);
});

test('without an Orchestrator the errors are shown, and sent once it answers', async () => {
  const sent: PanelError[] = [];
  let isOn = false;
  const answer = <T>(value: T) => (isOn ? Promise.resolve(value) : Promise.reject(new Error('off')));
  const reports = new ErrorReports(() => ({
    add: (errors) => answer(errors).then((taken) => sent.push(...taken)),
    read: () => answer('orchestrator log'),
  }));
  reports.record({ source: 'connection', message: 'cannot reach the orchestrator PRIVATE' });
  const offline = await reports.view();
  assert.equal(offline.hasOrchestratorLog, false);
  assert.match(offline.log, /Not in Errors\.md · Panel [\d.]+ · connection · unreachable$/);
  isOn = true;
  assert.equal((await reports.view()).log, 'orchestrator log');
  assert.equal(sent.length, 1);
  assert.equal((await new ErrorReports(() => null).view()).hasOrchestratorLog, false);
});

test('a report has the time, the steps, the versions and the log', () => {
  const at = Date.UTC(2026, 11, 25, 9, 5);
  assert.match(whenText(at), /\(2026-12-25 09:05 UTC\)$/);
  const versions = versionsLine({ settings: { orchestratorToken: 'PRIVATE' }, orchestrator: '1.2.3', host: 'PRIVATE' });
  const text = reportText({ when: whenText(at), steps: '', versions, log: '- entry' });
  assert.match(text, /\(not filled in\)[\s\S]*Orchestrator 1\.2\.3[\s\S]*```\n- entry\n```$/);
  assert.doesNotMatch(text, /PRIVATE/);
});

test('every warning and error of the plugin has a constant message, because it goes to the error log', () => {
  const source = new URL('../src/', import.meta.url);
  let calls = 0;
  for (const path of readdirSync(source, { recursive: true }) as string[]) {
    if (!path.endsWith('.ts') || path.endsWith('shared/logger.ts')) continue;
    const file = ts.createSourceFile(path, readFileSync(new URL(path, source), 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && /^\w*[lL]og\.(warn|error)$/.test(node.expression.getText())) {
        calls += 1;
        const [message] = node.arguments;
        assert.ok(message && ts.isStringLiteral(message), `${path}: ${node.getText()}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  assert.ok(calls > 20);
});
