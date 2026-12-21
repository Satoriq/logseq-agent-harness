import { splitQuestion } from '../../../../core/src/tools/search-scope.ts';
import { isSkillOnlyText } from '../../../../core/src/contracts/skills.ts';
import type { PluginOllamaContextPassage } from '../ollama/types.ts';
import { RETRIEVED_NOTES_LABEL } from './native-huggingface-chat-constants.ts';
import { CONTEXT_HEADER } from './prompt-trimmer.ts';

const GREETING_ONLY = /^(?:say\s+)?(?:hello|hi|hey)(?:\s+(?:there|everyone|all))?[.!?]*$/iu;

export type NativeRagContext = {
  text: string;
  sources: readonly { uuid: string; label: string }[];
  /** The same context as separate passages, most relevant first, so the least relevant can be trimmed. */
  passages?: readonly PluginOllamaContextPassage[];
};

/** A greeting, or a message with only a skill, should run without allocating the separate RAG model. */
export function needsRag(text: string): boolean {
  const question = splitQuestion(text).query.trim();
  return !GREETING_ONLY.test(question) && !isSkillOnlyText(question);
}

export function ragPassages(context: NativeRagContext): PluginOllamaContextPassage[] {
  if (context.passages && context.passages.length > 0) {
    return context.passages.map((passage, index) => {
      const source = context.sources[index];
      return { label: passage.label, text: source ? `((${source.uuid}))\n${passage.text}` : passage.text };
    });
  }

  const text = context.text.trim();
  return text === ''
    ? []
    : [
        {
          label: RETRIEVED_NOTES_LABEL,
          text: text.startsWith(CONTEXT_HEADER) ? text.slice(CONTEXT_HEADER.length).trim() : text,
        },
      ];
}
