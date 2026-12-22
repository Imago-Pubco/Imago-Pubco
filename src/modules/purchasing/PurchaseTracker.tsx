import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ClipboardList, Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Empty } from '@/components/ui';
import { ensureEstimatingSeeded, estClients, estimates, materials } from '@/modules/estimating/stores';
import { useEstSettings } from '@/modules/estimating/ui';
import { estimateFile } from '@/modules/workorders/fromEstimate';
import { linkOf, purchaseRows, type PurchaseRow } from '@/modules/workorders/purchaseRows';
import { changeWorkOrder, workOrders } from '@/modules/workorders/stores';
import { WO_STATUS_LABEL, type PurchaseLine, type WorkOrder } from '@/modules/workorders/types';
import { purchaseOrders, requisitions, type PurchaseOrder, type Requisition } from './store';

export type Stage = 'todo' | 'requested' | 'ordered' | 'received';
export interface Row extends PurchaseRow {
  wo: WorkOrder;
  req?: Requisition;
  po?: PurchaseOrder;
  ordered: boolean;
  received: boolean;
  /** Quantity of the project (its first item), as the production file shows it. */
  projectQty: number;
  stage: Stage;
}

const KINDS: [string, string, string][] = [['material', 'Matériau', 'Material'], ['packaging', 'Emballage', 'Packaging'], ['tooling', 'Matrice', 'Die'], ['subcontract', 'Sous-traitance', 'Subcontract'], ['other', 'Autre', 'Other']];
const STAGES: [Stage, string, string][] = [['todo', 'À demander', 'To request'], ['requested', 'Demandé', 'Requested'], ['ordered', 'Commandé', 'Ordered'], ['received', 'Reçu', 'Received']];

/** A value typed in a cell: kept while typing, saved when the cell is left. */
function Typed({ value, onSave, type = 'text', disabled, label }: { value: string; onSave: (v: string) => void; type?: 'text' | 'date'; disabled?: boolean; label: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input className="input pt-in" type={type} value={v} disabled={disabled} aria-label={label} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />;
}

/**
 * Every line to buy of every production file, with where it stands (to request, requested, ordered, received). Shared by the
 * purchasing follow-up and the purchasing dashboard so both always show the same numbers.
 */
export function usePurchaseRows() {
  const { rows: wos } = useCollection(workOrders);
  const { rows: ests } = useCollection(estimates);
  const { rows: mats } = useCollection(materials);
  const { rows: clients } = useCollection(estClients);
  const { rows: reqs } = useCollection(requisitions);
  const { rows: pos } = useCollection(purchaseOrders);
  const settings = useEstSettings();
  useEffect(() => {
    void ensureEstimatingSeeded();
  }, []);
  const all = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const wo of wos) {
      if (wo.status === 'cancelled') continue;
      const est = ests.find((e) => e.id === wo.estimateId);
      const file = est ? estimateFile(est, { materials: mats, settings, clients }) : null;
      const state = wo.fileState ?? { printed: [], done: [], ordered: [] };
      for (const r of purchaseRows(file ? file.items.flatMap((i) => i.buys) : [], wo.purchaseForm)) {
        const { req, po } = linkOf(r, wo.id, state.requisitionIds ?? [], reqs, pos);
        const received = r.got || po?.status === 'received';
        const ordered = state.ordered.includes(r.key) || !!po;
        out.push({ ...r, wo, req, po, ordered, received, projectQty: file?.items[0]?.qty ?? wo.quantity, stage: received ? 'received' : ordered ? 'ordered' : req ? 'requested' : 'todo' });
      }
    }
    return out.sort((a, b) => a.wo.no.localeCompare(b.wo.no));
  }, [wos, ests, mats, clients, settings, reqs, pos]);

  return { wos, all, reqs, pos };
}

/**
 * Purchasing follow-up: the purchasing form of every production file in one table. It reads and writes the same data as the
 * "Réquisitions et achats" card of each file (typed values, ordered, received), and shows where each line stands in the
 * requisitions and purchase orders, so what is changed here is changed in the file and the other way round.
 */
export function PurchaseTracker() {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { user, can } = useAuth();
  const me = user?.id ?? 'system';
  const canEdit = can('workorders.manage') || can('workorders.work');
  const { wos, all } = usePurchaseRows();

  const [q, setQ] = useState('');
  const [project, setProject] = useState('');
  const [kind, setKind] = useState('');
  const [supplier, setSupplier] = useState('');
  const [stage, setStage] = useState('');
  const tableRef = useRef<HTMLDivElement>(null);
  /** Projects opened in the list (the arrow at the start of the row). */
  const [open, setOpen] = useState<string[]>([]);
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  /** Click on a project: the table shows that project only (click again for all projects). */
  const clearLines = () => { setQ(''); setKind(''); setSupplier(''); setStage(''); };
  const back = () => { setProject(''); clearLines(); };
  const pick = (id: string) => {
    clearLines();
    setProject((p) => (p === id ? '' : id));
    window.setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };


  /** Every production file with what there is to buy for it and where that stands. */
  const list = useMemo(
    () =>
      wos
        .filter((w) => w.status !== 'cancelled')
        .map((wo) => {
          const mine = all.filter((r) => r.wo.id === wo.id);
          const n = (st: Stage) => mine.filter((r) => r.stage === st).length;
          return { wo, lines: mine.length, budget: mine.reduce((a, r) => a + r.budget, 0), todo: n('todo'), requested: n('requested'), ordered: n('ordered'), received: n('received') };
        })
        .sort((a, b) => b.wo.no.localeCompare(a.wo.no)),
    [wos, all],
  );
  const shown = useMemo(() => {
    const s = q.toLowerCase();
    return list.filter((p) => !s || [p.wo.no, p.wo.project, p.wo.customer].some((v) => (v ?? '').toLowerCase().includes(s)));
  }, [list, q]);
  const suppliers = useMemo(() => [...new Set(all.map((r) => r.supplier.trim()).filter(Boolean))].sort(), [all]);
  const rows = useMemo(() => {
    const s = q.toLowerCase();
    return all
      .filter((r) => !s || [r.product, r.code, r.supplier, r.wo.no, r.wo.project, r.wo.customer, r.req?.no, r.po?.no, r.line.po].some((v) => (v ?? '').toLowerCase().includes(s)))
      .filter((r) => !project || r.wo.id === project)
      .filter((r) => !kind || r.kind === kind)
      .filter((r) => !supplier || (supplier === '__none' ? !r.supplier.trim() : r.supplier.trim() === supplier))
      .filter((r) => !stage || r.stage === stage);
  }, [all, q, project, kind, supplier, stage]);
  /** The project picked: its header (customer, delivery, PO, certification) shows above its lines. */
  const proj = project ? all.find((r) => r.wo.id === project) : undefined;

  const save = (wo: WorkOrder, key: string, patch: Partial<PurchaseLine>) => {
    const form = wo.purchaseForm ?? {};
    void changeWorkOrder(wo, { purchaseForm: { ...form, lines: { ...(form.lines ?? {}), [key]: { ...(form.lines?.[key] ?? {}), ...patch } } } }, me);
  };
  const saveForm = (wo: WorkOrder, patch: Partial<NonNullable<WorkOrder['purchaseForm']>>) => void changeWorkOrder(wo, { purchaseForm: { ...(wo.purchaseForm ?? {}), ...patch } }, me);
  const setOrdered = (wo: WorkOrder, key: string) => {
    const state = wo.fileState ?? { printed: [], done: [], ordered: [] };
    void changeWorkOrder(wo, { fileState: { ...state, ordered: state.ordered.includes(key) ? state.ordered.filter((k) => k !== key) : [...state.ordered, key] } }, me);
  };
  const setGot = (r: Row, on: boolean) => save(r.wo, r.key, on ? { got: true, ...(r.line.received ? {} : { received: new Date().toISOString().slice(0, 10) }) } : { got: false });

  /** Columns that fit the screen with no sideways scroll. */
  const cols = [
    { k: 'mat', w: 12, fr: 'Matériaux', en: 'Materials', cls: '' },
    { k: 'kind', w: 7.5, fr: 'Type', en: 'Type', cls: '' },
    { k: 'code', w: 8, fr: 'Code de produit', en: 'Product code', cls: '' },
    { k: 'sup', w: 9.5, fr: 'Fournisseur', en: 'Supplier', cls: '' },
    { k: 'qty', w: 5, fr: 'Qté', en: 'Qty', cls: 'num' },
    { k: 'bud', w: 8.5, fr: 'Budget $', en: 'Budget $', cls: 'num' },
    { k: 'need', w: 11, fr: 'Date requise', en: 'Date needed', cls: '' },
    { k: 'req', w: 8, fr: 'Réquisition', en: 'Requisition', cls: '' },
    { k: 'po', w: 8, fr: '# Bon d’achat', en: '# Purchase order', cls: '' },
    { k: 'rec', w: 11, fr: 'Date de réception', en: 'Date received', cls: '' },
    { k: 'ord', w: 6.5, fr: 'Commandé', en: 'Ordered', cls: 'c' },
    { k: 'got', w: 5, fr: 'Reçu', en: 'Received', cls: 'c' },
  ];
  const total = cols.reduce((n, c) => n + c.w, 0);
  /** The purchasing lines of a project, as one editable table. */
  const lineTable = (rs: Row[]) => (
    <div className="table-wrap">
      <table className="table pt-table">
        <colgroup>{cols.map((c) => <col key={c.k} style={{ width: `${(c.w / total) * 100}%` }} />)}</colgroup>
        <thead>
          <tr>
            {cols.map((c) => <th key={c.k} className={c.cls}>{t(c.fr, c.en)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rs.map((r) => (
            <tr key={`${r.wo.id}:${r.key}`} className={`pt-${r.stage}`}>
          <td className="pt-mat">{r.product}</td>
          <td><span className={`pt-kind ${r.kind}`}>{t(...((KINDS.find((k) => k[0] === r.kind) ?? KINDS[4])!.slice(1) as [string, string]))}</span></td>
          <td><Typed value={r.code} onSave={(v) => save(r.wo, r.key, { code: v })} disabled={!canEdit} label={t('Code de produit', 'Product code')} /></td>
          <td><Typed value={r.supplier} onSave={(v) => save(r.wo, r.key, { supplier: v })} disabled={!canEdit} label={t('Fournisseur', 'Supplier')} /></td>
          <td className="num"><Typed value={r.line.qty !== undefined ? r.line.qty : r.est?.qty ? fmtNum(r.est.qty) : ''} onSave={(v) => save(r.wo, r.key, { qty: v })} disabled={!canEdit} label={t('Quantité', 'Quantity')} /></td>
          <td className="num"><Typed value={r.line.budget !== undefined ? r.line.budget : r.est?.budget ? r.est.budget.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''} onSave={(v) => save(r.wo, r.key, { budget: v })} disabled={!canEdit} label={t('Budget', 'Budget')} /></td>
          <td><Typed type="date" value={r.line.needBy ?? ''} onSave={(v) => save(r.wo, r.key, { needBy: v })} disabled={!canEdit} label={t('Date requise', 'Date needed')} /></td>
          <td className="pt-link">{r.req ? <Link to={`/purchasing/requisitions?open=${r.req.id}`} title={t('Ouvrir la réquisition', 'Open the requisition')}>{r.req.no}</Link> : <span className="faint">{t('Non demandé', 'Not requested')}</span>}</td>
          <td><Typed value={r.line.po !== undefined ? r.line.po : (r.po?.no ?? '')} onSave={(v) => save(r.wo, r.key, { po: v })} disabled={!canEdit} label={t('Bon d’achat', 'Purchase order')} /></td>
          <td><Typed type="date" value={r.line.received ?? ''} onSave={(v) => save(r.wo, r.key, { received: v })} disabled={!canEdit} label={t('Date de réception', 'Date received')} /></td>
          <td className="c"><input type="checkbox" className="pt-box" aria-label={`${t('Commandé', 'Ordered')} — ${r.product}`} checked={r.ordered} disabled={!canEdit || !!r.po} title={r.po ? t('Commandé : une commande d’achat existe', 'Ordered: a purchase order exists') : undefined} onChange={() => setOrdered(r.wo, r.key)} /></td>
          <td className="c"><input type="checkbox" className="pt-box" aria-label={`${t('Reçu', 'Received')} — ${r.product}`} checked={r.received} disabled={!canEdit || (r.po?.status === 'received' && !r.got)} title={r.po?.status === 'received' ? t('Reçu : la commande d’achat est reçue', 'Received: the purchase order is received') : undefined} onChange={(e) => setGot(r, e.target.checked)} /></td>
            </tr>
          ))}
          {!rs.length && <tr><td colSpan={cols.length} className="faint">{t('Rien à acheter pour ce projet.', 'Nothing to buy for this project.')}</td></tr>}
        </tbody>
      </table>
    </div>
  );
  /** Customer, delivery, PO and certification of a project, as in its production file. */
  const projectHead = (wo: WorkOrder, qty: number, extra?: ReactNode) => (
    <div className="pt-head">
      <div><span>{t('# Dossier', '# File')}</span><b>{wo.docket?.bcNo || wo.no}</b></div>
      <div className="grow"><span>{t('Nom du projet', 'Project name')}</span><b>{wo.project}</b></div>
      <div><span>{t('Qté du projet', 'Project qty')}</span><b>{fmtNum(qty)}</b></div>
      <div className="grow"><span>{t('Client', 'Customer')}</span><b>{wo.customer}</b></div>
      <div><span>{t('Date de livraison', 'Delivery date')}</span><b>{wo.dueDate || '—'}</b></div>
      <div><span>PO</span><Typed value={wo.purchaseForm?.po ?? ''} onSave={(v) => saveForm(wo, { po: v })} disabled={!canEdit} label="PO" /></div>
      <div className="pt-cert">
        {([['fsc', 'FSC'], ['mixed', t('Mixte', 'Mixed')], ['recycled', t('Recyclé', 'Recycled')]] as const).map(([k, label]) => (
          <label key={k}><input type="checkbox" className="pt-box" checked={!!wo.purchaseForm?.[k]} disabled={!canEdit} onChange={(e) => saveForm(wo, { [k]: e.target.checked })} /> {label}</label>
        ))}
      </div>
      {extra}
    </div>
  );

  const budget = rows.reduce((s, r) => s + r.budget, 0);
  const count = (s: Stage) => rows.filter((r) => r.stage === s).length;
  const doneShare = rows.length ? Math.round((rows.filter((r) => r.stage !== 'todo').length / rows.length) * 100) : 0;

  return (
    <>
      <div className="pt-kpis">
        <div><span>{t('Lignes', 'Lines')}</span><b>{rows.length}</b></div>
        <div><span>{t('Budget', 'Budget')}</span><b>{fmtMoney(budget)}</b></div>
        {STAGES.map(([k, fr, en]) => <div key={k} className={`pt-k-${k}`}><span>{t(fr, en)}</span><b>{count(k)}</b></div>)}
        <div className="pt-bar" title={t(`${doneShare} % des lignes sont demandées, commandées ou reçues`, `${doneShare}% of the lines are requested, ordered or received`)}><span>{t('Avancement', 'Progress')}</span><i><u style={{ width: `${doneShare}%` }} /></i></div>
      </div>
      {!project && (
      <div className="card pt-list">
        <div className="pt-list-head">
          <b>{t('Projets', 'Projects')}</b>
          <span className="faint small">{t(`${shown.length} dossier(s) de production · clique un projet pour voir ses achats`, `${shown.length} production file(s) · click a project to see its purchasing`)}</span>
          <span style={{ position: 'relative', marginLeft: 'auto', width: 260 }}>
            <Search size={16} style={{ position: 'absolute', left: 10, top: 9, color: 'var(--text-3)' }} />
            <input className="input" style={{ paddingLeft: 34, height: 34 }} placeholder={t('Chercher un projet, un client…', 'Find a project, a customer…')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Chercher un projet', 'Find a project')} />
          </span>
        </div>
        <div className="pt-list-scroll">
          <table className="table pt-list-table">
            <thead>
              <tr>
                <th>{t('Dossier', 'File')}</th>
                <th>{t('Projet', 'Project')}</th>
                <th>{t('Client', 'Customer')}</th>
                <th>{t('Livraison', 'Delivery')}</th>
                <th>{t('Statut', 'Status')}</th>
                <th className="num">{t('Lignes', 'Lines')}</th>
                <th className="num">{t('Budget', 'Budget')}</th>
                <th>{t('À demander', 'To request')}</th>
                <th>{t('Demandé', 'Requested')}</th>
                <th>{t('Commandé', 'Ordered')}</th>
                <th>{t('Reçu', 'Received')}</th>
                <th>{t('Avancement', 'Progress')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const isOpen = open.includes(p.wo.id);
                const done = p.lines ? Math.round(((p.lines - p.todo) / p.lines) * 100) : 0;
                const recv = p.lines ? Math.round((p.received / p.lines) * 100) : 0;
                return (
                  <Fragment key={p.wo.id}>
                  <tr className={`pt-row${isOpen ? ' on' : ''}`}>
                    <td className="pt-first">
                      <button type="button" className={`pt-chev${isOpen ? ' open' : ''}`} aria-expanded={isOpen} aria-label={`${isOpen ? t('Replier', 'Collapse') : t('Voir les achats de', 'See the purchasing of')} ${p.wo.no}`} title={isOpen ? t('Replier les achats', 'Collapse the purchasing') : t('Voir les achats du projet', 'See the purchasing of the project')} onClick={() => toggle(p.wo.id)}><ChevronDown size={16} aria-hidden="true" /></button>
                      <button type="button" className="pt-wo" title={t('Ouvrir seul, avec ses filtres', 'Open alone, with its filters')} onClick={() => pick(p.wo.id)}>{p.wo.no}</button>
                    </td>
                    <td className="pt-ln">{p.wo.project}</td>
                    <td className="pt-ln">{p.wo.customer}</td>
                    <td>{p.wo.dueDate || '—'}</td>
                    <td><span className="pt-st">{t(WO_STATUS_LABEL[p.wo.status].fr, WO_STATUS_LABEL[p.wo.status].en)}</span></td>
                    <td className="num">{p.lines}</td>
                    <td className="num">{fmtMoney(p.budget)}</td>
                    <td className={p.todo ? 'pt-n todo' : 'pt-n'}>{p.todo}</td>
                    <td className="pt-n req">{p.requested}</td>
                    <td className="pt-n ord">{p.ordered}</td>
                    <td className="pt-n rec">{p.received}</td>
                    <td><span className="pt-mini" title={t(`${done} % demandé ou plus loin · ${recv} % reçu`, `${done}% requested or further · ${recv}% received`)}><i style={{ width: `${done}%` }} /><u style={{ width: `${recv}%` }} /></span></td>
                  </tr>
                  {isOpen && (
                    <tr className="pt-expand">
                      <td colSpan={12}>
                        <div className="pt-expand-in">
                          {projectHead(p.wo, all.find((r) => r.wo.id === p.wo.id)?.projectQty ?? p.wo.quantity)}
                          {lineTable(all.filter((r) => r.wo.id === p.wo.id))}
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
              {!shown.length && <tr><td colSpan={12} className="faint">{t('Aucun dossier de production.', 'No production files.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      )}
      {project && (
      <>
      <div className="row row-wrap req-filters" style={{ marginBottom: 16, gap: 10, alignItems: 'flex-end' }}>
        <label className="field req-f" style={{ maxWidth: 260 }}>{t('Recherche', 'Search')}
          <span style={{ position: 'relative', display: 'block' }}>
            <Search size={16} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
            <input className="input" style={{ paddingLeft: 34 }} placeholder={t('Matériau, no, fournisseur…', 'Material, no., supplier…')} value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </label>
        <label className="field req-f req-f-sm">{t('Type', 'Type')}
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t('Tous', 'All')}</option>
            {KINDS.map((k) => <option key={k[0]} value={k[0]}>{t(k[1], k[2])}</option>)}
          </select>
        </label>
        <label className="field req-f">{t('Fournisseur', 'Supplier')}
          <select className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">{t('Tous les fournisseurs', 'All suppliers')}</option>
            <option value="__none">{t('Sans fournisseur', 'No supplier')}</option>
            {suppliers.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="field req-f req-f-sm">{t('Étape', 'Stage')}
          <select className="input" value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">{t('Toutes', 'All')}</option>
            {STAGES.map(([k, fr, en]) => <option key={k} value={k}>{t(fr, en)}</option>)}
          </select>
        </label>
        {!!(q || kind || supplier || stage) && <button className="btn btn-sm" onClick={() => { setQ(''); setKind(''); setSupplier(''); setStage(''); }}>{t('Effacer les filtres', 'Clear filters')}</button>}
      </div>
      {proj && (
        <div className="card pt-head-card">
          {projectHead(proj.wo, proj.projectQty, <button type="button" className="btn btn-sm" onClick={() => back()}>{t('← Retour à la liste des projets', '← Back to the project list')}</button>)}
        </div>
      )}
      <div className="card" ref={tableRef}>
        {rows.length ? (
          lineTable(rows)
        ) : (
          <Empty icon={<ClipboardList size={36} />} title={(q || kind || supplier || stage) ? t('Aucune ligne ne correspond aux filtres', 'No line matches the filters') : t('Aucun achat à suivre : les dossiers de production n’ont rien à acheter.', 'Nothing to follow: no production file has anything to buy.')} />
        )}
      </div>
      <p className="faint small" style={{ marginTop: 10 }}>
        {t('Ce tableau est le même formulaire que « Réquisitions et achats » de chaque dossier de production : ce qui est changé ici l’est aussi dans le dossier.', 'This table is the same form as "Requisitions & purchasing" in each production file: what is changed here is changed in the file too.')}
        {!canEdit && ` ${t('Lecture seule : il faut le droit de travailler sur les dossiers pour modifier.', 'Read only: you need the right to work on files to edit.')}`}
      </p>
      </>
      )}
    </>
  );
}
