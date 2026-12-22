import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Pencil, Play, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE } from '@/data/db';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { lostLabel } from '@/modules/estimating/lost';
import { COMMERCIAL_LABEL, COMMERCIAL_STAGES, isOpenStage, OPPORTUNITY_TYPES, seesAmounts, TYPE_LABEL, type AmountSource, type CountedLines, type Money, type OpportunityRow, type OpportunityType } from '../opportunities';
import { bcOrdersFor, linkBcOrder, saveDeal, setOpportunityType, startWork, type CandidateOrder, type DealInput, type PipelineView } from '../opportunityStore';
import type { CommercialEvent } from '../opportunities';
import { parseAmount, useMoves, WARNING_LABEL } from './OpportunityBits';

const SOURCE: Record<AmountSource, { fr: string; en: string }> = {
  accepted: { fr: 'offre acceptée', en: 'accepted quote' },
  quote: { fr: 'offre envoyée', en: 'quote sent' },
  estimate: { fr: 'estimation', en: 'estimate' },
  typed: { fr: 'montant saisi', en: 'typed amount' },
  none: { fr: 'aucun', en: 'none' },
};
export const LINE_LABEL: Record<keyof CountedLines, { fr: string; en: string }> = {
  pipeline: { fr: 'Pipeline ouvert', en: 'Open pipeline' },
  accepted: { fr: 'Accepté, pas commandé', en: 'Accepted, not ordered' },
  ordered: { fr: 'Commandé, pas facturé', en: 'Ordered, not invoiced' },
  invoiced: { fr: 'Facturé', en: 'Invoiced' },
};

/** The commercial side of one request: stage, classification, amounts and links. Shown on the board and on the request. */
export function OpportunityPanel({ row, view, history = [], reload }: { row: OpportunityRow; view: PipelineView; history?: CommercialEvent[]; reload: () => void }) {
  const { t, fmtDate, fmtMoney, fmtNum } = useI18n();
  const { can, user } = useAuth();
  const userName = useUserName();
  const toast = useToast();
  const { move, busy, dialogs } = useMoves(reload);
  const [editing, setEditing] = useState(false);
  const [working, setWorking] = useState(false);
  const canEdit = can('sales.opportunities.edit');
  const m = row.money;
  // Weighting only means something while the sale can still be won or lost.
  const open = !row.commercialStage || isOpenStage(row.commercialStage);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setWorking(true);
    try { await fn(); toast(done); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'err'); } finally { setWorking(false); reload(); }
  };
  const cur = (n: number | null | undefined, c = m?.currency) => (n == null ? '—' : fmtMoney(n, c));

  return (
    <div className="op-panel">
      <ol className="op-steps" aria-label={t('Étape commerciale', 'Commercial stage')}>
        {COMMERCIAL_STAGES.map((s) => (
          <li key={s}>
            <button type="button" className={`op-step s-${s}`} aria-current={row.commercialStage === s ? 'step' : undefined} disabled={!canEdit || busy || !row.commercialStage || row.commercialStage === s} onClick={() => move(row, s)}>{t(COMMERCIAL_LABEL[s])}</button>
          </li>
        ))}
      </ol>
      {!row.commercialStage && <p className="small muted">{t('Cette demande n’a pas encore d’étape commerciale : classez les demandes existantes dans Pipeline.', 'This request has no commercial stage yet: sort the existing requests in Pipeline.')}</p>}
      {row.suggestion && canEdit && (
        <div className="op-suggest" role="status">
          <span>{t('Le travail a avancé. Passer la vente à', 'The work has moved on. Move the sale to')} « {t(COMMERCIAL_LABEL[row.suggestion])} » ?</span>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => move(row, row.suggestion!)}><ArrowRight size={14} aria-hidden="true" /> {t('Confirmer', 'Confirm')}</button>
        </div>
      )}
      {row.commercialStage === 'lost' && row.lost && (
        <p className="small"><strong>{t('Raison', 'Reason')} :</strong> {row.lost.reasons.map((k) => (k === 'other' ? row.lost?.other ?? t(lostLabel(k)) : t(lostLabel(k)))).join(', ')}{row.lost.competitor ? ` (${row.lost.competitor})` : ''}{row.lost.note ? `. ${row.lost.note}` : ''}</p>
      )}

      <div className="op-line">
        <label className="field op-type">
          <span>{t('Type d’opportunité', 'Opportunity type')}</span>
          <select className="select" value={row.type ?? ''} disabled={!canEdit || working} onChange={(e) => void run(() => setOpportunityType(row.id, e.target.value as OpportunityType), t('Type enregistré', 'Type saved'))}>
            <option value="" disabled>{t('À choisir…', 'To choose…')}</option>
            {OPPORTUNITY_TYPES.map((x) => <option key={x} value={x}>{t(TYPE_LABEL[x])}</option>)}
          </select>
        </label>
        {!row.type && row.proposedType && canEdit && (
          <button type="button" className="btn btn-sm" disabled={working} onClick={() => void run(() => setOpportunityType(row.id, row.proposedType!), t('Type enregistré', 'Type saved'))}>{t('Proposé', 'Suggested')} : {t(TYPE_LABEL[row.proposedType])}</button>
        )}
        <span className="spacer" />
        {row.operationalStage === null && canEdit && can('sales.edit') && (
          <button type="button" className="btn btn-sm" disabled={working} onClick={() => void run(() => startWork(row.id, user?.id), t('Estimation commencée', 'Estimate started'))}><Play size={14} aria-hidden="true" /> {t('Commencer l’estimation', 'Start the estimate')}</button>
        )}
        {canEdit && seesAmounts(view.sight, row.ownerId) && <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true" /> {t('Modifier les montants', 'Edit amounts')}</button>}
      </div>

      {m ? (
        <>
          <dl className="op-facts">
            <div><dt>{t('Revenu estimé', 'Estimated revenue')}</dt><dd>{cur(m.revenue)}<small>{t(SOURCE[m.source])}</small></dd></div>
            {m.costs && <>
              <div><dt>{t('Coût estimé', 'Estimated cost')}</dt><dd>{cur(m.costs.cost)}<small>{m.costs.source === 'copy' ? t('gardé avec l’offre', 'kept with the quote') : m.costs.source === 'none' ? '' : t(SOURCE[m.costs.source])}</small></dd></div>
              <div><dt>{t('Profit brut estimé', 'Estimated gross profit')}</dt><dd>{cur(m.costs.profit)}</dd></div>
              <div><dt>{t('Marge brute', 'Gross margin')}</dt><dd>{m.costs.margin === null ? '—' : `${fmtNum(m.costs.margin, 1)} %`}</dd></div>
            </>}
            <div><dt>{t('Probabilité', 'Probability')}</dt><dd>{fmtNum(m.probability)} %<small>{m.probabilityReason}</small></dd></div>
            {open && <div><dt>{t('Revenu pondéré', 'Weighted revenue')}</dt><dd>{cur(m.weighted, 'CAD')}</dd></div>}
            {open && m.costs && <div><dt>{t('Profit brut pondéré', 'Weighted gross profit')}</dt><dd>{cur(m.costs.weightedProfit, 'CAD')}</dd></div>}
            <div><dt>{t('Fermeture prévue', 'Expected closing')}</dt><dd className={row.late ? 'op-late' : ''}>{row.closeDate ? fmtDate(row.closeDate) : '—'}{row.late && <small>{t('dépassée', 'overdue')}</small>}</dd></div>
            <div><dt>{t('Revenu annuel récurrent', 'Annual recurring revenue')}</dt><dd>{cur(m.arr, 'CAD')}</dd></div>
            <div><dt>{t('Revenu unique', 'One-time revenue')}</dt><dd>{cur(m.oneTime, 'CAD')}</dd></div>
            <div><dt>{t('Investissement requis', 'Capital investment')}</dt><dd>{cur(m.capital, 'CAD')}<small>{m.capital ? t('non déduit de la marge', 'not deducted from the margin') : ''}</small></dd></div>
            {m.currency === 'USD' && <div><dt>{t('Taux USD', 'USD rate')}</dt><dd>{m.rate ? fmtNum(m.rate, 4) : '—'}<small>{m.deal?.frozenRate ? t(`gardé au ${m.deal.frozenRate.date}`, `kept from ${m.deal.frozenRate.date}`) : ''}</small></dd></div>}
          </dl>
          <Counted money={m} />
          {m.schedule.some((s) => s.month) && (
            <p className="small"><strong>{t('Facturation prévue', 'Expected invoicing')} :</strong> {m.schedule.map((s) => `${s.month || t('sans date', 'no date')} : ${fmtMoney(s.amount)}`).join(' · ')}</p>
          )}
          {m.warnings.map((w) => <p key={w} className="op-warn"><TriangleAlert size={14} aria-hidden="true" /> {t(WARNING_LABEL[w])}</p>)}
        </>
      ) : (
        <p className="small muted">{t('Les montants de cette opportunité ne sont pas visibles avec vos droits.', 'Your rights do not show the amounts of this opportunity.')}</p>
      )}

      <Links row={row} reload={reload} />

      {(history.length > 0 || !!m?.deal?.closeHistory.length) && (
        <details className="op-history">
          <summary>{t('Historique commercial', 'Commercial history')}</summary>
          <ul>
            {[
              ...history.map((h) => ({ at: h.at, by: h.by, text: `${h.from ? `${t(COMMERCIAL_LABEL[h.from])} → ` : ''}${t(COMMERCIAL_LABEL[h.to])}${h.note ? ` : ${h.note}` : ''}` })),
              ...(m?.deal?.closeHistory ?? []).map((h) => ({ at: h.at, by: h.by, text: `${t('Fermeture prévue', 'Expected closing')} : ${h.from || '—'} → ${h.to || '—'}` })),
            ].sort((a, b) => b.at.localeCompare(a.at)).map((h, i) => <li key={i}><span className="sl-meta">{fmtDate(h.at, true)} · {h.by === 'system' ? t('Système', 'System') : userName(h.by)}</span> {h.text}</li>)}
          </ul>
        </details>
      )}
      {editing && <DealForm row={row} money={m} view={view} onClose={() => setEditing(false)} onSaved={reload} />}
      {dialogs}
    </div>
  );
}

/** Where each dollar of this sale is: one place only. */
function Counted({ money }: { money: Money }) {
  const { t, fmtMoney } = useI18n();
  const parts = (Object.keys(LINE_LABEL) as (keyof CountedLines)[]).filter((k) => money.lines[k]);
  if (!parts.length) return null;
  return (
    <p className="op-counted"><strong>{t('Compté dans le rapport', 'Counted in the report')} : {fmtMoney(money.value)}</strong> {parts.map((k) => <span key={k} className="badge">{t(LINE_LABEL[k])} {fmtMoney(money.lines[k])}</span>)}</p>
  );
}

function Links({ row, reload }: { row: OpportunityRow; reload: () => void }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const [picking, setPicking] = useState('');
  const canLink = API_MODE && can('sales.opportunities.edit') && can('sales.orders');
  return (
    <ul className="op-links">
      <li><span>{t('Offre', 'Quote')}</span> {row.quoteNo || t('aucune', 'none')}{row.quoteNo && <small> · {row.hasCostCopy ? t('coûts gardés', 'costs kept') : t('coûts non gardés (offre plus ancienne)', 'costs not kept (older quote)')}</small>}</li>
      {row.workOrders.length ? row.workOrders.map((w) => (
        <li key={w.id}>
          <span>{t('Production', 'Production')}</span> {can('workorders.access') ? <Link to={`/workorders/dossier/${encodeURIComponent(w.id)}`}>{w.no}</Link> : w.no}
          {' · '}{t('commande BC', 'BC order')} : {w.bcOrder ? (can('sales.orders') ? <Link to={`/sales/orders/${encodeURIComponent(w.bcOrder.no)}`}>{w.bcOrder.no}</Link> : w.bcOrder.no) : t('aucune', 'none')}
          {canLink && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicking(w.id)}>{w.bcOrder ? t('Changer', 'Change') : t('Lier une commande', 'Link an order')}</button>}
        </li>
      )) : <li><span>{t('Production', 'Production')}</span> {t('aucun dossier', 'no file')}</li>}
      {picking && <OrderPicker workOrderId={picking} current={row.workOrders.find((w) => w.id === picking)?.bcOrder?.no ?? ''} onClose={() => setPicking('')} onSaved={reload} />}
    </ul>
  );
}

function OrderPicker({ workOrderId, current, onClose, onSaved }: { workOrderId: string; current: string; onClose: () => void; onSaved: () => void }) {
  const { t, fmtDate, fmtMoney } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState<CandidateOrder[]>();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    bcOrdersFor(workOrderId).then(setRows, (e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [workOrderId]);
  const save = async (no: string) => {
    setBusy(true);
    try { await linkBcOrder(workOrderId, no); toast(no ? t(`Commande ${no} liée`, `Order ${no} linked`) : t('Lien retiré', 'Link removed')); onSaved(); onClose(); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'err'); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={t('Commande Business Central du dossier', 'Business Central order of the file')} footer={current ? <button className="btn" disabled={busy} onClick={() => void save('')}>{t(`Retirer ${current}`, `Remove ${current}`)}</button> : undefined}>
      <p className="small muted" style={{ marginTop: 0 }}>{t('Le lien est gardé dans Imago seulement : rien n’est écrit dans Business Central.', 'The link is kept in Imago only: nothing is written to Business Central.')}</p>
      {err ? <p role="alert">{err}</p> : !rows ? <p className="muted">{t('Lecture de Business Central…', 'Reading Business Central…')}</p> : !rows.length ? <p>{t('Aucune commande pour ce client depuis 3 ans.', 'No order for this customer in the last 3 years.')}</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>{t('Commande', 'Order')}</th><th>{t('Date', 'Date')}</th><th>{t('PO client', 'Customer PO')}</th>{can('sales.amounts.view') && <th className="num">{t('Total', 'Total')}</th>}<th /></tr></thead>
          <tbody>{rows.map((o) => (
            <tr key={o.no}><td className="mono">{o.no}</td><td>{fmtDate(o.date)}</td><td>{o.customerPo || '—'}</td>{can('sales.amounts.view') && <td className="num">{fmtMoney(o.total, o.currency)}</td>}
              <td className="num">{o.no === current ? t('Liée', 'Linked') : o.takenBy ? <span className="small muted">{t(`liée à ${o.takenBy}`, `linked to ${o.takenBy}`)}</span> : <button className="btn btn-sm" disabled={busy} onClick={() => void save(o.no)}>{t('Lier', 'Link')}</button>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </Modal>
  );
}

type Text = Record<'revenue' | 'cost' | 'recurringAmount' | 'recurringPerYear' | 'oneTime' | 'capital' | 'probability', string>;
function DealForm({ row, money, view, onClose, onSaved }: { row: OpportunityRow; money?: Money; view: PipelineView; onClose: () => void; onSaved: () => void }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const d = money?.deal;
  const s = (n: number | null | undefined) => (n == null ? '' : String(n));
  const [text, setText] = useState<Text>({ revenue: s(d?.revenue), cost: s(d?.cost), recurringAmount: s(d?.recurringAmount), recurringPerYear: s(d?.recurringPerYear), oneTime: s(d?.oneTime), capital: s(d?.capital), probability: s(d?.probability) });
  const [currency, setCurrency] = useState(d?.currency ?? 'CAD');
  const [useTyped, setUseTyped] = useState(d?.useTyped ?? false);
  const [reason, setReason] = useState(d?.probabilityReason ?? '');
  const [closeDate, setCloseDate] = useState(d?.closeDate ?? '');
  const [parts, setParts] = useState((d?.invoicing ?? []).map((p) => ({ date: p.date, amount: String(p.amount) })));
  const [busy, setBusy] = useState(false);
  const [seen] = useState(d?.updatedAt ?? '');
  const priced = money && money.source !== 'typed' && money.source !== 'none';
  const n = (k: keyof Text) => parseAmount(text[k]);
  const bad = (v: number | null) => v !== null && (Number.isNaN(v) || v < 0);
  const invalid = (Object.keys(text) as (keyof Text)[]).some((k) => bad(n(k))) || parts.some((p) => !p.date || !((parseAmount(p.amount) ?? 0) > 0));
  const revenue = priced && !(useTyped && n('revenue') !== null && money.source !== 'accepted') ? money.revenue : n('revenue');
  const planned = parts.reduce((x, p) => x + (parseAmount(p.amount) || 0), 0);
  const field = (k: keyof Text, label: string, hint?: string) => (
    <label className="field"><span>{label}</span><input className="input" inputMode="decimal" value={text[k]} aria-invalid={bad(n(k))} onChange={(e) => setText({ ...text, [k]: e.target.value })} />{hint && <small className="faint">{hint}</small>}</label>
  );
  const save = async () => {
    setBusy(true);
    const deal: DealInput = {
      currency, useTyped, revenue: n('revenue'), cost: n('cost'), recurringAmount: n('recurringAmount'), recurringPerYear: n('recurringPerYear'), oneTime: n('oneTime'), capital: n('capital'),
      probability: n('probability'), probabilityReason: n('probability') === null ? '' : reason, closeDate, invoicing: parts.map((p) => ({ date: p.date, amount: parseAmount(p.amount) ?? 0 })),
    };
    try {
      await saveDeal(row.id, deal, seen, user?.id);
      toast(t('Montants enregistrés', 'Amounts saved'));
      onSaved();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
      setBusy(false);
    }
  };
  return (
    <Modal open large onClose={onClose} title={`${row.no} · ${row.customer}`} footer={<><button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={busy || invalid} onClick={() => void save()}>{t('Enregistrer', 'Save')}</button></>}>
      {priced && (
        <div className="op-suggest"><span>{t(`Le revenu vient de : ${SOURCE[money.source].fr}`, `The revenue comes from: ${SOURCE[money.source].en}`)} ({fmtMoney(money.revenue ?? 0, money.currency)}).</span>
          {money.source !== 'accepted' && <label className="check"><input type="checkbox" checked={useTyped} onChange={(e) => setUseTyped(e.target.checked)} /> {t('Utiliser plutôt les montants saisis', 'Use the typed amounts instead')}</label>}</div>
      )}
      <div className="op-form">
        <label className="field"><span>{t('Devise des montants saisis', 'Currency of the typed amounts')}</span><select className="select" value={currency} onChange={(e) => setCurrency(e.target.value as 'CAD' | 'USD')}><option>CAD</option><option>USD</option></select></label>
        {field('revenue', t('Revenu estimé', 'Estimated revenue'))}
        {view.sight.costs && field('cost', t('Coût estimé', 'Estimated cost'))}
        {field('recurringAmount', t('Montant récurrent', 'Recurring amount'), t('à chaque fois', 'each time'))}
        {field('recurringPerYear', t('Fois par année', 'Times per year'))}
        {field('oneTime', t('Revenu unique', 'One-time revenue'), t('partie du revenu qui ne se répète pas', 'part of the revenue that does not repeat'))}
        {field('capital', t('Investissement requis', 'Capital investment'))}
        <label className="field"><span>{t('Fermeture prévue', 'Expected closing')}</span><input className="input" type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} /></label>
        {field('probability', t('Probabilité (%)', 'Probability (%)'), t(`vide : celle de l’étape${money ? ` (${fmtNum(money.probability)} %)` : ''}`, `empty: the stage’s${money ? ` (${fmtNum(money.probability)}%)` : ''}`))}
        {text.probability.trim() && <label className="field op-wide"><span>{t('Raison de la probabilité', 'Reason for the probability')}</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      </div>
      <h4 className="op-h">{t('Factures prévues', 'Expected invoices')}</h4>
      {parts.map((p, i) => (
        <div key={i} className="op-part">
          <input className="input" type="date" value={p.date} aria-label={t(`Date de la facture ${i + 1}`, `Date of invoice ${i + 1}`)} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
          <input className="input" inputMode="decimal" value={p.amount} aria-label={t(`Montant de la facture ${i + 1}`, `Amount of invoice ${i + 1}`)} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
          <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer', 'Remove')} onClick={() => setParts(parts.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
        </div>
      ))}
      <div className="row row-wrap">
        <button type="button" className="btn btn-sm" onClick={() => setParts([...parts, { date: closeDate, amount: revenue ? String(Math.max(0, Math.round((revenue - planned) * 100) / 100)) : '' }])}><Plus size={14} aria-hidden="true" /> {t('Ajouter une facture', 'Add an invoice')}</button>
        {parts.length > 0 && <span className={`small ${revenue !== null && Math.abs(planned - revenue) > 0.01 ? 'op-late' : 'muted'}`}>{t('Total', 'Total')} {fmtMoney(planned, priced ? money.currency : currency)} / {revenue === null ? '—' : fmtMoney(revenue, priced ? money.currency : currency)}</span>}
      </div>
    </Modal>
  );
}
