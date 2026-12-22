import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import type { SearchModelId } from '../src/engine/gpu/search-models.ts';
import { EVAL_ERROR } from './evals-constants.ts';
import type { LogseqApp } from './logseq-app.ts';

const VECTORS_FOLDER = new URL('./.vectors/', import.meta.url);
const BUILD_FOLDER = new URL('../build/', import.meta.url);
const MAIN_BUNDLE = 'index.js';
const SCRIPT_FILE = /\.js$/u;
/** Only the GPU worker and the main bundle hold this request's name. */
const EMBED_REQUEST = 'embed-rag-batched';
const FILE_UNSAFE = /[^\w.-]+/gu;

type SavedVectors = Record<string, string>;

function encodeVector(vector: readonly number[]): string {
  return Buffer.from(Float32Array.from(vector).buffer).toString('base64');
}

function decodeVector(text: string): number[] {
  return [...new Float32Array(Uint8Array.from(Buffer.from(text, 'base64')).buffer)];
}

async function workerFile(): Promise<string> {
  const files = await readdir(BUILD_FOLDER).catch(() => []);

  for (const file of files.filter((name) => SCRIPT_FILE.test(name) && name !== MAIN_BUNDLE)) {
    if ((await readFile(new URL(file, BUILD_FOLDER), 'utf8')).includes(EMBED_REQUEST)) return file;
  }

  throw new Error(EVAL_ERROR.noWorker);
}

/** Starts a second copy of the plugin's GPU worker once, and asks it for one batch of vectors. */
function embedScript(file: string, request: { model: string; texts: readonly string[] }): string {
  return `new Promise((resolve, reject) => {
    const worker = (pluginWindow.lsaiEvalWorker ??= new pluginWindow.Worker(
      new URL(${JSON.stringify(`build/${file}`)}, pluginWindow.location.href)));
    const id = String(Math.random());
    const onMessage = ({ data }) => {
      if (data.id !== id || !('ok' in data)) return;
      worker.removeEventListener('message', onMessage);
      if (data.ok) resolve(data.result); else reject(new Error(data.error));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', ({ message }) => reject(new Error('GPU worker: ' + message)), { once: true });
    worker.postMessage({ id, type: ${JSON.stringify(EMBED_REQUEST)}, ...${JSON.stringify(request)} });
  })`;
}

/**
 * Vectors from the same model, on the same GPU worker, as in the plugin. Each text is embedded once and then
 * kept in .vectors/, so a change to the ranking is measured again within seconds.
 */
export class NoteVectors {
  readonly #app: LogseqApp;
  readonly #model: SearchModelId;
  readonly #saved: SavedVectors;
  #worker: string | null = null;
  #made = 0;
  /** The last request. The next one waits for it: the GPU does one job at a time. */
  #last: Promise<unknown> = Promise.resolve();

  private constructor(app: LogseqApp, model: SearchModelId, saved: SavedVectors) {
    this.#app = app;
    this.#model = model;
    this.#saved = saved;
  }

  static async open(app: LogseqApp, model: SearchModelId): Promise<NoteVectors> {
    const text = await readFile(NoteVectors.#file(model), 'utf8').catch(() => '{}');
    return new NoteVectors(app, model, JSON.parse(text) as SavedVectors);
  }

  static #file(model: SearchModelId): URL {
    return new URL(`${model.replace(FILE_UNSAFE, '-')}.json`, VECTORS_FOLDER);
  }

  /** How many texts had to be embedded in this run. */
  get made(): number {
    return this.#made;
  }

  embed(texts: readonly string[]): Promise<number[][]> {
    const vectors = this.#last.then(() => this.#embedMissing(texts));
    this.#last = vectors.catch(() => undefined);
    return vectors;
  }

  async #embedMissing(texts: readonly string[]): Promise<number[][]> {
    const keys = texts.map((text) => createHash('sha256').update(text).digest('hex'));
    const missing = texts.filter((_text, index) => this.#saved[keys[index] ?? ''] === undefined);

    if (missing.length > 0) {
      const vectors = await this.#embedInLogseq(missing);
      const missingKeys = keys.filter((key) => this.#saved[key] === undefined);
      missingKeys.forEach((key, index) => (this.#saved[key] = encodeVector(vectors[index] ?? [])));
      this.#made += missing.length;
    }

    return keys.map((key) => decodeVector(this.#saved[key] ?? ''));
  }

  async #embedInLogseq(texts: readonly string[]): Promise<number[][]> {
    this.#worker ??= await workerFile();
    const vectors = await this.#app.evaluate(embedScript(this.#worker, { model: this.#model, texts }));

    if (!Array.isArray(vectors) || vectors.length !== texts.length) {
      throw new Error('The GPU worker sent too few vectors');
    }

    return vectors as number[][];
  }

  /** Keeps the new vectors for the next run, and frees the model's memory. */
  async close(): Promise<void> {
    if (this.#made === 0) return;

    await this.#app.evaluate('pluginWindow.lsaiEvalWorker?.terminate(), delete pluginWindow.lsaiEvalWorker');
    await mkdir(VECTORS_FOLDER, { recursive: true });
    await writeFile(NoteVectors.#file(this.#model), JSON.stringify(this.#saved));
  }
}
