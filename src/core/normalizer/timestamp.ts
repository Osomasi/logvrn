/**
 * Parse heterogeneous timestamp strings into UTC epoch milliseconds.
 * Returns null when the value cannot be interpreted — never throws.
 *
 * Supports ISO-8601 (with/without Z/offset), epoch seconds, and epoch millis.
 */
export function parseTimestampToUtcMs(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (/^\d{10}$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds)) {
      return null;
    }
    return seconds * 1000;
  }

  if (/^\d{13}$/.test(trimmed)) {
    const millis = Number(trimmed);
    if (!Number.isFinite(millis)) {
      return null;
    }
    return millis;
  }

  // Normalise space separator to T for Date.parse friendliness.
  const candidate = trimmed.includes("T")
    ? trimmed
    : trimmed.replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T");

  const parsed = Date.parse(candidate);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return parsed;
}
