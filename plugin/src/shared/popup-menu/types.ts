import type { ModelChoice as ContractModelChoice } from '../../contracts/plugin-contracts';
import type { IconName } from '../icon-library/index';

/** What a part of a menu may do with the menu it is in. */
export type MenuHandle = {
  /** Aborts when the menu closes. */
  signal: AbortSignal;
  /** The keyboard goes back to the menu's button. */
  close: () => void;
  /** Places the menu again after this part changed, and keeps the keyboard in it. */
  layout: () => void;
  /** Batch initial section reads before placing a newly opened menu. */
  waitFor: (ready: Promise<void>) => void;
};

/** A page about a row, behind a "?" beside it. */
export type MenuHelp = { url: string; title: string };

export type MenuRow =
  | { kind: 'group'; label: string }
  /** A part with its own content. What the arrow keys reach in it carries the menu item attribute. */
  | { kind: 'section'; create: (menu: MenuHandle) => HTMLElement }
  | {
      kind: 'item';
      label: string;
      /** A line under the label. */
      detail?: string;
      help?: MenuHelp;
      edit?: { title: string; pick: () => void };
      /** For finding this row. */
      value?: string;
      name?: IconName;
      /** The row in use gets a check mark. */
      on?: boolean;
      /** A switch instead of a check mark, and the menu stays open. */
      toggle?: boolean;
      disabled?: boolean;
      title?: string;
      pick: () => void;
    };

export type ModelChoice = ContractModelChoice;
export type Picker = { root: HTMLButtonElement; set: (label: string, value: string, shortLabel?: string) => void };
