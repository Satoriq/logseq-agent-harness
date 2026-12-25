/** Statuses with which a provider says "later": a timeout, a fault on its side or too much load. */
const TEMPORARY_STATUS = /\b(?:API Error|HTTP|status(?: code)?)\W{0,4}(?:408|50[0234]|529)\b/iu;
const TEMPORARY_WORDS =
  /overloaded|internal server error|bad gateway|service (?:is )?(?:temporarily )?unavailable|gateway time-?out|at capacity|high demand/iu;
const LOST_CONNECTION =
  /ECONNRE(?:SET|FUSED)|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|socket hang up|fetch failed|connection (?:error|reset|closed|lost|refused|failed)|network (?:error|is unreachable)|unable to connect|stream disconnected|error sending request|request timed out/iu;

/** Whether the same request can work later without the user doing anything. Reads only a provider's own error text. */
export function isTemporaryFailure(error: string | undefined): boolean {
  if (error === undefined) return false;

  return [TEMPORARY_STATUS, TEMPORARY_WORDS, LOST_CONNECTION].some((pattern) => pattern.test(error));
}
