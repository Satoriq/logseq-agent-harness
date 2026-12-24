const CONTROLS = 'button, input, textarea, summary';

function nameOf(control: Element): string {
  return control.getAttribute('aria-label') ?? control.getAttribute('title') ?? control.textContent;
}

function controlsNamed(root: HTMLElement, name: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter((control) => nameOf(control) === name);
}

/** Draws a part again and gives the keyboard back to the control with the same name, which is a new element now. */
export function keepFocus(root: HTMLElement, draw: () => void): void {
  const focused = root.ownerDocument.activeElement;
  const name = focused && root.contains(focused) ? nameOf(focused) : null;
  const place = name === null ? -1 : controlsNamed(root, name).findIndex((control) => control === focused);
  draw();
  if (name !== null && place !== -1) controlsNamed(root, name)[place]?.focus({ preventScroll: true });
}
