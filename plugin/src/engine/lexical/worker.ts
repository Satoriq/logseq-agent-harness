import { LexicalIndex, type Operation, type Reply } from './bm25.ts';

// One worker per privacy view. Never send an unfiltered graph entity into a worker.
const index = new LexicalIndex();
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<Operation & { serial: number }>) => void;
  postMessage(reply: Reply): void;
};

scope.onmessage = ({ data }) => {
  if ('page' in data) index.replace(data.page, data.documents, data.special);

  scope.postMessage({
    serial: data.serial,
    hits: 'query' in data ? index.search(data) : [],
  });
};
