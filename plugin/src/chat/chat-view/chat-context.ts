import type { ChatOptions, ContextPreferences } from '../../contracts/plugin-contracts.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import { ContextChips } from '../context-chips/index.ts';
import type { ConversationModel } from '../context-chips/index.ts';
import type { ModelControls } from '../model-controls/index.ts';
import type { ViewServices, ViewCallbacks } from './types.ts';

const DEFAULT_CONTEXT: ContextPreferences = {
  leftMetadata: true,
  leftText: false,
  rightMetadata: true,
  rightText: false,
  rightCollapsed: false,
};

/** The popover's Conversation part: the model, and Compress when its session can be compressed. */
function conversationModel(
  { bridge }: Pick<ViewServices, 'bridge'>,
  controls: ModelControls,
  { chatId }: Tab,
): ConversationModel {
  const { provider, modelId: model, modelInfo } = controls;
  const canCompress = provider?.compact === true && chatId && model && bridge;
  return {
    ...(['claude', 'codex'].includes(controls.providerId)
      ? {
          threshold: {
            get value() {
              return controls.chatOptions.compact;
            },
            change: (value: ChatOptions['compact']) => {
              const updated = { ...controls.chatOptions };
              if (value) updated.compact = value;
              else delete updated.compact;

              controls.setChatOptions(updated);
            },
          },
        }
      : {}),
    modelLabel: modelInfo?.label ?? model,
    ...(canCompress ? { compress: () => bridge.compact(chatId, provider.id, model) } : {}),
  };
}

/** The notes a chat in `tab` sends along. The choices are shared by every chat. */
export function createContextChips(
  dependencies: Pick<ViewServices, 'doc' | 'editor' | 'engine' | 'prefs' | 'bridge' | 'projects'> &
    Pick<ViewCallbacks, 'onPrefs'> & {
      project: () => string | null;
    },
  controls: ModelControls,
  tab: Tab,
): ContextChips {
  const { doc, editor, engine, prefs, onPrefs, project } = dependencies;
  return new ContextChips({
    doc,
    project,
    listProjects: dependencies.projects?.list,
    preferences: () => ({ ...DEFAULT_CONTEXT, ...prefs.get().context }),
    savePreferences: (context) => {
      prefs.set({ context });
      onPrefs();
    },
    currentPage: () => editor.currentPage(),
    rightSidebarPages: () => editor.rightSidebarPages(),
    ...(engine === 'plugin' ? {} : { conversation: () => conversationModel(dependencies, controls, tab) }),
  });
}
