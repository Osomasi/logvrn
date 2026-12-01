import type { Clock, IdFactory } from "./types/index.js";

export type {
  Clock,
  IdFactory,
  Incident,
  LogEvent,
  LogSeverity,
  ParseFailure,
  ParsedLine,
  ParseResult,
} from "./types/index.js";

export {
  linesFromChunks,
  linesFromStream,
  parseJsonlChunks,
  parseJsonlLine,
  parseJsonlStream,
  parseTextChunks,
  parseTextLine,
  parseTextStream,
} from "./parser/index.js";

export {
  normaliseFailure,
  normaliseParsedLine,
  normaliseParseResult,
  normaliseParseResults,
  normaliseSeverity,
  parseTimestampToUtcMs,
  redactFields,
  redactSecrets,
  type NormaliseOptions,
} from "./normalizer/index.js";

export {
  fingerprintEvents,
  fingerprintMessage,
  fnv1a32,
  tokenizeMessage,
  tokensToSignature,
  withFingerprint,
  type Token,
  type TokenKind,
} from "./fingerprint/index.js";

export {
  correlateSlidingWindow,
  correlateSlidingWindowStream,
  type SlidingWindowOptions,
} from "./correlation/index.js";

export {
  openLogFile,
  parseLogStream,
  runPipeline,
  runPipelineFromFile,
  streamPipelineEvents,
  streamPipelineIncidents,
  type PipelineEventOptions,
  type PipelineFormat,
  type PipelineOptions,
  type PipelineResult,
} from "./pipeline/index.js";

/** Deterministic sequential id factory for tests and batch jobs. */
export function createSequentialIdFactory(prefix = "evt"): IdFactory {
  let counter = 0;
  return {
    next: () => {
      counter += 1;
      return `${prefix}-${counter}`;
    },
  };
}

/** Fixed clock for deterministic tests. */
export function createFixedClock(utcMs: number): Clock {
  return {
    nowUtcMs: () => utcMs,
  };
}
