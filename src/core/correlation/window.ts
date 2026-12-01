import type {
  IdFactory,
  Incident,
  LogEvent,
  LogSeverity,
} from "../types/index.js";

export interface SlidingWindowOptions {
  /** Window width in milliseconds. Events farther apart flush prior groups. */
  readonly windowMs: number;
  readonly ids: IdFactory;
  /**
   * Minimum events sharing a fingerprint inside a window to open an incident.
   * Defaults to 1 (every fingerprinted event can form an incident).
   */
  readonly minEvents?: number;
}

interface OpenGroup {
  fingerprint: string;
  windowStartUtcMs: number;
  windowEndUtcMs: number;
  eventIds: string[];
  severity: LogSeverity;
  sampleMessage: string;
}

const SEVERITY_RANK: Readonly<Record<LogSeverity, number>> = {
  trace: 0,
  debug: 1,
  info: 2,
  warn: 3,
  error: 4,
  fatal: 5,
  unknown: 2,
};

/**
 * Group events by fingerprint within a sliding time window.
 *
 * Assumes events are roughly time-ordered. When an event's timestamp falls
 * outside the active window for its fingerprint, the prior group is flushed
 * as an Incident (if it meets `minEvents`).
 *
 * Time: O(n) over events (amortised). Space: O(g) for g open fingerprint groups
 * in the current window — bounded by distinct fingerprints seen recently, not
 * total file size.
 *
 * Events without a fingerprint or timestamp are skipped for correlation
 * (they remain available upstream via the event stream itself).
 */
export function correlateSlidingWindow(
  events: ReadonlyArray<LogEvent>,
  options: SlidingWindowOptions,
): ReadonlyArray<Incident> {
  const minEvents = options.minEvents ?? 1;
  const open = new Map<string, OpenGroup>();
  const incidents: Incident[] = [];

  const flush = (group: OpenGroup): void => {
    if (group.eventIds.length < minEvents) {
      return;
    }
    incidents.push({
      id: options.ids.next(),
      fingerprint: group.fingerprint,
      windowStartUtcMs: group.windowStartUtcMs,
      windowEndUtcMs: group.windowEndUtcMs,
      eventCount: group.eventIds.length,
      severity: group.severity,
      sampleMessage: group.sampleMessage,
      eventIds: [...group.eventIds],
    });
  };

  for (const event of events) {
    const fingerprint = event.fingerprint;
    const ts = event.timestampUtcMs;
    if (fingerprint === null || ts === null) {
      continue;
    }

    const existing = open.get(fingerprint);
    if (existing === undefined) {
      open.set(fingerprint, {
        fingerprint,
        windowStartUtcMs: ts,
        windowEndUtcMs: ts,
        eventIds: [event.id],
        severity: event.severity,
        sampleMessage: event.message,
      });
      continue;
    }

    if (ts - existing.windowStartUtcMs > options.windowMs) {
      flush(existing);
      open.set(fingerprint, {
        fingerprint,
        windowStartUtcMs: ts,
        windowEndUtcMs: ts,
        eventIds: [event.id],
        severity: event.severity,
        sampleMessage: event.message,
      });
      continue;
    }

    existing.windowEndUtcMs = Math.max(existing.windowEndUtcMs, ts);
    existing.eventIds.push(event.id);
    if (SEVERITY_RANK[event.severity] > SEVERITY_RANK[existing.severity]) {
      existing.severity = event.severity;
      existing.sampleMessage = event.message;
    }
  }

  for (const group of open.values()) {
    flush(group);
  }

  return incidents;
}

/**
 * Streaming correlator that yields incidents as windows close.
 * Keeps at most one open group per fingerprint.
 *
 * Time: O(n). Space: O(g) open groups.
 */
export async function* correlateSlidingWindowStream(
  events: AsyncIterable<LogEvent>,
  options: SlidingWindowOptions,
): AsyncGenerator<Incident, void, undefined> {
  const minEvents = options.minEvents ?? 1;
  const open = new Map<string, OpenGroup>();

  const maybeIncident = (group: OpenGroup): Incident | null => {
    if (group.eventIds.length < minEvents) {
      return null;
    }
    return {
      id: options.ids.next(),
      fingerprint: group.fingerprint,
      windowStartUtcMs: group.windowStartUtcMs,
      windowEndUtcMs: group.windowEndUtcMs,
      eventCount: group.eventIds.length,
      severity: group.severity,
      sampleMessage: group.sampleMessage,
      eventIds: [...group.eventIds],
    };
  };

  for await (const event of events) {
    const fingerprint = event.fingerprint;
    const ts = event.timestampUtcMs;
    if (fingerprint === null || ts === null) {
      continue;
    }

    const existing = open.get(fingerprint);
    if (existing === undefined) {
      open.set(fingerprint, {
        fingerprint,
        windowStartUtcMs: ts,
        windowEndUtcMs: ts,
        eventIds: [event.id],
        severity: event.severity,
        sampleMessage: event.message,
      });
      continue;
    }

    if (ts - existing.windowStartUtcMs > options.windowMs) {
      const incident = maybeIncident(existing);
      if (incident !== null) {
        yield incident;
      }
      open.set(fingerprint, {
        fingerprint,
        windowStartUtcMs: ts,
        windowEndUtcMs: ts,
        eventIds: [event.id],
        severity: event.severity,
        sampleMessage: event.message,
      });
      continue;
    }

    existing.windowEndUtcMs = Math.max(existing.windowEndUtcMs, ts);
    existing.eventIds.push(event.id);
    if (SEVERITY_RANK[event.severity] > SEVERITY_RANK[existing.severity]) {
      existing.severity = event.severity;
      existing.sampleMessage = event.message;
    }
  }

  for (const group of open.values()) {
    const incident = maybeIncident(group);
    if (incident !== null) {
      yield incident;
    }
  }
}
