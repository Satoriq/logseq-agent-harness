import { setAttributes } from '../../../plugin/src/shared/dom/element.ts';
import { POPOUT_THEME } from '../../../plugin/src/app/popout-mount/popout-mount-constants.ts';
import {
  DARK_SCHEME_QUERY,
  HELPER_WINDOW_CLASS,
  HELPER_WINDOW_CSS,
  THEME_COLORS,
} from './helper-renderer-constants.ts';
import css from '../../../plugin/src/styles/panel-theme.ts';
import { createElement } from '../../../plugin/src/shared/dom/element.ts';

/** The system's light or dark mode, with the Logseq colours the panel's CSS expects. */
function applyScheme(doc: Document, isDark: boolean): void {
  const root = doc.documentElement;
  setAttributes(root, { [POPOUT_THEME.themeAttribute]: isDark ? 'dark' : 'light' });

  for (const [name, value] of Object.entries(isDark ? THEME_COLORS.dark : THEME_COLORS.light)) {
    root.style.setProperty(name, value);
  }
}

/** The panel's CSS, the window's own rules, and a theme that follows the system's. */
export function prepareWindow(doc: Document, windowClasses: readonly string[]): void {
  const root = doc.documentElement;
  root.classList.add(HELPER_WINDOW_CLASS, ...windowClasses);
  root.classList.toggle(POPOUT_THEME.macClass, doc.defaultView?.navigator.userAgent.includes('Mac') === true);
  doc.head.append(createElement(doc, 'style', { text: `${css}\n${HELPER_WINDOW_CSS}` }));
  const scheme = doc.defaultView?.matchMedia(DARK_SCHEME_QUERY);
  applyScheme(doc, scheme?.matches === true);
  scheme?.addEventListener('change', (event) => applyScheme(doc, event.matches));
}
