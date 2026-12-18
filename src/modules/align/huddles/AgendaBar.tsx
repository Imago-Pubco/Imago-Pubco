import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, FileText, Play, SkipForward, Square } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import '@/components/richtext/richtext.css';
import type { AlignHuddle } from '../schemas';
import { huddleWeeks } from '../stores';
import { huddleWeekId } from '../week';
import { fmtClock } from './agenda';
import { agendaTimerKey, pickAgenda, useAgendaTimer, useAgendaView, useUserNames } from './useAgendaTimer';

const R = 11;
const C = 2 * Math.PI * R;

/**
 * The agenda and its timer, small, kept at the top of the huddle pages (the huddle and each member's page):
 * the current item with its time left, Démarrer / Pause and Suivant; "Ordre du jour" opens the whole agenda.
 * Same timer as the dial of the agenda section (shared state).
 */
export function AgendaBar({ huddle, week }: { huddle: AlignHuddle; week: string }) {
  const { t, lang } = useI18n();
  const { rows: weeks } = useCollection(huddleWeeks);
  const { shown } = pickAgenda(huddle, week, weeks, huddleWeekId(huddle.id, week));
  const names = useUserNames();
  const navigate = useNavigate();
  const memberHref = useCallback((id: string) => `/align/huddles/${huddle.id}/members/${id}?week=${week}`, [huddle.id, week]);
  const { clean, items, decorated } = useAgendaView(shown.text, names, memberHref);
  const tm = useAgendaTimer(items, agendaTimerKey(huddle.id, week), lang);
  const [open, setOpen] = useState(false);
  const textRef = useRef<HTMLDivElement>(null);

  // Highlight (and open the section of) the item being timed in the opened agenda.
  useEffect(() => {
    if (!open) return;
    textRef.current?.querySelectorAll('[data-agenda]').forEach((el) => {
      const on = tm.started && el.getAttribute('data-agenda') === String(tm.index);
      el.classList.toggle('is-current', on);
      const section = el.closest('details');
      if (on && section) (section as HTMLDetailsElement).open = true;
    });
  }, [open, decorated, tm.started, tm.index]);

  if (!clean) return null;
  const hasTimer = items.length > 0;

  return (
    <div className={`agenda-bar${tm.over && tm.running ? ' is-over' : ''}`}>
      <div className="agenda-bar-row">
        <button type="button" className="btn btn-ghost btn-sm agenda-bar-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <FileText size={15} /> {t('Ordre du jour', 'Agenda')}
          <ChevronDown size={15} className={`align-past-chevron${open ? ' open' : ''}`} />
        </button>
        {hasTimer && (
          <>
            <span className="agenda-bar-item" title={tm.cur?.title}>
              {tm.index + 1}. {tm.cur?.title}
            </span>
            <span className={`agenda-bar-clock${tm.over ? ' is-over' : ''}`}>
              <svg viewBox="0 0 28 28" aria-hidden="true">
                <circle className="agenda-dial-track" cx="14" cy="14" r={R} />
                <circle
                  className="agenda-dial-arc"
                  cx="14"
                  cy="14"
                  r={R}
                  strokeDasharray={C}
                  strokeDashoffset={tm.over ? 0 : C * (1 - tm.frac)}
                  transform="rotate(-90 14 14)"
                />
              </svg>
              <strong>
                {tm.over ? '+' : ''}
                {fmtClock(tm.over ? -tm.left : tm.left)}
              </strong>
              <span className="small muted">/ {tm.cur?.minutes ?? 0} min</span>
            </span>
            {tm.running ? (
              <button type="button" className="btn btn-icon btn-sm agenda-btn is-stop" onClick={tm.pause} title={t('Arrêter', 'Stop')} aria-label={t('Arrêter', 'Stop')}>
                <Square size={13} fill="currentColor" />
              </button>
            ) : (
              <button type="button" className="btn btn-icon btn-sm btn-primary agenda-btn" onClick={tm.start} title={tm.started ? t('Reprendre', 'Resume') : t('Démarrer', 'Start')} aria-label={tm.started ? t('Reprendre', 'Resume') : t('Démarrer', 'Start')}>
                <Play size={13} fill="currentColor" />
              </button>
            )}
            <button type="button" className="btn btn-icon btn-sm agenda-btn" onClick={tm.next} disabled={!tm.started} title={t('Point suivant', 'Next item')} aria-label={t('Point suivant', 'Next item')}>
              <SkipForward size={13} />
            </button>
            <span className="small muted agenda-bar-end">{t(`Fin prévue ${tm.endAt}`, `Planned end ${tm.endAt}`)}</span>
          </>
        )}
      </div>
      {open && (
        <div
          ref={textRef}
          className="agenda-bar-panel rt-view rt-content align-desc-text align-agenda agenda-text"
          onClick={(e) => {
            // A person responsible opens their page; a timed section puts the timer on it.
            const link = (e.target as Element).closest('a.agenda-owner');
            if (link) {
              e.preventDefault();
              navigate(link.getAttribute('href') ?? '');
              return;
            }
            const line = (e.target as Element).closest('[data-agenda]');
            if (line) tm.goTo(Number(line.getAttribute('data-agenda')));
          }}
          dangerouslySetInnerHTML={{ __html: decorated }}
        />
      )}
    </div>
  );
}
