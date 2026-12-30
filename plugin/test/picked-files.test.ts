import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPicked } from '../src/chat/project-import-dialog/picked-files.ts';

test('the file picker reads multilingual README files in UTF-8 and BOM-marked UTF-16', async () => {
  const text = '# План\n東京 🌏';
  const little = Buffer.from(`\uFEFF${text}`, 'utf16le');
  for (const bytes of [Buffer.from(text), little, Buffer.from(little).swap16()]) {
    const file = new File([new Uint8Array(bytes)], 'README.md');
    assert.deepEqual(await readPicked(file, 'meeting'), { name: file.name, kind: 'meeting', text });
  }
});
