/** What the user gets to see before one note is forgotten: the note, and where else its words are kept. */
export type ForgetCopy = {
  /** Names the copy when it is chosen: "refused", "backup", or "chat:" with the chat's id. */
  id: string;
  kind: 'chat' | 'refused' | 'backup';
  /** Of a chat. */
  title?: string;
};

export type ForgetPreview = {
  text: string;
  /** The blocks under it, which go too. */
  children: number;
  /** Waiting suggestions with the same words. They always go. */
  suggestions: number;
  /** Investigation findings that quote it. They are marked, and not used any more. */
  findings: number;
  copies: ForgetCopy[];
};
