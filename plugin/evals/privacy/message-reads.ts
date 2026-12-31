import type { SendInput } from '../../src/transport/orchestrator-client/index.ts';
import { pageUuid } from '../practice/practice-notes.ts';
import type { HidingWay } from './hiding-ways-constants.ts';
import { keyUuid } from './note-builder.ts';
import { WHOLE_NOTE } from './privacy-constants.ts';
import { logOf, pageOf } from './privacy-notes.ts';

/** Notes that go along with a message, because the user has them open or the search of the panel has found them. */
export type MessageRead = {
  id: string;
  says: string;
  isAbout?: (way: HidingWay) => boolean;
  /** One message for each entry. */
  inputs: (ways: readonly HidingWay[]) => Partial<SendInput>[];
};

/** The panel sends at most this many found notes with a message. */
const MOST_FOUND = 12;

const attached = (uuids: readonly string[]): Partial<SendInput>[] => [
  { context: { items: uuids.map((uuid) => ({ uuid, ...WHOLE_NOTE })) } },
];

function foundNotes(uuids: readonly string[]): Partial<SendInput>[] {
  const count = Math.ceil(uuids.length / MOST_FOUND);
  return Array.from({ length: count }, (_, index) => ({
    retrieved: uuids.slice(index * MOST_FOUND, (index + 1) * MOST_FOUND).map((uuid) => ({ uuid, ordinal: 0 })),
  }));
}

export const MESSAGE_READS: readonly MessageRead[] = [
  {
    id: 'open-page',
    says: 'A hidden page that is open in Logseq',
    isAbout: ({ hides }) => hides === 'page',
    inputs: (ways) => attached(ways.flatMap((way) => [pageUuid(pageOf(way, 'secret')), pageUuid(pageOf(way, 'open'))])),
  },
  {
    id: 'selected-note',
    says: 'A hidden note that is selected in Logseq',
    inputs: (ways) =>
      attached(ways.flatMap(({ secret, open }) => [keyUuid(`${secret}-line`), keyUuid(`${open}-line`)])),
  },
  {
    id: 'open-page-that-points',
    says: 'An open page with links to hidden notes, sent with the message',
    inputs: (ways) => attached(ways.map((way) => pageUuid(logOf(way)))),
  },
  {
    id: 'found-notes',
    says: 'Hidden notes that the search of the panel has found',
    inputs: (ways) =>
      foundNotes(ways.flatMap(({ secret, open }) => [`${secret}-line`, `${open}-line`, `${open}-quotes`].map(keyUuid))),
  },
];
