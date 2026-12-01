import type { ParseResult } from "../types/index.js";
import { linesFromChunks, linesFromStream } from "./stream-lines.js";
import type { Readable } from "node:stream";

/**
 * Common plain-text patterns:
 * - `2024-01-01T12:00:00Z LEVEL message`
 * - `LEVEL message`
 * - free-form → message only
 */
const TIMESTAMP_LEVEL_MESSAGE =
  /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(\w+)\s+(.+)$/;

const LEVEL_MESSAGE = /^(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\s+(.+)$/i;

/**
 * Parse a single plain-text log line into structured fields or a failure.
 */
export function parseTextLine(raw: string, lineNumber: number): ParseResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      kind: "failure",
      lineNumber,
      raw,
      reason: "empty line",
    };
  }

  const withTs = TIMESTAMP_LEVEL_MESSAGE.exec(trimmed);
  if (withTs) {
    const timestamp = withTs[1];
    const level = withTs[2];
    const message = withTs[3];
    if (
      timestamp === undefined ||
      level === undefined ||
      message === undefined
    ) {
      return {
        kind: "failure",
        lineNumber,
        raw,
        reason: "incomplete timestamp/level/message match",
      };
    }
    return {
      kind: "parsed",
      lineNumber,
      raw,
      fields: {
        timestamp,
        level,
        message,
      },
      sourceFormat: "text",
    };
  }

  const levelOnly = LEVEL_MESSAGE.exec(trimmed);
  if (levelOnly) {
    const level = levelOnly[1];
    const message = levelOnly[2];
    if (level === undefined || message === undefined) {
      return {
        kind: "failure",
        lineNumber,
        raw,
        reason: "incomplete level/message match",
      };
    }
    return {
      kind: "parsed",
      lineNumber,
      raw,
      fields: {
        level,
        message,
      },
      sourceFormat: "text",
    };
  }

  // Free-form: still a successful parse with the whole line as message.
  return {
    kind: "parsed",
    lineNumber,
    raw,
    fields: {
      message: trimmed,
    },
    sourceFormat: "text",
  };
}

/**
 * Stream-parse plain-text logs from a readable.
 *
 * Time: O(n) lines. Space: O(1) auxiliary relative to file size.
 */
export async function* parseTextStream(
  stream: Readable,
): AsyncGenerator<ParseResult, void, undefined> {
  let lineNumber = 0;
  for await (const line of linesFromStream(stream)) {
    lineNumber += 1;
    yield parseTextLine(line, lineNumber);
  }
}

/**
 * Stream-parse plain-text from string chunks.
 *
 * Time: O(n) lines. Space: O(L) for the current line buffer.
 */
export async function* parseTextChunks(
  chunks: AsyncIterable<string> | Iterable<string>,
): AsyncGenerator<ParseResult, void, undefined> {
  let lineNumber = 0;
  for await (const line of linesFromChunks(chunks)) {
    lineNumber += 1;
    yield parseTextLine(line, lineNumber);
  }
}
