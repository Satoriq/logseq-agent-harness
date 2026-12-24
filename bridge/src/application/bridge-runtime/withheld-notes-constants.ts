import type { ContextItem } from '../../chats/chat-store/index.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';

const NAME_LIST = new Intl.ListFormat('en', { type: 'conjunction' });

/** Names the place a note came from, never its title: the notice is kept with the chat. */
export const WITHHELD_NOTE_NAME: Record<NonNullable<ContextItem['source']>, string> = {
  main: 'the open page',
  sidebar: 'a page in the right sidebar',
  pin: 'a note you added',
};

export const WITHHELD_NOTES_TEXT = {
  notice: (names: Iterable<string>, locality: Locality) =>
    `Your privacy settings hide ${NAME_LIST.format(names)} from ${locality} models, so nothing from there is sent.`,
} as const;
