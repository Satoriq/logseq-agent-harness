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
  void HelperPanel.mount({ doc, api, storage: view.localStorage }).then((panel) => {
    api.onShown(() => void panel.refresh());
    view.addEventListener('focus', () => void panel.refresh());
  });
}
