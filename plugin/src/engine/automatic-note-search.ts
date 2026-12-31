import { isSkillOnlyText } from '../../../core/src/contracts/skills.ts';
import { splitQuestion } from '../../../core/src/tools/search-scope.ts';

const GREETING_ONLY = /^(?:say\s+)?(?:hello|hi|hey)(?:\s+(?:there|everyone|all))?[.!?]*$/iu;
const QUESTION_START =
  /^(?:who|whose|what|when|where|why|which|how|is|are|was|were|do (?:I|you|we|they)|does|did|has|have|can|could|should|would|will)\s/iu;
const LOOKUP =
  /^(?:please\s+)?(?:explain|describe|compare|tell me about|find|search|look up|retrieve|recall|show me|list|read)\s/iu;
const QUESTION_MARK = /[?？؟]$/u;
const FOLLOW_UP = /^(?:please\s+)?(?:do|read|show me|list|find)\s+(?:it|this|that|them)[.!]*$/iu;
const NOTE_REFERENCE = /\b(?:from|in|using|summari[sz]e) (?:my |the )?(?:notes|journals?|graph|pages)\b/iu;

/** Browser-local models have no search_knowledge tool, so they still get automatic matches. */
export function needsRag(text: string): boolean {
  const { query, scope } = splitQuestion(text);
  const message = query.trim();
  if (!message || isSkillOnlyText(message) || GREETING_ONLY.test(message)) return false;

  if (scope) return true;
  if (FOLLOW_UP.test(message)) return false;

  return (
    NOTE_REFERENCE.test(message) || QUESTION_MARK.test(message) || QUESTION_START.test(message) || LOOKUP.test(message)
  );
}
