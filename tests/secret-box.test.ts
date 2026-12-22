import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SETTINGS_KEY = 'test-only';
const { seal, unseal } = await import('../server/secretBox.ts');

test('a sealed secret comes back, and its text is not in the stored value', () => {
  const box = seal('a', 'example-value-123');
  assert.equal(unseal('a', box), 'example-value-123');
  assert.ok(!JSON.stringify(box).includes('example-value-123'));
  assert.notEqual(seal('a', 'example-value-123').data, box.data);
});

test('it cannot be read under another name, altered, or with another server secret', () => {
  const box = seal('a', 'example-value-123');
  assert.throws(() => unseal('b', box));
  assert.throws(() => unseal('a', { ...box, tag: Buffer.alloc(16).toString('base64') }));
  process.env.SETTINGS_KEY = 'changed';
  assert.throws(() => unseal('a', box));
});
