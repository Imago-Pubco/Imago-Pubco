/** How often an operation's sheets are pulled and checked. Pure: Projet sets it, Prod Floor follows it. */
export interface PullRule {
  /** One Pull Sheet every n sheets (or pieces). */
  every: number;
  /** How many in all; without it, for the whole run. */
  count?: number;
}

/** The docket's rule for an operation. Undefined when no Pull Sheet is asked for. */
export const pullRule = (r: PullRule | undefined): PullRule | undefined => (r && r.every > 0 ? { every: r.every, ...(r.count ? { count: r.count } : {}) } : undefined);

/** Pull Sheets for a quantity: a short run has room for fewer than the number asked for. */
export const pullsFor = (r: PullRule, qty: number) => Math.min(r.count ?? Infinity, Math.floor(qty / r.every));

/** Where a run stands. `made`: sheets run so far, waste included; `pulled`: Pull Sheets already recorded. */
export function pullStatus(r: PullRule, planned: number, made: number, pulled: number) {
  const total = pullsFor(r, planned);
  const late = Math.max(0, pullsFor(r, made) - pulled);
  return { total, late, next: pulled < total ? (pulled + 1) * r.every : undefined };
}

/** What is typed in the two boxes. No interval (empty or 0): no Pull Sheet. */
export function readRule(every: string, count: string): PullRule | undefined {
  const n = Math.max(0, Math.floor(Number(every)) || 0);
  if (!n) return undefined;
  const c = Math.floor(Number(count)) || 0;
  return { every: n, ...(c > 0 ? { count: c } : {}) };
}
