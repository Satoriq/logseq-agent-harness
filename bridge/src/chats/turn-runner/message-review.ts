import type {
  FileAttachment,
  MessagePart,
  PdfAttachment,
  UnattendedMode,
} from '../../../../core/src/contracts/chat-records.ts';
import type { ContentReview, ReviewPlace } from '../../approvals/content-review/index.ts';
import { ReviewAbortedError } from '../../approvals/content-review/index.ts';
import type { PdfTexts } from '../../pdf/pdf-texts.ts';
import { REMOVED_MARK } from '../../policy/banned-words/index.ts';
import type { ChatOptions, StoredMessage } from '../chat-store/index.ts';

const UNREADABLE_PDF = (name: string): string =>
  `"${name}" could not be checked for banned words, because its text can't be read. It was withheld.`;
const LONG_PDF = (name: string): string =>
  `"${name}" is very long. It was withheld because only part could be checked.`;

export type MessageReview = {
  review: ContentReview;
  pdfTexts: Pick<PdfTexts, 'read'>;
  place: Omit<ReviewPlace, 'what'>;
  signal: AbortSignal;
  notice: (message: string) => void;
};

/**
 * Checks for banned words in what a message brings along: attached text files, the text of PDFs,
 * attachment names, and the note text of an @ai request. What the user typed is theirs to send, and
 * pictures can't be searched. The stored chat keeps the originals. Throws when the user presses Abort.
 */
export async function reviewMessages(context: MessageReview, messages: StoredMessage[]): Promise<StoredMessage[]> {
  if (!(await context.review.isNeeded())) return messages;

  const reviewed: StoredMessage[] = [];
  for (const message of messages) reviewed.push(await reviewMessage(context, message));

  return reviewed;
}

export async function reviewOptions(
  review: ContentReview | undefined,
  place: MessageReview['place'],
  options: ChatOptions,
): Promise<ChatOptions> {
  if (!review || !options.instructions) return options;

  const result = await review.reviewText(options.instructions, { ...place, what: 'chat instructions' });
  if (result.aborted) throw new ReviewAbortedError();

  return { ...options, instructions: result.text };
}

async function reviewMessage(context: MessageReview, message: StoredMessage): Promise<StoredMessage> {
  if (message.role !== 'user') return message;

  // An @ai request is a note put into a prompt, not something typed into the chat.
  const { mode, display } = message.meta ?? {};
  const noteText = mode === 'worker' || display !== undefined ? noteTextName(mode) : null;
  const parts: MessagePart[] = [];
  for (const part of message.parts) parts.push(await reviewPart(context, part, noteText));

  return { ...message, parts };
}

function noteTextName(mode: UnattendedMode | undefined): string {
  return mode === 'job' || mode === 'report' ? 'your job' : 'your @ai note';
}

async function reviewPart(context: MessageReview, part: MessagePart, noteText: string | null): Promise<MessagePart> {
  switch (part.type) {
    case 'text':
      return noteText === null ? part : { ...part, text: await reviewedText(context, part.text, noteText) };
    case 'file':
      return reviewFile(context, part);
    case 'pdf':
      return reviewPdf(context, part);
    case 'image':
      return { ...part, name: await reviewedName(context, part.name) };
    case 'tool_call':
    case 'tool_result':
      return part;
  }
}

async function reviewedText(context: MessageReview, text: string, what: string): Promise<string> {
  const reviewed = await context.review.reviewText(text, { ...context.place, what });
  if (reviewed.aborted) throw new ReviewAbortedError();

  return reviewed.text;
}

function reviewedName(context: MessageReview, name: string): Promise<string> {
  return reviewedText(context, name, 'the name of an attached file');
}

async function reviewFile(context: MessageReview, file: FileAttachment): Promise<MessagePart> {
  const text = await reviewedText(context, file.text, `the attached file "${file.name}"`);
  return { ...file, name: await reviewedName(context, file.name), text };
}

/** One line can't be taken out of a PDF, so a denied line keeps the whole file back. */
async function reviewPdf(context: MessageReview, pdf: PdfAttachment): Promise<MessagePart> {
  const text = await pdfText(context, pdf);

  if (!text || (await reviewedText(context, text, `the attached PDF "${pdf.name}"`)) !== text) {
    return { type: 'text', text: `\n\n[Attached PDF: ${REMOVED_MARK}]` };
  }

  return { ...pdf, name: await reviewedName(context, pdf.name) };
}

async function pdfText({ pdfTexts, signal, notice }: MessageReview, { data, name }: PdfAttachment): Promise<string> {
  try {
    const { text, complete } = await pdfTexts.read(data, signal);

    if (!complete || !text.trim()) {
      notice(complete ? UNREADABLE_PDF(name) : LONG_PDF(name));
      return '';
    }

    return text;
  } catch {
    signal.throwIfAborted();
    notice(UNREADABLE_PDF(name));

    return '';
  }
}
