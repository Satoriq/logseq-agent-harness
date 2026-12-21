import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApprovalRequest } from '../src/approvals/approval-queue/index.ts';
import { ContentReview, ReviewAbortedError } from '../src/approvals/content-review/index.ts';
import type { StoredMessage } from '../src/chats/chat-store/index.ts';
import { reviewMessages } from '../src/chats/turn-runner/message-review.ts';
import { PdfTexts } from '../src/pdf/pdf-texts.ts';
import { REMOVED_MARK } from '../src/policy/banned-words/index.ts';

type Answer = 'apply' | 'reject';

function messageReview(answer: Answer, reason: 'user' | 'aborted' = 'user') {
  const cards: string[] = [];
  const notices: string[] = [];
  const review = new ContentReview({
    words: async () => ['passport'],
    request: async (chatId, turnId, request: ApprovalRequest) => {
      cards.push(request.target);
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
  return { check, cards, notices };
}

function userMessage(parts: StoredMessage['parts'], meta: StoredMessage['meta'] = {}): StoredMessage {
  return { id: 'message', role: 'user', ts: 1, parts, meta };
}

/** A one-page PDF. The reader rebuilds the missing offset table itself. */
function pdf(line: string): string {
  const content = `BT /F1 12 Tf 20 100 Td (${line}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const body = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`).join('');
  return Buffer.from(`%PDF-1.4\n${body}trailer << /Root 1 0 R /Size 6 >>\n%%EOF`).toString('base64');
}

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
      pdfTexts: { read: async () => ({ text: 'safe prefix', complete: false }) },
      place: { chatId: 'chat', turnId: 'turn', recipient: 'cloud' },
      signal: new AbortController().signal,
      notice: () => {},
    },
    [userMessage([{ type: 'pdf', name: 'large.pdf', data: 'opaque_fixture' }])],
  );
  assert.doesNotMatch(JSON.stringify(checked), /opaque_fixture/);
  assert.match(JSON.stringify(checked), /Attached PDF: \[removed\]/);
});
