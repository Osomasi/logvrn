import type {
  IdFactory,
  LogEvent,
  ParseFailure,
  ParsedLine,
  ParseResult,
} from "../types/index.js";
import { redactFields, redactSecrets } from "./redact.js";
import { normaliseSeverity } from "./severity.js";
import { parseTimestampToUtcMs } from "./timestamp.js";

const TIMESTAMP_KEYS = [
  "timestamp",
  "time",
  "ts",
  "@timestamp",
  "datetime",
  "date",
] as const;

const MESSAGE_KEYS = ["message", "msg", "text", "body"] as const;
const LEVEL_KEYS = ["level", "severity", "loglevel", "log_level"] as const;
const SERVICE_KEYS = ["service", "app", "application", "component"] as const;
const HOST_KEYS = ["host", "hostname", "node"] as const;

export interface NormaliseOptions {
  readonly ids: IdFactory;
  /** Fallback UTC ms when the line has no parseable timestamp. */
  readonly fallbackTimestampUtcMs: number | null;
}

/**
 * Convert a successful ParsedLine into a LogEvent with UTC timestamps,
 * canonical severity, and redacted fields. Preserves raw + lineNumber.
 *
 * Time: O(f · m) for field redaction. Space: O(f · m).
 */
export function normaliseParsedLine(
  parsed: ParsedLine,
  options: NormaliseOptions,
): LogEvent {
  const redacted = redactFields(parsed.fields);
  const timestampRaw = pickField(redacted, TIMESTAMP_KEYS);
  const timestampUtcMs =
    timestampRaw !== null
      ? parseTimestampToUtcMs(timestampRaw)
      : options.fallbackTimestampUtcMs;

  const messageRaw = pickField(redacted, MESSAGE_KEYS);
  const message =
    messageRaw !== null
      ? redactSecrets(messageRaw)
      : redactSecrets(parsed.raw);

  const levelRaw = pickField(redacted, LEVEL_KEYS);
  const severity = normaliseSeverity(
    levelRaw === null ? undefined : levelRaw,
  );

  const service = pickField(redacted, SERVICE_KEYS);
  const host = pickField(redacted, HOST_KEYS);

  return {
    id: options.ids.next(),
    timestampUtcMs,
    severity,
    message,
    service,
    host,
    fingerprint: null,
    raw: parsed.raw,
    lineNumber: parsed.lineNumber,
    sourceFormat: parsed.sourceFormat,
    fields: redacted,
  };
}

/**
 * Failure lines become LogEvents with severity unknown and the failure
 * reason embedded in fields — still fully traceable, never dropped.
 */
export function normaliseFailure(
  failure: ParseFailure,
  options: NormaliseOptions,
): LogEvent {
  return {
    id: options.ids.next(),
    timestampUtcMs: options.fallbackTimestampUtcMs,
    severity: "unknown",
    message: redactSecrets(failure.raw),
    service: null,
    host: null,
    fingerprint: null,
    raw: failure.raw,
    lineNumber: failure.lineNumber,
    sourceFormat: "text",
    fields: {
      parse_error: failure.reason,
    },
  };
}

/**
 * Normalise any ParseResult into a LogEvent.
 */
export function normaliseParseResult(
  result: ParseResult,
  options: NormaliseOptions,
): LogEvent {
  if (result.kind === "parsed") {
    return normaliseParsedLine(result, options);
  }
  return normaliseFailure(result, options);
}

/**
 * Stream-normalise parse results. Pure mapping — no buffering.
 *
 * Time: O(n) events. Space: O(1) auxiliary.
 */
export async function* normaliseParseResults(
  results: AsyncIterable<ParseResult>,
  options: NormaliseOptions,
): AsyncGenerator<LogEvent, void, undefined> {
  for await (const result of results) {
    yield normaliseParseResult(result, options);
  }
}

function pickField(
  fields: Readonly<Record<string, string>>,
  keys: ReadonlyArray<string>,
): string | null {
  for (const key of keys) {
    const value = fields[key];
    if (value !== undefined && value.trim().length > 0) {
      return value;
    }
  }
  return null;
}
