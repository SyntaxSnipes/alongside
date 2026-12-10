// Minimal RFC 4180 CSV reader and writer. Our own instead of a library: ~60 lines, no
// dependency, and every case is unit tested (tests/core/csv.test.ts).

export interface ParsedCsv {
  rows: string[][];
  delimiter: ',' | ';';
  /** Set if the text could not be read (e.g. a quote that never closes). */
  error?: string;
}

/**
 * Some Excel locales save with ";" instead of ",". Pick whichever appears more often
 * outside quotes on the first line.
 */
function detectDelimiter(text: string): ',' | ';' {
  let commas = 0;
  let semis = 0;
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && ch === ',') commas++;
    else if (!quoted && ch === ';') semis++;
  }
  return semis > commas ? ';' : ',';
}

/**
 * Splits CSV text into rows of fields. Handles a UTF-8 byte-order mark, \r\n / \n / \r line
 * ends, quoted fields containing delimiters or line breaks, and "" as an escaped quote.
 * A trailing line break does not create an empty last row.
 */
export function parseCsv(input: string): ParsedCsv {
  const text = input.startsWith('﻿') ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let quoteStartLine = 0;
  let line = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
      quoteStartLine = line;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      line++;
    } else {
      field += ch; // includes a stray quote inside an unquoted field, kept as text
    }
  }
  if (quoted) return { rows, delimiter, error: `a quote opened on line ${quoteStartLine} is never closed` };
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return { rows, delimiter };
}

function quoteField(value: string, delimiter: string): string {
  return value.includes(delimiter) || /["\r\n]/.test(value) || value !== value.trim()
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

/** Writes rows as CSV, quoting only fields that need it. Ends with a line break. */
export function toCsv(rows: readonly (readonly string[])[], delimiter: ',' | ';' = ','): string {
  return rows.map((r) => r.map((v) => quoteField(v, delimiter)).join(delimiter)).join('\n') + '\n';
}
