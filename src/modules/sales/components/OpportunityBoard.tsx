import { useRef, useState } from 'react';
import { AlarmClock, ArrowRight, TriangleAlert } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { COMMERCIAL_LABEL, COMMERCIAL_STAGES, totalsOf, TYPE_LABEL, type CommercialStage, type OpportunityRow } from '../opportunities';
import { STAGE_LABEL } from '../types';
import { useMoves, WARNING_LABEL } from './OpportunityBits';

const FIRST = 30;

/** The commercial stages as columns. Drag a card, or use its « Déplacer » list (keyboard, touch). */
export function OpportunityBoard({ rows, show, reload, onOpen }: { rows: OpportunityRow[]; show: (cad: number) => string; reload: () => void; onOpen: (id: string) => void }) {
  const { t, fmtDate, fmtNum } = useI18n();
  const { can } = useAuth();
  const userName = useUserName();
  const { move, busy, dialogs } = useMoves(reload);
  const canEdit = can('sales.opportunities.edit');
  const [dragged, setDragged] = useState('');
  /** The same id, readable at once: a quick drop comes before the next render. */
  const held = useRef('');
  const hold = (id: string) => { held.current = id; setDragged(id); };
  const [over, setOver] = useState<CommercialStage | ''>('');
  const [open, setOpen] = useState<Partial<Record<CommercialStage, boolean>>>({});

  return (
    <>
      <div className="op-board" role="group" aria-label={t('Pipeline par étape', 'Pipeline by stage')}>
        {COMMERCIAL_STAGES.map((s) => {
          const mine = rows.filter((r) => r.commercialStage === s).sort((a, b) => (a.closeDate || '9999').localeCompare(b.closeDate || '9999') || b.updatedAt.localeCompare(a.updatedAt));
          const sum = totalsOf(mine);
          const seen = mine.some((r) => r.money);
          const shown = open[s] ? mine : mine.slice(0, FIRST);
          return (
            <section key={s} className={`op-col s-${s} ${over === s ? 'is-over' : ''}`} aria-label={t(COMMERCIAL_LABEL[s])}
              onDragOver={(e) => { if (held.current) { e.preventDefault(); setOver(s); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(''); }}
              onDrop={(e) => { e.preventDefault(); const r = rows.find((x) => x.id === held.current); setOver(''); hold(''); if (r) move(r, s); }}>
              <header>
                <h3>{t(COMMERCIAL_LABEL[s])} <span className="op-n">{mine.length}</span></h3>
                {seen && s !== 'lost' && <p>{show(sum.value)}{s !== 'won' && <small>{t('pondéré', 'weighted')} {show(sum.weighted)}</small>}</p>}
              </header>
              {shown.map((r) => (
                <article key={r.id} className={`op-card ${dragged === r.id ? 'is-dragged' : ''}`} draggable={canEdit && !busy} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.no); hold(r.id); }} onDragEnd={() => { hold(''); setOver(''); }}>
                  <button type="button" className="op-open" onClick={() => onOpen(r.id)}>
                    <strong>{r.customer || t('Client à identifier', 'Customer to identify')}</strong>
                    <span>{r.project || '—'}</span>
                  </button>
                  {r.money && (
                    <div className="op-amount">
                      <strong>{s === 'lost' ? '—' : show(r.money.value)}</strong>
                      {r.money.costs?.margin != null && <span className="small">{t('marge', 'margin')} {fmtNum(r.money.costs.margin, 1)} %</span>}
                      {r.money.warnings.length > 0 && <span className="op-flag" title={r.money.warnings.map((w) => t(WARNING_LABEL[w])).join('\n')}><TriangleAlert size={13} aria-label={r.money.warnings.map((w) => t(WARNING_LABEL[w])).join(' ')} /></span>}
                    </div>
                  )}
                  <div className="op-meta">
                    <span className="mono">{r.no}</span>
                    {r.type && <span className="badge">{t(TYPE_LABEL[r.type])}</span>}
                    {r.closeDate && s !== 'won' && s !== 'lost' && <span className={r.late ? 'op-late' : ''}><AlarmClock size={12} aria-hidden="true" /> {fmtDate(r.closeDate)}</span>}
                  </div>
                  <div className="op-meta">
                    <span>{r.ownerId ? userName(r.ownerId) : t('non assignée', 'unassigned')}</span>
                    <span>{t('Travail', 'Work')} : {r.operationalStage ? t(STAGE_LABEL[r.operationalStage]) : t('pas commencé', 'not started')}</span>
                  </div>
                  {canEdit && r.suggestion && <button type="button" className="btn btn-sm op-go" disabled={busy} onClick={() => move(r, r.suggestion!)}><ArrowRight size={13} aria-hidden="true" /> {t(COMMERCIAL_LABEL[r.suggestion])} ?</button>}
                  {canEdit && (
                    <select className="select op-move" value="" disabled={busy} aria-label={t(`Déplacer ${r.no}`, `Move ${r.no}`)} onChange={(e) => move(r, e.target.value as CommercialStage)}>
                      <option value="" disabled>{t('Déplacer vers…', 'Move to…')}</option>
                      {COMMERCIAL_STAGES.filter((x) => x !== s).map((x) => <option key={x} value={x}>{t(COMMERCIAL_LABEL[x])}</option>)}
                    </select>
                  )}
                </article>
              ))}
              {mine.length > shown.length && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen({ ...open, [s]: true })}>{t(`Afficher les ${mine.length}`, `Show all ${mine.length}`)}</button>}
              {!mine.length && <p className="op-empty">{t('Aucune', 'None')}</p>}
            </section>
          );
        })}
      </div>
      {dialogs}
    </>
  );
}
