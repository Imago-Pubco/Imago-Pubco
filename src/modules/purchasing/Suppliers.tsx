import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Building2, Mail, Phone, Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader } from '@/components/ui';
import { listBcVendors } from './bcVendors';
import { PO_STATUS, linesTotal, purchaseOrders, supplierProfiles, type SupplierProfile } from './store';
import { dayOf, ensureProcurementSeeded, supplierKey, supplierStats, type SupplierStats } from './procurement';
import { CommitInput, Kpi, Meter, SortTh, cmp, useSort } from './procurementUi';
import { ensurePurchasingSeeded } from './store';

type Key = 'name' | 'open' | 'late' | 'onTime' | 'lead' | 'spent' | 'last';

/** Suppliers: who they are, how well they deliver, what is bought from them. The Business Central vendors are all listed. */
export function Suppliers() {
  const { t, fmtDate, fmtMoney } = useI18n();
  const { user, can } = useAuth();
  const canEdit = can('purchasing.order');
  const { rows: pos } = useCollection(purchaseOrders);
  const { rows: profiles } = useCollection(supplierProfiles);
  const [bcNames, setBcNames] = useState<{ no: string; name: string }[]>([]);
  const [q, setQ] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const { sort, onSort } = useSort<Key>('spent', -1);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    void ensurePurchasingSeeded().then(ensureProcurementSeeded);
    void listBcVendors().then(setBcNames);
  }, []);

  const rows = useMemo(() => {
    const names = new Map<string, { name: string; bcNo?: string }>();
    for (const v of bcNames) names.set(v.name.trim().toLowerCase(), { name: v.name, bcNo: v.no });
    for (const p of profiles) if (!names.has(p.name.trim().toLowerCase())) names.set(p.name.trim().toLowerCase(), { name: p.name });
    for (const p of pos) if (p.supplier.trim() && !names.has(p.supplier.trim().toLowerCase())) names.set(p.supplier.trim().toLowerCase(), { name: p.supplier.trim() });
    return [...names.values()].map((n) => ({ ...n, st: supplierStats(n.name, pos, today), profile: profiles.find((p) => supplierKey(p.name) === supplierKey(n.name)) }));
  }, [bcNames, profiles, pos, today]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const f = rows.filter((r) => (!onlyActive || r.st.orders > 0) && (!s || `${r.name} ${r.bcNo ?? ''} ${r.profile?.contact ?? ''}`.toLowerCase().includes(s)));
    const val = (r: (typeof rows)[number]): string | number | undefined => {
      switch (sort.k) {
        case 'name': return r.name;
        case 'open': return r.st.open;
        case 'late': return r.st.late;
        case 'onTime': return r.st.onTime;
        case 'lead': return r.st.avgLead;
        case 'spent': return r.st.spent12m;
        default: return r.st.lastOrder;
      }
    };
    return f.sort((a, b) => cmp(val(a), val(b)) * sort.dir || cmp(a.name, b.name));
  }, [rows, q, onlyActive, sort]);

  const active = rows.filter((r) => r.st.orders > 0);
  const totalSpent = active.reduce((s, r) => s + r.st.spent12m, 0);
  const lateSup = active.filter((r) => r.st.late > 0);
  const judged = active.filter((r) => r.st.onTime !== undefined);
  const avgOnTime = judged.length ? Math.round(judged.reduce((s, r) => s + (r.st.onTime ?? 0), 0) / judged.length) : undefined;
  const top = [...active].sort((a, b) => b.st.spent12m - a.st.spent12m)[0];
  const topShare = top && totalSpent ? Math.round((top.st.spent12m / totalSpent) * 100) : 0;

  const tone = (p?: number) => (p === undefined ? 'accent' : p >= 90 ? 'ok' : p >= 70 ? 'warn' : 'bad');
  const sel = open ? rows.find((r) => supplierKey(r.name) === open) : undefined;

  return (
    <Page wide>
      <PageHeader eyebrow={t('Achats', 'Purchasing')} title={t('Fournisseurs', 'Suppliers')} subtitle={t('Qui livre bien, qui est en retard, combien on achète de chacun.', 'Who delivers well, who is late, how much is bought from each.')} />
      <div className="pcu-kpis">
        <Kpi hero label={t('Fournisseurs actifs', 'Active suppliers')} value={active.length} sub={`${rows.length} ${t('au total (Business Central inclus)', 'in all (Business Central included)')}`} />
        <Kpi label={t('Livré à temps', 'Delivered on time')} value={avgOnTime === undefined ? '—' : `${avgOnTime} %`} bad={avgOnTime !== undefined && avgOnTime < 80} sub={t('moyenne des commandes reçues', 'average of received orders')} />
        <Kpi label={t('Avec une commande en retard', 'With a late order')} value={lateSup.length} bad={lateSup.length > 0} sub={lateSup.length ? lateSup.map((r) => r.name).slice(0, 2).join(', ') : t('aucun retard', 'none late')} />
        <Kpi label={t('Achats des 12 derniers mois', 'Spend, last 12 months')} value={fmtMoney(totalSpent)} sub={top ? `${top.name} · ${topShare} %` : undefined} />
      </div>

      <div className="pcu-toolbar">
        <label className="search pcu-grow" style={{ position: 'relative' }}>
          <Search size={15} aria-hidden="true" style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 32 }} placeholder={t('Chercher un fournisseur…', 'Search a supplier…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <span className="pcu-chips" role="group">
          <button type="button" className={`pcu-chip${onlyActive ? ' on' : ''}`} onClick={() => setOnlyActive(true)} aria-pressed={onlyActive}>{t('Avec des commandes', 'With orders')}<b>{active.length}</b></button>
          <button type="button" className={`pcu-chip${!onlyActive ? ' on' : ''}`} onClick={() => setOnlyActive(false)} aria-pressed={!onlyActive}>{t('Tous', 'All')}<b>{rows.length}</b></button>
        </span>
      </div>

      <div className="card">
        {shown.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <SortTh k="name" sort={sort} onSort={onSort}>{t('Fournisseur', 'Supplier')}</SortTh>
                  <th>{t('Contact', 'Contact')}</th>
                  <SortTh k="open" sort={sort} onSort={onSort} num>{t('Ouvertes', 'Open')}</SortTh>
                  <SortTh k="late" sort={sort} onSort={onSort} num>{t('En retard', 'Late')}</SortTh>
                  <SortTh k="onTime" sort={sort} onSort={onSort}>{t('Livré à temps', 'On time')}</SortTh>
                  <SortTh k="lead" sort={sort} onSort={onSort} num>{t('Délai moyen', 'Avg. lead')}</SortTh>
                  <SortTh k="spent" sort={sort} onSort={onSort} num>{t('Achats 12 mois', 'Spend 12 mo')}</SortTh>
                  <SortTh k="last" sort={sort} onSort={onSort}>{t('Dernière commande', 'Last order')}</SortTh>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.name} className="pcu-row-link" onClick={() => setOpen(supplierKey(r.name))}>
                    <td><strong>{r.name}</strong>{r.bcNo && <span className="mono faint small"> · {r.bcNo}</span>}</td>
                    <td className="muted">{r.profile?.contact || '—'}</td>
                    <td className="num">{r.st.open || '—'}</td>
                    <td className="num">{r.st.late ? <span className="pcu-neg">{r.st.late}</span> : '—'}</td>
                    <td>{r.st.onTime === undefined ? <span className="faint">—</span> : <span className="pcu-cell"><Meter pct={r.st.onTime} tone={tone(r.st.onTime)} /> {r.st.onTime} %</span>}</td>
                    <td className="num">{r.st.avgLead === undefined ? '—' : `${r.st.avgLead} ${t('j', 'd')}`}{r.profile?.leadDays ? <span className="faint small"> / {r.profile.leadDays}</span> : null}</td>
                    <td className="num">{r.st.spent12m ? fmtMoney(r.st.spent12m) : '—'}</td>
                    <td className="muted">{r.st.lastOrder ? fmtDate(r.st.lastOrder) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={<Building2 size={36} />} title={t('Aucun fournisseur', 'No suppliers')}>{t('Aucun fournisseur ne correspond.', 'No supplier matches.')}</Empty>
        )}
      </div>
      <p className="faint small" style={{ marginTop: 8 }}>{t('« Délai moyen » : jours réels entre la commande et la livraison, suivis du délai habituel annoncé par le fournisseur. Les données de Business Central ne sont jamais modifiées.', '“Avg. lead”: actual days from order to delivery, then the supplier’s usual announced lead time. Business Central data is never modified.')}</p>

      {sel && <SupplierModal name={sel.name} bcNo={sel.bcNo} profile={sel.profile} st={sel.st} canEdit={canEdit} userId={user?.id} onClose={() => setOpen(null)} today={today} />}
    </Page>
  );
}

function SupplierModal({ name, bcNo, profile, st, canEdit, userId, onClose, today }: { name: string; bcNo?: string; profile?: SupplierProfile; st: SupplierStats; canEdit: boolean; userId?: string; onClose: () => void; today: string }) {
  const { t, fmtDate, fmtMoney } = useI18n();
  const { rows: pos } = useCollection(purchaseOrders);
  const id = supplierKey(name);
  const mine = pos.filter((p) => p.supplier.trim().toLowerCase() === name.trim().toLowerCase()).sort((a, b) => b.orderedAt.localeCompare(a.orderedAt));

  const save = async (patch: Partial<SupplierProfile>) => {
    if (!canEdit) return;
    const cur = (await supplierProfiles.list()).find((p) => p.id === id);
    if (cur) await supplierProfiles.update(id, patch);
    else await supplierProfiles.insert({ id, name, contact: '', email: '', phone: '', terms: '', notes: '', ...patch });
    if (userId) await logAudit(userId, 'purchasing.supplier.update', name);
  };

  const items = useMemo(() => {
    const m = new Map<string, { code: string; description: string; unit: string; qty: number; last: number; lastAt: string; min: number; max: number }>();
    for (const p of mine) {
      if (p.status === 'cancelled') continue;
      for (const l of p.lines) {
        const k = (l.code || l.description).toLowerCase();
        const cur = m.get(k);
        const price = Number(l.unitPrice) || 0;
        if (!cur) m.set(k, { code: l.code ?? '', description: l.description, unit: l.unit, qty: Number(l.qty) || 0, last: price, lastAt: p.orderedAt, min: price, max: price });
        else {
          cur.qty += Number(l.qty) || 0;
          cur.min = Math.min(cur.min, price);
          cur.max = Math.max(cur.max, price);
          if (p.orderedAt > cur.lastAt) { cur.last = price; cur.lastAt = p.orderedAt; }
        }
      }
    }
    return [...m.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }, [mine]);

  const tone = st.onTime === undefined ? 'accent' : st.onTime >= 90 ? 'ok' : st.onTime >= 70 ? 'warn' : 'bad';
  const field = (label: string, key: keyof SupplierProfile, type: 'text' | 'email' | 'tel' | 'number' = 'text') => (
    <label className="field"><span>{label}</span>
      <CommitInput type={type} label={label} value={profile?.[key] as string | number | undefined} disabled={!canEdit}
        onCommit={(v) => void save({ [key]: type === 'number' ? (v === '' ? undefined : Number(v)) : v } as Partial<SupplierProfile>)} />
    </label>
  );

  return (
    <Modal open onClose={onClose} wide title={name} footer={<button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>}>
      {bcNo && <p className="faint small" style={{ margin: '-4px 0 12px' }}>{t('Fournisseur Business Central', 'Business Central vendor')} <span className="mono">{bcNo}</span></p>}
      {st.late > 0 && <div className="pcu-banner bad"><AlertTriangle size={16} /><span className="pcu-grow">{t(`${st.late} commande(s) en retard chez ce fournisseur.`, `${st.late} late order(s) with this supplier.`)}</span>
        {profile?.email && <a className="btn btn-sm" href={`mailto:${profile.email}?subject=${encodeURIComponent(t('Suivi de nos commandes', 'Follow-up on our orders'))}`}><Mail size={14} /> {t('Relancer', 'Chase')}</a>}</div>}
      <div className="pcu-stats">
        <div className="pcu-stat"><span>{t('Livré à temps', 'On time')}</span><strong>{st.onTime === undefined ? '—' : `${st.onTime} %`}</strong><Meter pct={st.onTime ?? 0} tone={tone} /></div>
        <div className="pcu-stat"><span>{t('Délai moyen', 'Avg. lead')}</span><strong>{st.avgLead === undefined ? '—' : `${st.avgLead} ${t('j', 'd')}`}</strong></div>
        <div className="pcu-stat"><span>{t('Achats 12 mois', 'Spend 12 mo')}</span><strong>{fmtMoney(st.spent12m)}</strong></div>
        <div className="pcu-stat"><span>{t('Reste à recevoir', 'Still to receive')}</span><strong>{fmtMoney(st.openValue)}</strong></div>
      </div>

      <div className="pcu-block">
        <h3>{t('Fiche', 'Profile')} <span className="faint small" style={{ fontWeight: 400 }}>{canEdit ? t('· enregistrée automatiquement', '· saved automatically') : t('· lecture seule', '· read only')}</span></h3>
        <div className="pcu-two">
          {field(t('Personne-ressource', 'Contact person'), 'contact')}
          {field(t('Courriel', 'Email'), 'email', 'email')}
          {field(t('Téléphone', 'Phone'), 'phone', 'tel')}
          {field(t('Délai habituel (jours)', 'Usual lead time (days)'), 'leadDays', 'number')}
          {field(t('Conditions de paiement', 'Payment terms'), 'terms')}
          {field(t('Notes', 'Notes'), 'notes')}
        </div>
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          {profile?.email && <a className="btn btn-sm" href={`mailto:${profile.email}`}><Mail size={14} /> {profile.email}</a>}
          {profile?.phone && <a className="btn btn-sm" href={`tel:${profile.phone.replace(/\s/g, '')}`}><Phone size={14} /> {profile.phone}</a>}
        </div>
      </div>

      <div className="pcu-block">
        <h3>{t('Ce qu’on achète chez eux', 'What we buy from them')}</h3>
        {items.length ? (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>{t('Code', 'Code')}</th><th>{t('Article', 'Item')}</th><th className="num">{t('Qté achetée', 'Qty bought')}</th><th className="num">{t('Dernier prix', 'Last price')}</th><th className="num">{t('Écart de prix', 'Price range')}</th><th>{t('Le', 'On')}</th></tr></thead>
            <tbody>{items.map((i) => (
              <tr key={i.code + i.description}><td className="mono">{i.code}</td><td>{i.description}</td><td className="num">{i.qty} {i.unit}</td><td className="num">{fmtMoney(i.last)}</td>
                <td className="num">{i.max > i.min ? `${fmtMoney(i.min)} – ${fmtMoney(i.max)}` : '—'}</td><td className="muted">{fmtDate(i.lastAt)}</td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="pcu-empty-note">{t('Aucun achat enregistré.', 'No purchase recorded.')}</p>}
      </div>

      <div className="pcu-block">
        <h3>{t('Commandes', 'Orders')}</h3>
        {mine.length ? (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>No</th><th>{t('Commandée le', 'Ordered')}</th><th>{t('Prévue', 'Expected')}</th><th>{t('Reçue le', 'Received')}</th><th>{t('État', 'Status')}</th><th className="num">{t('Montant', 'Amount')}</th></tr></thead>
            <tbody>{mine.map((p) => {
              const late = p.status === 'open' && dayOf(p.expectedAt) < today;
              const lateDays = p.receivedAt ? Math.round((new Date(dayOf(p.receivedAt)).getTime() - new Date(dayOf(p.expectedAt)).getTime()) / 864e5) : 0;
              return (
                <tr key={p.id}><td className="mono">{p.no}</td><td className="muted">{fmtDate(p.orderedAt)}</td>
                  <td className="muted">{fmtDate(p.expectedAt)}{late && <span className="badge badge-err" style={{ marginLeft: 6 }}>{t('En retard', 'Late')}</span>}</td>
                  <td className="muted">{p.receivedAt ? fmtDate(p.receivedAt) : '—'}{lateDays > 0 && <span className="pcu-neg small"> +{lateDays} {t('j', 'd')}</span>}</td>
                  <td><span className={`badge ${p.status === 'received' ? 'badge-ok' : p.status === 'cancelled' ? 'badge-err' : 'badge-info'}`}>{t(PO_STATUS.find((s) => s.key === p.status)!.label)}</span></td>
                  <td className="num">{fmtMoney(linesTotal(p.lines))}</td></tr>
              );
            })}</tbody>
          </table></div>
        ) : <p className="pcu-empty-note">{t('Aucune commande.', 'No orders.')}</p>}
      </div>
    </Modal>
  );
}
