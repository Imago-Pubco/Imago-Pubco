import { useMemo, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import type { AlignPriority } from '../schemas';
import { tasks } from '../stores';
import { errorText } from '../components/RockShared';
import { todayIso } from '../lib';

export interface TaskComposerProps {
  /** Who it is assigned to by default (the person creating it, or the member whose plan is open). */
  ownerId: string;
  /** Monday of the week. */
  week: string;
  huddleId?: string | null;
  /** The quarter's priorities an action can move forward (filtered here to the assignee's open ones). */
  priorities?: AlignPriority[];
  /** Order of the new task. */
  nextOrder: number;
  /** People offered first in the "assigned to" list (e.g. the huddle's members). Everyone active follows. */
  preferredIds?: string[];
}

/**
 * One compact line that adds an action: title · assigned to · the quarterly priority it moves forward (or, on
 * purpose, the Parking lot) · add. Every action is linked: the choice is required.
 */
export function TaskComposer({ ownerId, week, huddleId, priorities = [], nextOrder, preferredIds = [] }: TaskComposerProps) {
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
  const ownPriorities = priorities.filter((p) => !p.archived && p.status !== 'completed' && p.ownerId === assignee);
  const PARKING = '__parking';
  const linked = priorityId === PARKING || ownPriorities.some((p) => p.id === priorityId);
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
        kind: 'weekly',
        rockId: null,
        priorityId: priorityId !== PARKING && ownPriorities.some((p) => p.id === priorityId) ? priorityId : null,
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
      <select className="select align-composer-who" aria-label={t('Assigné à', 'Assigned to')} title={t('Assigné à', 'Assigned to')} value={assignee} onChange={(e) => { setAssignee(e.target.value); setPriorityId(''); }}>
        {people.map((u) => (
          <option key={u.id} value={u.id}>
            {u.id === user!.id ? `${u.displayName} (${t('moi', 'me')})` : u.displayName}
          </option>
        ))}
      </select>
      <select
        className="select align-composer-prio"
        required
        aria-label={t('Priorité trimestrielle', 'Quarterly priority')}
        title={t('La priorité trimestrielle que l’action fait avancer (obligatoire). « Parking lot » : action non prioritaire.', 'The quarterly priority the action moves forward (required). “Parking lot”: not a priority.')}
        value={linked ? priorityId : ''}
        onChange={(e) => setPriorityId(e.target.value)}
      >
        <option value="" disabled>
          {ownPriorities.length ? t('Choisir la priorité trimestrielle…', 'Choose the quarterly priority…') : t('Aucune priorité trimestrielle', 'No quarterly priority')}
        </option>
        {ownPriorities.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
        <option value={PARKING}>{t('Parking lot (non prioritaire)', 'Parking lot (not a priority)')}</option>
      </select>
      <button type="submit" className="btn btn-primary btn-icon btn-sm" disabled={!canAdd} title={title.trim() && !linked ? t('Choisissez d’abord la priorité trimestrielle', 'Choose the quarterly priority first') : t('Ajouter', 'Add')} aria-label={t('Ajouter', 'Add')}>
        <Plus size={16} />
      </button>
    </form>
  );
}
