/** Pure helpers of the BC push: what differs between BC and what Imago wants to write. */
export interface Change {
  field: string;
  from: string;
  to: string;
}

const show = (v: unknown) => (v === undefined || v === null || v === '' ? '—' : String(v));
const same = (a: unknown, b: unknown) =>
  typeof a === 'number' || typeof b === 'number' ? Math.abs(Number(a ?? 0) - Number(b ?? 0)) < 0.00005 : String(a ?? '') === String(b ?? '');

/** The fields whose value differs between what BC has and what Imago wants to write. Only wanted (defined) fields are compared. */
export function diffFields(current: Record<string, unknown>, wanted: Record<string, unknown>, labels: Record<string, string> = {}): Change[] {
  const out: Change[] = [];
  for (const [k, to] of Object.entries(wanted)) {
    if (to === undefined) continue;
    if (!same(current[k], to)) out.push({ field: labels[k] ?? k, from: show(current[k]), to: show(to) });
  }
  return out;
}
