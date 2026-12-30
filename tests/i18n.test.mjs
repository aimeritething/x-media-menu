import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

test('每种语言的文案都齐全', () => {
  const source = readFileSync(new URL('../i18n.js', import.meta.url), 'utf8');
  const strings = vm.runInNewContext(`${source}; XMM_STRINGS`);
  const keys = Object.keys(strings.en);
  for (const [lang, texts] of Object.entries(strings)) {
    assert.deepEqual([...Object.keys(texts)], [...keys], lang);
    assert.ok(Object.values(texts).every(Boolean), lang);
  }
});
