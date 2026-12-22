import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastSlot, parseTimes } from '../src/modules/registre/schedule.ts';

const TZ = 'America/Toronto';
const T = ['01:00', '13:00'];
/** Every new slot met while ticking each 30 s between two moments, as the server does. */
const runs = (from: string, to: string) => {
  const out: string[] = [];
  let done = lastSlot(new Date(from), T, TZ);
  for (let t = Date.parse(from); t <= Date.parse(to); t += 30_000) {
    const s = lastSlot(new Date(t), T, TZ);
    if (s && s !== done) { done = s; out.push(new Date(t).toISOString()); }
  }
  return out;
};

test('times are read from the setting; "off" means none', () => {
  assert.deepEqual(parseTimes('13:00, 1:00'), T);
  assert.deepEqual(parseTimes('off'), []);
  assert.deepEqual(parseTimes('25:00,9:75,01:00,01:00'), ['01:00']);
});

test('runs at 1 a.m. and 1 p.m. Montreal time, once each', () => {
  // Winter: Montreal is UTC-5.
  assert.deepEqual(runs('2026-12-22T17:00:00Z', '2026-12-23T19:00:00Z'), ['2026-12-22T18:00:00.000Z', '2026-12-23T06:00:00.000Z', '2026-12-23T18:00:00.000Z']);
});

test('starting the server just after a set time does not check again', () => {
  assert.deepEqual(runs('2026-12-22T18:05:00Z', '2026-12-22T23:00:00Z'), []);
});

test('daylight saving: same hours, and the repeated 1 a.m. of the fall counts once', () => {
  assert.deepEqual(runs('2026-07-01T04:00:00Z', '2026-07-01T18:00:00Z'), ['2026-07-01T05:00:00.000Z', '2026-07-01T17:00:00.000Z']);
  assert.deepEqual(runs('2026-11-01T04:00:00Z', '2026-11-01T19:00:00Z'), ['2026-11-01T05:00:00.000Z', '2026-11-01T18:00:00.000Z']);
});
