import { useEffect } from 'react';
import { Play, RotateCcw, SkipForward, Square, Timer } from 'lucide-react';
import { useI18n } from '@/i18n';
import { fmtClock, type AgendaItem } from './agenda';
import { useAgendaTimer } from './useAgendaTimer';

const R = 64;
const C = 2 * Math.PI * R;

/**
 * Agenda timer: a dial for the current agenda item (time left of its allotted minutes, then overtime in red), with
 * Démarrer / Pause, Suivant and Réinitialiser, and the list of items with the time each one really took.
 */
export function AgendaTimer({ items, storageKey, onCurrent }: { items: AgendaItem[]; storageKey: string; onCurrent?: (index: number | null) => void }) {
  const { t, lang } = useI18n();
  const tm = useAgendaTimer(items, storageKey, lang);
  const { running, cur, left, over, frac, totalMin, totalUsed, endAt, start, pause, next } = tm;
  const st = { index: tm.index, started: tm.started };
  useEffect(() => onCurrent?.(tm.started ? tm.index : null), [tm.started, tm.index, onCurrent]);
  const reset = () => {
    if (tm.started && !window.confirm(t('Remettre la minuterie à zéro ?', 'Reset the timer?'))) return;
    tm.reset();
  };

  return (
    <div className="agenda-timer card card-pad">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <strong className="row" style={{ gap: 6, alignItems: 'center' }}>
          <Timer size={16} /> {t('Minuterie', 'Timer')}
        </strong>
        <span className="small muted">{t(`Total ${totalMin} min`, `Total ${totalMin} min`)}</span>
      </div>

      <div className={`agenda-dial${over ? ' is-over' : ''}${running ? ' is-running' : ''}`}>
        <svg viewBox="0 0 160 160" aria-hidden="true">
          <circle className="agenda-dial-track" cx="80" cy="80" r={R} />
          <circle
            className="agenda-dial-arc"
            cx="80"
            cy="80"
            r={R}
            strokeDasharray={C}
            strokeDashoffset={over ? 0 : C * (1 - frac)}
            transform="rotate(-90 80 80)"
          />
        </svg>
        <div className="agenda-dial-center">
          <div className="agenda-dial-time">{over ? '+' : ''}{fmtClock(over ? -left : left)}</div>
          <div className="small muted">{over ? t('dépassement', 'over time') : t(`sur ${cur?.minutes ?? 0} min`, `of ${cur?.minutes ?? 0} min`)}</div>
        </div>
      </div>
      <div className="agenda-dial-title" title={cur?.title}>
        {st.index + 1}. {cur?.title}
      </div>

      <div className="agenda-timer-actions">
        {running ? (
          <button className="btn btn-icon agenda-btn is-stop" onClick={pause} title={t('Arrêter', 'Stop')} aria-label={t('Arrêter', 'Stop')}>
            <Square size={16} fill="currentColor" />
          </button>
        ) : (
          <button className="btn btn-icon btn-primary agenda-btn" onClick={start} title={st.started ? t('Reprendre', 'Resume') : t('Démarrer', 'Start')} aria-label={st.started ? t('Reprendre', 'Resume') : t('Démarrer', 'Start')}>
            <Play size={16} fill="currentColor" />
          </button>
        )}
        <button className="btn btn-icon agenda-btn" onClick={next} disabled={!st.started} title={t('Point suivant', 'Next item')} aria-label={t('Point suivant', 'Next item')}>
          <SkipForward size={16} />
        </button>
        <button className="btn btn-icon agenda-btn" onClick={reset} title={t('Réinitialiser', 'Reset')} aria-label={t('Réinitialiser', 'Reset')}>
          <RotateCcw size={16} />
        </button>
      </div>

      <div className="small muted agenda-timer-foot">
        <span>{t(`Écoulé ${fmtClock(totalUsed)}`, `Elapsed ${fmtClock(totalUsed)}`)}</span>
        <span>{t(`Fin prévue ${endAt}`, `Planned end ${endAt}`)}</span>
      </div>
    </div>
  );
}
