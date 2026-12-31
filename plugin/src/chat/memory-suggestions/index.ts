import { HOOK, POPUP_STYLE, CLOSE, HOME, labels } from './memory-suggestions-constants.ts';
import type { MemoryCard } from '../../../../core/src/contracts/chat-memory.ts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index.ts';
import { createElement } from '../../shared/dom/element.ts';

type Dependencies = {
  doc: Document;
  client: () => Pick<OrchestratorClient, 'memorySuggestions' | 'decideMemory'> | null;
  showsGraph: (name: string) => Promise<boolean>;
  badge: (count: number, open: () => void) => void;
};
export class Suggestions {
  #dependencies: Dependencies;
  #root?: HTMLElement;
  #closed = false;
  #generation = 0;
  #cards: MemoryCard[] = [];
  constructor(dependencies: Dependencies) {
    this.#dependencies = dependencies;
  }
  stop() {
    this.#generation++;
    this.#root?.remove();
    this.#cards = [];
    this.#closed = false;
    this.#dependencies.badge(0, () => undefined);
  }
  async refresh() {
    const generation = ++this.#generation;

    try {
      const cards = (await this.#dependencies.client()?.memorySuggestions()) ?? [];
      const first = cards[0];
      const visible = first && (await this.#dependencies.showsGraph(first.graph));
      if (generation !== this.#generation) return;

      this.#cards = visible ? cards : [];
      this.#render();
    } catch {
      if (generation === this.#generation) this.stop();
    }
  }
  #render() {
    const { doc, badge } = this.#dependencies;
    this.#root?.remove();
    badge(this.#cards.length, () => {
      this.#closed = false;
      this.#render();
    });
    const card = this.#cards[0];

    if (!card) {
      this.#closed = false;
      return;
    }

    if (this.#closed) return;

    const root = createElement(doc, 'section', {
      attributes: {
        role: 'region',
        'aria-label': 'Memory suggestions',
        [HOOK]: '',
      },
    });
    root.append(createElement(doc, 'style', { text: POPUP_STYLE }));
    this.#root = root;
    this.#content(root, card);
  }
  #content(root: HTMLElement, card: MemoryCard) {
    const { doc } = this.#dependencies;
    const close = createElement(doc, 'button', {
      text: CLOSE,
      attributes: {
        type: 'button',
        'aria-label': 'Close memory suggestions',
      },
    });

    close.onclick = () => {
      this.#closed = true;
      root.remove();
    };

    root.append(
      close,
      createElement(doc, 'strong', {
        text: `${card.home ? HOME.title : labels[card.kind]} · ${this.#cards.length} pending`,
      }),
    );
    root.append(
      createElement(doc, 'div', {
        text: [
          card.graph,
          card.home ? HOME.project(card.home) : HOME.everywhere,
          card.topic,
          card.local ? 'Local only' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      }),
    );

    for (const [label, value] of [
      ['Before', card.before],
      ['After', card.after],
      ['Why', card.why ?? ''],
    ] as const) {
      if (value) {
        root.append(createElement(doc, 'p', { text: label }), createElement(doc, 'div', { text: value }));
      }
    }

    this.#actions(root, card);
    doc.body.append(root);
  }
  #actions(root: HTMLElement, card: MemoryCard) {
    const { doc } = this.#dependencies;
    const status = createElement(doc, 'p', { attributes: { role: 'status' } });
    root.append(status);

    for (const decision of ['apply', 'deny'] as const) {
      const button = createElement(doc, 'button', {
        text: decision === 'apply' ? 'Apply' : 'Deny',
        attributes: { type: 'button' },
      });

      button.onclick = async () => {
        const buttons = root.querySelectorAll('button');
        for (const control of buttons) control.disabled = true;

        try {
          const client = this.#dependencies.client();
          if (!client || !(await this.#dependencies.showsGraph(card.graph))) throw new Error('Check the active graph.');

          await client.decideMemory(card.id, decision);
          await this.refresh();
        } catch (error) {
          status.textContent = (error as Error).message;
          for (const control of buttons) control.disabled = false;
        }
      };

      root.append(button);
    }
  }
}
