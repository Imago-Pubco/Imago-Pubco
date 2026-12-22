/** Fixed times of day for the automatic tracking checks. No browser or server code: both sides and the tests load it. */

/** "13:00, 1:00" → ["01:00", "13:00"]; anything that is not a time ("off") is dropped. */
export function parseTimes(s: string): string[] {
  const out = s.split(',').flatMap((x) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(x.trim());
    return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? [`${m[1].padStart(2, '0')}:${m[2]}`] : [];
  });
  return [...new Set(out)].sort();
}

/**
 * The last scheduled moment already passed today, in local time ("2026-12-22 13:00"), or undefined before the first one.
 * A new value means a check is due. Following the clock, not a fixed interval, keeps the hours right when daylight
 * saving changes, and the hour that repeats in the fall gives the same value, so it does not run twice.
 */
export function lastSlot(now: Date, times: string[], timeZone: string): string | undefined {
  const [day, time] = now.toLocaleString('sv-SE', { timeZone }).split(' ');
  const passed = times.filter((x) => x <= time.slice(0, 5)).at(-1);
  return passed && `${day} ${passed}`;
}
