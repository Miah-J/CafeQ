/** Quotes a cell. A leading = + - or @ would run as a formula in Excel. */
function toCell(value: unknown): string {
  const text = value instanceof Date ? value.toISOString() : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows]
    .map((row) => row.map(toCell).join(',') + '\n')
    .join('');
}
