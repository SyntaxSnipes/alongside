import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from '../../src/core/csv';

describe('parseCsv', () => {
  it('splits simple rows and ignores the final line break', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual({ rows: [['a', 'b', 'c'], ['1', '2', '3']], delimiter: ',' });
  });

  it('keeps empty fields, including a trailing one', () => {
    expect(parseCsv('a,,c,\n').rows).toEqual([['a', '', 'c', '']]);
  });

  it('handles quoted commas, escaped quotes and line breaks inside quotes', () => {
    expect(parseCsv('"x, y","say ""hi""","line1\nline2"\n').rows).toEqual([['x, y', 'say "hi"', 'line1\nline2']]);
  });

  it('accepts CRLF and lone CR line ends', () => {
    expect(parseCsv('a,b\r\n1,2\r\n').rows).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a,b\r1,2').rows).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('strips a UTF-8 byte-order mark (Excel "CSV UTF-8")', () => {
    expect(parseCsv('﻿record_id,notes\nMA-1,x\n').rows[0]).toEqual(['record_id', 'notes']);
  });

  it('detects semicolon-delimited files from some Excel locales', () => {
    const r = parseCsv('a;b;c\n"1,5";2;3\n');
    expect(r.delimiter).toBe(';');
    expect(r.rows).toEqual([['a', 'b', 'c'], ['1,5', '2', '3']]);
  });

  it('keeps Arabic text intact', () => {
    expect(parseCsv('notes\nمدخل المكتبة\n').rows[1]).toEqual(['مدخل المكتبة']);
  });

  it('keeps a stray quote inside an unquoted field as text', () => {
    expect(parseCsv(`a,6'3",b\n`).rows).toEqual([['a', `6'3"`, 'b']]);
  });

  it('reports a quote that never closes, with its line', () => {
    expect(parseCsv('a,b\n1,"unclosed\n2,3\n').error).toBe('a quote opened on line 2 is never closed');
  });
});

describe('toCsv', () => {
  it('quotes only fields that need it, and round-trips through parseCsv', () => {
    const rows = [
      ['plain', 'with, comma', 'with "quote"', 'two\nlines', ' padded ', '', 'مدخل'],
      ['1', '2', '3', '4', '5', '6', '7'],
    ];
    const text = toCsv(rows);
    expect(text.split('\n')[0]).toBe('plain,"with, comma","with ""quote""","two');
    expect(parseCsv(text).rows).toEqual(rows);
  });

  it('writes semicolon CSV when asked', () => {
    expect(toCsv([['a', 'b;c']], ';')).toBe('a;"b;c"\n');
  });
});
