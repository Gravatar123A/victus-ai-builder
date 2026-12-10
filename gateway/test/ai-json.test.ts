import { describe, expect, it } from 'vitest';
import { extractFirstJsonValue, stripCodeFence, tryParseJson } from '../src/ai/json.js';

describe('stripCodeFence', () => {
  it('unwraps a ```json fence', () => {
    expect(stripCodeFence('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it('unwraps a bare fence', () => {
    expect(stripCodeFence('```\n[1,2]\n```')).toBe('[1,2]');
  });

  it('leaves unfenced text alone', () => {
    expect(stripCodeFence('  {"a":1}  ')).toBe('{"a":1}');
  });
});

describe('extractFirstJsonValue', () => {
  it('pulls a balanced object out of prose', () => {
    const text = 'Sure! Here is the plan: {"name":"hut","nested":{"x":[1,2,3]}} hope that helps';
    expect(extractFirstJsonValue(text)).toBe('{"name":"hut","nested":{"x":[1,2,3]}}');
  });

  it('handles braces inside strings and escapes', () => {
    const text = '{"note":"a } brace \\" and {","ok":true}';
    expect(extractFirstJsonValue(text)).toBe('{"note":"a } brace \\" and {","ok":true}');
  });

  it('returns null when there is no json', () => {
    expect(extractFirstJsonValue('no json here')).toBeNull();
  });
});

describe('tryParseJson', () => {
  it('parses bare json', () => {
    expect(tryParseJson<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
  });

  it('parses fenced json', () => {
    expect(tryParseJson<number[]>('```json\n[1,2]\n```')).toEqual([1, 2]);
  });

  it('parses embedded json with surrounding prose', () => {
    expect(tryParseJson<{ intent: string }>('The intent is: {"intent":"new"} — done')).toEqual({ intent: 'new' });
  });

  it('returns null for irreparable input', () => {
    expect(tryParseJson('{ this is not json')).toBeNull();
  });
});
