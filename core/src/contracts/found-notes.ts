/** How many blocks one note search may return, shared by the panel that finds them and the Orchestrator that reads them. */

/** For a chat that set no number of its own. */
export const MAX_FOUND_NOTES = 6;

/** Pictures come on top of the notes. The user picks how many, and 0 leaves them out. */
export const DEFAULT_FOUND_PICTURES = 10;

/**
 * Answers of the AI in past chats come on top of the notes too, and after them: they are long, and there are many. The
 * user picks how many, up to this, and 0 leaves them out. Summaries and the user's own messages count as notes.
 */
export const MAX_FOUND_CHAT_ANSWERS = 10;

/** A search scores this many blocks, so no more pictures than this can pass the minimum score. */
export const SCORED_CANDIDATES = 200;

/** The most notes a chat can ask for in one search. Beyond this a result fills the context with weak matches. */
export const MOST_NOTES_PER_SEARCH = 30;

/** Past answers offered beyond those allowed: some were shown already, each under the question that was found. */
export function answersToOffer(notes = MAX_FOUND_NOTES): number {
  return notes + MAX_FOUND_CHAT_ANSWERS;
}
