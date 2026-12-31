import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApprovalRequest } from '../src/approvals/approval-queue/index.ts';
import { ContentReview, ReviewAbortedError } from '../src/approvals/content-review/index.ts';
import type { StoredMessage } from '../src/chats/chat-store/index.ts';
import { reviewGoal, reviewMessages } from '../src/chats/turn-runner/message-review.ts';
import { PdfTexts } from '../src/pdf/pdf-texts.ts';
import { REMOVED_MARK } from '../src/policy/banned-words/index.ts';

type Answer = 'apply' | 'reject';

function messageReview(answer: Answer, reason: 'user' | 'aborted' = 'user') {
  const cards: string[] = [];
  const shown: string[] = [];
  const notices: string[] = [];
  const review = new ContentReview({
    words: async () => ['passport'],
    request: async (chatId, turnId, request: ApprovalRequest) => {
      cards.push(request.target);
      if (request.body.kind === 'banned') shown.push(...request.body.items.map((item) => item.text));
      const items = request.body.kind === 'banned' ? request.body.items.map((item) => item.id) : [];
      return {
        view: { ...request, id: `card-${cards.length}`, chatId, turnId, createdAt: 0 },
        decision: { decision: answer, reason, ...(answer === 'apply' ? { accepted: items } : {}) },
      };
    },
  });
  const check = (message: StoredMessage) =>
    reviewMessages(
      {
        review,
        pdfTexts: new PdfTexts(),
        place: { chatId: 'chat', turnId: 'turn', recipient: 'claude' },
        signal: new AbortController().signal,
        notice: (text) => notices.push(text),
      },
      [message],
    );
  return { check, cards, shown, notices, review };
}

function userMessage(parts: StoredMessage['parts'], meta: StoredMessage['meta'] = {}): StoredMessage {
  return { id: 'message', role: 'user', ts: 1, parts, meta };
}

const words = (line: string): string => `BT /F1 12 Tf 20 100 Td (${line}) Tj ET`;
/** One grey pixel over most of the page, as a scanner leaves it. */
const SCAN = 'q 250 0 0 150 20 20 cm BI /W 1 /H 1 /CS /G /BPC 8 ID A EI Q';

/** One page per content stream. The reader rebuilds the missing offset table itself. */
function pdfOf(...contents: string[]): string {
  const pageIds = contents.map((_, index) => 4 + index * 2);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${contents.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...contents.flatMap((content, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents ${5 + index * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  const body = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`).join('');
  return Buffer.from(`%PDF-1.4\n${body}trailer << /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF`).toString(
    'base64',
  );
}

const pdf = (line: string): string => pdfOf(words(line));

test('an attached text file loses its denied lines and its denied name; typed text is not touched', async () => {
  const { check, cards } = messageReview('reject');
  const [checked] = await check(
    userMessage([
      { type: 'text', text: 'my passport question' },
      { type: 'file', name: 'passport.csv', text: 'name,number\npassport,AB123456\nbus,12' },
    ]),
  );
  assert.deepEqual(checked?.parts, [
    { type: 'text', text: 'my passport question' },
    { type: 'file', name: REMOVED_MARK, text: `name,number\n${REMOVED_MARK}\nbus,12` },
  ]);
  assert.equal(cards.length, 2);
});

test('an accepted file goes as it is', async () => {
  const { check } = messageReview('apply');
  const message = userMessage([{ type: 'file', name: 'list.txt', text: 'passport AB123456' }]);
  assert.deepEqual((await check(message))[0]?.parts, message.parts);
});

test('a PDF is checked by its text, and a denied one stays back as a whole', async () => {
  const denied = messageReview('reject');
  const [checked] = await denied.check(userMessage([{ type: 'pdf', name: 'scan.pdf', data: pdf('My passport AB1') }]));
  assert.doesNotMatch(JSON.stringify(checked), /"type":"pdf"/);
  assert.match(JSON.stringify(checked), /Attached PDF: \[removed\]/);

  const clean = messageReview('reject');
  const message = userMessage([{ type: 'pdf', name: 'menu.pdf', data: pdf('Soup and bread') }]);
  assert.deepEqual((await clean.check(message))[0]?.parts, message.parts);
  assert.equal(clean.cards.length, 0);
});

test('a PDF with scanned pages goes only after a card that names them', async () => {
  // The second page is blank and the third has a page number next to its scan.
  const data = pdfOf(words('Soup and bread'), '', `${SCAN} ${words('3')}`, SCAN);
  const message = userMessage([{ type: 'pdf', name: 'mixed.pdf', data }]);

  const denied = messageReview('reject');
  assert.doesNotMatch(JSON.stringify(await denied.check(message)), /"type":"pdf"/);
  assert.match(denied.shown[0] ?? '', /^Pages 3, 4: no text that can be selected/);

  const accepted = messageReview('apply');
  assert.deepEqual((await accepted.check(message))[0]?.parts, message.parts);
  await accepted.check(message);
  assert.equal(accepted.cards.length, 1, 'an accepted file is not asked about with every later message');

  const stopped = messageReview('reject', 'aborted');
  await assert.rejects(stopped.check(message), ReviewAbortedError);
});

test('scanned pages stay back when nobody can answer, and need no card without banned words', async () => {
  const message = userMessage([{ type: 'pdf', name: 'scan.pdf', data: pdfOf(SCAN) }]);
  const checkWith = (words: string[]) =>
    reviewMessages(
      {
        ...{ review: new ContentReview({ words: async () => words }), pdfTexts: new PdfTexts() },
        ...{ place: { chatId: 'chat', turnId: 'turn' }, signal: new AbortController().signal, notice: () => {} },
      },
      [message],
    );
  assert.doesNotMatch(JSON.stringify(await checkWith(['passport'])), /"type":"pdf"/);
  assert.deepEqual((await checkWith([]))[0]?.parts, message.parts);
});

test('a PDF that cannot be read stays back and the user is told why', async () => {
  const { check, notices } = messageReview('reject');
  const message = userMessage([{ type: 'pdf', name: 'broken.pdf', data: Buffer.from('nothing').toString('base64') }]);
  assert.doesNotMatch(JSON.stringify(await check(message)), /"type":"pdf"/);
  assert.match(notices[0] ?? '', /"broken\.pdf" could not be checked/);
});

test('the note text of an @ai request is checked, because the user did not type it into the chat', async () => {
  const { check } = messageReview('reject');
  const [checked] = await check(userMessage([{ type: 'text', text: 'line one\npassport AB1' }], { mode: 'worker' }));
  assert.doesNotMatch(JSON.stringify(checked), /AB1/);
});

test('Abort on an attachment card stops the turn', async () => {
  const { check } = messageReview('reject', 'aborted');
  await assert.rejects(check(userMessage([{ type: 'file', name: 'a.txt', text: 'passport' }])), ReviewAbortedError);
});

test('a partial PDF extraction cannot release the original attachment', async () => {
  const checked = await reviewMessages(
    {
      review: new ContentReview({ words: async () => ['passport'] }),
      pdfTexts: { read: async () => ({ text: 'safe prefix', complete: false, unreadPages: [] }) },
      place: { chatId: 'chat', turnId: 'turn', recipient: 'cloud' },
      signal: new AbortController().signal,
      notice: () => {},
    },
    [userMessage([{ type: 'pdf', name: 'large.pdf', data: 'opaque_fixture' }])],
  );
  assert.doesNotMatch(JSON.stringify(checked), /opaque_fixture/);
  assert.match(JSON.stringify(checked), /Attached PDF: \[removed\]/);
});

test('saved Claude goal criteria are checked before use without changing the saved setting', async () => {
  const { review, cards } = messageReview('reject');
  const goal = { runs: 3, report: 'Every run', finish: 'Full goal verified', criteria: 'Check passport.' } as const;
  const place = { chatId: 'chat', turnId: 'turn', recipient: 'claude' };
  const checked = await reviewGoal(review, place, goal);
  assert.equal(cards.length, 1);
  assert.doesNotMatch(checked!.criteria, /passport/);
  assert.equal(goal.criteria, 'Check passport.');
});
