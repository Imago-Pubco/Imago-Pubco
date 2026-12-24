import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SECTIONS, withQuality } from '../src/layout/menuDefaults.ts';

const sec = (id: string, fr: string, moduleIds: string[]) => ({ id, label: { fr, en: fr }, moduleIds });

test('the standard menu holds Non-conformité in Qualité and is left as is', () => {
  assert.deepEqual(DEFAULT_SECTIONS.find((s) => s.label?.fr === 'Qualité')?.moduleIds, ['nonconformity']);
  assert.equal(withQuality(DEFAULT_SECTIONS), DEFAULT_SECTIONS);
});

test('a menu saved before Qualité: the section comes after Production and Non-conformité moves there', () => {
  const saved = [sec('production', 'Production', ['workorders', 'shipping']), sec('dev', 'Développement', ['punchcard', 'nonconformity', 'bctest'])];
  assert.deepEqual(withQuality(saved).map((s) => [s.id, s.moduleIds]), [
    ['production', ['workorders', 'shipping']], ['quality', ['nonconformity']], ['dev', ['punchcard', 'bctest']],
  ]);
  assert.deepEqual(saved[1].moduleIds, ['punchcard', 'nonconformity', 'bctest'], 'the saved menu itself is not changed');
});

test('a place the administrator chose is kept', () => {
  const chosen = [sec('production', 'Production', ['shipping', 'nonconformity']), sec('dev', 'Développement', ['punchcard'])];
  assert.equal(withQuality(chosen), chosen);
  const own = [sec('sec_1', 'Qualité', []), sec('dev', 'Développement', ['nonconformity'])];
  assert.equal(withQuality(own), own);
});
