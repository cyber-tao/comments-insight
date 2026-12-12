import { describe, it, expect } from 'vitest';
import { cleanAndParseJsonObject } from '@/utils/json-parser';
import { ExtensionError, ErrorCode } from '@/utils/errors';

describe('json-parser', () => {
  describe('cleanAndParseJsonObject', () => {
    it('should parse valid JSON object', () => {
      const raw = '{"name": "test", "value": 123}';
      const result = cleanAndParseJsonObject<{ name: string; value: number }>(raw);

      expect(result.name).toBe('test');
      expect(result.value).toBe(123);
    });

    it('should parse JSON with whitespace', () => {
      const raw = '  { "key": "value" }  ';
      const result = cleanAndParseJsonObject<{ key: string }>(raw);

      expect(result.key).toBe('value');
    });

    it('should extract JSON from markdown code blocks', () => {
      const raw = '```json\n{"extracted": true}\n```';
      const result = cleanAndParseJsonObject<{ extracted: boolean }>(raw);

      expect(result.extracted).toBe(true);
    });

    it('should extract JSON from code blocks without json specifier', () => {
      const raw = '```\n{"data": "value"}\n```';
      const result = cleanAndParseJsonObject<{ data: string }>(raw);

      expect(result.data).toBe('value');
    });

    it('should handle JSON with text before and after', () => {
      const raw = 'Here is the result: {"result": "success"} Hope this helps!';
      const result = cleanAndParseJsonObject<{ result: string }>(raw);

      expect(result.result).toBe('success');
    });

    it('should parse nested objects', () => {
      const raw = '{"outer": {"inner": {"deep": "value"}}}';
      const result = cleanAndParseJsonObject<{
        outer: { inner: { deep: string } };
      }>(raw);

      expect(result.outer.inner.deep).toBe('value');
    });

    it('should parse objects with arrays', () => {
      const raw = '{"items": [1, 2, 3], "names": ["a", "b"]}';
      const result = cleanAndParseJsonObject<{
        items: number[];
        names: string[];
      }>(raw);

      expect(result.items).toEqual([1, 2, 3]);
      expect(result.names).toEqual(['a', 'b']);
    });

    it('should handle special characters in strings', () => {
      const raw = '{"text": "Line1\\nLine2\\tTabbed", "quote": "\\"quoted\\""}';
      const result = cleanAndParseJsonObject<{ text: string; quote: string }>(raw);

      expect(result.text).toBe('Line1\nLine2\tTabbed');
      expect(result.quote).toBe('"quoted"');
    });

    it('should handle unicode characters', () => {
      const raw = '{"chinese": "你好", "emoji": "🎉"}';
      const result = cleanAndParseJsonObject<{ chinese: string; emoji: string }>(raw);

      expect(result.chinese).toBe('你好');
      expect(result.emoji).toBe('🎉');
    });

    it('should parse boolean and null values', () => {
      const raw = '{"enabled": true, "disabled": false, "empty": null}';
      const result = cleanAndParseJsonObject<{
        enabled: boolean;
        disabled: boolean;
        empty: null;
      }>(raw);

      expect(result.enabled).toBe(true);
      expect(result.disabled).toBe(false);
      expect(result.empty).toBeNull();
    });

    it('should throw ExtensionError for invalid JSON', () => {
      const raw = '{"invalid": }';

      expect(() => cleanAndParseJsonObject(raw)).toThrow(ExtensionError);
      expect(() => cleanAndParseJsonObject(raw)).toThrow(/Failed to parse JSON object/);
    });

    it('should throw error with correct error code', () => {
      const raw = 'not json at all';

      try {
        cleanAndParseJsonObject(raw);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(ExtensionError);
        expect((error as ExtensionError).code).toBe(ErrorCode.AI_INVALID_RESPONSE);
      }
    });

    it('should handle empty object', () => {
      const raw = '{}';
      const result = cleanAndParseJsonObject(raw);

      expect(result).toEqual({});
    });

    it('should handle JSON in AI response format', () => {
      const raw = `
Here's the analysis result:

\`\`\`json
{
  "sentiment": "positive",
  "score": 0.85
}
\`\`\`

Let me know if you need more details.
      `;
      const result = cleanAndParseJsonObject<{
        sentiment: string;
        score: number;
      }>(raw);

      expect(result.sentiment).toBe('positive');
      expect(result.score).toBe(0.85);
    });

    it('should extract the first balanced JSON object when multiple are present', () => {
      // Brace-counting parser locks on to the first balanced region instead of
      // greedily slicing from the first '{' to the last '}'.
      const raw = 'First: {"first": 1} Second: {"second": 2}';
      const result = cleanAndParseJsonObject<{ first: number }>(raw);
      expect(result.first).toBe(1);
    });
  });

  describe('edge cases', () => {
    it('should handle JSON with BOM', () => {
      const raw = '\uFEFF{"key": "value"}';
      const result = cleanAndParseJsonObject<{ key: string }>(raw);

      expect(result.key).toBe('value');
    });

    it('should handle multiple code block markers', () => {
      const raw = '```json\n```\n{"actual": "data"}\n```';
      const result = cleanAndParseJsonObject<{ actual: string }>(raw);

      expect(result.actual).toBe('data');
    });

    it('should handle very deeply nested structures', () => {
      const deep = { a: { b: { c: { d: { e: { f: 'deep' } } } } } };
      const raw = JSON.stringify(deep);
      const result = cleanAndParseJsonObject<typeof deep>(raw);

      expect(result.a.b.c.d.e.f).toBe('deep');
    });

    it('should handle numeric edge cases', () => {
      const raw = '{"int": 42, "float": 3.14, "exp": 1e10, "neg": -100}';
      const result = cleanAndParseJsonObject<{
        int: number;
        float: number;
        exp: number;
        neg: number;
      }>(raw);

      expect(result.int).toBe(42);
      expect(result.float).toBe(3.14);
      expect(result.exp).toBe(1e10);
      expect(result.neg).toBe(-100);
    });

    it('should preserve object key order', () => {
      const raw = '{"z": 1, "a": 2, "m": 3}';
      const result = cleanAndParseJsonObject<Record<string, number>>(raw);

      const keys = Object.keys(result);
      expect(keys).toEqual(['z', 'a', 'm']);
    });
  });
});
