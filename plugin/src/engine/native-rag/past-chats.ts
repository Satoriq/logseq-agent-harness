import { CHAT_PAGE, USER_MESSAGE_LABEL } from '../../../../core/src/contracts/chat-memory.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { isAmongNotes, isOnChatPage, pastChatBlock } from '../../../../core/src/rag/past-chat-notes.ts';
import type { PastChatBlock } from '../../../../core/src/rag/past-chat-notes.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import type { IndexedContent } from './index.ts';
import { DEFAULT_PIECE_SIZE, pieceStamp, withNotePieces, type PieceSize } from './note-pieces.ts';
import type { ChatFilter } from './search-options.ts';

/**
 * Saved chats in the two indexes. Summaries and the user's own messages are short and say what a chat was about, so
 * they stand in the index of notes, as equals. The AI's answers are long and many, so they have one of their own.
 */

/** What of the saved chats is searched by meaning. The user picks both in the settings. */
export type PastChatParts = { questions: boolean; answers: boolean };

type ChatGraph = Pick<SdkGraphPort, 'pageByTitle'>;

/** "ok, continue" has the path of its chat around it, so it would fit every question about that subject. */
const MIN_QUESTION_LETTERS = 12;
const LETTER = /[\p{L}\p{N}]/gu;

/** Makes a stamp that the earlier index of past chats, with four stamps for each privacy version, never had. */
const STAMPS_PER_VERSION = 8;
/** Goes up by two when long answers are cut in a new way: 4 cut them inside words. */
const FIRST_ANSWER_STAMP = 6;
/** Keeps the piece stamp apart from the privacy version. */
const PIECE_STAMP_RANGE = 1_000;

function saysEnough({ title }: GNode): boolean {
  return (title.slice(USER_MESSAGE_LABEL.length).match(LETTER)?.length ?? 0) >= MIN_QUESTION_LETTERS;
}

/** The blocks of the saved chats that a test picks, by id. */
function pickBlocks(
  blocks: readonly GNode[],
  isPicked: (place: PastChatBlock, block: GNode) => boolean,
): ReadonlySet<string> {
  return new Set(
    blocks.flatMap((block) => {
      const place = pastChatBlock(block);
      return place && block.uuid && isPicked(place, block) ? block.uuid.toLowerCase() : [];
    }),
  );
}

/** One vector for a chat's sentence with its summary, which the chunker puts under it, and those of the messages. */
function isIndexedAmongNotes(place: PastChatBlock, block: GNode): boolean {
  if (place.part === 'summary') return block.uuid?.toLowerCase() === place.root;

  return place.part === 'question' && saysEnough(block);
}

/** Never a block of the chat that asks, and with a list of chats only blocks of those. */
function isWanted(place: PastChatBlock | null, { askingChat, projectChats }: ChatFilter): place is PastChatBlock {
  if (place === null || place.root === askingChat?.toLowerCase()) return false;

  return projectChats === undefined || projectChats.includes(place.root);
}

async function chatPageId(graph: ChatGraph): Promise<number | null> {
  return (await graph.pageByTitle(CHAT_PAGE))?.id ?? null;
}

/** Every note, and of the saved chats the summaries and the user's own messages. */
export function noteContent(
  graph: ChatGraph & Pick<SdkGraphPort, 'indexPageIdsComplete'>,
  parts: () => PastChatParts,
  pieceSize: PieceSize = DEFAULT_PIECE_SIZE,
): IndexedContent {
  return {
    // Negative stamps distinguish extra pieces from legacy privacy timestamps.
    stamp: (version) => -(version * PIECE_STAMP_RANGE + pieceStamp(pieceSize)),
    isCutTheSameWay: (stamp) => -stamp % PIECE_STAMP_RANGE === pieceStamp(pieceSize),
    pageIds: () => graph.indexPageIdsComplete(),
    chatPageId: () => chatPageId(graph),
    finds: (node, chats) => {
      if (!isOnChatPage(node)) return true;

      const place = pastChatBlock(node);
      return parts().questions && isWanted(place, chats) && isAmongNotes(place);
    },
    select: (blocks, chunks) => {
      const [first] = blocks;
      if (!first || !isOnChatPage(first)) return withNotePieces(chunks, pieceSize);
      if (!parts().questions) return [];

      const picked = pickBlocks(blocks, isIndexedAmongNotes);
      return chunks.filter(({ sourceUuid }) => picked.has(sourceUuid));
    },
  };
}

/** Only the AI's answers in the saved chats. */
export function chatAnswerContent(graph: ChatGraph, parts: () => PastChatParts): IndexedContent {
  return {
    pageIds: async () => {
      const page = parts().answers ? await graph.pageByTitle(CHAT_PAGE) : null;
      return page ? [page.id] : [];
    },
    chatPageId: () => chatPageId(graph),
    covers: isOnChatPage,
    stamp: (policyUpdatedAt) => policyUpdatedAt * STAMPS_PER_VERSION + FIRST_ANSWER_STAMP + Number(parts().answers),
    finds: (node, chats) => {
      const place = pastChatBlock(node);
      return isWanted(place, chats) && !isAmongNotes(place);
    },
    select: (blocks, chunks) => {
      if (!parts().answers) return [];

      const picked = pickBlocks(blocks, (place) => !isAmongNotes(place));
      return chunks.filter(({ sourceUuid }) => picked.has(sourceUuid));
    },
  };
}
