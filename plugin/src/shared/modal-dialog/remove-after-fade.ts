import { DOM_ATTRIBUTE, setAttributes } from '../dom/element.ts';

/** Let only the fading shell linger. Controls, listeners and shortcuts are released synchronously. */
export function removeAfterFade(root: HTMLElement): void {
  setAttributes(root, { inert: true, [DOM_ATTRIBUTE.ariaHidden]: 'true', 'data-closing': true });
  const fade = root
    .getAnimations()
    .find((animation) => 'transitionProperty' in animation && animation.transitionProperty === 'opacity');
  const remove = () => root.remove();
  if (fade) void fade.finished.then(remove, remove);
  else remove();
}
