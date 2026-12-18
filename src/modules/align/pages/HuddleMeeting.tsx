import { counted } from '../tasks/taskLib';
import { hasRichContent } from '@/components/richtext/sanitize';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LayoutList, Settings, Users, Video } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import type { User } from '@/data/types';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { isBlocked, priorityInQuarter, quarterLabel } from '../lib';
import { WeekPicker, useWeekParam } from '../components/WeekKit';
import { alignHuddles, alignPriorities, checkins, huddleWeeks, rocks, tasks } from '../stores';
import { checkinId, quarterOfWeek } from '../week';
import type { AlignPriority, Checkin, Rock } from '../schemas';
import { HuddleForm } from '../huddles/HuddleForm';
import { HuddleDescription } from '../huddles/HuddleDescription';
import { AgendaBar } from '../huddles/AgendaBar';
import { HuddleMembers, type MemberStat } from '../huddles/HuddleMembers';
import { canEditHuddle, groupBy, scheduleLabel } from '../huddles/huddleLib';

/** A weekly huddle: the week's description, Rocks, the members' tasks and priorities, the members, open follow-ups. */
export function HuddleMeeting() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const { user, can } = useAuth();
  const [week, setWeek] = useWeekParam();
  const quarter = quarterOfWeek(week);

  // One subscription per collection, at page level; the sections receive what they need.
  const { rows: allRocks, loading: loadingRocks } = useCollection(rocks);
  const { rows: allPriorities, loading: loadingPriorities } = useCollection(alignPriorities);
  const { rows: huddles, loading: loadingHuddles } = useCollection(alignHuddles);
  const { rows: allUsers } = useCollection(users);
  const { rows: allTasks } = useCollection(tasks);
  const { rows: allCheckins } = useCollection(checkins);
  const { rows: allWeeks } = useCollection(huddleWeeks);

  const [formOpen, setFormOpen] = useState(false);

  const me = user!.id;
  const canManage = can('align.huddles.manage');
  const huddle = useMemo(() => huddles.find((h) => h.id === id), [huddles, id]);
  const canSettings = !!huddle && canEditHuddle(huddle, me, canManage);

  const people = useMemo(
    () => allUsers.filter((u) => u.active).sort((a, b) => a.displayName.localeCompare(b.displayName, lang)),
    [allUsers, lang],
  );
  const userById = useMemo(() => new Map(allUsers.map((u): [string, User] => [u.id, u])), [allUsers]);
  const userName = useMemo(
    () => (uid?: string | null) => (uid === 'system' ? 'Automatisation' : (userById.get(uid ?? '')?.displayName ?? uid ?? '—')),
    [userById],
  );

  const members = useMemo(() => {
    if (!huddle) return [] as string[];
    return [...new Set([...huddle.memberIds, ...(huddle.ownerId ? [huddle.ownerId] : [])])].sort((a, b) =>
      userName(a).localeCompare(userName(b), lang),
    );
  }, [huddle, userName, lang]);
  const memberSet = useMemo(() => new Set(members), [members]);

  const rockById = useMemo(() => new Map(allRocks.map((r): [string, Rock] => [r.id, r])), [allRocks]);
  const prioById = useMemo(() => new Map(allPriorities.map((p): [string, AlignPriority] => [p.id, p])), [allPriorities]);

  // Same quarter rule as the dashboard and the Rocks page (lib.ts priorityInQuarter).
  const quarterPriorities = useMemo(
    () => allPriorities.filter((p) => priorityInQuarter(p, quarter, rockById)),
    [allPriorities, rockById, quarter],
  );
  const memberPriorities = useMemo(
    () => quarterPriorities.filter((p) => p.ownerId && memberSet.has(p.ownerId)),
    [quarterPriorities, memberSet],
  );

  const weekTasks = useMemo(() => allTasks.filter((x) => x.weekStart === week), [allTasks, week]);

  // Per-member figures for the tiles: open tasks and priorities of the week, blocked, and the "what's up" check-in.
  const memberStats = useMemo(() => {
    const openTasks = groupBy(
      weekTasks.filter((x) => counted(x) && !x.done),
      (x) => x.ownerId,
    );
    const openPrio = groupBy(
      memberPriorities.filter((p) => p.status !== 'completed'),
      (p) => p.ownerId,
    );
    const blocked = groupBy(
      memberPriorities.filter((p) => isBlocked(p, prioById)),
      (p) => p.ownerId,
    );
    const checkinById = new Map(allCheckins.map((c): [string, Checkin] => [c.id, c]));
    return new Map(
      members.map((m): [string, MemberStat] => [
        m,
        {
          openTasks: openTasks.get(m)?.length ?? 0,
          openPrio: openPrio.get(m)?.length ?? 0,
          blocked: blocked.get(m)?.length ?? 0,
          whatsUp: hasRichContent(checkinById.get(checkinId(m, week))?.whatsUp),
        },
      ]),
    );
  }, [weekTasks, memberPriorities, prioById, allCheckins, members, week]);

  if (!huddle) {
    if (loadingHuddles || loadingPriorities || loadingRocks) return null;
    return (
      <Page>
        <div className="card">
          <Empty icon={<Users size={36} />} title={t('Hebdo introuvable', 'Weekly meeting not found')}>
            <Link to="/align/huddles">{t('Retour aux hebdos', 'Back to weekly meetings')}</Link>
          </Empty>
        </div>
      </Page>
    );
  }

  const schedule = scheduleLabel(huddle, lang);

  return (
    <Page>
      <AgendaBar huddle={huddle} week={week} />
      <PageHeader
        eyebrow={t('Align · Hebdo', 'Align · Weekly meeting')}
        title={huddle.name}
        subtitle={schedule}
        actions={
          <>
            {huddle.videoUrl && (
              <a className="btn" href={huddle.videoUrl} target="_blank" rel="noreferrer">
                <Video size={16} /> {t('Visioconférence', 'Video call')}
              </a>
            )}
            {canSettings && (
              <button className="btn" onClick={() => setFormOpen(true)}>
                <Settings size={16} /> {t('Paramètres', 'Settings')}
              </button>
            )}
            {can('align.huddles.manage') && (
              <Link className="btn btn-ghost" to="/align/huddles?liste=1" title={t('Créer ou gérer les hebdos', 'Create or manage weekly meetings')}>
                <LayoutList size={16} /> {t('Tous les hebdos', 'All weekly meetings')}
              </Link>
            )}
          </>
        }
      />

      <div className="row row-wrap" style={{ gap: 10, marginBottom: 16 }}>
        <WeekPicker week={week} onChange={setWeek} />
        <span className="badge" title={t('Trimestre des objectifs trimestriels et priorités', 'Quarter of the quarterly goals and priorities')}>
          {quarterLabel(quarter)}
        </span>
      </div>

      <HuddleDescription huddle={huddle} week={week} weeks={allWeeks} canEdit={canSettings} />


      <HuddleMembers
        huddleId={huddle.id}
        ownerId={huddle.ownerId}
        week={week}
        members={members}
        userById={userById}
        userName={userName}
        stats={memberStats}
        canSettings={canSettings}
      />

      {formOpen && <HuddleForm huddle={huddle} people={people} onClose={() => setFormOpen(false)} />}
    </Page>
  );
}
