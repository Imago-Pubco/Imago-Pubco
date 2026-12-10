import type { SigRule, SigTemplate } from './types.ts';

export interface Resolvable {
  id: string;
  department?: string;
  /** Entra object ids of every group the person belongs to (nested groups included). */
  groupIds: string[];
  /** Domains of the person's e-mail address and sign-in name, lower case, without the @. */
  domains?: string[];
}

/** The domain of an e-mail address, lower case ('' if there is none). */
export const domainOf = (mail: string | undefined) => (mail ?? '').trim().toLowerCase().split('@')[1] ?? '';

export type ComposeKind = 'new' | 'reply';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Does this rule's list of targets include the person? */
export function ruleMatches(rule: SigRule, who: Resolvable): boolean {
  // A rule filed under a domain (tab) never reaches people of another domain, whatever its targets say.
  if (rule.domain && !who.domains?.some((d) => same(d, rule.domain!.replace(/^@/, '')))) return false;
  return rule.targets.some((t) => {
    switch (t.kind) {
      case 'all':
        return true;
      case 'user':
        return same(t.value, who.id);
      case 'group':
        return who.groupIds.some((g) => same(g, t.value));
      case 'department':
        return !!who.department && same(t.value, who.department);
      case 'domain':
        return !!who.domains?.some((d) => same(d, t.value.replace(/^@/, '')));
    }
  });
}

/**
 * The signature a person gets for a new message or a reply: the first enabled rule, in order, that applies
 * to that kind of message and includes the person. Rules pointing at a deleted template are skipped.
 */
export function pickTemplate(
  who: Resolvable,
  kind: ComposeKind,
  rules: SigRule[],
  templates: SigTemplate[],
): { rule: SigRule; template: SigTemplate } | undefined {
  const byId = new Map(templates.map((t) => [t.id, t]));
  for (const rule of [...rules].sort((a, b) => a.order - b.order)) {
    if (!rule.enabled || rule.optional) continue;
    if (rule.appliesTo !== 'both' && rule.appliesTo !== kind) continue;
    const template = byId.get(rule.templateId);
    if (template && ruleMatches(rule, who)) return { rule, template };
  }
  return undefined;
}

/**
 * Every signature a person may pick from: the automatic one first, then the "optional" rules that include them.
 */
export function pickChoices(who: Resolvable, kind: ComposeKind, rules: SigRule[], templates: SigTemplate[]): { template: SigTemplate; auto: boolean }[] {
  const byId = new Map(templates.map((t) => [t.id, t]));
  const out: { template: SigTemplate; auto: boolean }[] = [];
  const auto = pickTemplate(who, kind, rules, templates);
  if (auto) out.push({ template: auto.template, auto: true });
  for (const rule of [...rules].sort((a, b) => a.order - b.order)) {
    if (!rule.enabled || !rule.optional) continue;
    if (rule.appliesTo !== 'both' && rule.appliesTo !== kind) continue;
    const template = byId.get(rule.templateId);
    if (template && ruleMatches(rule, who) && !out.some((o) => o.template.id === template.id)) out.push({ template, auto: false });
  }
  return out;
}
