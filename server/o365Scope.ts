/**
 * Domain-limited Microsoft 365 management.
 *
 * A person can be given the O365 / signature rights and be limited to some e-mail domains (User.o365Domains, set in
 * Administration → Droits individuels). She then sees and changes only the people of those domains, and only the
 * signature templates and rules tagged with those domains. Super administrators and people with no limit are not limited.
 */
import type { AuthInfo } from './auth.ts';

export const normDomain = (d: string) => d.trim().toLowerCase().replace(/^@/, '');

/** The domains this person is limited to, or null when they are not limited. */
export function scopeOf(a: AuthInfo): string[] | null {
  if (a.can('*')) return null;
  const d = (a.user.o365Domains ?? []).map(normDomain).filter(Boolean);
  return d.length ? d : null;
}

const domainOfAddress = (m: string | undefined | null) => (m ?? '').trim().toLowerCase().split('@')[1] ?? '';

/** Is one of this person's addresses (e-mail or sign-in name) in the allowed domains? */
export const personInScope = (scope: string[] | null, u: { mail?: string; userPrincipalName?: string }) =>
  !scope || [u.mail, u.userPrincipalName].some((m) => scope.includes(domainOfAddress(m)));

/** Every given address (the empty ones are ignored) is in the allowed domains, and there is at least one. */
export const addressesInScope = (scope: string[] | null, ...addresses: (string | undefined | null)[]) => {
  if (!scope) return true;
  const given = addresses.filter((a): a is string => !!a && !!a.trim());
  return given.length > 0 && given.every((a) => scope.includes(domainOfAddress(a)));
};

/** Is a template or rule (tagged with `domain`) inside the allowed domains? Untagged ones are not. */
export const docInScope = (scope: string[] | null, domain: unknown) => !scope || (typeof domain === 'string' && scope.includes(normDomain(domain)));

/** A list of domains from a request body: trimmed, lower case, without "@", unique. null when it is not a valid list. */
export function cleanDomains(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > 20) return null;
  const out = new Set<string>();
  for (const x of v) {
    if (typeof x !== 'string') return null;
    const d = normDomain(x);
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) || d.length > 100) return null;
    out.add(d);
  }
  return [...out].sort();
}
