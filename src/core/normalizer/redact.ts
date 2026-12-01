/**
 * Secret redaction for untrusted log fields.
 * Patterns cover JWTs, private keys, and common password / token assignments.
 */

const JWT_PATTERN =
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;

const PRIVATE_KEY_PATTERN =
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g;

const PASSWORD_ASSIGNMENT =
  /\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|bearer)\s*([:=]\s*)(["']?)([^\s"',;]+)(["']?)/gi;

const BEARER_HEADER =
  /\b(Bearer)\s+[A-Za-z0-9\-._~+/]+=*/gi;

const REDACTED = "[REDACTED]";

/**
 * Redact prospective secrets from a single string value.
 *
 * Time: O(m) over string length. Space: O(m) for the result string.
 */
export function redactSecrets(value: string): string {
  let result = value.replace(PRIVATE_KEY_PATTERN, REDACTED);
  result = result.replace(JWT_PATTERN, REDACTED);
  result = result.replace(BEARER_HEADER, `$1 ${REDACTED}`);
  result = result.replace(
    PASSWORD_ASSIGNMENT,
    (_match, key: string, sep: string, q1: string, _secret: string, q2: string) =>
      `${key}${sep}${q1}${REDACTED}${q2}`,
  );
  return result;
}

/**
 * Redact all string values in a field map. Keys are preserved.
 *
 * Time: O(f · m) for f fields of average length m. Space: O(f · m).
 */
export function redactFields(
  fields: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = redactSecrets(value);
  }
  return out;
}
