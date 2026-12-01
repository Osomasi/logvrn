import type { LogSeverity } from "../types/index.js";

const SEVERITY_MAP: Readonly<Record<string, LogSeverity>> = {
  trace: "trace",
  verbose: "trace",
  debug: "debug",
  info: "info",
  information: "info",
  notice: "info",
  warn: "warn",
  warning: "warn",
  error: "error",
  err: "error",
  fatal: "fatal",
  critical: "fatal",
  crit: "fatal",
  emergency: "fatal",
  panic: "fatal",
};

/**
 * Map free-form level strings onto the canonical LogSeverity union.
 */
export function normaliseSeverity(value: string | undefined): LogSeverity {
  if (value === undefined) {
    return "unknown";
  }
  const key = value.trim().toLowerCase();
  const mapped = SEVERITY_MAP[key];
  return mapped ?? "unknown";
}
