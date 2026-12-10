import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, BookOpen, Copy, Pencil, PenLine, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, RequirePermission, useToast } from '@/components/ui';
import { o365, type SigPreview } from '../connector';
import type { O365Tenant } from '../types';
import { ErrorBox, WithTenant, errMsg, useTenantData } from '../ui';
import { DeployTab, GUIDE_URL } from './DeployTab';
import { PRESETS, SAMPLE_PROFILE } from './defaults';
import { SignatureHtml, SignaturePreview } from './Preview';
import { sigRules, sigTemplates } from './stores';
import { validateRules, type RuleIssue } from './validate';
import type { SigApplies, SigRule, SigTarget, SigTemplate } from './types';

export function SignaturesPage() {
  return (
    <RequirePermission permission="o365.signatures.manage">
      <WithTenant>{(tenant) => <PageFor tenant={tenant} />}</WithTenant>
    </RequirePermission>
  );
}

type Tab = 'templates' | 'rules' | 'deploy';

const normD = (d?: string) => (d ?? '').trim().toLowerCase().replace(/^@/, '');
const mailDomain = (m?: string) => (m ?? '').trim().toLowerCase().split('@')[1] ?? '';

/** Small "Domaine" picker: files a template or a rule under an e-mail domain (a tab of the page). */
function DomainSelect({ value, domains, onChange }: { value?: string; domains: string[]; onChange: (d: string) => void }) {
  const { t } = useI18n();
  return (
    <label className="row small">
      {t('Domaine', 'Domain')}
      <select className="select input-sm" value={normD(value)} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('Sans domaine', 'No domain')}</option>
        {domains.map((d) => (
          <option key={d} value={d}>
            @{d}
          </option>
        ))}
      </select>
    </label>
  );
}

function PageFor({ tenant }: { tenant: O365Tenant }) {
  const { t } = useI18n();
  const { user: me, can } = useAuth();
  const [params, setParams] = useSearchParams();
  // A person limited to some domains (Droits individuels) works only inside them.
  const scope = !can('*') && me?.o365Domains?.length ? me.o365Domains.map(normD) : null;
  const tabParam = (params.get('tab') as Tab) || 'templates';
  const tab: Tab = scope && tabParam === 'deploy' ? 'templates' : tabParam;
  const go = (x: Tab) => {
    const next = new URLSearchParams(params);
    if (x === 'templates') next.delete('tab');
    else next.set('tab', x);
    setParams(next);
  };
  const { rows: allT } = useCollection(sigTemplates);
  const { rows: allR } = useCollection(sigRules);
  const dirUsers = useTenantData(tenant.id, o365.listUsers);
  const items = useMemo(() => [...allT, ...allR].filter((x) => x.tenant === tenant.id), [allT, allR, tenant.id]);
  const domains = useMemo(() => {
    const set = new Set<string>();
    for (const u of dirUsers.data ?? []) for (const m of [u.mail, u.userPrincipalName]) {
      const d = mailDomain(m);
      if (d && !d.endsWith('.onmicrosoft.com')) set.add(d);
    }
    for (const x of items) if (normD(x.domain)) set.add(normD(x.domain));
    for (const d of scope ?? []) set.add(d);
    const list = [...set].sort();
    return scope ? list.filter((d) => scope.includes(d)) : list;
  }, [dirUsers.data, items, scope]);
  const hasUnfiled = !scope && items.some((x) => !normD(x.domain));
  const options = [...domains, ...(hasUnfiled ? [''] : [])];
  const asked = params.get('d');
  const busiest = [...options].sort((a, b) => items.filter((x) => normD(x.domain) === b).length - items.filter((x) => normD(x.domain) === a).length)[0] ?? '';
  const domain = asked !== null && options.includes(normD(asked)) ? normD(asked) : busiest;
  const pickDomain = (d: string) => {
    const next = new URLSearchParams(params);
    next.set('d', d);
    setParams(next);
  };
  return (
    <Page>
      <PageHeader
        eyebrow={tenant.name}
        actions={
          <a className="btn" href={GUIDE_URL} target="_blank" rel="noreferrer">
            <BookOpen size={16} /> {t('Guide d’utilisation', 'User guide')}
          </a>
        }
        title={t('Signatures de courriel', 'E-mail signatures')}
        subtitle={t(
          'Créez des modèles de signature, attribuez-les à des personnes ou à des groupes, puis déployez le complément Outlook qui les applique automatiquement.',
          'Create signature templates, assign them to people or groups, then roll out the Outlook add-in that applies them automatically.',
        )}
      />
      <div className="tabs" style={{ marginBottom: 16 }}>
        <button className={`tab ${tab === 'templates' ? 'active' : ''}`} onClick={() => go('templates')}>
          {t('Modèles', 'Templates')}
        </button>
        <button className={`tab ${tab === 'rules' ? 'active' : ''}`} onClick={() => go('rules')}>
          {t('Affectations', 'Assignments')}
        </button>
        {!scope && (
          <button className={`tab ${tab === 'deploy' ? 'active' : ''}`} onClick={() => go('deploy')}>
            {t('Déploiement Outlook', 'Outlook deployment')}
          </button>
        )}
      </div>
      {tab !== 'deploy' && options.length > 0 && (
        <div className="row row-wrap" style={{ marginBottom: 14, gap: 6 }}>
          <span className="small muted">{t('Signatures du domaine', 'Signatures of the domain')}</span>
          {options.map((d) => (
            <button key={d || 'none'} className={`btn btn-sm ${d === domain ? 'btn-primary' : ''}`} onClick={() => pickDomain(d)}>
              {d ? `@${d}` : t('Sans domaine', 'No domain')}
            </button>
          ))}
          {scope && <span className="small muted">{t('Votre accès est limité à ces domaines.', 'Your access is limited to these domains.')}</span>}
        </div>
      )}
      {tab === 'templates' && <Templates tenant={tenant} domain={domain} domains={domains} scoped={!!scope} />}
      {tab === 'rules' && <Rules tenant={tenant} domain={domain} domains={domains} scoped={!!scope} />}
      {tab === 'deploy' && <DeployTab tenant={tenant} go={go} />}
    </Page>
  );
}

/* ---------------- Templates ---------------- */

function Templates({ tenant, domain, domains, scoped }: { tenant: O365Tenant; domain: string; domains: string[]; scoped: boolean }) {
  const { t, lang } = useI18n();
  const { user: me } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const { rows } = useCollection(sigTemplates);
  const { rows: rules } = useCollection(sigRules);
  const mine = useMemo(() => rows.filter((r) => r.tenant === tenant.id && normD(r.domain) === domain).sort((a, b) => a.name.localeCompare(b.name)), [rows, tenant.id, domain]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [preset, setPreset] = useState(PRESETS[0].key);
  const [del, setDel] = useState<SigTemplate | null>(null);

  const create = async () => {
    const p = PRESETS.find((x) => x.key === preset) ?? PRESETS[0];
    const now = new Date().toISOString();
    const row: SigTemplate = { id: uid('sg_'), tenant: tenant.id, name: name.trim() || (lang === 'fr' ? p.fr : p.en), description: '', design: p.design(lang), domain: domain || undefined, createdAt: now, updatedAt: now };
    try {
      await sigTemplates.insert(row);
      await logAudit(me!.id, 'o365.signature.create', `${tenant.name}: ${row.name}`);
      setCreating(false);
      setName('');
      nav(`/o365/signatures/${row.id}`);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };

  const duplicate = async (src: SigTemplate) => {
    const now = new Date().toISOString();
    const row: SigTemplate = { ...src, id: uid('sg_'), name: `${src.name} (${t('copie', 'copy')})`, design: JSON.parse(JSON.stringify(src.design)), createdAt: now, updatedAt: now };
    await sigTemplates.insert(row);
    toast(t('Modèle dupliqué', 'Template duplicated'));
  };

  const remove = async () => {
    if (!del) return;
    try {
      // The rules that used it would point at nothing: they go with it.
      for (const r of rules.filter((x) => x.templateId === del.id)) await sigRules.remove(r.id);
      await sigTemplates.remove(del.id);
      await logAudit(me!.id, 'o365.signature.delete', `${tenant.name}: ${del.name}`);
      toast(t('Modèle supprimé', 'Template deleted'));
      setDel(null);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };

  const used = (id: string) => rules.filter((r) => r.templateId === id).length;

  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus size={16} /> {t('Nouveau modèle', 'New template')}
        </button>
      </div>
      {mine.length ? (
        <div className="sig-grid">
          {mine.map((tpl) => (
            <div key={tpl.id} className="card card-pad stack sig-card">
              <div className="row">
                <strong className="spacer">{tpl.name}</strong>
                <span className={`badge ${used(tpl.id) ? 'badge-ok' : ''}`}>{used(tpl.id) ? t(`${used(tpl.id)} affectation(s)`, `${used(tpl.id)} assignment(s)`) : t('Non affecté', 'Unassigned')}</span>
              </div>
              <div className="sig-card-preview" onClick={() => nav(`/o365/signatures/${tpl.id}`)}>
                <SignaturePreview design={tpl.design} profile={SAMPLE_PROFILE} />
              </div>
              <div className="row">
                <button className="btn btn-sm" onClick={() => nav(`/o365/signatures/${tpl.id}`)}>
                  <Pencil size={14} /> {t('Modifier', 'Edit')}
                </button>
                {!scoped && <DomainSelect value={tpl.domain} domains={domains} onChange={(d) => sigTemplates.update(tpl.id, { domain: d })} />}
                <button className="btn btn-sm" onClick={() => duplicate(tpl)}>
                  <Copy size={14} /> {t('Dupliquer', 'Duplicate')}
                </button>
                <span className="spacer" />
                <button className="btn btn-ghost btn-icon btn-sm" title={t('Supprimer', 'Delete')} onClick={() => setDel(tpl)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <Empty icon={<PenLine size={36} />} title={t('Aucun modèle de signature', 'No signature templates')}>
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              {t('Créer le premier modèle', 'Create the first template')}
            </button>
          </Empty>
        </div>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={t('Nouveau modèle de signature', 'New signature template')}
        footer={
          <>
            <button className="btn" onClick={() => setCreating(false)}>
              {t('Annuler', 'Cancel')}
            </button>
            <button className="btn btn-primary" onClick={create}>
              {t('Créer et modifier', 'Create and edit')}
            </button>
          </>
        }
      >
        <div className="stack">
          <label className="field">
            <span>{t('Nom du modèle', 'Template name')}</span>
            <input className="input" value={name} autoFocus placeholder={t('Ex. : Ventes, Direction, Réponses…', 'e.g. Sales, Management, Replies…')} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="stack">
            {(['layout', 'theme'] as const).map((g) => (
              <div key={g} className="stack">
                <span className="small muted">{g === 'layout' ? t('Mises en page', 'Layouts') : t('Thèmes (fêtes et saisons)', 'Themes (holidays and seasons)')}</span>
                <div className="sig-presets">
                  {PRESETS.filter((p) => p.group === g).map((p) => (
                    <button key={p.key} className={`sig-preset ${preset === p.key ? 'active' : ''}`} onClick={() => setPreset(p.key)}>
                      <div className="sig-preset-prev">
                        <SignaturePreview design={p.design(lang)} profile={SAMPLE_PROFILE} />
                      </div>
                      <span className="small">
                        {p.emoji ? `${p.emoji} ` : ''}
                        {lang === 'fr' ? p.fr : p.en}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={!!del}
        onClose={() => setDel(null)}
        title={t('Supprimer ce modèle ?', 'Delete this template?')}
        footer={
          <>
            <button className="btn" onClick={() => setDel(null)}>
              {t('Annuler', 'Cancel')}
            </button>
            <button className="btn btn-danger" onClick={remove}>
              {t('Supprimer', 'Delete')}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          {t(`« ${del?.name} » et ses ${del ? used(del.id) : 0} affectation(s) seront supprimés. Les personnes concernées ne recevront plus cette signature.`, `“${del?.name}” and its ${del ? used(del.id) : 0} assignment(s) will be deleted. Those people will stop getting this signature.`)}
        </p>
      </Modal>
    </>
  );
}

/* ---------------- Assignment rules ---------------- */

function Rules({ tenant, domain, domains: allDomains, scoped }: { tenant: O365Tenant; domain: string; domains: string[]; scoped: boolean }) {
  const { t } = useI18n();
  const { user: me } = useAuth();
  const toast = useToast();
  const { rows: allRules } = useCollection(sigRules);
  const { rows: allTemplates } = useCollection(sigTemplates);
  const rules = useMemo(() => allRules.filter((r) => r.tenant === tenant.id && normD(r.domain) === domain).sort((a, b) => a.order - b.order), [allRules, tenant.id, domain]);
  const templates = useMemo(() => allTemplates.filter((x) => x.tenant === tenant.id && normD(x.domain) === domain), [allTemplates, tenant.id, domain]);
  const tenantTemplates = useMemo(() => allTemplates.filter((x) => x.tenant === tenant.id), [allTemplates, tenant.id]);
  const users = useTenantData(tenant.id, o365.listUsers);
  const groups = useTenantData(tenant.id, o365.sigGroups);
  const domains = useMemo(() => [...new Set((users.data ?? []).flatMap((u) => [u.mail, u.userPrincipalName]).map((m) => (m ?? '').toLowerCase().split('@')[1]).filter(Boolean))].sort(), [users.data]);
  // People of the domain being worked on (everyone when the tab is "no domain").
  const tabUsers = useMemo(() => (users.data ?? []).filter((u) => !domain || [u.mail, u.userPrincipalName].some((m) => mailDomain(m) === domain)), [users.data, domain]);
  const departments = useMemo(() => [...new Set((users.data ?? []).map((u) => u.department).filter(Boolean))].sort(), [users.data]);

  const [issues, setIssues] = useState<RuleIssue[] | null>(null);
  const validate = () =>
    setIssues(
      validateRules(rules, templates, {
        users: users.data?.map((u) => ({ id: u.id, displayName: u.displayName, department: u.department, accountEnabled: u.accountEnabled, mail: u.mail, userPrincipalName: u.userPrincipalName })),
        groups: groups.data?.map((g) => ({ id: g.id })),
      }),
    );
  const errors = issues?.filter((i) => i.level === 'error').length ?? 0;
  const warns = issues?.filter((i) => i.level === 'warn').length ?? 0;

  const add = async () => {
    if (!templates.length) return toast(t('Créez d’abord un modèle.', 'Create a template first.'), 'err');
    const row: SigRule = { id: uid('sr_'), tenant: tenant.id, templateId: templates[0].id, targets: [{ kind: 'all' }], appliesTo: 'both', order: Math.max(0, ...allRules.filter((r) => r.tenant === tenant.id).map((r) => r.order)) + 1, enabled: true, domain: domain || undefined };
    await sigRules.insert(row);
    await logAudit(me!.id, 'o365.signature.rule.create', tenant.name);
  };
  const patch = (r: SigRule, p: Partial<SigRule>) => sigRules.update(r.id, p);
  const swap = async (i: number, dir: -1 | 1) => {
    const a = rules[i];
    const b = rules[i + dir];
    if (!a || !b) return;
    await Promise.all([sigRules.update(a.id, { order: b.order }), sigRules.update(b.id, { order: a.order })]);
  };
  const remove = async (r: SigRule) => {
    await sigRules.remove(r.id);
    await logAudit(me!.id, 'o365.signature.rule.delete', tenant.name);
  };

  return (
    <div className="stack">
      <div className="card card-pad small muted">
        {t(
          'Les règles sont lues de haut en bas : la première qui concerne la personne (et le type de message) gagne. Placez les règles précises (une personne, un groupe) avant les règles générales (tout le monde).',
          'Rules are read top to bottom: the first one that includes the person (and the message type) wins. Put specific rules (one person, one group) above general ones (everyone).',
        )}
      </div>

      <div className="row row-wrap">
        <button className="btn" onClick={validate}>
          <ShieldCheck size={16} /> {t('Valider les règles', 'Check the rules')}
        </button>
        <span className="small muted">{t('Vérifie les erreurs et les règles qui se contredisent.', 'Looks for errors and rules that contradict each other.')}</span>
      </div>
      {issues && (
        <div className={`card card-pad stack sig-check ${errors ? 'err' : warns ? 'warn' : 'ok'}`}>
          <strong>
            {!issues.length
              ? t('✔ Tout est en ordre : aucune erreur, aucune contradiction.', '✔ All good: no errors, no contradictions.')
              : t(`${errors} erreur(s), ${warns} avertissement(s), ${issues.length - errors - warns} remarque(s)`, `${errors} error(s), ${warns} warning(s), ${issues.length - errors - warns} note(s)`)}
          </strong>
          {issues.map((i, k) => (
            <div key={k} className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
              <span className={`badge ${i.level === 'error' ? 'badge-err' : i.level === 'warn' ? 'badge-warn' : ''}`}>{i.level === 'error' ? t('Erreur', 'Error') : i.level === 'warn' ? t('Attention', 'Warning') : t('Info', 'Info')}</span>
              <span className="small">{t(i.fr, i.en)}</span>
            </div>
          ))}
          <div>
            <button className="btn btn-ghost btn-sm" onClick={() => setIssues(null)}>
              {t('Fermer', 'Close')}
            </button>
          </div>
        </div>
      )}

      {rules.length ? (
        rules.map((r, i) => (
          <div key={r.id} className="card card-pad stack">
            <div className="row row-wrap">
              <span className="badge">{i + 1}</span>
              <label className="row small">
                <input type="checkbox" checked={r.enabled} onChange={(e) => patch(r, { enabled: e.target.checked })} /> {t('Active', 'Active')}
              </label>
              <label className="row small">
                {t('Signature', 'Signature')}
                <select className="select input-sm" value={r.templateId} onChange={(e) => patch(r, { templateId: e.target.value })}>
                  {templates.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                  {!templates.some((x) => x.id === r.templateId) && <option value={r.templateId}>{tenantTemplates.find((x) => x.id === r.templateId)?.name ?? t('(modèle supprimé)', '(deleted template)')}</option>}
                </select>
              </label>
              <label className="row small">
                {t('Pour', 'For')}
                <select className="select input-sm" value={r.appliesTo} onChange={(e) => patch(r, { appliesTo: e.target.value as SigApplies })}>
                  <option value="both">{t('Nouveaux messages et réponses', 'New messages and replies')}</option>
                  <option value="new">{t('Nouveaux messages seulement', 'New messages only')}</option>
                  <option value="reply">{t('Réponses et transferts seulement', 'Replies and forwards only')}</option>
                </select>
              </label>
              {!scoped && <DomainSelect value={r.domain} domains={allDomains} onChange={(d) => patch(r, { domain: d })} />}
              <label className="row small" title={t('Jamais appliquée automatiquement : la personne la choisit dans Outlook (bouton « Choisir une signature »).', 'Never applied automatically: the person picks it in Outlook (“Choose a signature” button).')}>
                <input type="checkbox" checked={!!r.optional} onChange={(e) => patch(r, { optional: e.target.checked })} /> {t('Au choix de la personne', 'Optional (person chooses)')}
              </label>
              <span className="spacer" />
              <button className="btn btn-ghost btn-icon btn-sm" disabled={i === 0} onClick={() => swap(i, -1)} title={t('Monter', 'Move up')}>
                <ArrowUp size={15} />
              </button>
              <button className="btn btn-ghost btn-icon btn-sm" disabled={i === rules.length - 1} onClick={() => swap(i, 1)} title={t('Descendre', 'Move down')}>
                <ArrowDown size={15} />
              </button>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => remove(r)} title={t('Supprimer', 'Delete')}>
                <Trash2 size={15} />
              </button>
            </div>
            <div className="row row-wrap">
              <span className="small muted">{t('S’applique à', 'Applies to')}</span>
              {r.targets.map((tg, j) => (
                <span key={j} className="sig-chip">
                  {targetLabel(tg, t)}
                  <button onClick={() => patch(r, { targets: r.targets.filter((_, k) => k !== j) })} title={t('Retirer', 'Remove')}>
                    <X size={12} />
                  </button>
                </span>
              ))}
              {!r.targets.length && <span className="badge badge-warn">{t('Personne', 'Nobody')}</span>}
              <AddTarget
                users={tabUsers.filter((u) => u.accountEnabled).map((u) => ({ id: u.id, label: u.displayName }))}
                groups={(groups.data ?? []).map((g) => ({ id: g.id, label: g.displayName }))}
                departments={departments}
                domains={domains}
                onAdd={(tg) => !r.targets.some((x) => sameTarget(x, tg)) && patch(r, { targets: [...r.targets, tg] })}
              />
            </div>
          </div>
        ))
      ) : (
        <div className="card">
          <Empty icon={<PenLine size={36} />} title={t('Aucune affectation', 'No assignments')} />
        </div>
      )}
      <div>
        <button className="btn btn-primary" onClick={add}>
          <Plus size={16} /> {t('Ajouter une règle', 'Add a rule')}
        </button>
      </div>
      {groups.error && <ErrorBox message={t('Groupes indisponibles : ', 'Groups unavailable: ') + groups.error} onRetry={groups.reload} />}

      <Tester tenant={tenant} users={tabUsers.filter((u) => u.accountEnabled)} />
    </div>
  );
}

const sameTarget = (a: SigTarget, b: SigTarget) => a.kind === b.kind && ('value' in a ? 'value' in b && a.value === b.value : true);

function targetLabel(tg: SigTarget, t: ReturnType<typeof useI18n>['t']) {
  switch (tg.kind) {
    case 'all':
      return t('Tout le monde', 'Everyone');
    case 'group':
      return `${t('Groupe', 'Group')} : ${tg.label}`;
    case 'user':
      return `${t('Personne', 'Person')} : ${tg.label}`;
    case 'department':
      return `${t('Département', 'Department')} : ${tg.label}`;
    case 'domain':
      return `${t('Domaine', 'Domain')} : @${tg.value}`;
  }
}

function AddTarget({
  users,
  groups,
  departments,
  domains,
  onAdd,
}: {
  users: { id: string; label: string }[];
  groups: { id: string; label: string }[];
  departments: string[];
  domains: string[];
  onAdd: (t: SigTarget) => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState('');
  const options = kind === 'user' ? users : kind === 'group' ? groups : kind === 'department' ? departments.map((d) => ({ id: d, label: d })) : kind === 'domain' ? domains.map((d) => ({ id: d, label: '@' + d })) : [];
  return (
    <>
      <select className="select input-sm" value={kind} onChange={(e) => (e.target.value === 'all' ? (onAdd({ kind: 'all' }), setKind('')) : setKind(e.target.value))}>
        <option value="">{t('+ Ajouter…', '+ Add…')}</option>
        <option value="all">{t('Tout le monde', 'Everyone')}</option>
        <option value="group">{t('Un groupe', 'A group')}</option>
        <option value="department">{t('Un département', 'A department')}</option>
        <option value="domain">{t('Un domaine de courriel (@…)', 'An e-mail domain (@…)')}</option>
        <option value="user">{t('Une personne', 'A person')}</option>
      </select>
      {kind && kind !== 'all' && (
        <select
          className="select input-sm"
          value=""
          autoFocus
          onChange={(e) => {
            const o = options.find((x) => x.id === e.target.value);
            if (o) onAdd({ kind: kind as 'group' | 'user' | 'department' | 'domain', value: o.id, label: o.label });
            setKind('');
          }}
        >
          <option value="">{t('Choisir…', 'Choose…')}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

/** "Which signature does this person get?" — asks the same code path the add-in uses. */
function Tester({ tenant, users }: { tenant: O365Tenant; users: { id: string; displayName: string }[] }) {
  const { t } = useI18n();
  const [uidSel, setUid] = useState('');
  const [out, setOut] = useState<{ n: SigPreview; r: SigPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = async (id: string) => {
    setUid(id);
    setOut(null);
    setErr('');
    if (!id) return;
    setBusy(true);
    try {
      const [n, r] = await Promise.all([o365.sigPreview(tenant.id, id, 'new'), o365.sigPreview(tenant.id, id, 'reply')]);
      setOut({ n, r });
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card card-pad stack">
      <strong>{t('Tester une personne', 'Test a person')}</strong>
      <div className="small muted">{t('Montre la signature que cette personne recevrait maintenant, avec ses vraies données et ses vrais groupes.', 'Shows the signature this person would get right now, with their real data and groups.')}</div>
      <select className="select" value={uidSel} onChange={(e) => run(e.target.value)} style={{ maxWidth: 320 }}>
        <option value="">{t('Choisir une personne…', 'Choose a person…')}</option>
        {[...users]
          .sort((a, b) => a.displayName.localeCompare(b.displayName))
          .map((u) => (
            <option key={u.id} value={u.id}>
              {u.displayName}
            </option>
          ))}
      </select>
      {busy && <div className="muted small">{t('Calcul…', 'Working…')}</div>}
      {err && <div className="badge badge-err" style={{ whiteSpace: 'normal' }}>{err}</div>}
      {out && (
        <>
          {(out.n.groupsError || out.r.groupsError) && (
            <div className="badge badge-warn" style={{ whiteSpace: 'normal' }}>
              {t('Les groupes de cette personne n’ont pas pu être lus (permission Graph « GroupMember.Read.All » manquante ?) : seules les règles « tout le monde », « personne » et « département » ont été évaluées. ', 'This person’s groups could not be read (missing Graph permission “GroupMember.Read.All”?): only “everyone”, “person” and “department” rules were evaluated. ')}
              {out.n.groupsError}
            </div>
          )}
          <div className="sig-two">
            <div className="stack">
              <span className="small muted">{t('Nouveau message', 'New message')} — <strong>{out.n.templateName ?? t('aucune signature', 'no signature')}</strong></span>
              <SignatureHtml html={out.n.html} empty={t('Aucune règle ne s’applique.', 'No rule applies.')} />
            </div>
            <div className="stack">
              <span className="small muted">{t('Réponse / transfert', 'Reply / forward')} — <strong>{out.r.templateName ?? t('aucune signature', 'no signature')}</strong></span>
              <SignatureHtml html={out.r.html} empty={t('Aucune règle ne s’applique.', 'No rule applies.')} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
