import { editModePrompt } from '../mode-prompt.ts';
import { projectOptions } from './project-options.ts';
import { saveChat } from './save-chat.ts';
import { shareSubject } from './view-decisions.ts';
import type { OrchestratorEvent, ChatState } from '../../contracts/plugin-contracts.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import type { ContextChips } from '../context-chips/index.ts';
import type { ModelControls } from '../model-controls/index.ts';
import { dictationFor } from './chat-dialogs.ts';
import type { ChatFeed } from './chat-feed.ts';
import { ChatStream } from './chat-stream.ts';
import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';
import type { Composer } from './composer.ts';
import { type ComposerOptions } from './composer.ts';
import { commandActions, chatMenuRows } from './composer-menus.ts';
import { MessageSender } from './message-sender.ts';
import { ShareCheck } from './share-check.ts';
import type { ViewDeps } from './types.ts';
type Parts = ViewDeps & {
  tab: Tab;
  root: HTMLElement;
  controls: ModelControls;
  contextChips: ContextChips;
  composer: () => Composer;
  stream: () => ChatStream;
  feed: () => ChatFeed;
  share: () => ShareCheck;
  sender: () => MessageSender;
};
type Actions = {
  busy: () => boolean;
  visible: () => boolean;
  setBusy: (busy: boolean) => void;
  show: (state: ChatState) => void;
  event: (event: OrchestratorEvent) => void;
  title: (title: string) => void;
  focus: () => void;
  send: () => void;
  stop: () => void;
};
export class ChatParts {
  readonly #parts: Parts;
  readonly #actions: Actions;
  constructor(parts: Parts, actions: Actions) {
    this.#parts = parts;
    this.#actions = actions;
  }
  stream(): ChatStream {
    const { orchestrator } = this.#parts.services;
    const { onConn, onError, onOrchestratorRestart } = this.#parts.callbacks;
    return new ChatStream({
      ...{ orchestrator, onConn, onError, onOrchestratorRestart },
      chatId: () => this.#parts.tab.chatId,
      isBusy: () => this.#actions.busy(),
      isVisible: () => this.#actions.visible(),
      show: (state) => this.#actions.show(state),
      showBlank: () => {
        this.#parts.feed().showBlank();
        this.#actions.setBusy(false);
      },
      onEvent: (event) => this.#actions.event(event),
      onRelease: () => this.#parts.feed().releaseRun(),
      onReplyLost: () => this.#parts.feed().transcript.addNotice(CHAT_VIEW_TEXT.orchestratorRestarted),
    });
  }

  sender(): MessageSender {
    const { orchestrator } = this.#parts.services;
    const { onChatCreated } = this.#parts.callbacks;
    return new MessageSender({
      orchestrator,
      isBrowserLocal: this.#parts.services.engine === 'plugin',
      controls: this.#parts.controls,
      contextChips: this.#parts.contextChips,
      composer: this.#parts.composer(),
      feed: this.#parts.feed(),
      stream: this.#parts.stream(),
      chatId: () => this.#parts.tab.chatId,
      isBusy: () => this.#actions.busy(),
      setBusy: (isBusy) => this.#actions.setBusy(isBusy),
      onChatCreated: (chat) => {
        this.#parts.tab.chatId = chat.id;
        this.#actions.title(chat.title);
        onChatCreated(chat);
      },
    });
  }

  shareCheck(): ShareCheck {
    const { doc, orchestrator, providers } = this.#parts.services;
    return new ShareCheck({
      doc,
      orchestrator: () => orchestrator,
      providers,
      subject: () => shareSubject(this.#parts.tab.chatId, this.#parts.controls.providerId),
      isBusy: () => this.#actions.busy(),
      onChange: () => this.#parts.composer().refresh(),
      onAnswered: () => this.#actions.focus(),
    });
  }

  composerOptions(): ComposerOptions {
    const { tab, controls, services } = this.#parts;
    // The helper window can send messages but only Logseq can edit global prompts.
    const prompts = services.editor.openGoals ? services.orchestrator : null;
    return {
      doc: services.doc,
      isBrowserLocal: this.#parts.services.engine === 'plugin',
      controls,
      contextChips: this.#parts.contextChips,
      dictation: dictationFor(this.#parts.services, this.#parts.root),
      skills: this.#parts.services.skills,
      mcpServers: this.#parts.services.mcpServers,
      project: projectOptions({ tab, controls, services, callbacks: this.#parts.callbacks }),
      isHeld: () => this.#parts.share().question.isOpen,
      onTyping: this.#parts.services.engine === 'plugin' ? services.prepareSearch : undefined,
      onSend: () => void this.#actions.send(),
      onStop: () => void this.#actions.stop(),
      chatMenu: () =>
        chatMenuRows({
          continueRows: controls.continueMenu(
            prompts ? () => editModePrompt(services.doc, prompts, 'continue') : undefined,
          ),
          editGoal: prompts ? () => editModePrompt(services.doc, prompts, 'goal') : undefined,
          ...commandActions(controls.providerId, this.#parts.composer()),
          isBrowserLocal: this.#parts.services.engine === 'plugin',
          isPreviewDisabled: this.#actions.busy() || !this.#parts.composer().isReady,
          isChatDisabled: !this.#parts.tab.chatId || this.#actions.busy(),
          preview: () => void this.#parts.sender().preview(this.#parts.root),
          saveChat: () =>
            void saveChat(this.#parts.services.orchestrator, this.#parts.tab.chatId, this.#parts.feed().transcript),
        }),
    };
  }
}
