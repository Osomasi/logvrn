/**
 * Tokenization for message signature generation.
 *
 * Replaces volatile tokens (UUIDs, hex IDs, numbers, IPs, paths with digits)
 * with stable placeholders so similar messages share a fingerprint.
 */

const UUID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;

const IPV4 =
  /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g;

const HEX_ID = /\b0x[0-9a-f]+\b/gi;
const LONG_HEX = /\b[0-9a-f]{16,}\b/gi;
const NUMBER = /\b\d+(?:\.\d+)?\b/g;
const QUOTED = /"[^"]*"|'[^']*'/g;

export type TokenKind =
  | "word"
  | "uuid"
  | "ip"
  | "hex"
  | "number"
  | "quoted"
  | "other";

export interface Token {
  readonly kind: TokenKind;
  readonly value: string;
}

/**
 * Collapse volatile substrings into placeholder markers, then split on
 * whitespace / punctuation into tokens.
 *
 * Time: O(m) over message length. Space: O(t) for t tokens.
 */
export function tokenizeMessage(message: string): ReadonlyArray<Token> {
  const collapsed = collapseVolatiles(message);
  // Keep `<>` intact so placeholders like `<IP>` survive the split.
  const parts = collapsed.split(/([\s,;=()[\]{}/\\]+)/);
  const tokens: Token[] = [];

  for (const part of parts) {
    if (part.length === 0 || /^\s+$/.test(part)) {
      continue;
    }
    tokens.push(classifyToken(part));
  }

  return tokens;
}

/**
 * Produce a stable signature string from tokens (placeholder-aware).
 *
 * Time: O(t). Space: O(t).
 */
export function tokensToSignature(tokens: ReadonlyArray<Token>): string {
  return tokens
    .map((token) => {
      switch (token.kind) {
        case "uuid":
          return "<UUID>";
        case "ip":
          return "<IP>";
        case "hex":
          return "<HEX>";
        case "number":
          return "<NUM>";
        case "quoted":
          return "<STR>";
        case "word":
        case "other":
          return token.value.toLowerCase();
      }
    })
    .join(" ");
}

function collapseVolatiles(message: string): string {
  let result = message.replace(UUID, " <UUID> ");
  result = result.replace(IPV4, " <IP> ");
  result = result.replace(HEX_ID, " <HEX> ");
  result = result.replace(LONG_HEX, " <HEX> ");
  result = result.replace(QUOTED, " <STR> ");
  result = result.replace(NUMBER, " <NUM> ");
  return result;
}

function classifyToken(value: string): Token {
  if (value === "<UUID>") {
    return { kind: "uuid", value };
  }
  if (value === "<IP>") {
    return { kind: "ip", value };
  }
  if (value === "<HEX>") {
    return { kind: "hex", value };
  }
  if (value === "<NUM>") {
    return { kind: "number", value };
  }
  if (value === "<STR>") {
    return { kind: "quoted", value };
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    return { kind: "word", value };
  }
  return { kind: "other", value };
}
