import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ORCHESTRATOR_VERSION, isOlderVersion } from '../../core/src/contracts/orchestrator-version.ts';
import { OrchestratorUpdateNotice } from '../src/app/orchestrator-update-notice.ts';

function noticeFixture(): { notice: OrchestratorUpdateNotice; events: string[] } {
  const events: string[] = [];
  const notice = new OrchestratorUpdateNotice({
    message: 'reinstall',
    show: (message) => void events.push(message),
    close: () => void events.push('close'),
  });
  return { notice, events };
}

test('an older Orchestrator shows the notice once, and a reinstalled one takes it away', () => {
  const { notice, events } = noticeFixture();
  for (const version of ['0.1.0', null, '0.1.0', null, ORCHESTRATOR_VERSION, ORCHESTRATOR_VERSION])
    notice.update(version);
  assert.deepEqual(events, ['reinstall', 'close']);
});

test('a current, newer, or unknown Orchestrator shows nothing', () => {
  const { notice, events } = noticeFixture();
  for (const version of [null, ORCHESTRATOR_VERSION, '999.0.0']) notice.update(version);
  notice.close();
  assert.deepEqual(events, []);
});

test('versions compare by number', () => {
  assert.equal(isOlderVersion('0.28.9', '0.28.10'), true);
  assert.equal(isOlderVersion('0.28.118', '0.28.118'), false);
  assert.equal(isOlderVersion('0.29.0', '0.28.118'), false);
  assert.equal(isOlderVersion('1.0.0', '0.28.118'), false);
});
