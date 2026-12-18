import { useMemo } from 'react';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { useI18n } from '@/i18n';
import type { AlignPriority, AlignTask, Rock, TaskKind } from '../schemas';
import { quarterLabel } from '../lib';

/** What an action is linked to, as one <select> value: 'rock:<id>' (a quarterly goal), a priority id, or ''. */
const ROCK = 'rock:';

/** The link value of an action: its priority first, else its quarterly goal. */
export function linkValue(task: Pick<AlignTask, 'priorityId' | 'kind' | 'rockId'>): string {
  if (task.priorityId) return task.priorityId;
  return task.kind === 'rock' && task.rockId ? ROCK + task.rockId : '';
}

/** The task fields for a link value ('' = the Parking lot). */
export function linkFields(value: string): { kind: TaskKind; rockId: string | null; priorityId: string | null } {
  if (value.startsWith(ROCK)) return { kind: 'rock', rockId: value.slice(ROCK.length), priorityId: null };
  return { kind: 'weekly', rockId: null, priorityId: value || null };
}

/** True when the value names one of the goals or priorities offered. */
export function isOffered(value: string, rocks: Rock[], priorities: AlignPriority[]): boolean {
  if (value.startsWith(ROCK)) return rocks.some((r) => ROCK + r.id === value);
  return priorities.some((p) => p.id === value);
}

/**
 * The <option>s an action can be linked to: the quarter's goals (Align › Trimestre) first, then every quarterly
 * priority grouped by the person who owns it, the assignee's first. An action may move anyone's forward.
 */
export function PriorityOptions({ rocks = [], priorities, assigneeId, quarter }: { rocks?: Rock[]; priorities: AlignPriority[]; assigneeId: string; quarter?: string }) {
  const { t, lang } = useI18n();
  const { rows: allUsers } = useCollection(users);
  const groups = useMemo(() => {
    const nameOf = new Map(allUsers.map((u) => [u.id, u.displayName]));
    const by = new Map<string, AlignPriority[]>();
    for (const p of priorities) {
      const k = p.ownerId ?? '';
      by.set(k, [...(by.get(k) ?? []), p]);
    }
    for (const list of by.values()) list.sort((a, b) => a.title.localeCompare(b.title, lang));
    const owners = [...by.keys()].sort((a, b) =>
      a === assigneeId ? -1 : b === assigneeId ? 1 : (nameOf.get(a) ?? a).localeCompare(nameOf.get(b) ?? b, lang),
    );
    return owners.map((id) => ({ id, name: nameOf.get(id) ?? t('Inconnu', 'Unknown'), list: by.get(id)! }));
  }, [priorities, allUsers, assigneeId, lang, t]);
  // The week's quarter first, then the others in time order; each goal outside it shows its quarter.
  const goals = useMemo(
    () =>
      [...rocks].sort(
        (a, b) => Number(b.quarter === quarter) - Number(a.quarter === quarter) || a.quarter.localeCompare(b.quarter) || a.order - b.order || a.title.localeCompare(b.title, lang),
      ),
    [rocks, lang, quarter],
  );

  // The goals come first, one plain line each, with no heading. Priorities follow under a greyed heading per person
  // (a disabled option: it cannot be chosen).
  return (
    <>
      {goals.map((r) => (
        <option key={r.id} value={ROCK + r.id}>
          {r.title}
          {quarter && r.quarter !== quarter ? ` (${quarterLabel(r.quarter)})` : ''}
          {r.archived ? ` (${t('archivé', 'archived')})` : ''}
        </option>
      ))}
      {groups.map((g) => [
        <option key={'h_' + g.id} disabled value={'__h_' + g.id} className="option-heading">
          {`${t('Priorités', 'Priorities')} · ${g.name}`}
        </option>,
        ...g.list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
            {p.archived ? ` (${t('archivée', 'archived')})` : ''}
          </option>
        )),
      ])}
    </>
  );
}
