import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { accentVars } from '@/components/accentVars';
import { Link } from 'react-router-dom';
import { ExternalLink, GripVertical, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { changeWorkOrder } from './stores';
import { hhmm, progressOf, stepsOf } from './fromEstimate';
import { useEstimateFile } from './useEstimateFile';
import type { FileStep } from './fromEstimate';
import { isOverdue, type WorkOrder } from './types';
import { ProgressBar } from './FileProgress';

/** h:mm:ss from hours, for the totals ("33:01:00"). */
function hms(hours: number): string {
  const s = Math.round((Number.isFinite(hours) ? hours : 0) * 3600);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The steps of a production file, from the follow-up list: what each costs in time, what is done and what is left. The
 * steps are the operations of the estimate the file was built from (a file made by hand shows its tasks instead). Ticking
 * a step saves it in the file, the same tick the production file shows; dragging the grip (or the arrow keys on it) sets the order.
 */
export function StepsPopover({ wo, anchor, fileNo, onClose }: { wo: WorkOrder; anchor: HTMLElement; fileNo: string; onClose: () => void }) {
  const { t } = useI18n();
  const { user, can } = useAuth();
  const me = user?.id ?? 'system';
  const canWork = can('workorders.manage') || can('workorders.work');
  const { file, loading } = useEstimateFile(wo);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const WIDTH = 560;

  // Under the pencil, or above it when the window has more room there; follows the page while it scrolls.
  useEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 16;
      const above = r.top - 16;
      const up = below < 300 && above > below;
      const w = Math.min(WIDTH, window.innerWidth - 16);
      setPos({ left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), maxHeight: Math.max(200, up ? above : below), ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  useEffect(() => {
    const away = (e: MouseEvent) => {
      const n = e.target as Node;
      if (ref.current?.contains(n) || anchor.contains(n)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key);
    };
  }, [anchor, onClose]);

  const state = wo.fileState ?? { printed: [], done: [], ordered: [] };
  const { steps, fromEstimate } = stepsOf(wo, file);
  const prog = progressOf(steps);
  const total = prog.totalH;
  const left = Math.max(0, prog.totalH - prog.doneH);

  const toggle = (s: FileStep) => {
    if (!canWork) return;
    if (fromEstimate) {
      const done = s.done ? state.done.filter((k) => k !== s.key) : [...state.done, s.key];
      void changeWorkOrder(wo, { fileState: { ...state, done } }, me);
    } else {
      void changeWorkOrder(wo, { tasks: wo.tasks.map((x) => (x.id === s.key ? { ...x, status: s.done ? 'todo' : 'done' } : x)) }, me);
    }
  };
  const move = (from: number, to: number) => {
    if (!canWork || from === to || to < 0 || to >= steps.length) return;
    const keys = steps.map((x) => x.key);
    const [k] = keys.splice(from, 1);
    keys.splice(to, 0, k!);
    if (fromEstimate) void changeWorkOrder(wo, { fileState: { ...state, opOrder: keys } }, me);
    else void changeWorkOrder(wo, { tasks: keys.map((id) => wo.tasks.find((x) => x.id === id)!) }, me);
  };

  if (!pos) return null;
  return createPortal(
    <div ref={ref} className="sp-pop" role="dialog" aria-label={t(`Étapes du dossier ${fileNo}`, `Steps of file ${fileNo}`)} style={{ ...accentVars(anchor), left: pos.left, top: pos.top, bottom: pos.bottom, width: Math.min(WIDTH, window.innerWidth - 16), maxHeight: pos.maxHeight }}>
      <div className="sp-head">
        <strong>{fileNo}</strong>
        <Link className="sp-open" to={`/workorders/dossier/${wo.id}`}>{t('Ouvrir le dossier', 'Open the file')} <ExternalLink size={13} aria-hidden="true" /></Link>
        <button type="button" className="sp-x" onClick={onClose} aria-label={t('Fermer', 'Close')}><X size={18} /></button>
      </div>
      {steps.length > 0 && <div className="sp-prog"><ProgressBar pct={prog.pct} late={isOverdue(wo)} label={prog.byTime ? `${hhmm(prog.doneH)} / ${hhmm(prog.totalH)}` : `${prog.done} / ${prog.total}`} /></div>}
      {loading ? (
        <p className="muted sp-empty">{t('Chargement…', 'Loading…')}</p>
      ) : !steps.length ? (
        <p className="muted sp-empty">{t('Aucune étape dans ce dossier.', 'No step in this file.')}</p>
      ) : (
        <>
          <div className="sp-table">
            <div className="sp-row sp-th">
              <span>{t('Description', 'Description')}</span>
              <span className="n">{t('Temps prévu', 'Planned time')}</span>
              <span className="c">{t('Complété', 'Done')}</span>
              <span />
            </div>
            <div className="sp-body">
              {steps.map((s, i) => (
                <div key={s.key} className={`sp-row ${s.done ? 'is-done' : ''} ${drag && drag.over === i && drag.from !== i ? 'is-over' : ''}`} onDragOver={(e) => { if (drag) { e.preventDefault(); if (drag.over !== i) setDrag({ ...drag, over: i }); } }} onDrop={(e) => { e.preventDefault(); if (drag) move(drag.from, i); setDrag(null); }}>
                  <span className="sp-label">{s.label}</span>
                  <span className="n">{s.hours !== undefined ? hhmm(s.hours) : ''}</span>
                  <span className="c">
                    <input type="checkbox" className="fl-box" checked={s.done} disabled={!canWork} onChange={() => toggle(s)} aria-label={`${t('Complété', 'Done')} — ${s.label}`} />
                  </span>
                  <span className="c">
                    {canWork && (
                      <button
                        type="button"
                        className="sp-grip"
                        draggable
                        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.key); setDrag({ from: i, over: i }); }}
                        onDragEnd={() => setDrag(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                            e.preventDefault();
                            move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
                            const btn = e.currentTarget;
                            setTimeout(() => btn.focus(), 0);
                          }
                        }}
                        aria-label={t(`Déplacer « ${s.label} » (flèches haut et bas)`, `Move "${s.label}" (up and down arrows)`)}
                        title={t('Glisser pour changer l’ordre', 'Drag to change the order')}
                      >
                        <GripVertical size={16} />
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="sp-totals">
            {total > 0 ? (
              <>
                <span>{t('Total', 'Total')} : <b>{hms(total)}</b></span>
                <span>{t('Restant', 'Remaining')} : <b>{hms(left)}</b></span>
              </>
            ) : (
              <span>{t('Complétées', 'Done')} : <b>{steps.filter((x) => x.done).length} / {steps.length}</b></span>
            )}
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
