/**
 * Freight billing rules, shared by the browser and the server (type-only imports: the server loads this file as is).
 * The 25 % markup applies only when Pubco pays the carrier and rebills the customer.
 */
import type { BillingMode, RegisterSettings } from './types';

export const DEFAULT_SETTINGS: RegisterSettings = {
  id: 'settings',
  markupPct: 25,
  billingRules: [
    { match: 'RCM', mode: 'client_account', account: 'RCM' },
    { match: 'Royal Canadian Mint', mode: 'client_account', account: 'RCM' },
    { match: 'USM', mode: 'included' },
  ],
};

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** The customer's default billing, from the rules (undefined when no rule applies). */
export function billingFor(customer: string, customerNo: string, settings: RegisterSettings): { mode: BillingMode; account?: string } | undefined {
  const hay = norm(`${customer} ${customerNo}`);
  const rule = settings.billingRules.find((r) => r.match.trim() && new RegExp(`(^|[^a-z0-9])${norm(r.match.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(hay));
  return rule ? { mode: rule.mode, account: rule.account } : undefined;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the customer is rebilled: cost + markup for 'rebill', nothing otherwise. */
export function rebillAmount(mode: BillingMode | undefined, cost: number | undefined, markupPct: number): number {
  if (mode !== 'rebill' || !cost || cost <= 0) return 0;
  return round2(cost * (1 + markupPct / 100));
}
