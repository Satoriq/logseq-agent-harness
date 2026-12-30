export const MODAL_DIALOG_CLASS = {
  wrapper: 'lsai-modal-wrap',
  dialog: 'lsai-modal',
  header: 'lsai-modal-head',
  closeButton: 'lsai-icon',
  body: 'lsai-modal-body',
  notice: 'lsai-modal-notice',
  actions: 'lsai-actions lsai-modal-actions',
} as const;

export const MODAL_DIALOG_ROLE = { dialog: 'dialog' } as const;

export const MODAL_DIALOG_KEY = { close: 'Escape' } as const;

export const MODAL_CLOSE_ICON_PX = 18;

export function modalClassName(base: string, extra?: string): string {
  return extra ? `${base} ${extra}` : base;
}
