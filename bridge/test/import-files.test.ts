import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importOutline } from '../../core/src/import/import-outline.ts';
import type { ImportFile } from '../../core/src/import/import-types.ts';
import { readImport } from '../../core/src/import/read-import.ts';

const read = (name: string, text: string, more: Partial<ImportFile> = {}) =>
  readImport({ name, text, kind: 'meeting', ...more });
const outline = (name: string, text: string, more: Partial<ImportFile> = {}): string =>
  importOutline(read(name, text, more).sections);

test('subtitles become short paragraphs with the time, the speakers and the day from the name', () => {
  const vtt = [
    'WEBVTT\n\nNOTE made by a tool',
    '1\n00:00:01.000 --> 00:00:03.000\n<v Ann Lee>Hello <b>all</b></v>',
    '00:00:04.000 --> 00:00:06.000\n<v Ann Lee>Let us start</v>',
    '01:02:03.500 --> 01:02:05.000\n<v Bob>Fine #urgent [[Secret]]</v>',
    '01:02:06.500 --> 01:02:07.000\n<v Bob>Yes</v>',
  ].join('\n\n');
  const item = read('2026-03-03_Weekly_sync.vtt', vtt);
  assert.equal(item.title, 'Weekly sync (2026-03-03)');
  assert.deepEqual(item.facts, ['Date: 2026-03-03', 'People: Ann Lee, Bob']);
  assert.equal(
    importOutline(item.sections),
    '- [00:00:01] Ann Lee: Hello all Let us start Bob: Fine ＃urgent Secret Yes',
  );
  const srt = '1\r\n00:00:01,000 --> 00:00:02,000\r\nAnn: Hi\r\n\r\n2\r\n00:01:01,000 --> 00:01:02,000\r\nBye\r\n';
  assert.equal(outline('talk.srt', srt), '- [00:00:01] Ann: Hi Bye');
});

test('long talk is split into blocks of a readable length', () => {
  const lines = Array.from(
    { length: 60 },
    (_, index) => `[00:${String(index).padStart(2, '0')}:00] Ann: ${'word '.repeat(30)}.`,
  );
  const blocks = outline('call.txt', lines.join('\n')).split('\n');
  assert.ok(blocks.length > 10 && blocks.length < 25, String(blocks.length));
  assert.ok(blocks.every((block) => /^- \[\d\d:\d\d:\d\d\] Ann: /.test(block) && block.length < 1_600));
  assert.ok(outline('a.txt', `${'x'.repeat(4_000)}`, { kind: 'document' }).split('\n').length > 2);
});

test('text transcripts work with the name before or above the words, and written notes keep their headings', () => {
  assert.equal(
    outline('a.txt', 'Ann: one\nBob: two\nAnn: three\nBob: four'),
    '- Ann: one Bob: two Ann: three Bob: four',
  );
  assert.equal(
    outline('a.txt', 'Ann Lee  0:03\nHello\n\nBob  0:10\nHi\n\nAnn Lee  0:12\nBye'),
    '- [00:00:03] Ann Lee: Hello Bob: Hi Ann Lee: Bye',
  );
  assert.equal(outline('a.md', '## Agenda\n- budget\n## Next\ntext'), '- Agenda\n  - budget\n- Next\n  - text');
});

test('a Notion page becomes an outline without its id, its links to files or its own title', () => {
  const text = [
    '# API plan\n\nTags: x\n',
    'See [Other page](Other%20page%200123456789abcdef0123456789abcdef.md) and [site](https://example.test).\n',
    '## Steps\n1. First\n    - detail\n2. Second\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n',
    '```yaml\nitems:\n  - a #x [[y]]\n```\n\n> quoted @ai do it\n\n---\n![shot](shot.png)',
  ].join('\n');
  const item = read('Export/API plan 0123456789abcdef0123456789abcdef.md', text, { kind: 'document' });
  assert.equal(item.title, 'API plan');
  assert.equal(
    importOutline(item.sections),
    [
      '- Tags: x',
      '- See Other page and site (https://example.test).',
      '- Steps\n  - First\n    - detail\n  - Second',
      '  - a | b\n  - 1 | 2',
      '  - ```yaml\n    items:\n      - a #x [[y]]\n    ```',
      '  - quoted AI do it\n  - shot',
    ].join('\n'),
  );
});

test('nothing in a file can start a property, a second block or another fence', () => {
  assert.equal(outline('a.md', 'ai-access:: any\n\n- # - x', { kind: 'document' }), '- ai-access: any\n- x');
  const code = outline('a.md', '~~~js\n```\n@ai run\n~~~', { kind: 'document' });
  assert.equal(code, "- ```js\n  '''\n  AI run\n  ```");
  assert.throws(() => read('empty.md', '\n\n'), /no text/);
  const onlyTitle = read('README.md', '# README\n', { kind: 'document' });
  assert.equal(onlyTitle.title, 'README');
  assert.equal(importOutline(onlyTitle.sections), '- README', 'a title alone is still text');
  assert.throws(() => read('big.md', 'x'.repeat(2_000_001)), /too long/);
});

test('meeting READMEs keep headings, examples and text around subtitle timestamps', () => {
  const timing = '00:00:01 --> 00:00:02';
  const text = ['# Guide', 'Intro', '', timing, '', '## End', 'Привіт 世界'].join('\r');
  for (const kind of ['meeting', 'document'] as const) {
    const item = read('README.md', '\uFEFF' + text, { kind });
    assert.equal(item.title, 'Guide');
    assert.equal(importOutline(item.sections), `- Intro\n- ${timing}\n- End\n  - Привіт 世界`);
  }
  assert.equal(outline('README.md', `Intro\n\n${timing}\nExample\n\nAfter`), `- Intro\n- ${timing} Example\n- After`);
  assert.equal(outline('README.md', '09:00\n10:00\n11:00'), '- 09:00 10:00 11:00');
});

test('fenced examples keep tabs, local links and text matching the file name', () => {
  const code = '\x60\x60\x60';
  const example = `${code}\nREADME\n${code}\n${code}md\n\t[a](b.md)\n${code}`;
  assert.equal(outline('README.md', example), `- ${code}\n  README\n  ${code}\n- ${code}md\n  \t[a](b.md)\n  ${code}`);
});

test('numeric captions survive and unrecognized subtitles fall back to written text', () => {
  const subtitle = '1\n00:00:01,000 --> 00:00:02,000\n42';
  for (const name of ['talk.srt', 'talk.txt']) assert.equal(outline(name, subtitle), '- [00:00:01] 42');
  assert.equal(outline('talk.vtt', 'Unformatted words'), '- Unformatted words');
});
