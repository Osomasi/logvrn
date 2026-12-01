/**
 * Shared domain types for Logvrn core.
 * Pure data — no framework or persistence coupling.
 */

/** Canonical severity levels after normalisation. */
export type LogSeverity =
  | "trace"
  | "debug"
  | "info"
  | "warn"
  | "error"
  | "fatal"
  | "unknown";

/**
 * A successfully parsed raw line before field normalisation.
 * `fields` holds loosely typed key/value pairs extracted from the line.
 */
export interface ParsedLine {
  readonly kind: "parsed";
  readonly lineNumber: number;
  readonly raw: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly sourceFormat: "jsonl" | "text";
}

/**
 * Explicit fallback when a line cannot be parsed.
 * Never silently discarded — always emitted by parsers.
 */
export interface ParseFailure {
  readonly kind: "failure";
  readonly lineNumber: number;
  readonly raw: string;
  readonly reason: string;
}

/** Discriminated union for every ingested line. */
export type ParseResult = ParsedLine | ParseFailure;

/**
 * Fully normalised event ready for fingerprinting / correlation.
 * Timestamps are always UTC milliseconds since epoch when present.
 */
export interface LogEvent {
  readonly id: string;
  readonly timestampUtcMs: number | null;
  readonly severity: LogSeverity;
  readonly message: string;
  readonly service: string | null;
  readonly host: string | null;
  readonly fingerprint: string | null;
  /** Original source line for full traceability. */
  readonly raw: string;
  readonly lineNumber: number;
  readonly sourceFormat: "jsonl" | "text";
  /** Redacted structured fields (secrets replaced). */
  readonly fields: Readonly<Record<string, string>>;
}

/** A correlated group of events sharing a fingerprint within a time window. */
export interface Incident {
  readonly id: string;
  readonly fingerprint: string;
  readonly windowStartUtcMs: number;
  readonly windowEndUtcMs: number;
  readonly eventCount: number;
  readonly severity: LogSeverity;
  readonly sampleMessage: string;
  readonly eventIds: ReadonlyArray<string>;
}

/** Injected clock for deterministic domain logic. */
export interface Clock {
  readonly nowUtcMs: () => number;
}

/** Injected id generator — no Math.random in core. */
export interface IdFactory {
  readonly next: () => string;
}
