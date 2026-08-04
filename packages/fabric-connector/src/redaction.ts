const sensitiveKeyPattern = /token|secret|password|authorization|cookie|connection.?string/i;
const bearerPattern = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;

export function redactText(value: string): string {
  return value
    .replace(bearerPattern, 'Bearer [REDACTED]')
    .replace(/(client_secret=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(password=)[^;\s]+/gi, '$1[REDACTED]');
}

export function redactForLog(value: unknown): unknown {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(redactForLog);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        sensitiveKeyPattern.test(key) ? '[REDACTED]' : redactForLog(item),
      ]),
    );
  }
  return value;
}
