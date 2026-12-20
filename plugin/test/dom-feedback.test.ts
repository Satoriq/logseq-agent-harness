import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyText, copyTextFromFocused } from '../src/shared/dom/clipboard.ts';
import { isNode } from '../src/shared/dom/element.ts';
import { STATE_CLASS } from '../src/shared/dom/state-classes.ts';
import { statusLineClassName } from '../src/shared/dom/status-line.ts';

function documentWithClipboard(clipboard: { writeText: (text: string) => Promise<void> } | undefined): Document {
  return { defaultView: { navigator: { clipboard } } } as unknown as Document;
}

test('a status line is a hint that only gains a color class for a good or bad tone', () => {
  assert.equal(statusLineClassName('neutral'), STATE_CLASS.hint);
  assert.equal(statusLineClassName('good'), `${STATE_CLASS.hint} ${STATE_CLASS.good}`);
  assert.equal(statusLineClassName('bad'), `${STATE_CLASS.hint} ${STATE_CLASS.bad}`);
});

test('copying text reports whether the clipboard accepted it', async () => {
  const written: string[] = [];
  const accepting = documentWithClipboard({
    writeText: async (text) => {
      written.push(text);
    },
  });
  assert.equal(await copyText(accepting, 'npm test'), true);
  assert.deepEqual(written, ['npm test']);

  const refusing = documentWithClipboard({
    writeText: async () => {
      throw new Error('Write permission denied.');
    },
  });
  assert.equal(await copyText(refusing, 'npm test'), false);
  assert.equal(await copyText(documentWithClipboard(undefined), 'npm test'), false);
});

test('copying goes through the focused document, since the clipboard refuses one in the background', async () => {
  const written: string[] = [];
  const page = (name: string, isFocused: boolean): Document =>
    ({
      hasFocus: () => isFocused,
      defaultView: {
        navigator: {
          clipboard: {
            writeText: async (text: string) => {
              written.push(`${name}: ${text}`);
            },
          },
        },
      },
    }) as unknown as Document;

  assert.equal(await copyTextFromFocused([page('popout', false), page('logseq', true)], 'npm test'), true);
  assert.equal(await copyTextFromFocused([page('popout', false), page('logseq', false)], 'npm run build'), true);
  assert.equal(await copyTextFromFocused([], 'npm test'), false);
  assert.deepEqual(written, ['logseq: npm test', 'popout: npm run build']);
});

test('a node from another window counts as a node, so outside clicks on the Logseq page are recognized', () => {
  // The panel's code runs in the plugin iframe; Logseq's page nodes fail `instanceof Node` there.
  const foreignElement = { nodeType: 1, nodeName: 'DIV' };
  assert.equal(isNode(foreignElement), true);
  assert.equal(isNode({ nodeType: '1' }), false);
  assert.equal(isNode(null), false);
  assert.equal(isNode('div'), false);
});
