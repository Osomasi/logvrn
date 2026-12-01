import { describe, expect, it } from "vitest";
import { createSequentialIdFactory } from "../index.js";
import {
  correlateSlidingWindow,
  correlateSlidingWindowStream,
} from "./window.js";
import type { LogEvent } from "../types/index.js";

function event(
  overrides: Partial<LogEvent> &
    Pick<LogEvent, "id" | "timestampUtcMs" | "fingerprint" | "message">,
): LogEvent {
  return {
    severity: "error",
    service: null,
    host: null,
    raw: overrides.message,
    lineNumber: 1,
    sourceFormat: "text",
    fields: {},
    ...overrides,
  };
}

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iter) {
    out.push(item);
  }
  return out;
}

describe("correlateSlidingWindow", () => {
  it("groups same-fingerprint events inside the window", () => {
    const events = [
      event({
        id: "1",
        timestampUtcMs: 1_000,
        fingerprint: "aaa",
        message: "err A",
      }),
      event({
        id: "2",
        timestampUtcMs: 1_500,
        fingerprint: "aaa",
        message: "err A",
      }),
      event({
        id: "3",
        timestampUtcMs: 2_000,
        fingerprint: "bbb",
        message: "err B",
      }),
    ];

    const incidents = correlateSlidingWindow(events, {
      windowMs: 5_000,
      ids: createSequentialIdFactory("inc"),
      minEvents: 1,
    });

    expect(incidents).toHaveLength(2);
    const aaa = incidents.find((i) => i.fingerprint === "aaa");
    expect(aaa?.eventCount).toBe(2);
    expect(aaa?.eventIds).toEqual(["1", "2"]);
    expect(aaa?.id).toBe("inc-1");
  });

  it("flushes when an event falls outside the window", () => {
    const events = [
      event({
        id: "1",
        timestampUtcMs: 0,
        fingerprint: "aaa",
        message: "first",
      }),
      event({
        id: "2",
        timestampUtcMs: 10_000,
        fingerprint: "aaa",
        message: "later",
      }),
    ];

    const incidents = correlateSlidingWindow(events, {
      windowMs: 5_000,
      ids: createSequentialIdFactory("inc"),
      minEvents: 1,
    });

    expect(incidents).toHaveLength(2);
    expect(incidents[0]?.eventIds).toEqual(["1"]);
    expect(incidents[1]?.eventIds).toEqual(["2"]);
  });

  it("respects minEvents", () => {
    const events = [
      event({
        id: "1",
        timestampUtcMs: 0,
        fingerprint: "aaa",
        message: "solo",
      }),
    ];
    const incidents = correlateSlidingWindow(events, {
      windowMs: 1_000,
      ids: createSequentialIdFactory("inc"),
      minEvents: 2,
    });
    expect(incidents).toHaveLength(0);
  });

  it("skips events missing fingerprint or timestamp", () => {
    const events = [
      event({
        id: "1",
        timestampUtcMs: null,
        fingerprint: "aaa",
        message: "no ts",
      }),
      event({
        id: "2",
        timestampUtcMs: 1,
        fingerprint: null,
        message: "no fp",
      }),
    ];
    const incidents = correlateSlidingWindow(events, {
      windowMs: 1_000,
      ids: createSequentialIdFactory("inc"),
    });
    expect(incidents).toHaveLength(0);
  });
});

describe("correlateSlidingWindowStream", () => {
  it("yields the same incidents as the batch API", async () => {
    const events = [
      event({
        id: "1",
        timestampUtcMs: 0,
        fingerprint: "x",
        message: "a",
        severity: "warn",
      }),
      event({
        id: "2",
        timestampUtcMs: 100,
        fingerprint: "x",
        message: "b",
        severity: "error",
      }),
    ];

    async function* source(): AsyncGenerator<LogEvent> {
      for (const e of events) {
        yield e;
      }
    }

    const streamed = await collect(
      correlateSlidingWindowStream(source(), {
        windowMs: 1_000,
        ids: createSequentialIdFactory("inc"),
      }),
    );
    const batched = correlateSlidingWindow(events, {
      windowMs: 1_000,
      ids: createSequentialIdFactory("inc"),
    });

    expect(streamed).toEqual(batched);
    expect(streamed[0]?.severity).toBe("error");
  });
});
