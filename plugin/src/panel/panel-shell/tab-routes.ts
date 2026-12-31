import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { ViewDeps } from '../../chat/chat-view/index.ts';
import type { ModelChoice } from '../../shared/popup-menu/index.ts';
import { routeTab } from '../../workspace/tab-layout/index.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import { engineOf } from './engines.ts';
import type { Engine, Engines } from './engines.ts';
import type { TabWorkspace } from './tab-workspace.ts';

export function tabRoutes(
  tab: Tab,
  { engines, workspace, signal }: { engines: Engines; workspace: TabWorkspace; signal: AbortSignal },
): Pick<ViewDeps['callbacks'], 'onHandOff' | 'onBranch' | 'onRouteChoice' | 'onOtherProject'> {
  const currentEngine = engineOf(tab);
  /** Continues a started chat on the other engine: its text goes into a new chat there, and this tab follows it. */

  async function handOff(targetTab: Tab, choice: ModelChoice): Promise<void> {
    const engine = engines.engineFor(choice.provider);
    if (!targetTab.chatId || !engine || engine === engineOf(targetTab)) return;

    const chatId = await engines.copyChat(targetTab.chatId, engine);
    Object.assign(targetTab, { chatId } satisfies Partial<Tab>);
    routeTab(targetTab, engine, choice);
    await engines.refreshChats(engine);
    workspace.rebuild(targetTab);
  }

  /** Tries another direction from one reply: the original chat and its tab stay as they are. */
  async function branch({ chatId }: Tab, targetEngine: Engine, replyId: string): Promise<void> {
    if (!chatId) return;

    const chat = await engines.branchChat(chatId, targetEngine, replyId);
    if (signal.aborted) return;

    workspace.newTab({ chatId: chat.id, engine: targetEngine });
  }

  /** A new chat for another project, with the same model. This chat's own settings stay with it. */
  function openForProject({ provider, model, effort }: Tab, targetEngine: Engine, project: string): void {
    workspace.newTab({ engine: targetEngine, choices: { ...omitUndefined({ provider, model, effort }), project } });
  }

  /** An empty tab can become the model's route without making the user choose an engine first. */
  function chooseRoute(targetTab: Tab, choice: ModelChoice): void {
    const engine = engines.engineFor(choice.provider);
    if (targetTab.chatId || !engine) return;

    routeTab(targetTab, engine, choice);
    workspace.rebuild(targetTab);
  }

  return {
    onRouteChoice: (choice) => chooseRoute(tab, choice),
    onHandOff: (choice) => handOff(tab, choice),
    onBranch: (replyId) => branch(tab, currentEngine, replyId),
    onOtherProject: (project) => openForProject(tab, currentEngine, project),
  };
}
