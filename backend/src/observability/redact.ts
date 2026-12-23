export const REDACTED = '[redacted]';

/** Settings whose values must never be written anywhere. */
const SECRET_SETTINGS = [
  'JWT_SECRET',
  'PGCRYPTO_KEY',
  'MPESA_CONSUMER_KEY',
  'MPESA_CONSUMER_SECRET',
  'MPESA_PASSKEY',
  'KENYASMS_API_KEY',
];

const SECRET_NAME =
  'password|passwd|token|otp|secret|passkey|authorization|cookie|api[_-]?key|consumer[_-]?key';
const SECRET_FIELD = new RegExp(SECRET_NAME, 'i');
const PERSONAL_FIELD =
  /phone|e?mail|(full|first|last|user)_?name|student_?number|msisdn/i;

const PATTERNS: Array<[RegExp, string]> = [
  // The last part of the address is the payment's secret key.
  [/(\/mpesa\/callback\/)[^\s?#"']+/gi, `$1${REDACTED}`],
  [/(:\/\/)[^\s/@]+@/g, `$1${REDACTED}@`],
  [/\b(?:Bearer|Basic)\s+[\w.~+/=-]+/gi, REDACTED],
  [/\beyJ[\w-]*\.[\w-]+\.[\w-]*/g, REDACTED],
  [
    new RegExp(
      `([\\w-]*(?:${SECRET_NAME})[\\w-]*["']?\\s*[:=]\\s*)("[^"]*"|'[^']*'|[^\\s,&;"'}]+)`,
      'gi',
    ),
    `$1${REDACTED}`,
  ],
  [/\b(code\b(?:\s+is\b)?\W{0,3})\d{6}\b(?!\.\d)/gi, `$1${REDACTED}`],
  [/[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g, REDACTED],
  // Newer checkout ids are a time stamp followed by the phone number.
  [/(\bws_CO_\d{17})\d{9}\b/g, `$1${REDACTED}`],
];

const UUID = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}';
const PHONE =
  '(?<![\\w.])(?:\\+\\d{9,15}|(?:\\+?254|0)?[ -]?[17]\\d{2}[ -]?\\d{3}[ -]?\\d{3})(?!\\w)';
// The end of an id can look like a phone number, so ids are matched first.
const UUID_OR_PHONE = new RegExp(`(${UUID})|${PHONE}`, 'gi');

/** Hides secrets and personal data in text. Names cannot be recognised. */
export function redactText(text: string): string {
  let result = text;
  for (const key of SECRET_SETTINGS) {
    const value = process.env[key]?.trim();
    if (value) result = result.replaceAll(value, REDACTED);
  }
  for (const [pattern, replacement] of PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result.replace(UUID_OR_PHONE, (_, uuid?: string) => uuid ?? REDACTED);
}

const MAX_DEPTH = 5;

/** The same for any value. Fields are also judged by their name. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  // Database errors also carry their parameters, which include our keys.
  if (value instanceof Error) {
    return redactText(`${value.name}: ${value.message}`);
  }
  if (typeof value !== 'object' || value === null || value instanceof Date) {
    return value;
  }
  if (depth >= MAX_DEPTH) return '[nested]';
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SECRET_FIELD.test(key) || PERSONAL_FIELD.test(key)
        ? REDACTED
        : redact(item, depth + 1),
    ]),
  );
}
