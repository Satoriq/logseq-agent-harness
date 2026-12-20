import { PERCENT } from '../../../../core/src/shared/units.ts';
import { createElement } from '../../shared/dom/element.ts';
import { parseJsonObject } from '../../shared/json-utils.ts';
import { FLOAT_CLASS, FLOAT_STYLE, FLOAT_TEXT, MIN_OPACITY } from './floating-panel-constants.ts';
import { dragPanel, EDGES, fitPanel, isBounds, workArea } from './geometry.ts';
import type { Bounds, Gesture } from './geometry.ts';

const DEFAULT_OPACITY = 80;
type State = { enabled: boolean; pinned: boolean; opacity: number; bounds?: Bounds };
type Options = {
  root: HTMLElement;
  view: Window;
  signal: AbortSignal;
  saved?: string;
  save?: (value: string) => void;
  onToggle: () => void;
};

function restore(saved?: string): State {
  const raw = (parseJsonObject(saved ?? '') ?? {}) as Partial<State>;
  const { opacity, bounds } = raw;
  return {
    enabled: raw.enabled === true,
    pinned: raw.pinned !== false,
    opacity: typeof opacity === 'number' && opacity >= MIN_OPACITY && opacity <= PERCENT ? opacity : DEFAULT_OPACITY,
    bounds: isBounds(bounds) ? bounds : undefined,
  };
}

/** Keep floating geometry independent of the user's docked side and size. */
export class FloatingPanel {
  readonly #options: Options;
  readonly #state: State;
  #drag?: AbortController;

  constructor(options: Options) {
    const { root, view, signal } = options;
    this.#options = options;
    this.#state = restore(options.saved);

    for (const edge of EDGES) {
      const handle = createElement(root.ownerDocument, 'div', {
        className: FLOAT_CLASS.handle,
        title: FLOAT_TEXT.resize,
        dataset: { edge },
      });
      handle.addEventListener('pointerdown', (event) => this.startDrag(event, edge), { signal });
      root.append(handle);
    }

    view.addEventListener('resize', () => this.layout(), { signal });
    signal.addEventListener('abort', () => this.#drag?.abort());
  }

  get state(): Readonly<State> {
    return this.#state;
  }

  toggle(): void {
    this.#state.enabled = !this.#state.enabled;
    this.#options.onToggle();
    this.#save();
  }

  configure(settings: Partial<Pick<State, 'pinned' | 'opacity'>>): void {
    Object.assign(this.#state, settings);
    this.layout();
    this.#save();
  }

  layout(): void {
    this.#drag?.abort();
    const { root } = this.#options;
    const { enabled, pinned, opacity, bounds } = this.#state;
    root.classList.toggle(FLOAT_CLASS.pinned, enabled && pinned);
    if (!enabled) return;

    root.style.setProperty(FLOAT_STYLE.opacity, String(opacity / PERCENT));
    this.#paint(fitPanel(this.#area(), bounds));
  }

  #area(): Bounds {
    const { root, view } = this.#options;
    return workArea(view, root.ownerDocument.documentElement.classList.contains('is-mac'));
  }

  #paint(bounds: Bounds): void {
    const { style } = this.#options.root;
    style.setProperty(FLOAT_STYLE.x, `${bounds.x}px`);
    style.setProperty(FLOAT_STYLE.y, `${bounds.y}px`);
    style.setProperty(FLOAT_STYLE.width, `${bounds.width}px`);
    style.setProperty(FLOAT_STYLE.height, `${bounds.height}px`);
  }

  #save(): void {
    this.#options.save?.(JSON.stringify(this.#state));
  }

  startDrag(event: PointerEvent, gesture: Gesture): void {
    if (!this.#state.enabled || event.button !== 0 || !event.isPrimary || this.#drag) return;

    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    const { pointerId, clientX, clientY } = event;
    const area = this.#area();
    const start = fitPanel(area, this.#state.bounds);
    target.setPointerCapture(pointerId);
    const drag = new AbortController();
    this.#drag = drag;
    const { signal } = drag;
    signal.addEventListener('abort', () => {
      this.#drag = undefined;
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    });

    const move = (pointer: PointerEvent): void => {
      if (pointer.pointerId !== pointerId) return;

      const bounds = dragPanel(area, start, { gesture, dx: pointer.clientX - clientX, dy: pointer.clientY - clientY });
      this.#state.bounds = bounds;
      this.#paint(bounds);
    };

    const finish = (pointer: PointerEvent): void => {
      if (pointer.pointerId !== pointerId) return;

      drag.abort();
      this.#save();
    };

    target.addEventListener('pointermove', move, { signal });
    target.addEventListener('pointerup', finish, { signal });
    target.addEventListener('pointercancel', finish, { signal });
    target.addEventListener('lostpointercapture', finish, { signal });
  }
}
