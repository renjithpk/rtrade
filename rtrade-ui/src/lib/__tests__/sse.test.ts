import { describe, it, expect } from 'vitest';
import { SSEParser, nextBackoff, tryParseJSON } from '../sse';

describe('SSEParser', () => {
  it('parses single complete event', () => {
    const p = new SSEParser();
    const out = p.push('id: 10\nevent: foo\ndata: {"a":1}\n\n');
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({ id: '10', event: 'foo', data: '{"a":1}' });
  });

  it('supports multi-line data and CRLF', () => {
    const p = new SSEParser();
    const out = p.push('event: msg\r\n' +
      'data: line1\r\n' +
      'data: line2\r\n' +
      '\r\n');
    expect(out).toHaveLength(1);
    expect(out[0]?.event).toBe('msg');
    // SSE spec: single space after colon is optional and stripped if present
    expect(out[0]?.data).toBe('line1\nline2');
  });

  it('handles chunked frames across pushes', () => {
    const p = new SSEParser();
    let out = p.push('id: 1\n');
    expect(out).toHaveLength(0);
    out = p.push('data: {"x":true}\n\n');
    expect(out).toHaveLength(1);
    expect(out[0]?.id).toBe('1');
  });

  it('ignores comments and unknown lines', () => {
    const p = new SSEParser();
    const out = p.push(': ping\nfoo: bar\nevent: a\ndata: 1\n\n');
    expect(out).toHaveLength(1);
    expect(out[0]?.event).toBe('a');
  });
});

describe('backoff and utils', () => {
  it('produces bounded jitter', () => {
    const d = nextBackoff(3, 1000, 8000); // <= 8000
    expect(d).toBeGreaterThanOrEqual(0);
    expect(d).toBeLessThanOrEqual(8000);
  });
  it('tryParseJSON returns JSON or raw', () => {
    expect(tryParseJSON('{"a":1}')).toEqual({ a: 1 });
    expect(tryParseJSON('not-json')).toBe('not-json');
  });
});
