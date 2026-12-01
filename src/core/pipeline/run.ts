import { createReadStream } from "node:fs";
import type { Readable } from "node:stream";
import {
  correlateSlidingWindowStream,
  type SlidingWindowOptions,
} from "../correlation/window.js";
import { fingerprintEvents } from "../fingerprint/signature.js";
import {
  normaliseParseResults,
  type NormaliseOptions,
} from "../normalizer/normalize.js";
import { parseJsonlStream } from "../parser/jsonl.js";
import { parseTextStream } from "../parser/text.js";
import type { IdFactory, Incident, LogEvent, ParseResult } from "../types/index.js";

/** Supported on-disk / stream log formats for the pipeline. */
export type PipelineFormat = "jsonl" | "text";

export interface PipelineEventOptions {
  readonly format: PipelineFormat;
  readonly ids: IdFactory;
  /** Fallback UTC ms when a line has no parseable timestamp. */
  readonly fallbackTimestampUtcMs: number | null;
}

export interface PipelineOptions extends PipelineEventOptions {
  readonly windowMs: number;
  readonly incidentIds: IdFactory;
  /**
   * Minimum events sharing a fingerprint inside a window to open an incident.
   * Defaults to 1.
   */
  readonly minEvents?: number;
}

export interface PipelineResult {
  readonly events: ReadonlyArray<LogEvent>;
  readonly incidents: ReadonlyArray<Incident>;
  /** Count of events that originated from parse failures. */
  readonly parseFailureCount: number;
}

/**
 * Open a UTF-8 log file as a readable stream (bounded memory ingestion).
 */
export function openLogFile(filePath: string): Readable {
  return createReadStream(filePath, { encoding: "utf8" });
}

/**
 * Parse a readable into ParseResult lines according to format.
 *
 * Time: O(n) lines. Space: O(1) auxiliary relative to file size.
 */
export async function* parseLogStream(
  stream: Readable,
  format: PipelineFormat,
): AsyncGenerator<ParseResult, void, undefined> {
  if (format === "jsonl") {
    yield* parseJsonlStream(stream);
    return;
  }
  yield* parseTextStream(stream);
}

/**
 * Stream a readable through parse → normalise → fingerprint.
 * Does not buffer the full file; yields one LogEvent at a time.
 *
 * Time: O(n · m). Space: O(1) auxiliary relative to file size.
 */
export async function* streamPipelineEvents(
  stream: Readable,
  options: PipelineEventOptions,
): AsyncGenerator<LogEvent, void, undefined> {
  const parsed = parseLogStream(stream, options.format);
  const normaliseOptions: NormaliseOptions = {
    ids: options.ids,
    fallbackTimestampUtcMs: options.fallbackTimestampUtcMs,
  };
  const normalised = normaliseParseResults(parsed, normaliseOptions);
  yield* fingerprintEvents(normalised);
}

/**
 * Stream a readable through parse → normalise → fingerprint → correlate.
 * Yields incidents as sliding windows close (plus remaining groups at end).
 *
 * Time: O(n · m). Space: O(g) open fingerprint groups.
 */
export async function* streamPipelineIncidents(
  stream: Readable,
  options: PipelineOptions,
): AsyncGenerator<Incident, void, undefined> {
  const events = streamPipelineEvents(stream, options);
  const correlateOptions: SlidingWindowOptions = {
    windowMs: options.windowMs,
    ids: options.incidentIds,
    ...(options.minEvents !== undefined
      ? { minEvents: options.minEvents }
      : {}),
  };
  yield* correlateSlidingWindowStream(events, correlateOptions);
}

/**
 * Run the full pipeline over a readable and collect events + incidents.
 * Events are buffered for the return value; correlation still streams.
 *
 * Prefer {@link streamPipelineEvents} / {@link streamPipelineIncidents}
 * when you do not need the full event list in memory.
 *
 * Time: O(n · m). Space: O(n) for collected events + O(g) open groups.
 */
export async function runPipeline(
  stream: Readable,
  options: PipelineOptions,
): Promise<PipelineResult> {
  const events: LogEvent[] = [];
  let parseFailureCount = 0;

  async function* teeEvents(): AsyncGenerator<LogEvent, void, undefined> {
    for await (const event of streamPipelineEvents(stream, options)) {
      events.push(event);
      if (Object.hasOwn(event.fields, "parse_error")) {
        parseFailureCount += 1;
      }
      yield event;
    }
  }

  const correlateOptions: SlidingWindowOptions = {
    windowMs: options.windowMs,
    ids: options.incidentIds,
    ...(options.minEvents !== undefined
      ? { minEvents: options.minEvents }
      : {}),
  };

  const incidents: Incident[] = [];
  for await (const incident of correlateSlidingWindowStream(
    teeEvents(),
    correlateOptions,
  )) {
    incidents.push(incident);
  }

  return {
    events,
    incidents,
    parseFailureCount,
  };
}

/**
 * Convenience: open a fixture/path and run the full pipeline.
 *
 * Time: O(n · m). Space: O(n) collected events.
 */
export async function runPipelineFromFile(
  filePath: string,
  options: PipelineOptions,
): Promise<PipelineResult> {
  return runPipeline(openLogFile(filePath), options);
}
