import { pageUuid } from '../practice/practice-notes.ts';
import type { PracticeBlock, PracticePage } from '../practice/practice-notes.ts';
import type { Marks } from './hiding-ways-constants.ts';
import { EARLIER } from './privacy-constants.ts';

/** Short ways to write a page or a block of the privacy graph. */

type BlockParts = Partial<Omit<PracticeBlock, 'key' | 'uuid' | 'text'>>;

/** The UUID follows from the key, so that other notes can point to a block before it is written. */
export const keyUuid = (key: string): string => pageUuid(`^${key}`);

export const makeBlock = (key: string, text: string, parts: BlockParts = {}): PracticeBlock => ({
  ...{ key, text, uuid: keyUuid(key), tags: [], properties: {}, written: EARLIER, children: [] },
  ...parts,
});

export const makePage = (
  title: string,
  blocks: PracticeBlock[],
  { tag, properties = {}, above, day }: Marks = {},
): PracticePage => ({
  ...{ uuid: pageUuid(title), title, day: day ?? null, written: EARLIER, blocks, properties },
  tags: tag === undefined ? [] : [tag],
  ...(above === undefined ? {} : { above }),
});
