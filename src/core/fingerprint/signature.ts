import type { LogEvent } from "../types/index.js";
import { tokenizeMessage, tokensToSignature } from "./tokenize.js";

/**
 * FNV-1a 32-bit hash — deterministic, no Math.random / crypto required.
 *
 * Time: O(m). Space: O(1).
 */
export function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // Unsigned 32-bit hex, zero-padded.
  const unsigned = hash >>> 0;
  return unsigned.toString(16).padStart(8, "0");
}

/**
 * Generate a message fingerprint signature.
 *
 * Pipeline: tokenize → placeholder signature → FNV-1a hex.
 *
 * Time: O(m) over message length. Space: O(t) for tokens.
 */
export function fingerprintMessage(message: string): string {
  const tokens = tokenizeMessage(message);
  const signature = tokensToSignature(tokens);
  return fnv1a32(signature);
}

/**
 * Attach a fingerprint to a LogEvent (immutable copy).
 *
 * Time: O(m). Space: O(m) for the new event object.
 */
export function withFingerprint(event: LogEvent): LogEvent {
  return {
    ...event,
    fingerprint: fingerprintMessage(event.message),
  };
}

/**
 * Stream-attach fingerprints. Pure mapping — no buffering.
 *
 * Time: O(n · m). Space: O(1) auxiliary.
 */
export async function* fingerprintEvents(
  events: AsyncIterable<LogEvent>,
): AsyncGenerator<LogEvent, void, undefined> {
  for await (const event of events) {
    yield withFingerprint(event);
  }
}
