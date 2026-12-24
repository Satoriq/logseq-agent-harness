import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readExcalidraw, writeExcalidraw } from '../src/shared/markdown-renderer/excalidraw-scene.ts';
import { writeDrawio } from '../src/shared/markdown-renderer/drawio-scene.ts';
import { connectorPath, sceneColor, shapesById } from '../src/shared/markdown-renderer/scene.ts';

const SHORT = JSON.stringify({
  elements: [
    { id: 'a', type: 'rectangle', x: 0, y: 0, width: 100, height: 50, label: { text: 'Idea <b>' } },
    { id: 'b', type: 'ellipse', x: 200, y: 0, width: 100, height: 50, label: { text: 'Test' } },
    { id: 'c', type: 'arrow', start: { id: 'a' }, end: { id: 'b' }, label: { text: 'leads to' } },
  ],
});

test('the short form becomes shapes joined at their outlines', () => {
  const scene = readExcalidraw(SHORT);
  assert.ok(scene);
  const [arrow] = scene.connectors;
  assert.ok(arrow);
  assert.deepEqual(connectorPath(arrow, shapesById(scene)), [
    { x: 100, y: 25 },
    { x: 200, y: 25 },
  ]);
});

test('what is copied for Excalidraw reads back as the same scene', () => {
  const scene = readExcalidraw(SHORT);
  assert.ok(scene);
  const again = readExcalidraw(writeExcalidraw(scene));
  assert.deepEqual(again?.shapes, scene.shapes);
  assert.deepEqual(
    again?.connectors.map(({ from, to, label }) => [from, to, label]),
    [['a', 'b', 'leads to']],
  );
});

test('labels are escaped in the XML for diagrams.net', () => {
  const scene = readExcalidraw(SHORT);
  assert.ok(scene);
  const xml = writeDrawio(scene);
  assert.ok(xml.includes('value="Idea &amp;lt;b&amp;gt;"'));
  assert.ok(xml.includes('source="a" target="b"'));
  assert.ok(!xml.includes('<b>'));
});

test('a drawing that cannot be read, and colours that reach outside, are refused', () => {
  for (const source of ['', 'no json', '[]', '{"elements":[{"type":"image","fileId":"x"}]}']) {
    assert.equal(readExcalidraw(source), null, source);
  }

  assert.equal(sceneColor('url(https://example.com/a)'), null);
  assert.equal(sceneColor('transparent'), null);
  assert.equal(sceneColor('#d0ebff'), '#d0ebff');
});
