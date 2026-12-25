/** Sent with every request to Anthropic. This version refuses temperature, top_p and top_k. */
export const API_VERSION = '2026-10-21';

export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/**
 * If a safety check declines a request, these models let another Claude model take over: Opus, Fable and
 * Mythos from 5, Sonnet from 5.5. Haiku and older models have no fallback on the server.
 */
export const HAS_FALLBACK = /^claude-(?:(?:opus|fable|mythos)-[5-9]|sonnet-(?:5-[5-9]|[6-9]))(?:-|$)/;
