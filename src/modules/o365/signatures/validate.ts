import type { SigRule, SigTarget, SigTemplate } from './types.ts';

export type IssueLevel = 'error' | 'warn' | 'info';
export interface RuleIssue {
  level: IssueLevel;
  /** 1-based positions of the rules involved (in reading order). */
  rules: number[];
  fr: string;
  en: string;
}

export interface ValidateContext {
  /** Known when the directory could be read; checks that need them are skipped otherwise. */
  users?: { id: string; displayName: string; department?: string; accountEnabled?: boolean; mail?: string; userPrincipalName?: string }[];
  groups?: { id: string }[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const domainsOf = (u: { mail?: string; userPrincipalName?: string }) => [u.mail, u.userPrincipalName].map((m) => (m ?? '').trim().toLowerCase().split('@')[1]).filter(Boolean);
const sameTarget = (a: SigTarget, b: SigTarget) => a.kind === b.kind && ('value' in a && 'value' in b ? same(a.value, b.value) : true);
const covers = (a: SigRule['appliesTo'], b: SigRule['appliesTo']) => a === 'both' || a === b;
/** Rule `a` reaches every domain rule `b` reaches (no domain = all domains). */
const domainCovers = (a: SigRule, b: SigRule) => !a.domain || (!!b.domain && same(a.domain, b.domain));
const domainsMeet = (a: SigRule, b: SigRule) => !a.domain || !b.domain || same(a.domain, b.domain);
const overlapKinds = (a: SigRule['appliesTo'], b: SigRule['appliesTo']) => a === 'both' || b === 'both' || a === b;
const label = (tg: SigTarget) => (tg.kind === 'all' ? 'tout le monde' : `« ${tg.label} »`);
const labelEn = (tg: SigTarget) => (tg.kind === 'all' ? 'everyone' : `“${tg.label}”`);

/** Is every person of target `b` also covered by target `a`? (Only what can be known for sure.) */
function targetCovers(a: SigTarget, b: SigTarget, ctx: ValidateContext): boolean {
  if (a.kind === 'all') return true;
  if (sameTarget(a, b)) return true;
  if (a.kind === 'department' && b.kind === 'user') {
    const u = ctx.users?.find((x) => same(x.id, b.value));
    return !!u?.department && same(u.department, a.value);
  }
  if (a.kind === 'domain' && b.kind === 'user') {
    const u = ctx.users?.find((x) => same(x.id, b.value));
    return !!u && domainsOf(u).some((d) => same(d, a.value));
  }
  return false;
}

/** Could target `a` and target `b` include the same person? Unknown group overlaps count as "maybe". */
function targetsMayOverlap(a: SigTarget, b: SigTarget, ctx: ValidateContext): boolean {
  if (a.kind === 'all' || b.kind === 'all') return true;
  if (sameTarget(a, b)) return true;
  const user = a.kind === 'user' ? a : b.kind === 'user' ? b : null;
  const other = user === a ? b : a;
  if (user && (other.kind === 'department' || other.kind === 'domain')) return targetCovers(other, user, ctx);
  if (user && other.kind === 'user') return false;
  if (a.kind === b.kind && (a.kind === 'department' || a.kind === 'domain')) return false;
  if (user) return other.kind === 'group'; // a person may be in a group: unknown here
  return a.kind !== b.kind || a.kind === 'group'; // group vs department, group vs group: can share members
}

/** Checks rules the way the add-in reads them (in order, first match wins) and reports mistakes and contradictions. */
export function validateRules(rulesIn: SigRule[], templates: SigTemplate[], ctx: ValidateContext = {}): RuleIssue[] {
  const rules = [...rulesIn].sort((a, b) => a.order - b.order);
  const out: RuleIssue[] = [];
  const tpl = new Map(templates.map((t) => [t.id, t]));
  const add = (level: IssueLevel, nums: number[], fr: string, en: string) => out.push({ level, rules: nums, fr, en });

  if (!rules.length) {
    add('error', [], 'Aucune règle : personne ne recevra de signature.', 'No rules: nobody will get a signature.');
    return out;
  }

  rules.forEach((r, i) => {
    const n = i + 1;
    if (!tpl.has(r.templateId)) add('error', [n], `La règle ${n} utilise un modèle supprimé : elle est ignorée.`, `Rule ${n} uses a deleted template: it is skipped.`);
    if (!r.targets.length) add('error', [n], `La règle ${n} ne vise personne : elle ne s’applique jamais.`, `Rule ${n} targets nobody: it never applies.`);
    r.targets.forEach((tg, j) => {
      if (r.targets.findIndex((x) => sameTarget(x, tg)) !== j) add('warn', [n], `La règle ${n} contient deux fois ${label(tg)}.`, `Rule ${n} lists ${labelEn(tg)} twice.`);
      if (tg.kind === 'user' && ctx.users) {
        const u = ctx.users.find((x) => same(x.id, tg.value));
        if (!u) add('error', [n], `La règle ${n} vise ${label(tg)}, qui n’existe plus dans l’annuaire.`, `Rule ${n} targets ${labelEn(tg)}, who no longer exists in the directory.`);
        else if (u.accountEnabled === false) add('warn', [n], `La règle ${n} vise ${label(tg)}, dont le compte est désactivé.`, `Rule ${n} targets ${labelEn(tg)}, whose account is disabled.`);
      }
      if (tg.kind === 'group' && ctx.groups && !ctx.groups.some((g) => same(g.id, tg.value))) add('error', [n], `La règle ${n} vise le groupe ${label(tg)}, qui n’existe plus.`, `Rule ${n} targets group ${labelEn(tg)}, which no longer exists.`);
      if (tg.kind === 'domain' && ctx.users && !ctx.users.some((u) => domainsOf(u).some((d) => same(d, tg.value)))) add('warn', [n], `Personne n’a une adresse @${tg.value} (règle ${n}).`, `Nobody has an @${tg.value} address (rule ${n}).`);
      if (tg.kind === 'department' && ctx.users && !ctx.users.some((u) => u.department && same(u.department, tg.value))) add('warn', [n], `Aucune personne n’est dans le département ${label(tg)} (règle ${n}).`, `Nobody is in the department ${labelEn(tg)} (rule ${n}).`);
    });
    if (!r.enabled) add('info', [n], `La règle ${n} est désactivée : elle est ignorée.`, `Rule ${n} is switched off: it is skipped.`);
  });

  // Contradictions between active rules.
  const active = rules.map((r, i) => ({ r, n: i + 1 })).filter((x) => x.r.enabled && !x.r.optional && tpl.has(x.r.templateId) && x.r.targets.length);
  active.forEach((b, bi) => {
    const earlier = active.slice(0, bi);
    const hidden = earlier.find((a) => domainCovers(a.r, b.r) && covers(a.r.appliesTo, b.r.appliesTo) && b.r.targets.every((tb) => a.r.targets.some((ta) => targetCovers(ta, tb, ctx))));
    if (hidden) {
      add(
        hidden.r.templateId === b.r.templateId ? 'warn' : 'error',
        [hidden.n, b.n],
        `La règle ${b.n} ne s’applique jamais : la règle ${hidden.n} (au-dessus) vise déjà les mêmes personnes et gagne toujours. Montez la règle ${b.n} ou retirez-en une.`,
        `Rule ${b.n} never applies: rule ${hidden.n} (above) already includes the same people and always wins. Move rule ${b.n} up or remove one of them.`,
      );
      return;
    }
    for (const a of earlier) {
      if (a.r.templateId === b.r.templateId || !overlapKinds(a.r.appliesTo, b.r.appliesTo) || !domainsMeet(a.r, b.r)) continue;
      const shared = a.r.targets.flatMap((ta) => b.r.targets.filter((tb) => targetsMayOverlap(ta, tb, ctx)).map((tb) => [ta, tb] as const))[0];
      if (!shared) continue;
      const [ta, tb] = shared;
      const what = ta.kind === 'all' ? tb : ta;
      const surely = ta.kind === 'all' || tb.kind === 'all' || sameTarget(ta, tb) || targetCovers(ta, tb, ctx) || targetCovers(tb, ta, ctx);
      add(
        'warn',
        [a.n, b.n],
        `Les règles ${a.n} et ${b.n} se chevauchent (${label(what)}) avec deux signatures différentes : ${surely ? 'ces personnes' : 'les personnes dans les deux'} recevront celle de la règle ${a.n}.`,
        `Rules ${a.n} and ${b.n} overlap (${labelEn(what)}) with different signatures: ${surely ? 'those people' : 'people in both'} will get the signature of rule ${a.n}.`,
      );
      break;
    }
  });

  // Coverage: does somebody get nothing?
  for (const [kind, fr, en] of [
    ['new', 'les nouveaux messages', 'new messages'],
    ['reply', 'les réponses et transferts', 'replies and forwards'],
  ] as const) {
    if (!active.some((x) => (x.r.appliesTo === 'both' || x.r.appliesTo === kind) && x.r.targets.some((tg) => tg.kind === 'all')))
      add('info', [], `Aucune règle « tout le monde » pour ${fr} : les personnes non visées n’auront aucune signature.`, `No “everyone” rule for ${en}: people not targeted get no signature.`);
  }
  const rank = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.rules[0] ?? 0) - (b.rules[0] ?? 0));
}
