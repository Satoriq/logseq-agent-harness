import { DEFAULT_COMPACT_SIZE } from '../../../core/src/contracts/chat-records.ts';
import { formatThousands } from '../../../core/src/shared/text-format.ts';
import { PERCENT } from '../../../core/src/shared/units.ts';
import type { ChatOptions } from '../contracts/plugin-contracts.ts';
import { classNames } from '../shared/dom/class-names.ts';
import { icon } from '../shared/icon-library/index.ts';
import { createButton } from '../shared/dom/buttons.ts';
import { createElement, setChildren } from '../shared/dom/element.ts';
import { CHAT_OPTIONS_COMPACT, CHAT_OPTIONS_TEXT } from './chat-options-dialog-constants.ts';
import { contextChoice, contextSection, contextText } from './context-fields.ts';
import { CONTEXT_POPOVER_CLASS, CONTEXT_POPOVER_TEXT } from './context-popover-constants.ts';

const ACTION_ICON_SIZE = 14;

export type CompressResult = { preTokens?: number; postTokens?: number };

export type ConversationContext = {
  threshold?: { value: ChatOptions['compact']; change: (value: ChatOptions['compact']) => void };
  modelLabel: string;
  /** The latest reply's context use, or null before one reports it. */
  used: { used: number; window: number } | null;
  /** Only for a model that keeps a session it can compress. Rejects with the reason. */
  compress?: () => Promise<CompressResult>;
};

type CompressState = { phase: 'idle' | 'working' | 'done' | 'failed'; message?: string };
export type ContextConversationOptions = {
  doc: Document;
  conversation: ConversationContext;
  signal: AbortSignal;
  /** Its height can be another one now. */
  onLayout: () => void;
};

const tokens = (count: number): string => count.toLocaleString('en-US');

function compressFailureMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : CONTEXT_POPOVER_TEXT.compressFailed;
}

function compressedMessage({ preTokens, postTokens }: CompressResult): string {
  if (preTokens === undefined || postTokens === undefined) return CONTEXT_POPOVER_TEXT.compressed;

  return CONTEXT_POPOVER_TEXT.compressedAbout(formatThousands(preTokens), formatThousands(postTokens));
}

/** How full this chat's context is, when it is compacted, and Compress when the model can do it. */
export class ContextConversation {
  readonly root: HTMLElement;
  readonly #options: ContextConversationOptions;
  #compactAt: ChatOptions['compact'];
  #state: CompressState = { phase: 'idle' };

  constructor(options: ContextConversationOptions) {
    this.#options = options;
    this.#compactAt = options.conversation.threshold?.value;
    this.root = contextSection(
      options.doc,
      classNames(CONTEXT_POPOVER_CLASS.section, { [CONTEXT_POPOVER_CLASS.conversationSection]: true }),
      CONTEXT_POPOVER_TEXT.conversationSection,
    );
    this.#render();
  }

  #render(): void {
    const [title] = this.root.children;
    setChildren(this.root, [
      title as HTMLElement,
      this.#usage(),
      this.#compression(),
      this.#status(),
      this.#threshold(),
    ]);
    this.#options.onLayout();
  }

  #usage(): HTMLElement {
    const { doc, conversation } = this.#options;
    const { used } = conversation;
    const text = used
      ? CONTEXT_POPOVER_TEXT.contextUsage(
          tokens(used.used),
          tokens(used.window),
          Math.round((used.used / used.window) * PERCENT),
        )
      : CONTEXT_POPOVER_TEXT.noReportedContext;
    return contextText(doc, CONTEXT_POPOVER_CLASS.usage, text);
  }

  #threshold(): HTMLElement | null {
    const { doc, conversation } = this.#options;
    const { threshold } = conversation;
    if (!threshold) return null;

    return contextChoice(doc, {
      label: CHAT_OPTIONS_TEXT.compactAt,
      hint: CHAT_OPTIONS_TEXT.compactAtHint,
      choices: CHAT_OPTIONS_COMPACT,
      value: this.#compactAt ?? DEFAULT_COMPACT_SIZE,
      onPick: (picked) => {
        this.#compactAt = CHAT_OPTIONS_COMPACT.find(({ value }) => value === picked)?.value;
        threshold.change(this.#compactAt);
        this.#render();
      },
    });
  }

  #compression(): HTMLElement | null {
    const { doc, conversation, signal } = this.#options;
    const { compress, modelLabel } = conversation;
    if (!compress) return null;

    const { phase } = this.#state;
    const button = createButton(doc, {
      className: CONTEXT_POPOVER_CLASS.compressionButton,
      content: [
        icon(doc, 'compress', ACTION_ICON_SIZE),
        createElement(doc, 'span', {
          text: phase === 'working' ? CONTEXT_POPOVER_TEXT.compressing : CONTEXT_POPOVER_TEXT.compress,
        }),
      ],
      title: CONTEXT_POPOVER_TEXT.compressTitle(modelLabel),
      signal,
      onClick: () => void this.#compress(compress),
    });
    button.disabled = phase === 'working';
    return button;
  }

  #status(): HTMLElement | null {
    const { phase, message } = this.#state;
    if (!message) return null;

    const noteClass = classNames(CONTEXT_POPOVER_CLASS.toggleHint, {
      [CONTEXT_POPOVER_CLASS.failure]: phase === 'failed',
    });
    return createElement(this.#options.doc, 'div', {
      className: CONTEXT_POPOVER_CLASS.compression,
      attributes: { role: 'status' },
      children: [contextText(this.#options.doc, noteClass, message)],
    });
  }

  async #compress(compress: () => Promise<CompressResult>): Promise<void> {
    if (this.#state.phase === 'working') return;

    this.#show({ phase: 'working' });

    try {
      this.#show({ phase: 'done', message: compressedMessage(await compress()) });
    } catch (error) {
      this.#show({ phase: 'failed', message: compressFailureMessage(error) });
    }
  }

  #show(state: CompressState): void {
    this.#state = state;
    if (!this.#options.signal.aborted) this.#render();
  }
}
