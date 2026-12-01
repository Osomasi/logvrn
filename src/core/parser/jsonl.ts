import type { ParseResult } from "../types/index.js";
import { linesFromChunks, linesFromStream } from "./stream-lines.js";
import type { Readable } from "node:stream";

/**
 * Parse a single JSONL line into a ParseResult.
 * Objects become stringified field maps; non-objects / invalid JSON → failure.
 */
export function parseJsonlLine(raw: string, lineNumber: number): ParseResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      kind: "failure",
      lineNumber,
      raw,
      reason: "empty line",
    };
  }

  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "invalid JSON";
    return {
      kind: "failure",
      lineNumber,
      raw,
      reason: message,
    };
  }

  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return {
      kind: "failure",
      lineNumber,
      raw,
      reason: "JSONL line must be a JSON object",
    };
  }

  const fields: Record<string, string> = {};
  for (const [key, fieldValue] of Object.entries(value)) {
    fields[key] = stringifyField(fieldValue);
  }

  return {
    kind: "parsed",
    lineNumber,
    raw,
    fields,
    sourceFormat: "jsonl",
  };
}

function stringifyField(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  ) {
    return String(value);
  }
  return JSON.stringify(value);
}

/**
 * Stream-parse JSONL from a readable. Every line yields a ParseResult.
 *
 * Time: O(n) lines. Space: O(1) auxiliary per line (fields of current line only).
 */
export async function* parseJsonlStream(
  stream: Readable,
): AsyncGenerator<ParseResult, void, undefined> {
  let lineNumber = 0;
  for await (const line of linesFromStream(stream)) {
    lineNumber += 1;
    yield parseJsonlLine(line, lineNumber);
  }
}

/**
 * Stream-parse JSONL from string chunks (tests / in-memory pipes).
 *
 * Time: O(n) lines. Space: O(L) for the current line buffer.
 */
export async function* parseJsonlChunks(
  chunks: AsyncIterable<string> | Iterable<string>,
): AsyncGenerator<ParseResult, void, undefined> {
  let lineNumber = 0;
  for await (const line of linesFromChunks(chunks)) {
    lineNumber += 1;
    yield parseJsonlLine(line, lineNumber);
  }
}
