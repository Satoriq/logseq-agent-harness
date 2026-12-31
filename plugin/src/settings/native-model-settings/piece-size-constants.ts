import type { PieceSize } from '../../engine/native-rag/note-pieces.ts';
export const labels = {
  compare: 'Compare indexing time and search accuracy',
  details:
    'Extra time estimates how much longer indexing takes compared with 600-character pieces. The last two columns show how often the correct note ranked first in test searches. Your results may vary.',
  table: 'lsai-piece-table',
  field: 'lsai-piece-size',
  title: 'RAG piece size',
  hint: 'Smaller pieces help search find details in long notes but take longer to index. Rebuild the index for each graph to apply a change to existing notes.',
} as const;
// Estimated extra time over standard indexing, then top-result accuracy for long and other notes (all in %).
export const comparison: Record<PieceSize, [number, number, number]> = {
  600: [11, 53, 82],
  400: [12, 60, 82],
  280: [13, 66, 82],
  200: [16, 73, 82],
  140: [22, 76, 81],
};
