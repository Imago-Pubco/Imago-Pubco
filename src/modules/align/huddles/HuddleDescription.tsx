import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronsDownUp, ChevronsUpDown, Pencil, FileText } from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import { Collapsible } from '../components/WeekKit';
import { errorText } from '../components/RockShared';
import type { AlignHuddle, HuddleWeek } from '../schemas';
import { huddleWeeks } from '../stores';
import { huddleWeekId } from '../week';
import { fmtDay } from './huddleLib';
import { AgendaEditor, fmtTotal } from './AgendaEditor';
import { RichText } from '@/components/richtext/RichText';
import { AgendaTimer } from './AgendaTimer';
import { agendaTimerKey, pickAgenda, useAgendaTimer, useAgendaView, useHuddlePeople, useUserNames } from './useAgendaTimer';
import { hasUploadingImages } from '@/components/richtext/sanitize';

/**
 * The huddle's description for one week. Shown: this week's text; else the latest earlier week's text (carried over);
 * else the huddle's own description. Editors can write this week's text (kept per week).
 */
export function HuddleDescription({ huddle, week, weeks, canEdit }: { huddle: AlignHuddle; week: string; weeks: HuddleWeek[]; canEdit: boolean }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const { current, shown } = pickAgenda(huddle, week, weeks, huddleWeekId(huddle.id, week));

  // Timed agenda lines ("… 20 minutes"): shown with the time on the right, and run by the timer.
  const names = useUserNames();
  const people = useHuddlePeople(huddle, names);
  const navigate = useNavigate();
  const memberHref = useCallback((id: string) => `/align/huddles/${huddle.id}/members/${id}?week=${week}`, [huddle.id, week]);
  const { clean, items, decorated } = useAgendaView(shown.text, names, memberHref);
  // Same timer as the dial: clicking a timed section puts the timer on it.
  const tm = useAgendaTimer(items, agendaTimerKey(huddle.id, week), lang);
  const currentItem = items.length ? tm.index : null;
  const totalMin = items.reduce((sum, x) => sum + x.minutes, 0);
  const sectionCount = (decorated.match(/<h1[\s>]/g) ?? []).length;
  const onTextClick = (e: React.MouseEvent) => {
    // A person responsible: open their page in the app.
    const link = (e.target as Element).closest('a.agenda-owner');
    if (link) {
      e.preventDefault();
      navigate(link.getAttribute('href') ?? '');
      return;
    }
    const line = (e.target as Element).closest('[data-agenda]');
    if (line) tm.goTo(Number(line.getAttribute('data-agenda')));
  };
  const textRef = useRef<HTMLDivElement>(null);
  const hasSections = decorated.includes('agenda-section');
  const [allOpen, setAllOpen] = useState(false);
  const toggleAll = () => {
    const open = !allOpen;
    textRef.current?.querySelectorAll('details.agenda-section').forEach((d) => ((d as HTMLDetailsElement).open = open));
    setAllOpen(open);
  };
  useEffect(() => {
    textRef.current?.querySelectorAll('[data-agenda]').forEach((el) => {
      const on = el.getAttribute('data-agenda') === String(currentItem);
      el.classList.toggle('is-current', on);
      // The section of the item being timed opens by itself.
      const section = el.closest('details');
      if (on && section) (section as HTMLDetailsElement).open = true;
    });
  }, [currentItem, decorated]);

  function startEdit() {
    setDraft(shown.text);
    setEditing(true);
  }

  async function save() {
    // Pasted pictures are still uploading: save once they are stored.
    if (hasUploadingImages(draft)) {
      toast(t('Images en cours d’envoi… réessayez dans un instant.', 'Pictures are uploading… try again in a moment.'));
      return;
    }
    setBusy(true);
    try {
      if (current) await huddleWeeks.update(current.id, { description: draft });
      else
        await huddleWeeks.insert({
          id: huddleWeekId(huddle.id, week),
          huddleId: huddle.id,
          weekStart: week,
          description: draft,
        });
      setEditing(false);
      toast(t('Ordre du jour enregistré', 'Agenda saved'));
    } catch (err) {
      toast(errorText(err), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Collapsible
      id="huddle.description" info={{ what: t("L’ordre du jour de l’hebdo pour la semaine choisie. Chaque semaine peut avoir le sien ; sinon le dernier ordre du jour écrit est repris.", "The weekly meeting's agenda for the selected week. Each week can have its own; otherwise the last one written is carried over."), source: t("ordres du jour hebdomadaires de l’hebdo (écrites par l'animateur ou un gestionnaire des hebdos).", "the weekly meeting's weekly agendas (written by the host or a weekly meeting manager).") }}
      title={t('Ordre du jour', 'Agenda')}
      icon={<FileText size={18} />}
      actions={
        canEdit && !editing ? (
          <button className="btn btn-sm" onClick={startEdit}>
            <Pencil size={14} /> {t('Modifier', 'Edit')}
          </button>
        ) : undefined
      }
    >
      {editing ? (
        <div className="stack">
          <AgendaEditor value={draft} onChange={setDraft} disabled={busy} people={people} />
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button className="btn btn-sm" disabled={busy} onClick={() => setEditing(false)}>
              {t('Annuler', 'Cancel')}
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void save()}>
              {t('Enregistrer', 'Save')}
            </button>
          </div>
        </div>
      ) : shown.source === 'none' ? (
        <div className="small muted">{t('Aucun ordre du jour', 'No agenda')}</div>
      ) : (
        <>
          {shown.source === 'carried' && shown.from && (
            <div className="small muted" style={{ marginBottom: 6 }}>
              {t(`Reprise de la semaine du ${fmtDay(shown.from, 'fr')}`, `Carried from the week of ${fmtDay(shown.from, 'en')}`)}
            </div>
          )}
          {clean && (sectionCount > 0 || hasSections) && (
            <div className="row agenda-summary">
              <span>
                {t('Total', 'Total')} <strong>{fmtTotal(totalMin)}</strong>
                <span className="small muted"> · {sectionCount} {t('section(s)', 'section(s)')}</span>
              </span>
              {hasSections && <button className="btn btn-ghost btn-sm" onClick={toggleAll}>
                {allOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />} {allOpen ? t('Tout fermer', 'Collapse all') : t('Tout ouvrir', 'Expand all')}
              </button>}
            </div>
          )}
          {clean ? (
            <div className={items.length ? 'agenda-layout' : undefined}>
              <div
                ref={textRef}
                className={`rt-view rt-content align-desc-text align-agenda agenda-text${shown.source === 'week' ? '' : ' muted'}`}
                onClick={onTextClick}
                dangerouslySetInnerHTML={{ __html: decorated }}
              />
              {items.length > 0 && <AgendaTimer items={items} storageKey={agendaTimerKey(huddle.id, week)} />}
            </div>
          ) : (
            <RichText html={shown.text} className={`align-desc-text align-agenda${shown.source === 'week' ? '' : ' muted'}`} />
          )}
        </>
      )}
    </Collapsible>
  );
}
