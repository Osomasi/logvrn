import { createReadStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createSequentialIdFactory } from "../index.js";
import {
  runPipeline,
  runPipelineFromFile,
  streamPipelineEvents,
  streamPipelineIncidents,
} from "./run.js";

const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures",
);

const JSONL_FIXTURE = path.join(FIXTURES_DIR, "sample-app.jsonl");
const TEXT_FIXTURE = path.join(FIXTURES_DIR, "sample-app.txt");

/** Fixed fallback aligned with the sample window start (deterministic). */
const FALLBACK_TS = Date.parse("2024-06-15T10:00:00.000Z");

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iter) {
    out.push(item);
  }
  return out;
}

function pipelineOptions(
  format: "jsonl" | "text",
  overrides: { windowMs?: number; minEvents?: number } = {},
) {
  return {
    format,
    ids: createSequentialIdFactory("evt"),
    incidentIds: createSequentialIdFactory("inc"),
    fallbackTimestampUtcMs: FALLBACK_TS,
    windowMs: overrides.windowMs ?? 60_000,
    ...(overrides.minEvents !== undefined
      ? { minEvents: overrides.minEvents }
      : {}),
  };
}

describe("fixture pipeline — JSONL", () => {
  it("streams happy-path events with fingerprints and preserved raw lines", async () => {
    const result = await runPipelineFromFile(
      JSONL_FIXTURE,
      pipelineOptions("jsonl"),
    );

    expect(result.events.length).toBeGreaterThan(10);
    expect(result.events.every((e) => e.fingerprint !== null)).toBe(true);
    // Empty fixture lines keep raw === "" but still produce a failure event.
    expect(
      result.events.every(
        (e) => e.raw.length > 0 || Object.hasOwn(e.fields, "parse_error"),
      ),
    ).toBe(true);

    const listening = result.events.find((e) =>
      e.message.includes("server listening"),
    );
    expect(listening?.severity).toBe("info");
    expect(listening?.service).toBe("api");
    expect(listening?.sourceFormat).toBe("jsonl");
    expect(listening?.timestampUtcMs).toBe(
      Date.parse("2024-06-15T10:00:00.000Z"),
    );
  });

  it("never drops malformed lines — emits explicit parse failures", async () => {
    const result = await runPipelineFromFile(
      JSONL_FIXTURE,
      pipelineOptions("jsonl"),
    );

    expect(result.parseFailureCount).toBeGreaterThanOrEqual(3);

    const failures = result.events.filter((e) =>
      Object.hasOwn(e.fields, "parse_error"),
    );
    expect(failures.length).toBe(result.parseFailureCount);

    const reasons = failures.map((e) => e.fields.parse_error ?? "");
    expect(reasons.some((r) => r.includes("empty line") || r.length > 0)).toBe(
      true,
    );

    const nonJson = failures.find((e) => e.raw.includes("not json"));
    expect(nonJson).toBeDefined();
    expect(nonJson?.severity).toBe("unknown");
    expect(nonJson?.lineNumber).toBeGreaterThan(0);

    const arrayLine = failures.find((e) => e.raw.trim() === "[]");
    expect(arrayLine?.fields.parse_error).toMatch(/object/i);
  });

  it("redacts JWTs, bearer tokens, and password assignments", async () => {
    const result = await runPipelineFromFile(
      JSONL_FIXTURE,
      pipelineOptions("jsonl"),
    );

    const auth = result.events.find((e) => e.raw.includes("auth ok for user"));
    expect(auth).toBeDefined();
    expect(auth?.message).not.toMatch(/eyJ[A-Za-z0-9_-]+\./);
    expect(auth?.message).toContain("[REDACTED]");

    const bearer = result.events.find((e) =>
      e.raw.includes("Authorization: Bearer"),
    );
    expect(bearer?.message).toMatch(/Bearer \[REDACTED\]/i);
    expect(bearer?.message).not.toContain("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9");

    const dbLogin = result.events.find((e) =>
      e.raw.includes("db login failed"),
    );
    expect(dbLogin?.message).toMatch(/password=[:=]?\s*\[REDACTED\]/i);
    expect(dbLogin?.message).not.toContain("SuperSecret123");
    expect(dbLogin?.fields.message ?? "").not.toContain("SuperSecret123");
  });

  it("correlates repeated connection-refused errors inside a 60s window", async () => {
    const result = await runPipelineFromFile(
      JSONL_FIXTURE,
      pipelineOptions("jsonl", { windowMs: 60_000, minEvents: 2 }),
    );

    const connectionEvents = result.events.filter((e) =>
      e.message.includes("connection refused"),
    );
    expect(connectionEvents.length).toBe(4);

    const fingerprints = new Set(
      connectionEvents.map((e) => e.fingerprint).filter((f) => f !== null),
    );
    expect(fingerprints.size).toBe(1);

    // Three events near 10:00:05–10:00:40Z share a window; 10:05:00Z is alone.
    const connectionIncidents = result.incidents.filter(
      (i) => i.fingerprint === connectionEvents[0]?.fingerprint,
    );
    expect(connectionIncidents.length).toBe(1);
    expect(connectionIncidents[0]?.eventCount).toBe(3);
    expect(connectionIncidents[0]?.severity).toBe("error");
    expect(connectionIncidents[0]?.eventIds).toHaveLength(3);
  });

  it("normalises timezone offsets onto the same UTC timeline", async () => {
    const events = await collect(
      streamPipelineEvents(
        createReadStream(JSONL_FIXTURE, { encoding: "utf8" }),
        {
          format: "jsonl",
          ids: createSequentialIdFactory("tz"),
          fallbackTimestampUtcMs: null,
        },
      ),
    );

    const refused = events.filter((e) =>
      e.message.includes("connection refused"),
    );
    const early = refused
      .map((e) => e.timestampUtcMs)
      .filter((t): t is number => t !== null)
      .sort((a, b) => a - b);

    expect(early[0]).toBe(Date.parse("2024-06-15T10:00:05.000Z"));
    expect(early[1]).toBe(Date.parse("2024-06-15T10:00:20.000Z"));
    expect(early[2]).toBe(Date.parse("2024-06-15T10:00:40.000Z"));
  });
});

describe("fixture pipeline — plain text", () => {
  it("streams text fixtures through the full pipeline", async () => {
    const result = await runPipeline(
      createReadStream(TEXT_FIXTURE, { encoding: "utf8" }),
      pipelineOptions("text", { minEvents: 2 }),
    );

    expect(result.events.length).toBeGreaterThan(10);
    expect(result.events.every((e) => e.sourceFormat === "text")).toBe(true);

    const freeForm = result.events.find((e) =>
      e.message.includes("free-form line"),
    );
    expect(freeForm?.severity).toBe("unknown");
  });

  it("redacts secrets in plain-text messages", async () => {
    const result = await runPipelineFromFile(
      TEXT_FIXTURE,
      pipelineOptions("text"),
    );

    const login = result.events.find((e) => e.raw.includes("password=hunter2"));
    expect(login?.message).toContain("[REDACTED]");
    expect(login?.message).not.toContain("hunter2");

    const session = result.events.find((e) => e.raw.includes("session issued"));
    expect(session?.message).toContain("[REDACTED]");
    expect(session?.message).not.toMatch(/eyJ[A-Za-z0-9_-]+\./);
  });

  it("window-correlates payment failures and splits the late outlier", async () => {
    const incidents = await collect(
      streamPipelineIncidents(
        createReadStream(TEXT_FIXTURE, { encoding: "utf8" }),
        pipelineOptions("text", { windowMs: 60_000, minEvents: 2 }),
      ),
    );

    const payment = incidents.find((i) =>
      i.sampleMessage.includes("payment charge failed"),
    );
    expect(payment).toBeDefined();
    expect(payment?.eventCount).toBe(3);
    expect(payment?.windowStartUtcMs).toBe(
      Date.parse("2024-06-15T10:00:10.000Z"),
    );
    expect(payment?.windowEndUtcMs).toBe(
      Date.parse("2024-06-15T10:00:50.000Z"),
    );
  });
});

describe("pipeline streaming contracts", () => {
  it("streamPipelineEvents yields the same count as runPipeline", async () => {
    const streamed = await collect(
      streamPipelineEvents(
        createReadStream(JSONL_FIXTURE, { encoding: "utf8" }),
        {
          format: "jsonl",
          ids: createSequentialIdFactory("s"),
          fallbackTimestampUtcMs: FALLBACK_TS,
        },
      ),
    );
    const batch = await runPipelineFromFile(
      JSONL_FIXTURE,
      pipelineOptions("jsonl"),
    );
    expect(streamed.length).toBe(batch.events.length);
  });
});
