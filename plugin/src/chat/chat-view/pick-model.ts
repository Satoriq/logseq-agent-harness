import { modelAction, handOffModel } from './model-route.ts';
import type { ModelChoice } from '../../shared/popup-menu/index.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import type { ModelControls } from '../model-controls/index.ts';
import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';
import type { ShareCheck } from './share-check.ts';
import type { ViewDeps } from './types.ts';

export function pickModel(
  choice: ModelChoice,
  { services, callbacks }: ViewDeps,
  {
    tab,
    busy,
    controls,
    share,
    tell,
  }: { tab: Tab; busy: boolean; controls: ModelControls; share: ShareCheck; tell: (message: string) => HTMLElement },
): void {
  const action = modelAction({
    route: services.routeForProvider?.(choice.provider),
    engine: services.engine,
    hasChat: Boolean(tab.chatId),
    isBusy: busy,
  });
  if (action === 'move') return callbacks.onRouteChoice?.(choice);

  if (action === 'busy') return void tell(CHAT_VIEW_TEXT.handOffWhileBusy);
  if (action === 'handoff') return void handOffModel(callbacks, choice, (message) => tell(message));

  if (controls.select(choice)) void share.check();

  callbacks.onProviderChange();
}
