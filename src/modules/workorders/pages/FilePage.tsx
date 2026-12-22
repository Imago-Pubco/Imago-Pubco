import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronDown, ChevronRight, Flag, GripVertical, ClipboardList, Coins, Eye, FolderOpen, Handshake, HandCoins, Plus, Printer, RefreshCw, Search, SquarePen, Star, X } from 'lucide-react';
import { uid, useCollection } from '@/data/db';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, useToast } from '@/components/ui';
import { estClients, estimates } from '@/modules/estimating/stores';
import { nextReqNo, purchaseOrders, requisitions, type Requisition } from '@/modules/purchasing/store';
import { useManagers, useUsers, WoStatusBadge } from '../ui';
import { changeWorkOrder, changeWorkOrderEstimate, workOrders } from '../stores';
import { newDocket } from '../docket';
import { hhmm, itemOfOrder, orderOps, partyOfClient, type EstimateFile, type FileBuy, type FileOp, type FileItem, type Party } from '../fromEstimate';
import { useEstimateFile } from '../useEstimateFile';
import { NumField, OperationCard } from '../OperationCard';
import { linkOf, purchaseRows } from '../purchaseRows';
import { favKey, loadFavs } from './ProductionFiles';
import type { FileSheet, OpWork, PurchaseForm, PurchaseLine, WorkOrder } from '../types';

type Tab = 'base' | 'details';

function Card({ title, aside, className, children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`fl-card ${className ?? ''}`}>
      <header>
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** A value typed in the file: kept in the field while typing, saved when the field is left. */
function Saved({ value, onSave, type = 'text', disabled, ariaLabel }: { value: string; onSave: (v: string) => void; type?: 'text' | 'date' | 'time'; disabled?: boolean; ariaLabel: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input className="input fl-in" type={type} value={v} disabled={disabled} aria-label={ariaLabel} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />;
}

function Field({ label, grow = 1, children }: { label: string; grow?: number; children: ReactNode }) {
  return (
    <div className="fl-fld" style={{ flex: `${grow} 1 0` }}>
      <span>{label}</span>
      {children}
    </div>
  );
}

/** "Vendu à" / "Facturé à": customer number, name, address, contact (a list of the client's people) and e-mail. */
function PartyCard({ title, party, contact, onContact, editTo, disabled }: { title: string; party: Party; contact: string; onContact: (v: string) => void; editTo?: string; disabled: boolean }) {
  const { t } = useI18n();
  const email = party.contacts.find((c) => c.name === contact)?.email || party.email;
  return (
    <Card
      title={title}
      className="fl-party"
      aside={
        <span className="fl-code">
          {party.code}
          <Link to={party.code ? `/sales/customers/${encodeURIComponent(party.code)}` : '/sales/customers'} aria-label={t('Voir la fiche client', 'Open the customer card')} title={t('Voir la fiche client', 'Open the customer card')}>
            <Search size={16} aria-hidden="true" />
          </Link>
        </span>
      }
    >
      <p className="fl-name">{party.name || '—'}</p>
      {party.address.map((l) => (
        <p key={l} className="fl-line">
          {l}
        </p>
      ))}
      <p className="fl-sub">{t('Contact', 'Contact')}</p>
      <div className="fl-contact">
        <select className="select fl-in" aria-label={`${title} — ${t('contact', 'contact')}`} value={contact} disabled={disabled || party.contacts.length === 0} onChange={(e) => onContact(e.target.value)}>
          {!party.contacts.some((c) => c.name === contact) && <option value={contact}>{contact || '—'}</option>}
          {party.contacts.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
        {editTo && (
          <Link className="fl-edit" to={editTo} aria-label={t('Modifier dans l’estimation', 'Edit in the estimate')} title={t('Modifier dans l’estimation', 'Edit in the estimate')}>
            <SquarePen size={16} aria-hidden="true" />
          </Link>
        )}
      </div>
      <p className="fl-line small">{email}</p>
    </Card>
  );
}

function FileScreen({ wo }: { wo: WorkOrder }) {
  const { t, fmtNum } = useI18n();
  const nav = useNavigate();
  const { user, can } = useAuth();
  const { byId, active } = useUsers();
  const managers = useManagers();
  const { file } = useEstimateFile(wo);
  /** Coming from the purchasing follow-up (?vue=achats): open on the details tab, at the purchasing form. */
  const [params, setParams] = useSearchParams();
  const goBuy = params.get('vue') === 'achats';
  const [tab, setTab] = useState<Tab>(goBuy ? 'details' : 'base');
  const [itemId, setItemId] = useState('');
  const [favs, setFavs] = useState(() => loadFavs(user?.id ?? ''));
  const [menu, setMenu] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const toast = useToast();
  const { rows: allEsts } = useCollection(estimates);
  const { rows: allClients } = useCollection(estClients);
  const [estOpen, setEstOpen] = useState(false);
  const [estQuery, setEstQuery] = useState('');
  const [estPick, setEstPick] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const canManage = can('workorders.manage');
  const canWork = canManage || can('workorders.work');
  const me = user?.id ?? 'system';

  useEffect(() => {
    if (!goBuy) return;
    setTab('details');
    if (!file) return;
    const id = window.setTimeout(() => {
      const el = document.getElementById('fl-achats');
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('fl-flash');
      window.setTimeout(() => el.classList.remove('fl-flash'), 2200);
      setParams({}, { replace: true });
    }, 250);
    return () => window.clearTimeout(id);
  }, [goBuy, file, setParams]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('click', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', key);
    };
  }, [menu]);

  const item = file ? (file.items.find((i) => i.id === itemId) ?? itemOfOrder(file, wo)) : undefined;
  const save = (patch: Partial<WorkOrder>, text?: string) => changeWorkOrder(wo, patch, me, text);
  const sheet = wo.sheet ?? {};
  const saveSheet = (patch: Partial<FileSheet>) => save({ sheet: { ...sheet, ...patch } });
  const saveDocket = (patch: Partial<NonNullable<WorkOrder['docket']>>) => save({ docket: { ...(wo.docket ?? newDocket(wo)), ...patch } });
  const state = wo.fileState ?? { printed: [], done: [], ordered: [] };
  const flip = (list: 'printed' | 'done' | 'ordered', key: string) => {
    if (!canWork) return;
    const cur = state[list];
    void save({ fileState: { ...state, [list]: cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key] } });
  };
  /** One operation's job card: what people record on it, and (when asked) ticking it done in the same save. */
  const saveOpWork = (key: string, patch: Partial<OpWork>, done?: boolean) => {
    const merged: OpWork = { ...(state.opWork?.[key] ?? {}), ...patch };
    for (const k of Object.keys(merged) as (keyof OpWork)[]) if (merged[k] === undefined) delete merged[k];
    const doneList = done === undefined ? state.done : done ? [...new Set([...state.done, key])] : state.done.filter((k) => k !== key);
    void save({ fileState: { ...state, done: doneList, opWork: { ...state.opWork, [key]: merged } } });
  };
  const isFav = favs.has(wo.id);
  const toggleFav = () => {
    const next = new Set(favs);
    if (next.has(wo.id)) next.delete(wo.id);
    else next.add(wo.id);
    localStorage.setItem(favKey(user?.id ?? ''), JSON.stringify([...next]));
    setFavs(next);
  };

  const est = file?.estimate;
  const day = (iso?: string) => (iso ? iso.slice(0, 10) : '');
  const title = wo.no;
  const sold: Party = file?.soldTo ?? partyOfClient(wo.customer, wo.contact, allClients);
  const bill: Party = file?.billTo ?? sold;
  const estLink = est ? `/estimating/${est.id}` : undefined;
  const notes = [...(wo.notes?.trim() ? [{ id: 'first', at: wo.createdAt, by: '', text: wo.notes }] : []), ...(wo.notesLog ?? [])];
  const formNotes = [est?.projectDescription?.trim(), est?.quoteNotes?.trim()].filter(Boolean).join('\n');
  const addNote = async () => {
    const text = draft.trim();
    if (!text) return;
    await save({ notesLog: [...(wo.notesLog ?? []), { id: `n_${Date.now().toString(36)}`, at: new Date().toISOString(), by: me, text }] });
    setDraft('');
    setAdding(false);
  };

  const reqIds = state.requisitionIds ?? [];
  const canReq = can('purchasing.requisition');
  const { rows: allReqs } = useCollection(requisitions);
  /** Lines of the purchasing form still to request: with a quantity, not ordered, not received and in no requisition yet. */
  const toRequest = file
    ? purchaseRows(file.items.flatMap((i) => i.buys), wo.purchaseForm).filter((r) => r.qty > 0 && !state.ordered.includes(r.key) && !r.got && !linkOf(r, wo.id, reqIds, allReqs, []).req)
    : [];
  const canCost = can('estimating.pricing.view') && !!est;
  const launchable = canManage && (wo.status === 'new' || wo.status === 'planned' || wo.status === 'hold');
  const failed = () => toast(t('Action impossible pour le moment.', 'Could not do that right now.'));

  const launch = async () => {
    try {
      await save({ status: 'in_progress' }, 'Lancé en production');
      toast(t('Dossier lancé en production.', 'File sent to production.'));
    } catch {
      failed();
    }
  };
  const doCancel = async () => {
    setBusy(true);
    try {
      await save({ status: 'cancelled' }, reason.trim() ? `Annulé : ${reason.trim()}` : 'Annulé');
      toast(t('Dossier annulé.', 'File cancelled.'));
      setCancelOpen(false);
      setReason('');
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  };
  const reopen = async () => {
    try {
      await save({ status: 'new' }, 'Dossier rétabli');
      toast(t('Dossier rétabli.', 'File restored.'));
    } catch {
      failed();
    }
  };
  // The production ticket is the Détails tab: show it, then print only it.
  const printTicket = () => {
    setTab('details');
    window.setTimeout(() => window.print(), 350);
  };
  const refreshOps = async () => {
    if (!file || !canWork) return;
    const opKeys = new Set(file.items.flatMap((i) => i.ops.map((x) => x.key)));
    const buyKeys = new Set(file.items.flatMap((i) => i.buys.map((x) => x.key)));
    try {
      await save({ fileState: { ...state, printed: state.printed.filter((k) => opKeys.has(k)), done: state.done.filter((k) => opKeys.has(k)), ordered: state.ordered.filter((k) => buyKeys.has(k)) } });
      toast(t(`Opérations à jour avec l’estimation ${file.estimate.no}.`, `Operations up to date with estimate ${file.estimate.no}.`));
    } catch {
      failed();
    }
  };
  const estOptions = allEsts
    .filter((e) => [e.no, e.customer, e.project].join(' ').toLowerCase().includes(estQuery.trim().toLowerCase()))
    .sort((a, b) => Number(b.customer === wo.customer) - Number(a.customer === wo.customer) || b.no.localeCompare(a.no))
    .slice(0, 60);
  const pickEstimate = async () => {
    const e = allEsts.find((x) => x.id === estPick);
    if (!e) return;
    setBusy(true);
    try {
      await changeWorkOrderEstimate(wo, e, me);
      toast(t(`Estimé de référence : ${e.no}.`, `Reference estimate: ${e.no}.`));
      setEstOpen(false);
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  };
  /** One draft requisition per supplier, with the lines still to request; each line keeps the key of its line in the form. */
  const makeRequisitions = async () => {
    if (!toRequest.length) {
      toast(t('Rien à demander : tout est déjà demandé, commandé ou sans quantité.', 'Nothing to request: everything is already requested, ordered or has no quantity.'));
      return;
    }
    setBusy(true);
    try {
      const at = new Date().toISOString();
      const bySupplier = new Map<string, typeof toRequest>();
      for (const r of toRequest) bySupplier.set(r.supplier.trim(), [...(bySupplier.get(r.supplier.trim()) ?? []), r]);
      const made: Requisition[] = [];
      for (const [supplier, rows] of bySupplier) {
        const row: Requisition = {
          id: uid('req_'),
          no: await nextReqNo(),
          title: `${wo.no} — ${wo.project}${supplier ? ` — ${supplier}` : ''}`,
          requesterId: me,
          department: 'Production',
          neededBy: rows.map((r) => r.line.needBy).filter((d): d is string => !!d).sort()[0] ?? wo.dueDate,
          priority: 'normal',
          status: 'draft',
          supplier,
          workOrderId: wo.id,
          project: `${wo.no} — ${wo.project}`,
          lines: rows.map((r) => ({ id: uid('l_'), description: r.product, qty: r.qty, unit: 'unité', unitPrice: Math.round((r.budget / r.qty) * 100) / 100, sourceKey: r.key, ...(r.code ? { code: r.code } : {}) })),
          notes: `Créée depuis le dossier ${wo.no}${est ? ` (estimation ${est.no})` : ''}.`,
          createdAt: at,
          updatedAt: at,
        };
        await requisitions.insert(row);
        made.push(row);
      }
      await save({ fileState: { ...state, requisitionIds: [...reqIds, ...made.map((m) => m.id)] } }, `Réquisition${made.length > 1 ? 's' : ''} ${made.map((m) => m.no).join(', ')} créée${made.length > 1 ? 's' : ''}`);
      toast(t(`${made.length} réquisition(s) créée(s) en brouillon : ${made.map((m) => m.no).join(', ')}.`, `${made.length} draft requisition(s) created: ${made.map((m) => m.no).join(', ')}.`));
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page wide>
      <div className="fl-top">
        <button type="button" className="fl-back" onClick={() => nav('/workorders/dossier')} aria-label={t('Retour aux dossiers', 'Back to the files')}>
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <h1>
          {t('Dossier', 'File')} {wo.docket?.bcNo || title}
          {tab === 'details' && item && <span> - {wo.project} - {item.name}</span>}
        </h1>
        <span className="spacer" />
        {est && (
          <Link className="fl-chip" to={`/estimating/${est.id}`} title={t('Ouvrir l’estimation', 'Open the estimate')}>
            <Handshake size={14} aria-hidden="true" /> {t('Relié à l’estimation', 'Linked to estimate')} {est.no}
          </Link>
        )}
        <WoStatusBadge status={wo.status} />
      </div>

      <div className="fl-tabs-row">
        <div className="fl-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'base'} className={tab === 'base' ? 'on' : ''} onClick={() => setTab('base')}>
            {t('Informations de base', 'Basic information')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'details'} className={tab === 'details' ? 'on' : ''} onClick={() => setTab('details')}>
            {t('Détails', 'Details')}
          </button>
        </div>
        <span className="spacer" />
        {tab === 'base' && (
          <>
        <button type="button" className={`fl-star ${isFav ? 'on' : ''}`} aria-pressed={isFav} aria-label={isFav ? t('Retirer des favoris', 'Remove from favourites') : t('Ajouter aux favoris', 'Add to favourites')} title={t('Favori', 'Favourite')} onClick={toggleFav}>
          <Star size={20} aria-hidden="true" />
        </button>
        {estLink ? (
          <Link className="fl-star" to={estLink} aria-label={t('Modifier dans l’estimation', 'Edit in the estimate')} title={t('Modifier dans l’estimation', 'Edit in the estimate')}>
            <SquarePen size={18} aria-hidden="true" />
          </Link>
        ) : (
          <span className="fl-star is-off" aria-hidden="true">
            <SquarePen size={18} />
          </span>
        )}
          </>
        )}
        <div className="fl-actions">
          <button
            type="button"
            className="btn"
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={(e) => {
              e.stopPropagation();
              setMenu((m) => !m);
            }}
          >
            {t('Actions', 'Actions')} <ChevronDown size={14} aria-hidden="true" />
          </button>
          {menu && (
            <div className="fl-menu" role="menu">
              <button type="button" role="menuitem" disabled={!launchable} onClick={() => void launch()}>
                {t('Lancer en production', 'Send to production')}
              </button>
              <button type="button" role="menuitem" onClick={() => setTab('details')}>
                {t('Visualiser bon production', 'View production ticket')}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!canManage}
                onClick={() => {
                  setEstPick(wo.estimateId || '');
                  setEstQuery('');
                  setEstOpen(true);
                }}
              >
                {t('Changer l’estimé de référence', 'Change the reference estimate')}
              </button>
              {wo.status === 'cancelled' ? (
                <button type="button" role="menuitem" disabled={!canManage} onClick={() => void reopen()}>
                  {t('Rétablir le dossier', 'Restore the file')}
                </button>
              ) : (
                <button type="button" role="menuitem" disabled={!canManage || wo.status === 'done' || wo.status === 'shipped'} onClick={() => setCancelOpen(true)}>
                  {t('Annuler', 'Cancel')}
                </button>
              )}
              <button type="button" role="menuitem" onClick={printTicket}>
                {t('Imprimer bon production', 'Print production ticket')}
              </button>
              <button type="button" role="menuitem" disabled={!canReq || !file || busy || !toRequest.length} title={!toRequest.length ? t('Tout est déjà demandé pour ce dossier', 'Everything is already requested for this file') : undefined} onClick={() => void makeRequisitions()}>
                {t('Créer les réquisitions', 'Create the requisitions')}{toRequest.length ? ` (${toRequest.length})` : ''}
              </button>
              {reqIds.length > 0 && (
                <Link role="menuitem" to="/purchasing/requisitions">
                  {t('Voir les réquisitions', 'See the requisitions')} ({reqIds.length})
                </Link>
              )}
              {canCost ? (
                <Link role="menuitem" to={`/estimating/${est?.id}`}>
                  <Coins size={15} aria-hidden="true" /> {t('Ouvrir prix de revient', 'Open cost price')}
                </Link>
              ) : (
                <button type="button" role="menuitem" disabled>
                  {t('Ouvrir prix de revient', 'Open cost price')}
                </button>
              )}
              <hr />
              <Link role="menuitem" to={`/workorders/dossier/${wo.id}/docket`}>
                <Eye size={15} aria-hidden="true" /> {t('Visualiser le dossier de production', 'View the production file')}
              </Link>
              <Link role="menuitem" to={`/workorders/${wo.id}`}>
                <ClipboardList size={15} aria-hidden="true" /> {t('Ouvrir le projet (tâches)', 'Open the project (tasks)')}
              </Link>
              {estLink && (
                <Link role="menuitem" to={estLink}>
                  <Handshake size={15} aria-hidden="true" /> {t('Ouvrir l’estimation', 'Open the estimate')}
                </Link>
              )}
            </div>
          )}
        </div>
        {tab === 'base' && (
          <>
        <Link className="btn" to={`/workorders/dossier/${wo.id}/docket`}>
          <Eye size={16} aria-hidden="true" /> {t('Visualiser le dossier de production', 'View the production file')}
        </Link>
        {canManage && (
          <Link className="btn btn-primary" to="/workorders/dossier?new=1">
            {t('Créer un dossier', 'Create a file')}
          </Link>
        )}
          </>
        )}
      </div>

      {!file && <p className="fl-note">{t('Cet ordre n’a pas d’estimation reliée : les informations viennent de l’ordre lui-même.', 'This order has no linked estimate: the information comes from the order itself.')}</p>}

      {tab === 'base' ? (
        <div className="fl-base">
          <div className="fl-left">
            <PartyCard title={t('Vendu à', 'Sold to')} party={sold} contact={sheet.contact ?? sold.contact} onContact={(v) => void saveSheet({ contact: v })} editTo={estLink} disabled={!canManage} />
            <PartyCard title={t('Facturé à', 'Billed to')} party={bill} contact={sheet.billContact ?? bill.contact} onContact={(v) => void saveSheet({ billContact: v })} editTo={estLink} disabled={!canManage} />

            <Card title={t('Description de l’item', 'Item description')} className="fl-desc-card">
              <input className="input fl-in" readOnly value={item?.name ?? wo.project} aria-label={t('Item', 'Item')} />
              <div className="fl-descbox" tabIndex={0} aria-label={t('Description', 'Description')}>
                {item ? (
                  <>
                    <div>{fmtNum(item.qty)}</div>
                    {item.components.map((c) => (
                      <div key={c.key}>{c.text}</div>
                    ))}
                  </>
                ) : (
                  <div>{wo.specSummary}</div>
                )}
              </div>
            </Card>
            <Card title={t('Factures', 'Invoices')} aside={<GlField value={sheet.glAccount ?? ''} disabled={!canManage} onSave={(v) => void saveSheet({ glAccount: v })} />}>
              <div className="fl-listbox faint small">{t('Aucune facture liée à ce dossier.', 'No invoice linked to this file.')}</div>
            </Card>

            <Card title={t('Commandes', 'Orders')}>
              <div className="fl-listbox faint small">{t('Aucune commande liée à ce dossier.', 'No order linked to this file.')}</div>
            </Card>
            <Card title={t('Bons d’expédition', 'Shipping slips')}>
              <div className="fl-listbox faint small">{t('Aucun bon d’expédition.', 'No shipping slip.')}</div>
              <p className="fl-count">0</p>
            </Card>
          </div>

          <aside className="fl-sheet">
            <div className="fl-line-row">
              <Field label={t('Date commande', 'Order date')} grow={2}>
                <input className="input fl-in" type="date" readOnly disabled value={day(wo.createdAt)} aria-label={t('Date commande', 'Order date')} />
              </Field>
              <div className="fl-bigno">
                <span>{t('Dossier #', 'File #')}</span>
                <b>{wo.no}</b>
              </div>
            </div>
            <div className="fl-line-row">
              <Field label={t('Date livraison', 'Delivery date')} grow={2}>
                <Saved type="date" ariaLabel={t('Date de livraison', 'Delivery date')} value={wo.dueDate || est?.dueDate || ''} disabled={!canManage} onSave={(v) => void save({ dueDate: v }, `Livraison : ${v || '—'}`)} />
              </Field>
              <Field label={t('Heure', 'Time')} grow={1.3}>
                <Saved type="time" ariaLabel={t('Heure de livraison', 'Delivery time')} value={sheet.deliveryTime ?? ''} disabled={!canManage} onSave={(v) => void saveSheet({ deliveryTime: v })} />
              </Field>
              <Field label={t('Dossier BC', 'BC file')} grow={1.4}>
                <Saved ariaLabel={t('Dossier BC', 'BC file')} value={wo.docket?.bcNo ?? ''} disabled={!canWork} onSave={(v) => void saveDocket({ bcNo: v })} />
              </Field>
            </div>
            <div className="fl-line-row">
              <Field label={t('No de commande client', 'Customer PO')} grow={2.3}>
                <Saved ariaLabel={t('No de commande client', 'Customer PO')} value={wo.docket?.po ?? ''} disabled={!canWork} onSave={(v) => void saveDocket({ po: v })} />
              </Field>
              <div className="fl-ref">
                <span>{t('Soumission réf.', 'Quote ref.')}</span>
                <b>{est ? <Link to={`/estimating/${est.id}`}>{est.no}</Link> : '—'}</b>
              </div>
            </div>
            <div className="fl-line-row">
              <Field label={t('Type de dossier', 'File type')} grow={2.2}>
                <Saved ariaLabel={t('Type de dossier', 'File type')} value={sheet.fileType ?? item?.typeLabel ?? ''} disabled={!canManage} onSave={(v) => void saveSheet({ fileType: v })} />
              </Field>
              <Field label={t('Ancien dossier', 'Previous file')} grow={1.2}>
                <Saved ariaLabel={t('Ancien dossier', 'Previous file')} value={sheet.previousFile ?? ''} disabled={!canManage} onSave={(v) => void saveSheet({ previousFile: v })} />
              </Field>
            </div>
            <div className="fl-line-row">
              <Field label={t('Chargé de projet', 'Project manager')}>
                <select className="select fl-in" aria-label={t('Chargé de projet', 'Project manager')} value={wo.managerId} disabled={!canManage} onChange={(e) => void save({ managerId: e.target.value }, `Responsable : ${byId.get(e.target.value)?.displayName ?? '—'}`)}>
                  <option value="">{t('Non assigné', 'Unassigned')}</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                  {wo.managerId && !managers.some((m) => m.id === wo.managerId) && <option value={wo.managerId}>{byId.get(wo.managerId)?.displayName ?? wo.managerId}</option>}
                </select>
              </Field>
            </div>
            <div className="fl-line-row">
              <Field label={t('Représentant', 'Representative')}>
                <select className="select fl-in" aria-label={t('Représentant', 'Representative')} value={wo.representativeId ?? est?.representativeId ?? ''} disabled={!canManage} onChange={(e) => void save({ representativeId: e.target.value })}>
                  <option value="" />
                  {active.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="fl-line-row">
              <Field label={t('Épreuve requise le', 'Proof required on')} grow={2.4}>
                <Saved type="date" ariaLabel={t('Épreuve requise le', 'Proof required on')} value={sheet.proofDate ?? ''} disabled={!canWork} onSave={(v) => void saveSheet({ proofDate: v })} />
              </Field>
              <Field label={t('Heure', 'Time')} grow={1.2}>
                <Saved type="time" ariaLabel={t('Heure de l’épreuve', 'Proof time')} value={sheet.proofTime ?? ''} disabled={!canWork} onSave={(v) => void saveSheet({ proofTime: v })} />
              </Field>
            </div>
            <div className="fl-line-row">
              <Field label={t('Approbation - Méthode', 'Approval - Method')}>
                <Saved ariaLabel={t('Approbation - Méthode', 'Approval - Method')} value={sheet.approvalMethod ?? file?.approvalMethod ?? ''} disabled={!canWork} onSave={(v) => void saveSheet({ approvalMethod: v })} />
              </Field>
            </div>
            <div className="fl-gap" />
            <div className="fl-line-row">
              <Field label={t('Over %', 'Over %')}>
                <Saved ariaLabel={t('Over %', 'Over %')} value={sheet.overPct ?? ''} disabled={!canWork} onSave={(v) => void saveSheet({ overPct: v })} />
              </Field>
              <Field label={t('Over maximum', 'Over maximum')}>
                <Saved ariaLabel={t('Over maximum', 'Over maximum')} value={sheet.overMax ?? ''} disabled={!canWork} onSave={(v) => void saveSheet({ overMax: v })} />
              </Field>
              <Field label={t('Échantillon(s)', 'Sample(s)')}>
                <Saved ariaLabel={t('Échantillon(s)', 'Sample(s)')} value={sheet.samples ?? ''} disabled={!canWork} onSave={(v) => void saveSheet({ samples: v })} />
              </Field>
            </div>
          </aside>

          <div className="fl-bottom">
            <div className="fl-nbox">
              <span className="fl-nlabel">{t('Notes sur le formulaire', 'Form notes')}</span>
              <div className="fl-nbody" tabIndex={0} aria-label={t('Notes sur le formulaire', 'Form notes')}>
                {formNotes || (item ? '' : wo.specSummary)}
              </div>
            </div>
            <div className="fl-nbox">
              <div className="fl-nhead">
                <span className="fl-nlabel big">{t('Notes de production', 'Production notes')}</span>
                {canWork && !adding && (
                  <button type="button" className="btn btn-sm" onClick={() => setAdding(true)}>
                    {t('Ajouter', 'Add')} <Plus size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="fl-nbody fl-nlist" tabIndex={0} aria-label={t('Notes de production', 'Production notes')}>
                {adding && (
                  <div className="fl-nadd">
                    <textarea className="textarea" rows={3} autoFocus aria-label={t('Nouvelle note', 'New note')} value={draft} onChange={(e) => setDraft(e.target.value)} />
                    <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                      <button type="button" className="btn btn-sm" onClick={() => { setAdding(false); setDraft(''); }}>
                        {t('Annuler', 'Cancel')}
                      </button>
                      <button type="button" className="btn btn-sm btn-primary" disabled={!draft.trim()} onClick={() => void addNote()}>
                        {t('Enregistrer', 'Save')}
                      </button>
                    </div>
                  </div>
                )}
                {[...notes].reverse().map((n) => (
                  <p key={n.id} className="fl-note-item">
                    <small>{[n.at ? new Date(n.at).toLocaleDateString('fr-CA') : '', n.by ? (byId.get(n.by)?.displayName ?? '') : ''].filter(Boolean).join(' · ')}</small>
                    {n.text}
                  </p>
                ))}
                {!notes.length && !adding && <span className="faint small">{t('Aucune note.', 'No note.')}</span>}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <DetailsTab file={file} item={item} setItemId={setItemId} state={state} flip={flip} onOrder={(opOrder) => void save({ fileState: { ...state, opOrder } })} client={sold.name} onWork={saveOpWork} canWork={canWork} wo={wo} reqIds={reqIds} canReq={canReq} busy={busy} onMakeReqs={() => void makeRequisitions()} pending={toRequest.length} onPurchase={(purchaseForm) => void save({ purchaseForm })} estLink={canManage ? estLink : undefined} onPrint={printTicket} onRefresh={() => void refreshOps()} />
      )}

      <Modal
        open={estOpen}
        onClose={() => !busy && setEstOpen(false)}
        title={t('Changer l’estimé de référence', 'Change the reference estimate')}
        footer={
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => setEstOpen(false)}>
              {t('Annuler', 'Cancel')}
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !estPick || estPick === wo.estimateId} onClick={() => void pickEstimate()}>
              {t('Utiliser cette estimation', 'Use this estimate')}
            </button>
          </>
        }
      >
        <p className="faint small">{t('Le dossier reprendra les informations, les opérations et le budget de l’estimation choisie. Les cases cochées (imprimé, complété, commandé) sont remises à zéro.', 'The file will take the information, operations and budget of the chosen estimate. The ticks (printed, done, ordered) start over.')}</p>
        <input className="input" type="search" autoFocus placeholder={t('Chercher par numéro, client ou projet…', 'Search by number, customer or project…')} aria-label={t('Chercher une estimation', 'Search an estimate')} value={estQuery} onChange={(e) => setEstQuery(e.target.value)} />
        <div className="fl-estlist" role="radiogroup" aria-label={t('Estimations', 'Estimates')}>
          {estOptions.map((e) => (
            <label key={e.id} className={`fl-estrow ${estPick === e.id ? 'on' : ''}`}>
              <input type="radio" name="fl-est" checked={estPick === e.id} onChange={() => setEstPick(e.id)} />
              <b>{e.no}</b>
              <span>{e.customer}</span>
              <span className="faint">{e.project}</span>
              {e.id === wo.estimateId && <em>{t('actuelle', 'current')}</em>}
            </label>
          ))}
          {!estOptions.length && <p className="faint small">{t('Aucune estimation trouvée.', 'No estimate found.')}</p>}
        </div>
      </Modal>

      <Modal
        open={cancelOpen}
        onClose={() => !busy && setCancelOpen(false)}
        title={t('Annuler le dossier', 'Cancel the file')}
        footer={
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => setCancelOpen(false)}>
              {t('Garder le dossier', 'Keep the file')}
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void doCancel()}>
              {t('Annuler le dossier', 'Cancel the file')}
            </button>
          </>
        }
      >
        <p>{t(`Le dossier ${wo.no} passera au statut « Annulé ». Il reste dans la liste, et tu peux le rétablir plus tard.`, `File ${wo.no} will become “Cancelled”. It stays in the list and can be restored later.`)}</p>
        <label className="fl-reason">
          <span>{t('Raison (facultatif)', 'Reason (optional)')}</span>
          <textarea className="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </Modal>
    </Page>
  );
}

/** Compte GL of the invoices block: typed, kept on the file. */
function GlField({ value, onSave, disabled }: { value: string; onSave: (v: string) => void; disabled: boolean }) {
  const { t } = useI18n();
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="fl-gl">
      <span>{t('Compte GL', 'GL account')}</span>
      <input className="input" value={v} disabled={disabled} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />
    </label>
  );
}

/** h:mm:ss from hours, for the totals ("28:42:00"). */
function hms(hours: number): string {
  const s = Math.round((Number.isFinite(hours) ? hours : 0) * 3600);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

type FlipFn = (l: 'printed' | 'done' | 'ordered', k: string) => void;

/** The Détails tab of the file: the shop's layout (components, global operations, purchases | packaging, transport, operations), read from the estimate. */
/** Red flags of one operation: more waste than planned, or more time spent than planned (the running timer counts). */
function opFlags(o: FileOp, work?: OpWork) {
  const spent = (work?.spentH ?? 0) + (work?.startedAt ? Math.max(0, Date.now() - new Date(work.startedAt).getTime()) / 3_600_000 : 0);
  return {
    waste: !!o.detail && work?.rejects !== undefined && work.rejects > o.detail.waste,
    time: o.hours !== undefined && spent > o.hours,
    spent,
  };
}

function DetailsTab({ file, item, setItemId, state, flip, onOrder, client, onWork, canWork, wo, reqIds, canReq, busy, onMakeReqs, pending, onPurchase, estLink, onPrint, onRefresh }: { onOrder: (keys: string[]) => void; client: string; onWork: (key: string, patch: Partial<OpWork>, done?: boolean) => void; file: EstimateFile | null; item?: FileItem; setItemId: (id: string) => void; state: NonNullable<WorkOrder['fileState']>; flip: FlipFn; canWork: boolean; wo: WorkOrder; reqIds: string[]; canReq: boolean; busy: boolean; onMakeReqs: () => void; pending: number; onPurchase: (p: PurchaseForm) => void; estLink?: string; onPrint: () => void; onRefresh: () => void }) {
  const flagged = (item?.ops ?? []).filter((o) => { const f = opFlags(o, state.opWork?.[o.key]); return f.waste || f.time; }).length;
  const [openOp, setOpenOp] = useState<string | null>(null);
  const [dragOp, setDragOp] = useState<{ from: number; over: number } | null>(null);
  const moveOp = (keys: string[], from: number, to: number) => {
    if (!canWork || from === to || to < 0 || to >= keys.length) return;
    const next = [...keys];
    const [k] = next.splice(from, 1);
    next.splice(to, 0, k!);
    onOrder(next);
  };
  const { rows: allReqs } = useCollection(requisitions);
  const { rows: allPos } = useCollection(purchaseOrders);
  /** Where one line to buy stands: not requested yet, in a requisition, or ordered on a purchase order. */
  const buyStatus = (product: string, key: string) => {
    const { req, po } = linkOf({ key, product }, wo.id, reqIds, allReqs, allPos);
    return req ? { req, po } : null;
  };
  const REQ_LABEL: Record<string, [string, string]> = { draft: ['Brouillon', 'Draft'], submitted: ['Soumise', 'Submitted'], approved: ['Approuvée', 'Approved'], rejected: ['Rejetée', 'Rejected'], ordered: ['Commandée', 'Ordered'] };
  const PO_LABEL: Record<string, [string, string]> = { open: ['Ouverte', 'Open'], received: ['Reçue', 'Received'], cancelled: ['Annulée', 'Cancelled'] };

  const { t, fmtNum } = useI18n();
  if (!file || !item) {
    return (
      <div className="card">
        <Empty icon={<FolderOpen size={36} />} title={file ? t(`L’estimation ${file.estimate.no} n’a pas d’item configuré`, `Estimate ${file.estimate.no} has no configured item`) : t('Aucun détail : l’ordre n’est pas relié à une estimation', 'No details: the order is not linked to an estimate')} />
        {file && estLink && (
          <p className="center">
            <Link className="btn primary" to={estLink}>
              {t('Configurer l’item dans l’estimation', 'Configure the item in the estimate')}
            </Link>
          </p>
        )}
      </div>
    );
  }
  const totalH = item.ops.reduce((s, o) => s + (o.hours ?? 0), 0);
  const doneH = item.ops.filter((o) => state.done.includes(o.key)).reduce((s, o) => s + (o.hours ?? 0), 0);
  const money = (n: number) => n.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  /** The "+" of the shop's screen: what is built is read from the estimate, so adding means going to the estimate. */
  const plus = (what: string) =>
    estLink ? (
      <Link className="fl-plus" to={estLink} title={t(`Ajouter dans l’estimation : ${what}`, `Add in the estimate: ${what}`)} aria-label={t(`Ajouter dans l’estimation : ${what}`, `Add in the estimate: ${what}`)}>
        <Plus size={18} aria-hidden="true" />
      </Link>
    ) : null;

  return (
    <div className="fl-details print-area">
      <h2 className="fl-print-head">
        {t('Bon de production', 'Production ticket')} — {wo.docket?.bcNo || wo.no} — {wo.customer} — {wo.project}
        {wo.dueDate ? ` — ${t('Livraison', 'Delivery')} ${wo.dueDate}` : ''}
      </h2>
      {file.items.length > 1 && (
        <div className="fl-items" role="tablist" aria-label={t('Items', 'Items')}>
          {file.items.map((i) => (
            <button key={i.id} type="button" role="tab" aria-selected={i.id === item.id} className={i.id === item.id ? 'on' : ''} onClick={() => setItemId(i.id)}>
              {i.no || ''} {i.name}
            </button>
          ))}
        </div>
      )}
      <div className="fl-qtybar">
        <span>{t('Quantité', 'Quantity')} :</span>
        <b className="fl-qtybox" aria-label={t('Quantité', 'Quantity')}>{fmtNum(item.qty)}</b>
      </div>

      <div className="fl-cols">
        <div className="fl-col">
          <Card title={t('Composantes', 'Components')} aside={plus(t('composante', 'component'))}>
            <div className="fl-ruled">
              {item.components.map((c) => (
                <div key={c.key} className="fl-rrow">
                  {c.text}
                </div>
              ))}
            </div>
          </Card>
          <Card
            title={t('Opérations globales', 'Global operations')}
            aside={
              <>
                <span className="fl-sub-legend">
                  <HandCoins size={14} aria-hidden="true" /> {t('Sous-Traitance', 'Subcontract')}
                </span>
                {plus(t('opération', 'operation'))}
              </>
            }
          >
            <div className="fl-ruled">
              {item.globalOps.map((o) => (
                <div key={o.key} className="fl-rrow fl-gop">
                  <span>{o.name}</span>
                  {o.external && (
                    <span className="fl-subicon" title={o.supplier ? `${t('Sous-traitance', 'Subcontract')} — ${o.supplier}` : t('Sous-traitance', 'Subcontract')}>
                      <HandCoins size={17} aria-label={t('Sous-traitance', 'Subcontract')} />
                      {o.supplier && <small>{o.supplier}</small>}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="fl-col">
          <Card title={t('Emballages globaux', 'Global packaging')} aside={plus(t('emballage', 'packaging'))}>
            <div className="fl-ruled short">
              {item.packaging.map((p) => (
                <div key={p.key} className="fl-rrow">
                  {p.text}
                </div>
              ))}
            </div>
          </Card>
          <Card
            title={t('Transports & Livraisons', 'Transport & Deliveries')}
            aside={
              <>
                <label className="fl-pick">
                  <span>{t('Client vient chercher', 'Customer pickup')}</span>
                  <input type="checkbox" className="fl-box" checked={item.pickup} readOnly disabled aria-label={t('Client vient chercher', 'Customer pickup')} />
                </label>
                {plus(t('transport', 'transport'))}
              </>
            }
          >
            <div className="fl-ruled short">
              {item.shipments.map((s) => (
                <div key={s.key} className="fl-rrow">
                  <span>{s.text}</span>
                  {s.cost > 0 && <em className="fl-cost">{money(s.cost)} $</em>}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
        <Card
          title={t('Opérations', 'Operations')}
          className="fl-opscard fl-wide"
          aside={
            <>
              {flagged > 0 && <span className="fl-flags" title={t('Opérations avec une perte ou un temps dépassé', 'Operations over their planned waste or time')}><Flag size={15} aria-hidden="true" /> {flagged} {t(flagged > 1 ? 'alertes' : 'alerte', flagged > 1 ? 'alerts' : 'alert')}</span>}
<button type="button" className="fl-iconbtn" onClick={onPrint} aria-label={t('Imprimer le bon de production', 'Print the production ticket')} title={t('Imprimer le bon de production', 'Print the production ticket')}>
                <Printer size={19} aria-hidden="true" />
              </button>
              <button type="button" className="fl-iconbtn" onClick={onRefresh} disabled={!canWork} aria-label={t('Mettre à jour avec l’estimation', 'Update from the estimate')} title={t('Mettre à jour avec l’estimation', 'Update from the estimate')}>
                <RefreshCw size={19} aria-hidden="true" />
              </button>
            </>
          }
        >
          {(() => {
            const ordered = orderOps(item.ops, state.opOrder);
            const keys = ordered.map((x) => x.key);
            const cols = 'minmax(190px, 1fr) 66px 58px 92px 78px 64px 68px 68px 58px 58px 26px';
            const dash = <span className="faint">—</span>;
            return (
              <div className="fl-opscroll">
                <div className="fl-opinner" style={{ minWidth: 870 }}>
                  <div className="fl-ophead" style={{ gridTemplateColumns: cols }}>
                    <span>{t('Description', 'Description')}</span>
                    <span className="n">{t('Qté', 'Qty')}</span>
                    <span className="n">{t('Perte', 'Waste')}</span>
                    <span className="n">{t('Perte réalisée', 'Actual waste')}</span>
                    <span className="n">{t('Vitesse', 'Speed')}</span>
                    <span className="n">{t('Employés', 'Crew')}</span>
                    <span className="n">{t('Temps prévu', 'Planned time')}</span>
                      <span className="n">{t('Réalisé', 'Spent')}</span>
                    <span className="c">{t('Imprimer', 'Print')}</span>
                    <span className="c">{t('Complété', 'Done')}</span>
                    <span />
                  </div>
                  <div className="fl-opsbody">
                    {ordered.length ? (
                      ordered.map((o, i) => {
                        const d = o.detail;
                        const work = state.opWork?.[o.key];
                        const crew = work?.crew ?? d?.crew;
                          const flag = opFlags(o, work);
                        return (
                          <Fragment key={o.key}>
                            <div
                              className={`fl-oprow ${dragOp && dragOp.over === i && dragOp.from !== i ? 'is-over' : ''}`}
                              style={{ gridTemplateColumns: cols }}
                              onDragOver={(e) => { if (dragOp) { e.preventDefault(); if (dragOp.over !== i) setDragOp({ ...dragOp, over: i }); } }}
                              onDrop={(e) => { e.preventDefault(); if (dragOp) moveOp(keys, dragOp.from, i); setDragOp(null); }}
                            >
                              <button type="button" className={`fl-opname fl-opbtn ${openOp === o.key ? 'on' : ''}`} aria-expanded={openOp === o.key} title={t('Ouvrir la fiche de l’opération', 'Open the operation card')} onClick={() => setOpenOp(openOp === o.key ? null : o.key)}>
                                <b><ChevronRight size={14} aria-hidden="true" /> {o.group}</b>
                                <span>
                                  {o.label}
                                  {o.external && <HandCoins size={14} className="fl-opext" aria-label={t('Sous-traitance', 'Subcontract')} />}
                                </span>
                              </button>
                              <span className="n">{d ? fmtNum(d.total) : dash}</span>
                              <span className="n">{d && d.waste > 0 ? fmtNum(d.waste) : dash}</span>
                              <span className={`n fl-actual ${flag.waste ? 'is-bad' : ''}`}>
                                {d ? <NumField value={work?.rejects} onSave={(v) => onWork(o.key, { rejects: v })} disabled={!canWork} label={`${t('Perte réalisée', 'Actual waste')} — ${o.label}`} /> : dash}
                              </span>
                              <span className="n">{d?.speed ? `${fmtNum(d.speed)}/h` : dash}</span>
                              <span className={`n ${work?.crew !== undefined && work.crew !== d?.crew ? 'is-changed' : ''}`}>{crew ?? dash}</span>
                              <span className="n">{o.hours !== undefined ? hhmm(o.hours) : dash}</span>
                                <span className={`n ${flag.time ? 'is-red' : ''}`} title={flag.time ? t('Budget de temps dépassé', 'Time budget exceeded') : undefined}>{flag.spent > 0 ? hhmm(flag.spent) : dash}</span>
                              <span className="c">
                                <input type="checkbox" className="fl-box" aria-label={`${t('Imprimer', 'Print')} — ${o.label}`} checked={state.printed.includes(o.key)} disabled={!canWork} onChange={() => flip('printed', o.key)} />
                              </span>
                              <span className="c">
                                <input type="checkbox" className="fl-box" aria-label={`${t('Complété', 'Done')} — ${o.label}`} checked={state.done.includes(o.key)} disabled={!canWork} onChange={() => flip('done', o.key)} />
                              </span>
                              <span className="c">
                                {canWork && (
                                  <button
                                    type="button"
                                    className="sp-grip"
                                    draggable
                                    onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o.key); setDragOp({ from: i, over: i }); }}
                                    onDragEnd={() => setDragOp(null)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                        e.preventDefault();
                                        moveOp(keys, i, i + (e.key === 'ArrowUp' ? -1 : 1));
                                        const btn = e.currentTarget;
                                        setTimeout(() => btn.focus(), 0);
                                      }
                                    }}
                                    aria-label={t(`Déplacer « ${o.label} » (flèches haut et bas)`, `Move "${o.label}" (up and down arrows)`)}
                                    title={t('Glisser pour changer l’ordre', 'Drag to change the order')}
                                  >
                                    <GripVertical size={16} />
                                  </button>
                                )}
                              </span>
                            </div>
                            {openOp === o.key && <OperationCard op={o} fileNo={wo.no} client={client} project={item?.name ?? ''} work={work ?? {}} done={state.done.includes(o.key)} canWork={canWork} onWork={(patch, done) => onWork(o.key, patch, done)} onClose={() => setOpenOp(null)} />}
                          </Fragment>
                        );
                      })
                    ) : (
                      <p className="fl-line faint">{t('Aucune opération dans l’estimation.', 'No operation in the estimate.')}</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
          <div className="fl-totals">
            <span>
              {t('Total', 'Total')} : <b>{hms(totalH)}</b>
            </span>
            <span>
              {t('Restant', 'Remaining')} : <b>{hms(Math.max(0, totalH - doneH))}</b>
            </span>
          </div>
        </Card>
      <PurchaseCard
        title={t('Réquisitions et achats', 'Requisitions & purchasing')}
        subtitle={t('Formulaire d’achats pour projet', 'Purchasing form for the project')}
        wo={wo}
        qty={item.qty}
        buys={item.buys}
        form={wo.purchaseForm ?? {}}
        onChange={onPurchase}
        canWork={canWork}
        ordered={state.ordered}
        onOrdered={(key) => flip('ordered', key)}
        statusOf={(product, key) => {
          const st = buyStatus(product, key);
          if (!st) return <span className="faint">{state.ordered.includes(key) ? t('Commandé', 'Ordered') : t('Non demandé', 'Not requested')}</span>;
          return (
            <>
              <Link to="/purchasing/requisitions" title={t('Ouvrir les réquisitions', 'Open the requisitions')}>{st.req.no}</Link> <small>{t(...(REQ_LABEL[st.req.status] ?? [st.req.status, st.req.status]))}</small>
              {st.po && <> · <Link to="/purchasing/orders" title={t('Ouvrir les achats', 'Open the purchase orders')}>{st.po.no}</Link> <small>{t(...(PO_LABEL[st.po.status] ?? [st.po.status, st.po.status]))}</small></>}
            </>
          );
        }}
        poOf={(product, key) => buyStatus(product, key)?.po?.no ?? ''}
        autoGot={(product, key) => buyStatus(product, key)?.po?.status === 'received'}
        aside={
          <>
            {reqIds.length > 0 && <Link className="fl-reqlink" to="/purchasing/requisitions">{t('Voir', 'See')} ({reqIds.length})</Link>}
            <button type="button" className="fl-plus fl-reqadd" disabled={!canReq || busy || !pending} title={!canReq ? t('Droit « réquisition » requis', 'Requisition right needed') : !pending ? t('Tout est déjà demandé pour ce dossier', 'Everything is already requested for this file') : t('Une réquisition par fournisseur, avec les lignes pas encore demandées', 'One requisition per supplier, with the lines not requested yet')} onClick={onMakeReqs}>
              <Plus size={16} aria-hidden="true" /> {t('Créer les réquisitions', 'Create requisitions')}{pending ? ` (${pending})` : ''}
            </button>
          </>
        }
      />
      <p className="fl-foot faint small">{t(`Tout vient de l’estimation ${file.estimate.no} : pour changer une composante, une opération ou un emballage, modifie l’estimation (le bouton + y mène).`, `Everything comes from estimate ${file.estimate.no}: to change a component, operation or packaging, edit the estimate (the + button goes there).`)}</p>
    </div>
  );
}

/**
 * The shop's purchasing form ("Formulaire d'achats pour Projet"): the project on top, then one line per material to buy —
 * code, supplier, quantity, budget, date needed, purchase order, date received, final balance. Lines come from the estimate
 * and can be completed, added and removed here; what is typed is kept on the file.
 */
function PurchaseCard({ title, subtitle, wo, qty, buys, form, onChange, canWork, ordered, onOrdered, statusOf, poOf, autoGot, aside }: {
  title: string;
  subtitle: string;
  wo: WorkOrder;
  qty: number;
  buys: FileBuy[];
  form: PurchaseForm;
  onChange: (p: PurchaseForm) => void;
  canWork: boolean;
  ordered: string[];
  onOrdered: (key: string) => void;
  statusOf: (product: string, key: string) => ReactNode;
  poOf: (product: string, key: string) => string;
  /** The purchase order of the line was received: the line is received. */
  autoGot: (product: string, key: string) => boolean;
  aside: ReactNode;
}) {
  const { t, fmtNum } = useI18n();
  const [open, setOpen] = useState(true);
  const money = (n: number) => n.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const hidden = form.hidden ?? [];
  const lines = form.lines ?? {};
  const extra = form.extra ?? [];
  const rows = [
    ...buys.filter((b) => !hidden.includes(b.key)).map((b) => ({ key: b.key, product: b.product, kind: b.kind as string, supplier: b.supplier ?? '', code: b.code ?? '', qty: b.qty ? fmtNum(b.qty) : '', budget: b.budget ? money(b.budget) : '', manual: false })),
    ...extra.map((e) => ({ key: e.key, product: e.product, kind: e.kind ?? 'other', supplier: '', code: '', qty: '', budget: '', manual: true })),
  ];
  const KINDS: [string, string, string][] = [['material', 'Matériau', 'Material'], ['packaging', 'Emballage', 'Packaging'], ['tooling', 'Matrice', 'Die'], ['subcontract', 'Sous-traitance', 'Subcontract'], ['other', 'Autre', 'Other']];
  const kindLabel = (k: string) => { const f = KINDS.find((x) => x[0] === k) ?? KINDS[4]; return t(f[1], f[2]); };
  /** Received: ticked here, or its purchase order was received. */
  const isGot = (r: { key: string; product: string }) => !!lines[r.key]?.got || autoGot(r.product, r.key);
  const gotCount = rows.filter(isGot).length;
  const setGot = (key: string, on: boolean) => setLine(key, on ? { got: true, ...(lines[key]?.received ? {} : { received: new Date().toISOString().slice(0, 10) }) } : { got: false });
  const set = (patch: Partial<PurchaseForm>) => onChange({ ...form, ...patch });
  const setLine = (key: string, patch: Partial<PurchaseLine>) => set({ lines: { ...lines, [key]: { ...(lines[key] ?? {}), ...patch } } });
  const add = () => set({ extra: [...extra, { key: `x_${Date.now().toString(36)}`, product: '', kind: 'material' }] });
  const remove = (key: string, manual: boolean) => (manual ? set({ extra: extra.filter((e) => e.key !== key) }) : set({ hidden: [...hidden, key] }));
  const cell = (key: string, field: Exclude<keyof PurchaseLine, 'got'>, dflt: string, label: string, type: 'text' | 'date' = 'text') => (
    <Saved value={lines[key]?.[field] ?? dflt} onSave={(v) => setLine(key, { [field]: v })} disabled={!canWork} ariaLabel={label} type={type} />
  );
  return (
    <section className={`fl-card fl-pf${open ? '' : ' shut'}`} id="fl-achats">
      <header>
        <h2>
          <button type="button" className="fl-pf-fold" aria-expanded={open} aria-label={open ? t('Replier le formulaire d’achats', 'Collapse the purchasing form') : t('Afficher le formulaire d’achats', 'Show the purchasing form')} title={open ? t('Replier', 'Collapse') : t('Afficher', 'Show')} onClick={() => setOpen(!open)}><ChevronRight size={18} aria-hidden="true" /></button>
          {title} <span className="fl-pf-sub">· {subtitle}</span>
        </h2>
        {aside}
      </header>
      {open && (<>
      <div className="fl-pf-head">
        <div><span>{t('# Dossier', '# File')}</span><b>{wo.docket?.bcNo || wo.no}</b></div>
        <div className="grow"><span>{t('Nom du projet', 'Project name')}</span><b>{wo.project}</b></div>
        <div><span>{t('Qté du projet', 'Project qty')}</span><b>{fmtNum(qty)}</b></div>
        <div className="grow"><span>{t('Client', 'Customer')}</span><b>{wo.customer}</b></div>
        <div><span>{t('Date de livraison', 'Delivery date')}</span><b>{wo.dueDate || '—'}</b></div>
        <div><span>PO</span><Saved value={form.po ?? ''} onSave={(v) => set({ po: v })} disabled={!canWork} ariaLabel="PO" /></div>
        <div className="fl-pf-cert">
          {([['fsc', 'FSC'], ['mixed', t('Mixte', 'Mixed')], ['recycled', t('Recyclé', 'Recycled')]] as const).map(([k, label]) => (
            <label key={k}><input type="checkbox" className="fl-box" checked={!!form[k]} disabled={!canWork} onChange={(e) => set({ [k]: e.target.checked })} /> {label}</label>
          ))}
        </div>
      </div>
      <div className="fl-pf-scroll">
        <table className="fl-pf-table">
          <thead>
            <tr>
              <th>{t('Matériaux', 'Materials')}</th>
              <th>{t('Type', 'Type')}</th>
              <th>{t('Code de produit', 'Product code')}</th>
              <th>{t('Fournisseur', 'Supplier')}</th>
              <th>{t('Qté', 'Qty')}</th>
              <th>{t('Budget $', 'Budget $')}</th>
              <th>{t('Date requise', 'Date needed')}</th>
              <th>{t('# Bon d’achat', '# Purchase order')}</th>
              <th>{t('Date de réception', 'Date received')}</th>
              <th>{t('Réquisition / achat', 'Requisition / purchase')}</th>
              <th className="v"><span>{t('Commandé', 'Ordered')}</span></th>
              <th className="v"><span>{t('Reçu', 'Received')}</span></th>
              <th aria-label={t('Retirer', 'Remove')} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={isGot(r) ? 'got' : ''}>
                <td className="mat">{r.manual ? <Saved value={r.product} onSave={(v) => set({ extra: extra.map((e) => (e.key === r.key ? { ...e, product: v } : e)) })} disabled={!canWork} ariaLabel={t('Matériau', 'Material')} /> : r.product}</td>
                <td className="kind">
                  {r.manual ? (
                    <select className="input fl-in" value={r.kind} disabled={!canWork} aria-label={t('Type', 'Type')} onChange={(e) => set({ extra: extra.map((x) => (x.key === r.key ? { ...x, kind: e.target.value } : x)) })}>
                      {KINDS.map((k) => <option key={k[0]} value={k[0]}>{t(k[1], k[2])}</option>)}
                    </select>
                  ) : (
                    <span className={`fl-kind ${r.kind}`}>{kindLabel(r.kind)}</span>
                  )}
                </td>
                <td>{cell(r.key, 'code', r.code, t('Code de produit', 'Product code'))}</td>
                <td>{cell(r.key, 'supplier', r.supplier, t('Fournisseur', 'Supplier'))}</td>
                <td className="n">{cell(r.key, 'qty', r.qty, t('Quantité', 'Quantity'))}</td>
                <td className="n">{cell(r.key, 'budget', r.budget, t('Budget', 'Budget'))}</td>
                <td>{cell(r.key, 'needBy', '', t('Date requise', 'Date needed'), 'date')}</td>
                <td>{cell(r.key, 'po', poOf(r.product, r.key), t('Bon d’achat', 'Purchase order'))}</td>
                <td>{cell(r.key, 'received', '', t('Date de réception', 'Date received'), 'date')}</td>
                <td className="fl-buystat">{statusOf(r.product, r.key)}</td>
                <td className="v"><input type="checkbox" className="fl-box" aria-label={`${t('Commandé', 'Ordered')} — ${r.product}`} checked={ordered.includes(r.key)} disabled={!canWork} onChange={() => onOrdered(r.key)} /></td>
                <td className="v"><input type="checkbox" className="fl-box" aria-label={`${t('Reçu', 'Received')} — ${r.product}`} checked={isGot(r)} disabled={!canWork || (autoGot(r.product, r.key) && !lines[r.key]?.got)} title={autoGot(r.product, r.key) ? t('Reçu : la commande d’achat est reçue', 'Received: the purchase order is received') : undefined} onChange={(e) => setGot(r.key, e.target.checked)} /></td>
                <td><button type="button" className="fl-pf-x" disabled={!canWork} aria-label={t('Retirer la ligne', 'Remove the line')} title={t('Retirer la ligne', 'Remove the line')} onClick={() => remove(r.key, r.manual)}><X size={15} aria-hidden="true" /></button></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={13} className="faint">{t('Aucun matériau à acheter.', 'No material to buy.')}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="fl-pf-foot">
        <button type="button" className="btn btn-sm" disabled={!canWork} onClick={add}><Plus size={14} aria-hidden="true" /> {t('Ajouter une ligne', 'Add a line')}</button>
        {hidden.length > 0 && <button type="button" className="btn btn-sm btn-ghost" disabled={!canWork} onClick={() => set({ hidden: [] })}>{t(`Rétablir les lignes retirées (${hidden.length})`, `Restore removed lines (${hidden.length})`)}</button>}
        <span className="fl-pf-count">{t(`${gotCount} / ${rows.length} reçu(s)`, `${gotCount} / ${rows.length} received`)}</span>
        <span className="faint small">{t('Les matériaux, emballages, la matrice et la sous-traitance viennent de l’estimation; tout se corrige ici.', 'Materials, packaging, the die and subcontracting come from the estimate; everything can be corrected here.')}</span>
      </div>
      </>)}
    </section>
  );
}

/** The production file of a project: basic information and details, read from its estimate. */
export function FilePage() {
  const { id } = useParams();
  const { t } = useI18n();
  const { rows, loading } = useCollection(workOrders);
  const wo = rows.find((w) => w.id === id);
  if (!wo) {
    return (
      <Page>
        <div className="card">
          <Empty icon={<FolderOpen size={36} />} title={loading ? t('Chargement…', 'Loading…') : t('Dossier introuvable', 'File not found')} />
        </div>
      </Page>
    );
  }
  return <FileScreen key={wo.id} wo={wo} />;
}
