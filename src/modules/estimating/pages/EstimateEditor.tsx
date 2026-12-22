import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Save, Send, Trophy, XCircle, Copy, FileDown, StickyNote, RotateCcw, History as HistoryIcon,
  Palette, Check, ExternalLink, AlertTriangle, Calculator, Trash2,
} from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE, uid, useCollection } from '@/data/db';
import { logAudit, users } from '@/data/stores';
import { useI18n, type L } from '@/i18n';
import { Page } from '@/components/Page';
import { Can, Modal, useToast } from '@/components/ui';
import { Stages } from '@/components/Stages';
import { estimates, getEstSettings, materials, nextEstimateNo } from '../stores';
import { saveStudio, transitionRequest } from '@/modules/sales/stores';
import { changeWorkOrderEstimate, createWorkOrder, workOrders } from '@/modules/workorders/stores';
import { STYLES } from '../catalog';
import { AutoBadge, EST_STAGES, EST_STATUS, EstStatusBadge, estStageIndex, isEditable, useEstSettings } from '../ui';
import { itemChosenPrice } from '../extras';
import { chosenQty, itemsOf, withItems } from '../items';
import { ItemsSection } from '../components/ItemsSection';
import { SummarySection } from '../components/SummarySection';
import { ProductGeneratorSection } from '../components/ProductGeneratorSection';
import { NewEstimate } from './NewEstimate';
import { Section, SourceFiles } from '../components/bits';
import { LostReasonModal } from '../components/LostReasonModal';
import { lostLabel, type LostInfo } from '../lost';
import type { Estimate, EstimateItem, EstimateStatus } from '../types';

/** Sales stage each estimating action moves the request to (server-owned transition). */
type SalesTo = 'review' | 'quote_ready' | 'estimating';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Ids of the estimates currently open in an editor (a React StrictMode re-mount must not look like leaving the page). */
const openEditors = new Set<string>();

/** Nothing was typed into the estimate: it can be dropped when the user leaves. */
const isBlankEstimate = (e: Estimate) =>
  !e.customer.trim() && !e.project.trim() && !(e.contact ?? '').trim() && !(e.email ?? '').trim() && !(e.items?.length) && !e.internalNotes.trim() && !e.requestId && !e.sourceFileIds?.length;

export async function blankEstimate(userId: string): Promise<Estimate> {
  const s = await getEstSettings();
  const now = new Date().toISOString();
  return {
    id: uid('est_'),
    no: '',
    status: 'draft',
    customer: '',
    contact: '',
    email: '',
    project: '',
    dueDate: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10),
    ownerId: userId,
    spec: {
      type: 'folding', style: STYLES.folding[0].code, lengthMm: 80, widthMm: 50, heightMm: 150, materialId: 'mat1',
      printProcess: 'offset', colorsOutside: 4, colorsInside: 0, finishes: [], options: [], newDie: true, notes: '',
    },
    quantities: [1000, 5000, 10000],
    marginPct: s.defaultMarginPct,
    items: [],
    internalNotes: '',
    createdAt: now,
    updatedAt: now,
    createdBy: userId,
    history: [],
  };
}

/** Remount per estimate so state never leaks between records. */
export function EstimateEditorRoute() {
  const { id } = useParams();
  const { state } = useLocation();
  const st = state as { copy?: Estimate; mode?: string } | null;
  const copyId = st?.copy?.id ?? '';
  // "Nouvelle estimation" first asks how to start (AI conversation, product configurator or manual); a copy and a chosen way create the record at once.
  if (id === 'new' && !st?.copy && !st?.mode) return <NewEstimate />;
  return <EstimateEditor key={id === 'new' ? `new:${copyId}:${st?.mode ?? ''}` : id} />;
}

function EstimateEditor() {
  const { id } = useParams();
  const isNew = id === 'new';
  const location = useLocation();
  const nav = useNavigate();
  const { t, fmtMoney, fmtNum, fmtDate } = useI18n();
  const { user, can } = useAuth();
  const toast = useToast();
  const { rows: mats } = useCollection(materials);
  const { rows: allUsers } = useCollection(users);
  const settings = useEstSettings();
  const [est, setEst] = useState<Estimate | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [note, setNote] = useState('');
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioBrief, setStudioBrief] = useState('');
  const creating = useRef(false);
  const fresh = !!(location.state as { fresh?: boolean } | null)?.fresh;
  /** Where a new estimate lands: Client et projet (by hand), the product generator (configurator) or the item list (AI quote). */
  const focus = (location.state as { focus?: string } | null)?.focus ?? 'client';
  useEffect(() => {
    const copy = (location.state as { copy?: Estimate } | null)?.copy;
    if (isNew) {
      // A new estimate always starts with Client et projet open, even if it was folded last time.
      const mode = (location.state as { mode?: string } | null)?.mode;
      try {
        localStorage.removeItem('imago:ui:est-fold:client');
        if (mode === 'configurator') localStorage.removeItem('imago:ui:est-fold:product-generator');
      } catch { /* storage unavailable */ }
      // The record is created right away so it has its number (S26-0001…) and nothing is lost if the user leaves.
      if (!user || creating.current) return;
      creating.current = true;
      (async () => {
        const next: Estimate = { ...(copy ?? (await blankEstimate(user.id))) };
        next.no = await nextEstimateNo();
        next.history = [{ at: next.createdAt, userId: user.id, action: 'created' }, ...next.history];
        Object.assign(next, withItems(next, itemsOf(next)));
        await estimates.insert(next);
        await logAudit(user.id, 'estimating.create', `${next.no} ${next.customer}`);
        nav(`/estimating/${next.id}`, { replace: true, state: { fresh: true, focus: mode === 'configurator' ? 'generator' : 'client' } });
      })().catch((e) => {
        creating.current = false;
        toast(errText(e), 'err');
      });
    } else if (id) estimates.get(id).then((e) => setEst(e ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isNew, user, location.state]);

  // Autosave: a few seconds after the last change, and when the user leaves the page.
  const saveRef = useRef<(() => Promise<unknown>) | null>(null);
  const dirtyRef = useRef(false);
  const estRef = useRef<Estimate | null>(null);
  const [autoSavedAt, setAutoSavedAt] = useState<string | null>(null);
  dirtyRef.current = dirty;
  estRef.current = est;
  useEffect(() => {
    if (!dirty || !est || isNew) return;
    const timer = window.setTimeout(() => {
      saveRef.current?.().then(() => setAutoSavedAt(new Date().toISOString())).catch(() => { /* the Save button shows the error */ });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [dirty, est, isNew]);
  useEffect(() => {
    const flush = () => { if (dirtyRef.current) saveRef.current?.().catch(() => {}); };
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    const id0 = estRef.current?.id;
    if (id0) openEditors.add(id0);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      flush();
      // A record created by "Nouvelle estimation" and left completely empty is removed again, so the list does not fill with blanks.
      const e = estRef.current;
      if (e && fresh) {
        openEditors.delete(e.id);
        window.setTimeout(async () => {
          if (openEditors.has(e.id)) return;
          const cur = await estimates.get(e.id);
          if (cur && isBlankEstimate(cur)) await estimates.remove(cur.id);
        }, 800);
      }
    };
  }, [est?.id, fresh]);

  // "Nouvelle estimation" lands on Client et projet: the section is opened, scrolled to and the Client field is ready to type in.
  const ready = fresh && !!est;
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      const section = document.getElementById(focus === 'generator' ? 'product-generator' : focus === 'items' ? 'items' : 'client');
      if (!section) return;
      section.style.scrollMarginTop = '90px';
      section.scrollIntoView({ block: 'start' });
      if (focus === 'client') section.querySelector<HTMLInputElement>('.client-combo input')?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [ready]);

  if (!est) return null;

  const editable = isEditable(est.status) && can('estimating.edit');
  const canApprove = can('estimating.approve');
  const seeCosts = can('estimating.pricing.view');
  const set =(patch: Partial<Estimate>) => {
    setEst({ ...est, ...patch });
    setDirty(true);
  };
  const userName = (uid: string) => allUsers.find((u) => u.id === uid)?.displayName ?? uid;

  /** Saves `base` with a patch; creates the record the first time. */
  const saveEst = async (base: Estimate, patch: Partial<Estimate> = {}, action?: string, noteText?: string): Promise<Estimate> => {
    const now = new Date().toISOString();
    const next: Estimate = {
      ...base,
      ...patch,
      updatedAt: now,
      history: action ? [...base.history, { at: now, userId: user!.id, action, note: noteText }] : base.history,
    };
    if (!(await estimates.get(next.id))) {
      next.no = await nextEstimateNo();
      next.history = [{ at: next.createdAt, userId: user!.id, action: 'created' }, ...next.history];
      Object.assign(next, withItems(next, itemsOf(next)));
      await estimates.insert(next);
      await logAudit(user!.id, 'estimating.create', `${next.no} ${next.customer}`);
    } else {
      // A client taken off the estimate must be sent as null: an absent field would leave the old one on the server.
      await estimates.update(next.id, { ...next, clientId: next.clientId ?? (null as unknown as undefined) });
    }
    setEst(next);
    setDirty(false);
    if (isNew) nav(`/estimating/${next.id}`, { replace: true });
    return next;
  };
  const persist = (patch: Partial<Estimate> = {}, action?: string, noteText?: string) => saveEst(est, patch, action, noteText);

  /**
   * "Créer dossier" from an item: saves the estimate with the item as it is now, creates a production file for that item,
   * points the file at this estimate (so the file reads its operations, purchases and budget from it) and opens it.
   */
  const createFile = async (item: EstimateItem) => {
    if (!est.customer.trim() || !est.project.trim()) {
      toast(t('Client et projet requis.', 'Customer and project are required.'), 'err');
      return;
    }
    setBusy(true);
    try {
      const list = itemsOf(est);
      const next = list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];
      // A locked estimate (sent, approved…) is read as it is stored; an editable one is saved first so the file sees the item as shown.
      const saved = editable ? await saveEst(est, withItems(est, next)) : est;
      const savedItem = itemsOf(saved).find((x) => x.id === item.id) ?? item;
      const already = (await workOrders.list()).find((w) => w.estimateId === saved.id);
      if (already && !window.confirm(t(`Le dossier ${already.no} existe déjà pour cette soumission. Créer quand même un autre dossier pour « ${savedItem.name} » ?`, `File ${already.no} already exists for this quote. Create another file for "${savedItem.name}" anyway?`))) {
        nav(`/workorders/dossier/${already.id}`);
        return;
      }
      const sp = savedItem.spec;
      const wo = await createWorkOrder(
        {
          customer: saved.customer,
          project: saved.project,
          contact: saved.contact,
          dueDate: saved.dueDate,
          quantity: chosenQty(savedItem),
          specSummary: [savedItem.name, sp.lengthMm && sp.widthMm && sp.heightMm ? `${sp.lengthMm} × ${sp.widthMm} × ${sp.heightMm} mm` : ''].filter(Boolean).join(' — '),
          representativeId: saved.representativeId,
          item: savedItem.name,
        },
        user!.id,
      );
      await changeWorkOrderEstimate(wo, { id: saved.id, no: saved.no }, user!.id);
      toast(t(`Dossier ${wo.no} créé pour « ${savedItem.name} ».`, `File ${wo.no} created for "${savedItem.name}".`));
      nav(`/workorders/dossier/${wo.id}`);
    } catch (e) {
      toast(errText(e) || t('Création du dossier impossible.', 'Could not create the file.'), 'err');
    } finally {
      setBusy(false);
    }
  };
  saveRef.current = editable && !busy ? () => persist() : null;

  /**
   * Moves the estimate to a new status. With a sales request and a sales stage, the sales route performs the
   * transition (it also updates the estimate; in dev mode the browser stand-in does). Without a request, the estimate is updated directly.
   */
  const transition = async (next: EstimateStatus, salesTo: SalesTo | null, msg: string, noteText?: string, extra: Partial<Estimate> = {}) => {
    if (!est.customer.trim() || !est.project.trim()) return toast(t('Client et projet requis.', 'Customer and project are required.'), 'err');
    setBusy(true);
    try {
      if (salesTo && est.requestId) {
        if (dirty) await persist();
        await transitionRequest(est.requestId, salesTo, noteText);
        const fresh = await estimates.get(est.id);
        if (fresh) setEst(fresh);
        setDirty(false);
      } else {
        await persist({ status: next, ...extra }, next, noteText);
      }
      await logAudit(user!.id, `estimating.${next}`, est.no || est.customer);
      toast(msg);
    } catch (e) {
      toast(errText(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  const confirmLost = async (info: Omit<LostInfo, 'at' | 'userId'>) => {
    setLostOpen(false);
    const summary = [...info.reasons.map((k) => t(lostLabel(k))), info.other, info.competitor && `${t('Concurrent', 'Competitor')} : ${info.competitor}`, info.note].filter(Boolean).join(' · ');
    await transition('lost', null, t('Soumission perdue', 'Quote lost'), summary, { lost: { ...info, at: new Date().toISOString(), userId: user!.id } });
  };

  const confirmReturn = async () => {
    const text = note.trim();
    if (!text) return;
    setNoteOpen(false);
    setNote('');
    await transition('costing', 'estimating', t('Renvoyée en révision', 'Sent back for revision'), text);
  };

  const requestStudio = async () => {
    if (!est.requestId || !studioBrief.trim()) return;
    setBusy(true);
    try {
      await saveStudio(est.requestId, { status: 'requested', brief: studioBrief.trim(), fileIds: [] });
      setStudioOpen(false);
      setStudioBrief('');
      toast(t('Demande envoyée au studio', 'Request sent to the studio'));
    } catch (e) {
      toast(errText(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(t(`Supprimer l’estimation « ${est.project || est.no} » ? Cette action est irréversible.`, `Delete the estimate "${est.project || est.no}"? This cannot be undone.`) + (est.requestId ? t('\n\nElle est liée à une demande de vente.', '\n\nIt is linked to a sales request.') : ''))) return;
    setBusy(true);
    try {
      await estimates.remove(est.id);
      await logAudit(user!.id, 'estimating.delete', `${est.no} ${est.customer}`);
      setDirty(false);
      toast(t('Estimation supprimée', 'Estimate deleted'));
      nav('/estimating/list', { replace: true });
    } catch (e) {
      toast(errText(e), 'err');
      setBusy(false);
    }
  };

  const duplicate = () => {
    const now = new Date().toISOString();
    const copy: Estimate = { ...structuredClone(est), id: uid('est_'), no: '', status: 'draft', requestId: undefined, autoGenerated: false, createdAt: now, updatedAt: now, createdBy: user!.id, history: [] };
    nav('/estimating/new', { state: { copy } });
  };

  /**
   * "Réviser": a new quote copied from this one, numbered at the end R1, R2, R3… (S26-0004-R1). The quote it comes from stays as it is
   * (sent, won or lost); the revision opens in "Révision" so it can be edited.
   */
  const reviseQuote = async () => {
    if (isNew || busy || !est.no) return;
    setBusy(true);
    try {
      const current = dirty && editable ? await persist() : est;
      const base = current.no.replace(/-R\d+$/i, '');
      const last = (await estimates.list()).reduce((m, e) => (e.no.startsWith(`${base}-R`) ? Math.max(m, Number(/-R(\d+)$/i.exec(e.no)?.[1] ?? 0)) : m), 0);
      const no = `${base}-R${last + 1}`;
      const now = new Date().toISOString();
      const next: Estimate = {
        ...structuredClone(current),
        id: uid('est_'),
        no,
        status: 'revision',
        requestId: undefined,
        autoGenerated: false,
        lost: undefined,
        revisionOf: current.id,
        createdAt: now,
        updatedAt: now,
        createdBy: user!.id,
        history: [
          { at: now, userId: user!.id, action: 'created' },
          { at: now, userId: user!.id, action: 'revision', note: `Révision de ${current.no}` },
        ],
      };
      Object.assign(next, withItems(next, itemsOf(next)));
      await estimates.insert(next);
      await logAudit(user!.id, 'estimating.revise', `${no} ← ${current.no}`);
      toast(t(`Révision ${no} créée`, `Revision ${no} created`));
      nav(`/estimating/${next.id}`);
    } catch (e) {
      toast(errText(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  const headerActions = (
    <div className="row row-wrap">
      {est.no && (
        <Can permission="estimating.edit">
          <button className="btn" onClick={duplicate}>
            <Copy size={16} /> {t('Dupliquer', 'Duplicate')}
          </button>
        </Can>
      )}
      {est.no && (
        <Can permission="estimating.edit">
          <button className="btn" disabled={busy} onClick={remove}>
            <Trash2 size={16} /> {t('Supprimer', 'Delete')}
          </button>
        </Can>
      )}
      <button className="btn" disabled title={t('Bientôt disponible', 'Coming soon')}>
        <FileDown size={16} /> {t('Soumission PDF', 'Quote PDF')}
      </button>
      {editable && (
        <button className="btn" disabled={busy} onClick={() => persist().then(() => toast(t('Estimation enregistrée', 'Estimate saved')))}>
          <Save size={16} /> {t('Enregistrer', 'Save')}
        </button>
      )}
      {est.status === 'draft' && editable && (
        <button className="btn btn-primary" disabled={busy} onClick={() => transition('costing', null, t('Chiffrage commencé', 'Costing started'))}>
          <Calculator size={16} /> {t('Commencer le chiffrage', 'Start costing')}
        </button>
      )}
      {(est.status === 'costing' || est.status === 'revision') && editable && (
        <button className="btn btn-primary" disabled={busy} onClick={() => transition('review', 'review', t('Estimation prête pour révision', 'Estimate ready for review'))}>
          <Send size={16} /> {t('Marquer prêt pour révision', 'Mark ready for review')}
        </button>
      )}
      {est.status === 'review' && canApprove && (
        <>
          <button className="btn" disabled={busy} onClick={() => setNoteOpen(true)}>
            <RotateCcw size={16} /> {t('Renvoyer en révision (note requise)', 'Send back to revision (note required)')}
          </button>
          <button className="btn btn-primary btn-lg-prominent" disabled={busy} onClick={() => transition('approved', 'quote_ready', t('Approuvée — renvoyée aux ventes', 'Approved — back to sales'))}>
            <Check size={16} /> {t('Approuver et renvoyer aux ventes', 'Approve and return to sales')}
          </button>
        </>
      )}
      {est.status === 'approved' && canApprove && !est.requestId && (
        <button className="btn btn-primary" disabled={busy} onClick={() => transition('sent', null, t('Soumission envoyée au client', 'Quote sent to customer'))}>
          <Send size={16} /> {t('Marquer soumise au client', 'Mark sent to customer')}
        </button>
      )}
      {est.status === 'sent' && canApprove && (
        <>
          <button className="btn" disabled={busy} onClick={() => setLostOpen(true)}>
            <XCircle size={16} /> {t('Perdue', 'Lost')}
          </button>
          <button className="btn btn-primary" disabled={busy} onClick={() => transition('won', null, t('Approuvée par le client — imago atteint', 'Approved by the client — imago reached'))}>
            <Trophy size={16} /> {t('Approuvé', 'Approved')}
          </button>
        </>
      )}
      {(est.status === 'sent' || est.status === 'lost') && canApprove && (
        <button className="btn btn-ghost" disabled={busy} onClick={() => transition('revision', null, t('Passée en révision', 'Moved to revision'), undefined, { lost: undefined })}>
          <RotateCcw size={16} /> {t('Révision', 'Revision')}
        </button>
      )}
      {est.requestId && can('estimating.edit') && (
        <button className="btn" disabled={busy} onClick={() => setStudioOpen(true)}>
          <Palette size={16} /> {t('Demander le studio', 'Ask the studio')}
        </button>
      )}
    </div>
  );

  const items = itemsOf(est);
  const setItems = (list: EstimateItem[]) => set(withItems(est, list));
  const itemTotal = (it: EstimateItem) =>
    itemChosenPrice(it, mats.find((m) => m.id === it.spec.materialId), settings);
  const grandTotal = items.reduce((sum, it) => sum + (itemTotal(it)?.price ?? 0), 0);

  const topNotices = (
    <>
      {est.status === 'lost' && est.lost && (
        <section className="card card-pad est-lost" aria-label={t('Raison de la perte', 'Reason for the loss')}>
          <h3 className="row" style={{ gap: 8, fontSize: 15 }}><XCircle size={16} /> {t('Soumission perdue', 'Quote lost')}</h3>
          <ul className="small" style={{ margin: '6px 0 0' }}>
            {est.lost.reasons.map((k) => <li key={k}>{t(lostLabel(k))}{k === 'other' && est.lost?.other ? ` : ${est.lost.other}` : ''}</li>)}
          </ul>
          {(est.lost.competitor || est.lost.competitorPrice) && (
            <p className="small" style={{ margin: '8px 0 0' }}>
              {t('Concurrent', 'Competitor')} : <strong>{est.lost.competitor || '—'}</strong>
              {est.lost.competitorPrice ? <> · {t('Prix', 'Price')} : <strong>{fmtMoney(est.lost.competitorPrice)}</strong></> : null}
            </p>
          )}
          {est.lost.note && <p className="small muted" style={{ margin: '8px 0 0' }}>{est.lost.note}</p>}
        </section>
      )}
      {est.assumptions && est.assumptions.length > 0 && (
        <section className="card card-pad est-assumptions" aria-label={t('Hypothèses', 'Assumptions')}>
          <h3 className="row" style={{ gap: 8, fontSize: 15 }}>
            <AlertTriangle size={16} /> {t('Hypothèses de l’estimation automatique — à vérifier', 'Assumptions of the automatic estimate — to verify')}
          </h3>
          <ul className="small">
            {est.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </section>
      )}
      {(est.requestId || (est.sourceFileIds?.length ?? 0) > 0) && (
        <section className="card card-pad est-links">
          {est.requestId && (
            <div className="row row-wrap" style={{ justifyContent: 'space-between', marginBottom: est.sourceFileIds?.length ? 12 : 0 }}>
              <span className="small muted">{t('Demande de vente d’origine', 'Originating sales request')} <span className="mono">{est.requestId}</span></span>
              <Link className="btn btn-sm" to={`/sales?r=${encodeURIComponent(est.requestId)}`}>
                <ExternalLink size={14} /> {t('Ouvrir la demande', 'Open request')}
              </Link>
            </div>
          )}
          <SourceFiles ids={est.sourceFileIds ?? []} title={t('Fichiers de la demande', 'Request files')} />
        </section>
      )}
    </>
  );

  const historyTab = (
    <Section id="history" title={t('Historique', 'History')} icon={<HistoryIcon size={16} />}>
      {est.requestId && (
        <p className="small" style={{ marginTop: 0 }}>
          <Link to={`/sales?r=${encodeURIComponent(est.requestId)}`}>{t('Voir l’historique de la demande de vente', 'See the sales request history')}</Link>
        </p>
      )}
      {est.history.length ? (
        <ol className="timeline" style={{ padding: 0 }}>
          {[...est.history].reverse().map((h, i) => (
            <li key={i}>
              <div className="tl-dot" />
              <div className="small">
                <strong>
                  {h.action === 'created'
                    ? t('Créée', 'Created')
                    : (EST_STATUS as Record<string, [L, string] | undefined>)[h.action]
                      ? t((EST_STATUS as Record<string, [L, string]>)[h.action][0])
                      : h.action}
                </strong>{' '}
                <span className="faint">· {fmtDate(h.at, true)} · {userName(h.userId)}</span>
                {h.note && <div className="muted">{h.note}</div>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="faint small">{t('Aucun événement pour le moment.', 'No events yet.')}</p>
      )}
    </Section>
  );

  return (
    <Page wide>
      <Link to="/estimating/list" className="btn btn-ghost btn-sm" style={{ marginBottom: 12, marginLeft: -10 }}>
        <ArrowLeft size={16} /> {t('Estimations', 'Estimates')}
      </Link>

      <div className="page-head">
        <div>
          <div className="eyebrow">{est.customer || t('Nouvelle estimation', 'New estimate')}</div>
          <h1>
            {est.project || t('Sans titre', 'Untitled')} {est.no && <span className="mono faint" style={{ fontSize: 18 }}>{est.no}</span>}
          </h1>
          <div className="row row-wrap" style={{ marginTop: 8 }}>
            <EstStatusBadge status={est.status} />
            <AutoBadge show={est.autoGenerated} />
            {dirty ? (
              <span className="badge badge-warn">{t('Enregistrement automatique…', 'Autosaving…')}</span>
            ) : (
              autoSavedAt && <span className="badge badge-ok">{t('Enregistrée automatiquement', 'Autosaved')} · {fmtDate(autoSavedAt)}</span>
            )}
            {est.requestId && !API_MODE && (
              <span className="faint small">
                {t('Mode démo : demande de vente simulée dans ce navigateur (sans courriel ni IA)', 'Demo mode: sales request simulated in this browser (no e-mail, no AI)')}
              </span>
            )}
          </div>
        </div>
        {headerActions}
      </div>

      <div className="card card-pad" style={{ marginBottom: 16 }}>
        <Stages stages={EST_STAGES} current={estStageIndex(est.status)} complete={est.status === 'won'} />
      </div>

      {est.status === 'review' && (
        <div className="est-review-banner small" role="status">
          <strong>{t('Cette estimation attend une révision.', 'This estimate is waiting for review.')}</strong>{' '}
          {est.autoGenerated
            ? t('Elle a été construite automatiquement : vérifiez les hypothèses avant d’approuver.', 'It was built automatically: check the assumptions before approving.')
            : t('Vérifiez le plan, les prix et le rapport avant de renvoyer aux ventes.', 'Check the blueprint, prices and report before returning it to sales.')}
        </div>
      )}

      <div className="est-layout">
        <div className="stack est-main">
          {topNotices}
          {/* The product generator belongs to "Nouvelle estimation › Configurateur de produits": only an estimate started that way shows it. */}
          {focus === 'generator' && <ProductGeneratorSection items={items} onItems={setItems} editable={editable} seeCosts={seeCosts} />}
          <ItemsSection
            est={est}
            items={items}
            onItems={setItems}
            onChange={set}
            editable={editable}
            seeCosts={seeCosts}
            onCreateFile={can('workorders.manage') && !busy ? createFile : undefined}
            ensureSaved={() => persist()}
            onSourceFile={(fileId) => set({ sourceFileIds: [...(est.sourceFileIds ?? []), fileId] })}
            onRevise={can('estimating.edit') && !busy ? reviseQuote : undefined}
            onReopen={
              (est.status === 'sent' || est.status === 'lost') && canApprove
                ? () => transition('revision', null, t('Passée en révision', 'Moved to revision'), undefined, { lost: undefined })
                : undefined
            }
          />
          <SummarySection items={items} onItems={setItems} editable={editable} seeCosts={seeCosts} />
          <fieldset disabled={!editable} className="stack est-fieldset">
            <Section id="notes" title={t('Notes internes', 'Internal notes')} icon={<StickyNote size={16} />}>
              <textarea className="textarea" style={{ minHeight: 110 }} value={est.internalNotes} onChange={(e) => set({ internalNotes: e.target.value })} placeholder={t('Visible uniquement à l’interne', 'Internal only')} />
            </Section>
          </fieldset>
          {historyTab}
        </div>

        <aside className="est-summary">
          <div className="card">
            <div className="card-head">
              <h3>{t('Résumé', 'Summary')}</h3>
              <EstStatusBadge status={est.status} />
            </div>
            <dl className="est-facts">
              <dt>{t('Client', 'Client')}</dt>
              <dd>{est.customer || '—'}</dd>
              <dt>{t('Projet', 'Project')}</dt>
              <dd>{est.project || '—'}</dd>
            </dl>
            <div className="est-prices">
              {items.map((it) => (
                <div key={it.id}>
                  <span>{it.name || t('Sans nom', 'Unnamed')} · {fmtNum(chosenQty(it))}</span>
                  <strong>{fmtMoney(itemTotal(it)?.unitPrice ?? 0)}</strong>
                  <span className="faint small">{fmtMoney(itemTotal(it)?.price ?? 0)}</span>
                </div>
              ))}
              {items.length > 1 && (
                <div>
                  <span>{t('Total', 'Total')}</span>
                  <strong>{fmtMoney(grandTotal)}</strong>
                  <span />
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      <LostReasonModal open={lostOpen} busy={busy} onClose={() => setLostOpen(false)} onConfirm={confirmLost} />

      <Modal
        open={noteOpen}
        onClose={() => setNoteOpen(false)}
        title={t('Renvoyer en révision', 'Send back to revision')}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setNoteOpen(false)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={!note.trim() || busy} onClick={confirmReturn}>{t('Renvoyer', 'Send back')}</button>
          </>
        }
      >
        <p className="small muted" style={{ marginTop: 0 }}>
          {t('Expliquez ce qui doit être revu. La note reste dans l’historique.', 'Explain what must be reviewed. The note stays in the history.')}
        </p>
        <textarea
          className="textarea"
          autoFocus
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-label={t('Note de révision', 'Review note')}
          placeholder={t('Ex. : vérifier la charge du carton, confirmer les dimensions…', 'E.g. check board strength, confirm dimensions…')}
        />
      </Modal>

      <Modal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        title={t('Demander le studio', 'Ask the studio')}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setStudioOpen(false)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={!studioBrief.trim() || busy} onClick={requestStudio}>{t('Envoyer la demande', 'Send request')}</button>
          </>
        }
      >
        <p className="small muted" style={{ marginTop: 0 }}>
          {t('Décrivez ce que le studio doit préparer : croquis, gabarit, fichier d’art.', 'Describe what the studio should prepare: sketch, dieline, artwork file.')}
        </p>
        <textarea
          className="textarea"
          autoFocus
          value={studioBrief}
          onChange={(e) => setStudioBrief(e.target.value)}
          aria-label={t('Demande au studio', 'Studio brief')}
        />
      </Modal>
    </Page>
  );
}

