import { Fragment, useState } from 'react';
import { ChevronRight, GripVertical, HandCoins, Lock } from 'lucide-react';
import { useI18n } from '@/i18n';
import { hhmm, orderOps, type FileOp } from './fromEstimate';
import { JobReports, useJobNc } from '@/modules/nonconformity/JobReports';
import type { JobItem } from '@/modules/nonconformity/stores';
import { OperationCard, NumField } from './OperationCard';
import { missingFor } from './prepressGate';
import type { Docket } from './docket';
import type { OpWork, WorkOrder } from './types';

export type FileState = NonNullable<WorkOrder['fileState']>;

/** Red flags of one operation: more waste than planned, or more time spent than planned (the running timer counts). */
export function opFlags(o: FileOp, work?: OpWork) {
  const spent = (work?.spentH ?? 0) + (work?.startedAt ? Math.max(0, Date.now() - new Date(work.startedAt).getTime()) / 3_600_000 : 0);
  return {
    waste: !!o.detail && work?.rejects !== undefined && work.rejects > o.detail.waste,
    time: o.hours !== undefined && spent > o.hours,
    spent,
  };
}

/** The file state after one change on an operation's job card (and, when asked, ticking it done or not): one save for both. */
export function applyOpWork(state: FileState, key: string, patch: Partial<OpWork>, done?: boolean): FileState {
  const merged: OpWork = { ...(state.opWork?.[key] ?? {}), ...patch };
  for (const k of Object.keys(merged) as (keyof OpWork)[]) if (merged[k] === undefined) delete merged[k];
  const doneList = done === undefined ? state.done : done ? [...new Set([...state.done, key])] : state.done.filter((k) => k !== key);
  return { ...state, done: doneList, opWork: { ...state.opWork, [key]: merged } };
}

/**
 * The operations of a production file, the same everywhere (the file's Détails tab, the follow-up list): quantity, waste, the
 * waste really made, speed, crew, planned and spent time, print and done ticks, the order; a click opens the operation's job card.
 * What people record is kept in the file, so every screen shows the same figures; figures over the plan are red.
 */
export function OperationsTable({ workOrderId, docket, item, ops, state, fileNo, client, project, canWork, flip, onOrder, onWork: saveWork }: {
  workOrderId: string;
  /** The file's docket: its prepress checks hold operations back. */
  docket?: Docket;
  /** The item made: its quantity and what its operations cost. */
  item: JobItem;
  ops: FileOp[];
  state: FileState;
  fileNo: string;
  client: string;
  project: string;
  canWork: boolean;
  flip: (list: 'printed' | 'done' | 'ordered', key: string) => void;
  onOrder: (keys: string[]) => void;
  onWork: (key: string, patch: Partial<OpWork>, done?: boolean) => void;
}) {
  const { t, fmtNum } = useI18n();
  const nc = useJobNc(workOrderId);
  /** A waste past the 5% limit leads to its nonconformity, whichever screen it is typed on. */
  const onWork = (key: string, patch: Partial<OpWork>, done?: boolean) => {
    const op = ops.find((o) => o.key === key);
    if (op && (patch.startedAt || done) && missingFor(docket, op, state.opWork?.[key], state.done.includes(key)).length) return;
    saveWork(key, patch, done);
    if (op && 'rejects' in patch) void nc.check(op, { qty: item.qty, plans: orderOps(item.plans, state.opOrder) }, patch.rejects);
  };
  const [openOp, setOpenOp] = useState<string | null>(null);
  const [dragOp, setDragOp] = useState<{ from: number; over: number } | null>(null);
  const moveOp = (keys: string[], from: number, to: number) => {
    if (!canWork || from === to || to < 0 || to >= keys.length) return;
    const next = [...keys];
    const [k] = next.splice(from, 1);
    next.splice(to, 0, k!);
    onOrder(next);
  };
  const ordered = orderOps(ops, state.opOrder);
  const keys = ordered.map((x) => x.key);
  const cols = 'minmax(190px, 1fr) 66px 58px 92px 78px 64px 68px 68px 58px 58px 26px';
  const dash = <span className="faint">—</span>;
  return (
    <>
    <JobReports reports={nc.reports} onOpen={nc.open} />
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
              const held = missingFor(docket, o, work, state.done.includes(o.key));
              const heldText = held.length ? `${t('En attente', 'Waiting for')} : ${held.map((c) => t(c.fr, c.en)).join(', ')}` : undefined;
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
                        {heldText && <em className="pg-held" title={heldText}><Lock size={12} aria-hidden="true" /> {t(`${held.length} approbation${held.length > 1 ? 's' : ''} à venir`, `${held.length} approval${held.length > 1 ? 's' : ''} pending`)}</em>}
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
                      <input type="checkbox" className="fl-box" aria-label={`${t('Complété', 'Done')} — ${o.label}`} checked={state.done.includes(o.key)} disabled={!canWork || held.length > 0} title={heldText} onChange={() => flip('done', o.key)} />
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
                  {openOp === o.key && <OperationCard op={o} held={held} fileNo={fileNo} client={client} project={project} work={work ?? {}} done={state.done.includes(o.key)} canWork={canWork} onWork={(patch, done) => onWork(o.key, patch, done)} onClose={() => setOpenOp(null)} reports={nc.reports.filter((n) => n.opKey === o.key)} onReport={nc.open} />}
                </Fragment>
              );
            })
          ) : (
            <p className="fl-line faint">{t('Aucune opération dans l’estimation.', 'No operation in the estimate.')}</p>
          )}
        </div>
      </div>
    </div>
    {nc.modal}
    </>
  );
}
