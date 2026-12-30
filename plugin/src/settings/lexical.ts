import { copy } from './lexical-constants.ts';
import { createElement } from '../shared/dom/element.ts';
import { bounds, defaults, weightsOf, type Weights } from '../engine/lexical/bm25.ts';
import type { Status } from '../engine/lexical/service.ts';
const labels: Record<keyof Weights, string> = {
  body: 'Block text',
  parent: 'Parent',
  grandparent: 'Grandparent',
  ancestors: 'Earlier ancestors',
  page: 'Page title',
  links: 'Linked pages',
  tags: 'Tags',
  children: 'Direct children',
  k1: 'Repetition (k1)',
  b: 'Length normalization (b)',
};

function fieldControls(doc: Document, key: keyof Weights, { weights, save }: { weights: Weights; save: () => void }) {
  const inputs = ['range', 'number'].map((type) => {
    const input = createElement(doc, 'input', { attributes: { 'aria-label': labels[key] } });
    input.type = type;
    const [min, max] = bounds(key);
    input.min = String(min);
    input.max = String(max);
    input.step = '0.05';
    input.style.width = '100%';
    return input;
  });

  const show = () => {
    for (const input of inputs) input.value = String(weights[key]);
  };

  show();

  for (const input of inputs) {
    input.oninput = () => {
      if (input.value && input.validity.valid) {
        Object.assign(weights, { [key]: input.valueAsNumber });
        for (const other of inputs) if (other !== input) other.value = input.value;
      }
    };

    input.onchange = () => {
      show();
      save();
    };
  }

  return { inputs, show };
}

export function lexicalCard(doc: Document) {
  const root = createElement(doc, 'div');
  const advanced = createElement(doc, 'details');
  const summary = createElement(doc, 'summary');
  summary.textContent = copy.advanced;
  advanced.append(summary);
  const weights = weightsOf(logseq.settings?.bm25Weights);
  const save = () => logseq.updateSettings({ bm25Weights: { ...weights } });
  const reset = createElement(doc, 'button');
  reset.type = 'button';
  reset.textContent = copy.reset;
  const refresh: (() => void)[] = [];

  reset.onclick = () => {
    Object.assign(weights, defaults);
    refresh.forEach((resetField) => resetField());
    save();
  };

  for (const key of Object.keys(labels) as (keyof Weights)[]) {
    const row = createElement(doc, 'div');
    row.style.cssText =
      'display:grid;grid-template-columns: minmax(9em,1fr) minmax(5em,2fr) 5em;gap:12px;align-items:center;margin:9px 0';
    const label = createElement(doc, 'span');
    label.textContent = labels[key];
    const { inputs, show } = fieldControls(doc, key, { weights, save });
    refresh.push(show);
    row.append(label, ...inputs);
    (key === 'k1' || key === 'b' ? advanced : root).append(row);
  }

  root.append(advanced, reset);
  return { root, destroy: () => root.remove() };
}

export class IndexNotice {
  #element?: HTMLElement;
  #status: Status = { state: 'idle', progress: 0 };
  #dismissed = false;
  #root?: HTMLElement;
  readonly #retry: () => void;
  constructor(retry: () => void) {
    this.#retry = retry;
  }
  attach(root: HTMLElement) {
    this.#root = root;
    this.update(this.#status);
  }
  update(status: Status) {
    if (this.#status.state !== status.state) this.#dismissed = false;

    this.#status = status;
    const root = this.#root;

    if (!root || this.#dismissed || status.state === 'ready' || status.state === 'idle') {
      this.#element?.remove();
      return;
    }

    this.#display(root, status);
  }
  #display(root: HTMLElement, status: Status) {
    const bar = this.#element?.querySelector('progress');

    if (this.#element?.parentElement === root && status.state === 'building' && bar) {
      bar.value = status.progress;
      return;
    }

    this.#element?.remove();
    this.#show(root, status);
  }
  #show(root: HTMLElement, status: Status) {
    const doc = root.ownerDocument;
    const card = createElement(doc, 'aside', { attributes: { role: 'status' } });
    this.#element = card;

    card.style.cssText =
      'position:absolute;top:52px;right:12px;z-index:100;max-width:calc(100% - 24px);width:280px;box-sizing:border-box;padding:16px;border-radius:12px;background:var(--ls-primary-background-color,Canvas);color:var(--ls-primary-text-color,CanvasText);box-shadow:0 5px 24px #0003;font-size:13px';
    const close = createElement(doc, 'button', { attributes: { 'aria-label': copy.dismiss } });
    close.textContent = copy.close;
    close.style.float = 'right';

    close.onclick = () => {
      this.#dismissed = true;
      card.remove();
    };

    const title = createElement(doc, 'strong');
    title.textContent = status.state === 'failed' ? copy.paused : copy.building;
    card.append(close, title);

    if (status.state === 'building') {
      const bar = createElement(doc, 'progress', { attributes: { 'aria-label': copy.progress } });
      bar.max = 100;
      bar.value = status.progress;
      bar.style.cssText = 'display:block;margin:12px 0;width:100%';

      card.append(bar);
    } else {
      const retry = createElement(doc, 'button');
      retry.textContent = copy.retry;
      retry.onclick = this.#retry;
      retry.style.display = 'block';
      card.append(retry);
    }

    card.append(copy.hint);
    root.append(card);
  }
}
