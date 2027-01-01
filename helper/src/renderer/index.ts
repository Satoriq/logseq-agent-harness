import { HELPER_API_NAME } from '../shared/helper-api.ts';
import type { HelperWindowApi } from '../shared/helper-api.ts';
import { SELF_CHECK_HASH } from './helper-renderer-constants.ts';
import { HelperPanel } from './helper-panel.ts';
import { showSelfCheck } from './self-check.ts';

/** The helper's window: the chat panel, or the self-check page. The preload gives it `logseqAiHelper`. */
const view = globalThis as typeof globalThis & Record<typeof HELPER_API_NAME, HelperWindowApi | undefined>;
const api = view[HELPER_API_NAME];
const doc = view.document;

if (api && view.location.hash === SELF_CHECK_HASH) {
  void showSelfCheck(doc, api);
} else if (api) {
  const options = { doc, api, storage: view.localStorage };
  const accepted = api.hasAcceptedTerms().catch(() => false);
  let ready = false;
  const mounted = accepted.then(async (allowed) => {
    await HelperPanel.prepare(options, allowed);
    ready = true;
    return HelperPanel.mount(options);
  });

  // Never replay microphone or combination shortcuts pressed before consent.
  const shortcut = async (action: (panel: HelperPanel) => Promise<void>): Promise<void> => {
    if (ready || (await accepted)) await action(await mounted);
  };

  api.onVoice(() => void shortcut((panel) => panel.toggleMicrophone()));
  api.onCombination((press) => void shortcut((panel) => panel.continueCombination(press)));
  void mounted.then((panel) => {
    api.onShown(() => void panel.shown());
    view.addEventListener('focus', () => void panel.refresh());
  });
}
