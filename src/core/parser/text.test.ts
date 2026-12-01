import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { parseTextChunks, parseTextLine } from "./text.js";

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iter) {
    out.push(item);
  }
  return out;
}

describe("parseTextLine", () => {
  it("parses timestamp + level + message", () => {
    const result = parseTextLine(
      "2024-06-01T12:00:00Z ERROR connection refused",
      1,
    );
    expect(result.kind).toBe("parsed");
    if (result.kind === "parsed") {
      expect(result.fields.timestamp).toBe("2024-06-01T12:00:00Z");
      expect(result.fields.level).toBe("ERROR");
      expect(result.fields.message).toBe("connection refused");
    }
  });

  it("parses level + message without timestamp", () => {
    const result = parseTextLine("WARN disk nearly full", 4);
    expect(result.kind).toBe("parsed");
    if (result.kind === "parsed") {
      expect(result.fields.level).toBe("WARN");
      expect(result.fields.message).toBe("disk nearly full");
    }
  });

  it("treats free-form text as a message", () => {
    const result = parseTextLine("something happened", 1);
    expect(result.kind).toBe("parsed");
    if (result.kind === "parsed") {
      expect(result.fields.message).toBe("something happened");
    }
  });

  it("fails explicitly on empty lines", () => {
    const result = parseTextLine("", 9);
    expect(result).toEqual({
      kind: "failure",
      lineNumber: 9,
      raw: "",
      reason: "empty line",
    });
  });

  it("always returns ParseResult for arbitrary strings (property)", () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const result = parseTextLine(raw, 1);
        expect(result.raw).toBe(raw);
        if (raw.trim().length === 0) {
          expect(result.kind).toBe("failure");
        } else {
          expect(result.kind).toBe("parsed");
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("parseTextChunks", () => {
  it("streams lines across chunk boundaries", async () => {
    const results = await collect(
      parseTextChunks(["ERROR first\nWARN sec", "ond\n"]),
    );
    expect(results).toHaveLength(2);
    expect(results[0]?.kind).toBe("parsed");
    expect(results[1]?.kind).toBe("parsed");
    if (results[1]?.kind === "parsed") {
      expect(results[1].fields.message).toBe("second");
      expect(results[1].fields.level).toBe("WARN");
    }
  });
});
