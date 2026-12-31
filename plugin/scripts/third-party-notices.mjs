/**
 * Writes `build/THIRD_PARTY_NOTICES.txt`: the licences of the packages inside the built bundles. Webpack only keeps
 * the notices that a package has as a comment in its code. Runs after webpack, which empties `build/`.
 * PDFium has its own notices beside its files in `orchestrator/src/pdf/vendor/`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = resolve(plugin, 'build/THIRD_PARTY_NOTICES.txt');
const SEPARATOR = `\n\n${'='.repeat(80)}\n\n`;

/** For packages that were published without a licence file. */
const mitLicense = (holder) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

/** `text` stands in for a missing licence file. Jinja and Tokenizers are built into Transformers.js, and
 * the packages after `@logseq/libs` into that one. */
const PACKAGES = [
  { name: '@huggingface/transformers', url: 'https://github.com/huggingface/transformers.js' },
  { name: '@huggingface/jinja', url: 'https://github.com/huggingface/huggingface.js' },
  { name: '@huggingface/tokenizers', url: 'https://github.com/huggingface/tokenizers.js' },
  { name: 'pdfjs-dist', url: 'https://github.com/mozilla/pdf.js' },
  {
    name: 'onnxruntime-web',
    url: 'https://github.com/microsoft/onnxruntime',
    text: mitLicense('Microsoft Corporation'),
  },
  {
    name: 'onnxruntime-common',
    url: 'https://github.com/microsoft/onnxruntime',
    text: mitLicense('Microsoft Corporation'),
  },
  {
    name: '@logseq/libs',
    url: 'https://github.com/logseq/logseq/tree/master/libs',
    text: 'The package names no licence. See the LICENSE file of the Logseq repository.',
  },
  { name: 'change-case', url: 'https://github.com/blakeembrey/change-case', text: mitLicense('Blake Embrey') },
  { name: 'debug', url: 'https://github.com/debug-js/debug' },
  { name: 'deepmerge', url: 'https://github.com/TehShrike/deepmerge', file: 'license.txt' },
  { name: 'dompurify', url: 'https://github.com/cure53/DOMPurify' },
  { name: 'eventemitter3', url: 'https://github.com/primus/eventemitter3' },
  { name: 'fast-deep-equal', url: 'https://github.com/epoberezkin/fast-deep-equal' },
  { name: 'lodash-es', url: 'https://github.com/lodash/lodash' },
  { name: 'ms', url: 'https://github.com/vercel/ms', file: 'license.md' },
  { name: 'path', url: 'https://github.com/jinder/path' },
];

/** Throws when a package has neither, so that a build can't leave one out. */
async function noticeOf({ name, url, text, file = 'LICENSE' }) {
  const folder = resolve(plugin, 'node_modules', name);
  const { version, license = 'not stated' } = JSON.parse(await readFile(resolve(folder, 'package.json'), 'utf8'));
  const licenseText = text ?? (await readFile(resolve(folder, file), 'utf8'));
  return `${name} ${version}\nLicense: ${license}\nSource: ${url}\n\n${licenseText.trim()}`;
}

const intro = 'Logseq AI is under the MIT License (see LICENSE). Its bundles contain these packages, unmodified.';
const notices = await Promise.all(PACKAGES.map(noticeOf));
await writeFile(OUTPUT, `${[intro, ...notices].join(SEPARATOR)}\n`);
console.log(`Wrote the licences of ${PACKAGES.length} packages to ${OUTPUT}`);
