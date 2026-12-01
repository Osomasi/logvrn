import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { fingerprintMessage, fnv1a32, withFingerprint } from "./signature.js";
import { tokenizeMessage, tokensToSignature } from "./tokenize.js";
import type { LogEvent } from "../types/index.js";

describe("fingerprintMessage", () => {
  it("collapses volatile tokens so similar messages match", () => {
    const a = fingerprintMessage(
      "User 12345 failed login from 10.0.0.1 with id a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
    );
    const b = fingerprintMessage(
      "User 99999 failed login from 192.168.1.20 with id 550e8400-e29b-41d4-a716-446655440000",
    );
    expect(a).toBe(b);
  });

  it("differs for structurally different messages", () => {
    const a = fingerprintMessage("connection refused to database");
    const b = fingerprintMessage("disk space critically low");
    expect(a).not.toBe(b);
  });

  it("is deterministic for the same input (property)", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (msg) => {
        expect(fingerprintMessage(msg)).toBe(fingerprintMessage(msg));
      }),
      { numRuns: 100 },
    );
  });

  it("is stable under number substitution (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        (n1, n2) => {
          const a = fingerprintMessage(`request failed after ${n1} retries`);
          const b = fingerprintMessage(`request failed after ${n2} retries`);
          expect(a).toBe(b);
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("fnv1a32", () => {
  it("returns 8 hex chars", () => {
    expect(fnv1a32("hello")).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("tokenize", () => {
  it("emits placeholder kinds for UUIDs and IPs", () => {
    const tokens = tokenizeMessage(
      "peer 10.1.2.3 uuid 550e8400-e29b-41d4-a716-446655440000",
    );
    const kinds = tokens.map((t) => t.kind);
    expect(kinds).toContain("ip");
    expect(kinds).toContain("uuid");
    expect(tokensToSignature(tokens)).toContain("<IP>");
    expect(tokensToSignature(tokens)).toContain("<UUID>");
  });
});

describe("withFingerprint", () => {
  it("returns a copy with fingerprint set", () => {
    const event: LogEvent = {
      id: "e-1",
      timestampUtcMs: 1,
      severity: "error",
      message: "boom 42",
      service: null,
      host: null,
      fingerprint: null,
      raw: "boom 42",
      lineNumber: 1,
      sourceFormat: "text",
      fields: { message: "boom 42" },
    };
    const fingerprinted = withFingerprint(event);
    expect(fingerprinted.fingerprint).toBe(fingerprintMessage("boom 42"));
    expect(event.fingerprint).toBeNull();
  });
});
