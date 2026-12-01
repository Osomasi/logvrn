import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { createSequentialIdFactory } from "../index.js";
import { normaliseParseResult } from "./normalize.js";
import { redactSecrets } from "./redact.js";
import { parseTimestampToUtcMs } from "./timestamp.js";
import { normaliseSeverity } from "./severity.js";
import type { ParseResult } from "../types/index.js";

describe("normaliseParseResult", () => {
  it("maps JSONL fields, UTC timestamp, and severity", () => {
    const result: ParseResult = {
      kind: "parsed",
      lineNumber: 1,
      raw: '{"timestamp":"2024-01-01T00:00:00Z","level":"ERROR","message":"fail","service":"api"}',
      fields: {
        timestamp: "2024-01-01T00:00:00Z",
        level: "ERROR",
        message: "fail",
        service: "api",
      },
      sourceFormat: "jsonl",
    };

    const event = normaliseParseResult(result, {
      ids: createSequentialIdFactory("e"),
      fallbackTimestampUtcMs: null,
    });

    expect(event.id).toBe("e-1");
    expect(event.timestampUtcMs).toBe(Date.parse("2024-01-01T00:00:00Z"));
    expect(event.severity).toBe("error");
    expect(event.message).toBe("fail");
    expect(event.service).toBe("api");
    expect(event.raw).toBe(result.raw);
    expect(event.fingerprint).toBeNull();
  });

  it("preserves failures as events with parse_error field", () => {
    const result: ParseResult = {
      kind: "failure",
      lineNumber: 7,
      raw: "{broken",
      reason: "Unexpected token",
    };
    const event = normaliseParseResult(result, {
      ids: createSequentialIdFactory(),
      fallbackTimestampUtcMs: 1_000,
    });
    expect(event.severity).toBe("unknown");
    expect(event.timestampUtcMs).toBe(1_000);
    expect(event.fields.parse_error).toBe("Unexpected token");
    expect(event.lineNumber).toBe(7);
  });

  it("redacts JWTs and password assignments in messages", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature";
    const result: ParseResult = {
      kind: "parsed",
      lineNumber: 1,
      raw: `token=${jwt}`,
      fields: {
        message: `Authorization Bearer ${jwt} password=supersecret`,
      },
      sourceFormat: "text",
    };
    const event = normaliseParseResult(result, {
      ids: createSequentialIdFactory(),
      fallbackTimestampUtcMs: null,
    });
    expect(event.message).not.toContain(jwt);
    expect(event.message).not.toContain("supersecret");
    expect(event.message).toContain("[REDACTED]");
  });
});

describe("redactSecrets", () => {
  it("redacts private key blocks", () => {
    const pem = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC
-----END PRIVATE KEY-----`;
    expect(redactSecrets(pem)).toBe("[REDACTED]");
  });

  it("is idempotent for already-clean strings (property)", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (s) => {
        // Avoid injecting real-looking secrets in the arb input path.
        const cleaned = s
          .replace(/eyJ/g, "exJ")
          .replace(/password/gi, "pwdword")
          .replace(/Bearer/gi, "Carrier")
          .replace(/PRIVATE KEY/g, "PUBLIC KEY");
        const once = redactSecrets(cleaned);
        const twice = redactSecrets(once);
        expect(twice).toBe(once);
      }),
      { numRuns: 50 },
    );
  });
});

describe("parseTimestampToUtcMs", () => {
  it("parses ISO with Z and offsets", () => {
    expect(parseTimestampToUtcMs("2024-06-01T12:00:00Z")).toBe(
      Date.parse("2024-06-01T12:00:00Z"),
    );
    expect(parseTimestampToUtcMs("2024-06-01T14:00:00+02:00")).toBe(
      Date.parse("2024-06-01T12:00:00Z"),
    );
  });

  it("parses epoch seconds and millis", () => {
    expect(parseTimestampToUtcMs("1717243200")).toBe(1_717_243_200_000);
    expect(parseTimestampToUtcMs("1717243200000")).toBe(1_717_243_200_000);
  });

  it("returns null for garbage", () => {
    expect(parseTimestampToUtcMs("not-a-date")).toBeNull();
  });
});

describe("normaliseSeverity", () => {
  it("maps common aliases", () => {
    expect(normaliseSeverity("WARNING")).toBe("warn");
    expect(normaliseSeverity("crit")).toBe("fatal");
    expect(normaliseSeverity("nope")).toBe("unknown");
    expect(normaliseSeverity(undefined)).toBe("unknown");
  });
});
