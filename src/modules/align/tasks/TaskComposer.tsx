import { useMemo, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import type { AlignPriority, Rock } from '../schemas';
import { tasks } from '../stores';
import { PriorityOptions, isOffered, linkFields } from './PriorityOptions';
import { errorText } from '../components/RockShared';
import { todayIso } from '../lib';
import { quarterOfWeek } from '../week';

export interface TaskComposerProps {
  /** Who it is assigned to by default (the person creating it, or the member whose plan is open). */
  ownerId: string;
  /** Monday of the week. */
  week: string;
  huddleId?: string | null;
  /** The quarter's priorities an action can move forward (the open ones, anyone's). */
  priorities?: AlignPriority[];
  /** The quarter's goals (Align › Trimestre) an action can move forward. */
  rocks?: Rock[];
  /** Order of the new task. */
  nextOrder: number;
  /** People offered first in the "assigned to" list (e.g. the huddle's members). Everyone active follows. */
  preferredIds?: string[];
}

/**
 * One compact line that adds an action: title · assigned to · the quarterly priority it moves forward (or, on
 * purpose, the Parking lot) · add. Every action is linked: the choice is required.
 */
export function TaskComposer({ ownerId, week, huddleId, priorities = [], rocks = [], nextOrder, preferredIds = [] }: TaskComposerProps) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const { rows: allUsers } = useCollection(users);
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState(ownerId);
  const [priorityId, setPriorityId] = useState('');
  const [busy, setBusy] = useState(false);

  // Preferred people first (e.g. huddle members), then everyone else who is active; the default is always present.
  const people = useMemo(() => {
    const active = allUsers.filter((u) => u.active || u.id === ownerId).sort((a, b) => a.displayName.localeCompare(b.displayName, lang));
    const pref = new Set(preferredIds);
    return [...active.filter((u) => pref.has(u.id)), ...active.filter((u) => !pref.has(u.id))];
  }, [allUsers, preferredIds, ownerId, lang]);
  // Every open quarterly priority, anyone's: the list groups them by person, the assignee's first.
  const ownPriorities = priorities.filter((p) => !p.archived && p.status !== 'completed');
  const PARKING = '__parking';
  const goals = rocks.filter((r) => !r.archived);
  const linked = priorityId === PARKING || isOffered(priorityId, goals, ownPriorities);
  const canAdd = !busy && title.trim().length > 0 && linked;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canAdd) return;
    setBusy(true);
    try {
      await tasks.insert({
        id: uid('t_'),
        title: title.trim(),
        ownerId: assignee,
        weekStart: week,
        ...linkFields(priorityId === PARKING ? '' : priorityId),
        done: false,
        huddleId: huddleId ?? null,
        order: nextOrder,
        since: todayIso(),
        postponed: 0,
      });
      // The priority stays chosen: the next action often moves the same one forward.
      setTitle('');
    } catch (err) {
      toast(errorText(err), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="align-composer" onSubmit={submit}>
      <input
        className="input align-composer-title"
        maxLength={300}
        placeholder={t('Nouvelle action…', 'New action…')}
        aria-label={t('Titre de l’action', 'Action title')}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <select className="select align-composer-who" aria-label={t('Assigné à', 'Assigned to')} title={t('Assigné à', 'Assigned to')} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
        {people.map((u) => (
          <option key={u.id} value={u.id}>
            {u.id === user!.id ? `${u.displayName} (${t('moi', 'me')})` : u.displayName}
          </option>
        ))}
      </select>
      <select
        className="select align-composer-prio"
        required
        aria-label={t('Objectif ou priorité trimestrielle', 'Quarterly goal or priority')}
        title={t('L’objectif ou la priorité trimestrielle que l’action fait avancer (obligatoire). « Parking lot » : action non prioritaire.', 'The quarterly goal or priority the action moves forward (required). “Parking lot”: not a priority.')}
        value={linked ? priorityId : ''}
        onChange={(e) => setPriorityId(e.target.value)}
      >
        <option value="" disabled>
          {goals.length || ownPriorities.length ? t('Choisir l’objectif ou la priorité trimestrielle…', 'Choose the quarterly goal or priority…') : t('Aucun objectif trimestriel', 'No quarterly goal')}
        </option>
        <PriorityOptions rocks={goals} priorities={ownPriorities} assigneeId={assignee} quarter={quarterOfWeek(week)} />
        <option value={PARKING}>{t('Parking lot (non prioritaire)', 'Parking lot (not a priority)')}</option>
      </select>
      <button type="submit" className="btn btn-primary btn-icon btn-sm" disabled={!canAdd} title={title.trim() && !linked ? t('Choisissez d’abord l’objectif ou la priorité trimestrielle', 'Choose the quarterly goal or priority first') : t('Ajouter', 'Add')} aria-label={t('Ajouter', 'Add')}>
        <Plus size={16} />
      </button>
    </form>
  );
}
