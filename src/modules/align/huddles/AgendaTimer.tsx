import { useEffect } from 'react';
import { Pause, Play, RotateCcw, SkipForward, Timer } from 'lucide-react';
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
  const { running, cur, left, over, frac, totalMin, totalUsed, endAt, start, pause, goTo, next, spent } = tm;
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

      <div className="row agenda-timer-actions">
        {running ? (
          <button className="btn" onClick={pause}>
            <Pause size={16} /> {t('Pause', 'Pause')}
          </button>
        ) : (
          <button className="btn btn-primary" onClick={start}>
            <Play size={16} /> {st.started ? t('Reprendre', 'Resume') : t('Démarrer', 'Start')}
          </button>
        )}
        <button className="btn" onClick={next} disabled={!st.started} title={t('Point suivant', 'Next item')}>
          <SkipForward size={16} /> {t('Suivant', 'Next')}
        </button>
        <button className="btn btn-ghost" onClick={reset} title={t('Réinitialiser', 'Reset')} aria-label={t('Réinitialiser', 'Reset')}>
          <RotateCcw size={16} />
        </button>
      </div>

      <ol className="agenda-timer-list">
        {items.map((it, i) => {
          const s = spent(i);
          const done = st.started && i < st.index;
          const late = s > it.minutes * 60000;
          return (
            <li key={i} className={`${i === st.index ? 'is-current' : ''}${done ? ' is-done' : ''}`}>
              <button type="button" onClick={() => goTo(i)} title={t('Aller à ce point', 'Go to this item')}>
                <span className="agenda-timer-name" title={it.title}>
                  {i + 1}. {it.title}
                </span>
                <span className={`agenda-timer-min${s > 0 && late ? ' is-late' : ''}`}>
                  {s > 0 ? `${fmtClock(s)} / ` : ''}
                  {it.minutes} min
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="small muted agenda-timer-foot">
        <span>{t(`Écoulé ${fmtClock(totalUsed)}`, `Elapsed ${fmtClock(totalUsed)}`)}</span>
        <span>{t(`Fin prévue ${endAt}`, `Planned end ${endAt}`)}</span>
      </div>
    </div>
  );
}
