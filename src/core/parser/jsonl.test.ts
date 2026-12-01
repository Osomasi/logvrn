import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { parseJsonlChunks, parseJsonlLine } from "./jsonl.js";

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iter) {
    out.push(item);
  }
  return out;
}

describe("parseJsonlLine", () => {
  it("parses a valid JSON object into fields", () => {
    const result = parseJsonlLine(
      '{"level":"error","message":"boom","service":"api"}',
      1,
    );
    expect(result.kind).toBe("parsed");
    if (result.kind === "parsed") {
      expect(result.fields.level).toBe("error");
      expect(result.fields.message).toBe("boom");
      expect(result.fields.service).toBe("api");
      expect(result.sourceFormat).toBe("jsonl");
      expect(result.lineNumber).toBe(1);
    }
  });

  it("returns an explicit failure for invalid JSON", () => {
    const result = parseJsonlLine("{not-json", 3);
    expect(result).toEqual({
      kind: "failure",
      lineNumber: 3,
      raw: "{not-json",
      reason: expect.stringMatching(/JSON/i),
    });
  });

  it("returns failure for empty lines", () => {
    const result = parseJsonlLine("   ", 2);
    expect(result.kind).toBe("failure");
    if (result.kind === "failure") {
      expect(result.reason).toBe("empty line");
    }
  });

  it("returns failure for non-object JSON", () => {
    const result = parseJsonlLine("[1,2,3]", 1);
    expect(result.kind).toBe("failure");
    if (result.kind === "failure") {
      expect(result.reason).toContain("object");
    }
  });

  it("never silently drops arbitrary strings (property)", () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 1, max: 10_000 }), (raw, line) => {
        const result = parseJsonlLine(raw, line);
        expect(result.lineNumber).toBe(line);
        expect(result.raw).toBe(raw);
        expect(result.kind === "parsed" || result.kind === "failure").toBe(true);
        if (result.kind === "failure") {
          expect(result.reason.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("round-trips JSON objects with string fields (property)", () => {
    const keyArb = fc.stringMatching(/^[a-z][a-z0-9_]{0,8}$/);
    const valueArb = fc.string({ maxLength: 40 });
    fc.assert(
      fc.property(
        fc.dictionary(keyArb, valueArb, { maxKeys: 6 }),
        (obj) => {
          const raw = JSON.stringify(obj);
          const result = parseJsonlLine(raw, 1);
          expect(result.kind).toBe("parsed");
          if (result.kind === "parsed") {
            for (const [key, value] of Object.entries(obj)) {
              expect(result.fields[key]).toBe(value);
            }
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("parseJsonlChunks", () => {
  it("streams multiple lines including a malformed one", async () => {
    const results = await collect(
      parseJsonlChunks([
        '{"message":"ok"}\n',
        "not-json\n",
        '{"level":"warn","message":"slow"}\n',
      ]),
    );
    expect(results).toHaveLength(3);
    expect(results[0]?.kind).toBe("parsed");
    expect(results[1]?.kind).toBe("failure");
    expect(results[2]?.kind).toBe("parsed");
    expect(results[1]?.lineNumber).toBe(2);
  });
});
