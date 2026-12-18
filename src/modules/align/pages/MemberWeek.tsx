import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Camera, ChevronDown, ChevronLeft, ChevronRight, CircleParking, Plus, ListChecks, ListTodo, MessageSquare, Target, Trash2, Users } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useUserName } from '@/data/hooks';
import { users } from '@/data/stores';
import type { User } from '@/data/types';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, useToast } from '@/components/ui';
import { carriedInto, isBlocked, isOverdue, priorityInQuarter, quarterLabel, quarterRange, shiftQuarter, todayIso } from '../lib';
import { Collapsible, MemberAvatar, WeekPicker, useWeekParam } from '../components/WeekKit';
import { errorText } from '../components/RockShared';
import { alignHuddles, alignPriorities, checkins, notes, rocks, tasks } from '../stores';
import type { AlignNote, AlignPriority, AlignTask, Checkin, Rock } from '../schemas';
import { groupBy, byDue, fmtDay } from '../huddles/huddleLib';
import { PriorityRow } from '../huddles/PriorityRow';
import { AgendaBar } from '../huddles/AgendaBar';
import { TaskComposer } from '../tasks/TaskComposer';
import { TaskList } from '../tasks/TaskList';
import { endOrder } from '../tasks/taskDnd';
import { canEditTask, postponeFields, counted } from '../tasks/taskLib';
import { checkinId, quarterOfWeek, shiftWeek } from '../week';
import { useMemberNav } from '../team/useMemberNav';
import { RichTextEditor } from '@/components/richtext/RichTextEditor';
import { RichText } from '@/components/richtext/RichText';
import { hasRichContent, hasUploadingImages } from '@/components/richtext/sanitize';

/** Center-crops an image to a square and returns it as a small JPEG data URL. */
async function squarePhoto(file: File, size = 160): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('Image illisible / Unreadable image'));
      im.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible / Canvas unavailable');
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Open priorities first, then by due date, then by order. */
const prioritySort = (a: AlignPriority, b: AlignPriority) =>
  Number(a.status === 'completed') - Number(b.status === 'completed') || byDue(a, b) || a.order - b.order;

/** "Quoi de neuf": one text per person and week. Editable by the person and by priority managers. */
function WhatsUp({
  userId,
  week,
  checkin,
  canEdit,
  lastWhatsUp,
  userName,
}: {
  userId: string;
  week: string;
  checkin: Checkin | undefined;
  canEdit: boolean;
  lastWhatsUp: string;
  userName: (id?: string) => string;
}) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const saved = checkin?.whatsUp ?? '';
  const [draft, setDraft] = useState(saved);
  const [flash, setFlash] = useState(false);
  const inFlight = useRef(false);

  // Follow the stored text when it arrives or changes (first load, another editor).
  useEffect(() => {
    setDraft(checkin?.whatsUp ?? '');
  }, [checkin?.id, checkin?.whatsUp, week, userId]);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(false), 2500);
    return () => clearTimeout(timer);
  }, [flash]);

  async function save() {
    if (inFlight.current || draft === saved) return;
    // Pasted pictures are still uploading: save once they are stored (the text changes again then).
    if (hasUploadingImages(draft)) {
      toast(t('Images en cours d’envoi… réessayez dans un instant.', 'Pictures are uploading… try again in a moment.'));
      return;
    }
    inFlight.current = true;
    try {
      if (checkin) await checkins.update(checkin.id, { whatsUp: draft });
      else await checkins.insert({ id: checkinId(userId, week), userId, weekStart: week, whatsUp: draft });
      setFlash(true);
    } catch (err) {
      toast(errorText(err), 'err');
    } finally {
      inFlight.current = false;
    }
  }

  const stamp = checkin?.updatedAt
    ? `${t('Mis à jour', 'Updated')} ${checkin.updatedBy ? `${t('par', 'by')} ${userName(checkin.updatedBy)} ` : ''}${t('le', 'on')} ${fmtDate(checkin.updatedAt, true)}`
    : '';

  return (
    <div className="stack" style={{ gap: 8 }}>
      {lastWhatsUp && (
        <details className="align-whatsup-prev">
          <summary className="small muted">{t('Semaine précédente', 'Last week')}</summary>
          <RichText html={lastWhatsUp} className="small" />
        </details>
      )}
      {canEdit ? (
        <>
          <RichTextEditor
            value={draft}
            onChange={setDraft}
            onBlur={() => void save()}
            ariaLabel={t('Quoi de neuf ?', "What's up?")}
            placeholder={t('Ce qui se passe de ton côté cette semaine…', "What's going on this week…")}
            minHeight={110}
          />
          <div className="row row-wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
            <span className="small muted">{stamp}</span>
            <div className="row" style={{ gap: 8 }}>
              {flash && (
                <span className="small" style={{ color: 'var(--ok)' }}>
                  {t('Enregistré', 'Saved')}
                </span>
              )}
              <button className="btn btn-primary btn-sm" disabled={draft === saved} onClick={() => void save()}>
                {t('Enregistrer', 'Save')}
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          {hasRichContent(saved) ? <RichText html={saved} className="align-whatsup-text" /> : <div className="small muted">{t("Rien d'inscrit cette semaine", 'Nothing written this week')}</div>}
          {stamp && <div className="small muted">{stamp}</div>}
        </>
      )}
    </div>
  );
}

/**
 * Under a quarterly priority: a drop-down of its plan d'action (its actions over the quarter shown, week by week), where
 * an action can be ticked, and, for the week shown, a new action linked to this priority can be added.
 */
function PriorityPlan({ priority, actions, ownerId, week, huddleId, canAdd, addWeekInQuarter, nextOrder }: {
  priority: AlignPriority;
  actions: AlignTask[];
  ownerId: string;
  week: string;
  huddleId: string | null;
  canAdd: boolean;
  /** The week shown falls in the quarter shown (a new action is added to that week). */
  addWeekInQuarter: boolean;
  nextOrder: number;
}) {
  const { t, lang } = useI18n();
  const { user, can } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const done = actions.filter((x) => x.done).length;

  async function toggle(x: AlignTask, value: boolean) {
    try {
      await tasks.update(x.id, { done: value });
    } catch (err) {
      toast(errorText(err), 'err');
    }
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    const v = title.trim();
    if (!v) return;
    setBusy(true);
    try {
      await tasks.insert({ id: uid('t_'), title: v, ownerId, weekStart: week, kind: 'weekly', rockId: null, priorityId: priority.id, done: false, huddleId, order: nextOrder, since: todayIso(), postponed: 0 });
      setTitle('');
    } catch (err) {
      toast(errorText(err), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`align-prio-plan${open ? ' open' : ''}`}>
      <button type="button" className="align-prio-plan-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronDown size={14} className="align-prio-plan-chev" aria-hidden="true" />
        {t("Plan d'action relié", 'Linked action plan')}
        <span className="align-prio-plan-n">{actions.length ? `${done}/${actions.length}` : '0'}</span>
      </button>
      {open && (
        <div className="align-prio-plan-body">
          {actions.length ? (
            <ul>
              {actions.map((x) => (
                <li key={x.id} className={x.done ? 'is-done' : ''}>
                  <input type="checkbox" checked={x.done} disabled={!canEditTask(x, user!.id, can('align.priorities.manage'))} onChange={(e) => void toggle(x, e.target.checked)} aria-label={t('Fait', 'Done')} />
                  <span className="small faint align-prio-plan-week">{t('sem. du', 'wk of')} {fmtDay(x.weekStart, lang)}</span>
                  <span className="align-prio-plan-title">{x.title}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="small faint" style={{ margin: '4px 0' }}>{t('Aucune action reliée ce trimestre.', 'No linked action this quarter.')}</p>
          )}
          {canAdd && addWeekInQuarter && (
            <form className="align-prio-plan-add" onSubmit={add}>
              <input className="input" maxLength={300} placeholder={t('Nouvelle action pour cette semaine…', 'New action for this week…')} aria-label={t('Nouvelle action reliée à cette priorité', 'New action linked to this priority')} value={title} onChange={(e) => setTitle(e.target.value)} />
              <button type="submit" className="btn btn-primary btn-icon btn-sm" disabled={busy || !title.trim()} title={t('Ajouter', 'Add')} aria-label={t('Ajouter', 'Add')}>
                <Plus size={14} />
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

export function MemberWeek() {
  const { t, lang } = useI18n();
  const { user, can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const userName = useUserName();
  const { userId = '' } = useParams();
  const nav = useMemberNav();
  const [week, setWeek] = useWeekParam();
  const quarter = quarterOfWeek(week);
  const prevWeek = shiftWeek(week, -1);

  const me = user!.id;
  const isMe = userId === me;
  const canManage = can('align.priorities.manage');
  const canEdit = isMe || canManage;
  const canPhoto = isMe || can('admin.users.manage');
  const huddleId = nav.huddleId;
  // On a huddle's member page, the huddle's agenda and timer stay at the top.
  const { rows: allHuddles } = useCollection(alignHuddles);
  const meetingHuddle = huddleId ? allHuddles.find((h) => h.id === huddleId) : undefined;

  const { rows: allUsers, loading: loadingUsers } = useCollection(users);
  const { rows: allRocks } = useCollection(rocks);
  const { rows: allPriorities } = useCollection(alignPriorities);
  const { rows: allNotes } = useCollection(notes);
  const { rows: allTasks } = useCollection(tasks);
  const { rows: allCheckins } = useCollection(checkins);

  const [photoBusy, setPhotoBusy] = useState(false);
  const [carryBusy, setCarryBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const member = useMemo(() => allUsers.find((u) => u.id === userId), [allUsers, userId]);
  const activeUsers: User[] = useMemo(
    () => allUsers.filter((u) => u.active).sort((a, b) => a.displayName.localeCompare(b.displayName, lang)),
    [allUsers, lang],
  );
  const rockById = useMemo(() => new Map(allRocks.map((r): [string, Rock] => [r.id, r])), [allRocks]);
  const prioById = useMemo(() => new Map(allPriorities.map((p): [string, AlignPriority] => [p.id, p])), [allPriorities]);

  // Keyboard: Alt+Left / Alt+Right go to the previous / next member.
  const { prevId, nextId, hrefFor } = nav;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === 'ArrowLeft' && prevId) {
        e.preventDefault();
        navigate(hrefFor(prevId));
      } else if (e.key === 'ArrowRight' && nextId) {
        e.preventDefault();
        navigate(hrefFor(nextId));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prevId, nextId, hrefFor, navigate]);

  // Priorities of the member for a quarter: its own (lib.ts priorityInQuarter) plus those not completed in an earlier
  // quarter, carried over until done or copied (lib.ts carriedInto).
  const copied = useMemo(() => new Set(allPriorities.map((p) => p.sourceId).filter((x): x is string => !!x)), [allPriorities]);
  const prioritiesOf = useMemo(
    () => (q: string) =>
      allPriorities.filter((p) => p.ownerId === userId && (priorityInQuarter(p, q, rockById) || carriedInto(p, q, rockById, copied))).sort(prioritySort),
    [allPriorities, userId, rockById, copied],
  );
  // The week's priorities (the plan d'action groups), and the quarter chosen in the priorities section (the week's by
  // default; an earlier one shows its priorities and the actions done for them).
  const myPriorities = useMemo(() => prioritiesOf(quarter), [prioritiesOf, quarter]);
  const [pQuarter, setPQuarter] = useState(quarter);
  useEffect(() => setPQuarter(quarter), [quarter]);
  const shownPriorities = useMemo(() => prioritiesOf(pQuarter), [prioritiesOf, pQuarter]);
  const openPrioCount = shownPriorities.filter((p) => p.status !== 'completed').length;
  const nextQuarter = shiftQuarter(pQuarter, 1);
  const toCopy = shownPriorities.filter((p) => p.status !== 'completed' && !copied.has(p.id));
  // The actions of each priority over the chosen quarter (all its weeks).
  const quarterActions = useMemo(() => {
    const { start, end } = quarterRange(pQuarter);
    return groupBy(
      allTasks.filter((x) => x.priorityId && x.weekStart >= start && x.weekStart <= end).sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.order - b.order),
      (x) => x.priorityId,
    );
  }, [allTasks, pQuarter]);
  const [copyBusy, setCopyBusy] = useState(false);

  /** Copies priorities to the next quarter (a new priority each, due at its end; the original stays in its quarter). */
  async function copyToNext(list: AlignPriority[]) {
    if (!list.length) return;
    setCopyBusy(true);
    try {
      for (const p of list) {
        const reset = p.status === 'completed';
        await alignPriorities.insert({
          id: uid('pr_'),
          rockId: null,
          title: p.title,
          description: p.description,
          ownerId: p.ownerId,
          dueDate: quarterRange(nextQuarter).end,
          status: reset ? 'not_started' : p.status,
          health: p.health,
          progress: reset ? 0 : p.progress,
          blockedById: null,
          blockedNote: '',
          order: p.order,
          archived: false,
          sourceId: p.id,
        });
      }
      toast(t(`${list.length} priorité(s) copiée(s) au trimestre ${quarterLabel(nextQuarter)}`, `${list.length} priorit(ies) copied to ${quarterLabel(nextQuarter)}`));
    } catch (err) {
      toast(errorText(err), 'err');
    } finally {
      setCopyBusy(false);
    }
  }
  const followupsBy = useMemo(() => {
    const m = groupBy(
      allNotes.filter((n: AlignNote) => n.kind === 'followup'),
      (n) => n.priorityId,
    );
    for (const list of m.values()) list.sort((a, b) => Number(a.done) - Number(b.done) || byDue(a, b));
    return m;
  }, [allNotes]);

  // Plan d'action: this week's tasks of the member, last week's open ones, and the Rocks of the quarter.
  const weekTasks = useMemo(() => allTasks.filter((x) => x.ownerId === userId && x.weekStart === week), [allTasks, userId, week]);
  const prevOpen = useMemo(
    () => allTasks.filter((x) => x.ownerId === userId && x.weekStart === prevWeek && !x.done),
    [allTasks, userId, prevWeek],
  );
  const openTaskCount = weekTasks.filter((x) => counted(x) && !x.done).length;
  // Each action belongs to one of the person's quarterly priorities; one without (or whose priority is gone) is in
  // the Parking lot: not a priority. The open priorities are shown even with no action yet.
  const planGroups = useMemo(() => {
    const PARKING = '__parking';
    const by = groupBy(weekTasks, (x) => (x.priorityId && prioById.has(x.priorityId) ? x.priorityId : PARKING));
    const shown = myPriorities.filter((p) => p.status !== 'completed' || by.has(p.id));
    const others = [...by.keys()].filter((k) => k !== PARKING && !shown.some((p) => p.id === k)).map((k) => prioById.get(k)!);
    return {
      groups: [...shown, ...others].map((p) => ({ priority: p, tasks: by.get(p.id) ?? [] })),
      parking: by.get(PARKING) ?? [],
    };
  }, [weekTasks, myPriorities, prioById]);
  const nextOrder = endOrder(weekTasks);
  const activePriorities = useMemo(() => allPriorities.filter((p) => !p.archived), [allPriorities]);
  const quarterRocks = useMemo(
    () => allRocks.filter((r) => r.quarter === quarter && !r.archived).sort((a, b) => a.order - b.order),
    [allRocks, quarter],
  );

  const checkin = allCheckins.find((c) => c.id === checkinId(userId, week));
  const prevText = allCheckins.find((c) => c.id === checkinId(userId, prevWeek))?.whatsUp ?? '';
  const lastWhatsUp = hasRichContent(prevText) ? prevText : '';

  // Last week's open actions not yet carried over to this week (same title), that can still be stored (a Rock action
  // whose Rock was deleted cannot).
  const toCarry = useMemo(() => {
    const titles = new Set(weekTasks.map((x) => x.title.trim().toLowerCase()));
    return prevOpen
      .filter((x) => !titles.has(x.title.trim().toLowerCase()) && (x.kind === 'weekly' || (x.rockId !== null && rockById.has(x.rockId))))
      .sort((a, b) => a.order - b.order);
  }, [prevOpen, weekTasks, rockById]);

  async function carryOver(copy = toCarry) {
    if (!copy.length) {
      toast(t('Rien à reporter', 'Nothing to carry over'));
      return;
    }
    setCarryBusy(true);
    try {
      let order = nextOrder;
      for (const x of copy) {
        await tasks.insert({
          id: uid('t_'),
          title: x.title,
          ownerId: userId,
          weekStart: week,
          kind: x.kind,
          rockId: x.kind === 'rock' ? x.rockId : null,
          priorityId: x.priorityId && prioById.has(x.priorityId) ? x.priorityId : null,
          done: false,
          huddleId,
          order: Math.min(100000, (order += 1000) - 1000),
          ...postponeFields(x),
        });
      }
      toast(copy.length === 1 ? t(`« ${copy[0].title} » reportée à cette semaine`, `“${copy[0].title}” carried over`) : t(`${copy.length} tâche(s) reportée(s)`, `${copy.length} task(s) carried over`));
    } catch (err) {
      toast(errorText(err), 'err');
    } finally {
      setCarryBusy(false);
    }
  }

  async function onPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !member) return;
    if (!file.type.startsWith('image/')) {
      toast(t('Choisissez une image', 'Choose an image'), 'err');
      return;
    }
    setPhotoBusy(true);
    try {
      const photo = await squarePhoto(file);
      await users.update(member.id, { photo });
      toast(t('Photo mise à jour', 'Photo updated'));
    } catch (err) {
      toast(errorText(err), 'err');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    if (!member) return;
    setPhotoBusy(true);
    try {
      await users.update(member.id, { photo: '' });
      toast(t('Photo retirée', 'Photo removed'));
    } catch (err) {
      toast(errorText(err), 'err');
    } finally {
      setPhotoBusy(false);
    }
  }

  if (!member) {
    if (loadingUsers) return null;
    return (
      <Page>
        <div className="card">
          <Empty icon={<Users size={36} />} title={t('Membre introuvable', 'Member not found')}>
            <Link to={nav.backTo}>{nav.backLabel}</Link>
          </Empty>
        </div>
      </Page>
    );
  }

  return (
    <Page>
      {meetingHuddle && <AgendaBar huddle={meetingHuddle} week={week} />}
      <div className="align-member-top">
        <Link to={nav.backTo} className="align-member-back">
          <ArrowLeft size={16} /> {nav.backLabel}
        </Link>
        <nav className="align-member-nav" aria-label={t('Autres membres', 'Other members')}>
          {nav.prevId ? (
            <Link to={hrefFor(nav.prevId)} className="align-member-step" title={t('Membre précédent (Alt+←)', 'Previous member (Alt+←)')}>
              <ChevronLeft size={16} /> <span className="align-member-step-name">{userName(nav.prevId)}</span>
            </Link>
          ) : (
            <span className="align-member-step is-off" aria-disabled="true">
              <ChevronLeft size={16} />
            </span>
          )}
          <select
            className="select align-member-jump"
            value={userId}
            aria-label={t('Aller à un membre', 'Go to a member')}
            onChange={(e) => navigate(hrefFor(e.target.value))}
          >
            {!nav.ids.includes(userId) && <option value={userId}>{member.displayName}</option>}
            {nav.ids.map((id) => (
              <option key={id} value={id}>
                {userName(id)}
              </option>
            ))}
          </select>
          {nav.nextId ? (
            <Link to={hrefFor(nav.nextId)} className="align-member-step" title={t('Membre suivant (Alt+→)', 'Next member (Alt+→)')}>
              <span className="align-member-step-name">{userName(nav.nextId)}</span> <ChevronRight size={16} />
            </Link>
          ) : (
            <span className="align-member-step is-off" aria-disabled="true">
              <ChevronRight size={16} />
            </span>
          )}
        </nav>
      </div>

      <div className="card card-pad align-member-head">
        <MemberAvatar user={member} size={64} />
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <h1 className="align-member-name">
            {member.displayName} {isMe && <span className="badge">{t('Moi', 'Me')}</span>}
          </h1>
          {huddleId && nav.huddleName && <span className="small muted">{nav.huddleName}</span>}
        </div>
        {canPhoto && (
          <div className="row row-wrap align-member-photo-actions">
            <button className="btn btn-sm" disabled={photoBusy} onClick={() => fileRef.current?.click()}>
              <Camera size={14} /> {isMe ? t('Changer ma photo', 'Change my photo') : t('Changer la photo', 'Change photo')}
            </button>
            {member.photo && (
              <button className="btn btn-ghost btn-sm" disabled={photoBusy} onClick={() => void removePhoto()}>
                <Trash2 size={14} /> {t('Retirer', 'Remove')}
              </button>
            )}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void onPhoto(e)} />
          </div>
        )}
      </div>

      <div style={{ margin: '16px 0' }}>
        <WeekPicker week={week} onChange={setWeek} />
      </div>

      <div className="stack" style={{ gap: 16 }}>
        <Collapsible id="member.whatsup" info={{ what: t("Ce qui se passe pour la personne cette semaine (texte enrichi : listes, liens, images, tableaux). Modifiable par la personne et les gestionnaires des priorités.", "What is going on for the person this week (rich text: lists, links, pictures, tables). Editable by the person and priority managers."), source: t("le « Quoi de neuf » de la personne pour la semaine choisie (un par semaine).", "the person's \"What's up\" for the selected week (one per week).") }} title={t('Quoi de neuf ?', "What's up?")} icon={<MessageSquare size={16} />}>
          <WhatsUp userId={userId} week={week} checkin={checkin} canEdit={canEdit} lastWhatsUp={lastWhatsUp} userName={userName} />
        </Collapsible>

        <Collapsible
          id="member.priorities" info={{ what: t("Les priorités de la personne pour le trimestre de la semaine : la personne met à jour la santé, le statut et l'avancement ; tous peuvent ajouter des suivis.", "The person's priorities for the week's quarter: they update health, status and progress; anyone can add follow-ups."), source: t("Align › Trimestre (priorités assignées à cette personne).", "Align › Quarter (priorities assigned to this person).") }}
          title={t('Priorités du trimestre', 'Quarter priorities')}
          icon={<ListChecks size={16} />}
          count={openPrioCount}
          actions={
            <span className="align-quarter-pick">
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setPQuarter(shiftQuarter(pQuarter, -1))} title={t('Trimestre précédent', 'Previous quarter')} aria-label={t('Trimestre précédent', 'Previous quarter')}>
                <ChevronLeft size={14} />
              </button>
              <span className="align-quarter-label">{quarterLabel(pQuarter)}</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setPQuarter(shiftQuarter(pQuarter, 1))} title={t('Trimestre suivant', 'Next quarter')} aria-label={t('Trimestre suivant', 'Next quarter')}>
                <ChevronRight size={14} />
              </button>
              {pQuarter !== quarter && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPQuarter(quarter)}>
                  {t('Trimestre de la semaine', "Week's quarter")}
                </button>
              )}
              {canManage && toCopy.length > 0 && (
                <button type="button" className="btn btn-sm" disabled={copyBusy} onClick={() => void copyToNext(toCopy)} title={t('Copie les priorités non terminées au trimestre suivant.', 'Copies the unfinished priorities to the next quarter.')}>
                  {t(`Copier au ${quarterLabel(nextQuarter)}`, `Copy to ${quarterLabel(nextQuarter)}`)} ({toCopy.length})
                </button>
              )}
            </span>
          }
        >
          {!shownPriorities.length ? (
            <Empty icon={<ListChecks size={28} />} title={t('Aucune priorité pour ce trimestre', 'No priorities for this quarter')} />
          ) : (
            <div className="align-person-body">
              {shownPriorities.map((p) => {
                const from = carriedInto(p, pQuarter, rockById, copied);
                const acts = quarterActions.get(p.id) ?? [];
                return (
                <div key={p.id} className="align-prio-wrap">
                <PriorityRow
                  priority={p}
                  rockTitle={p.rockId ? rockById.get(p.rockId)?.title : undefined}
                  blockerTitle={p.blockedById ? prioById.get(p.blockedById)?.title : undefined}
                  blocked={isBlocked(p, prioById)}
                  overdue={isOverdue(p)}
                  followups={followupsBy.get(p.id) ?? []}
                  huddleId={huddleId}
                  people={activeUsers}
                  userName={userName}
                />
                <div className="align-prio-extra small">
                  {from && (
                    <span className="align-carried" title={t('Pas terminée dans son trimestre : elle continue dans le suivant.', 'Not completed in its quarter: it carries on into the next one.')}>
                      {t(`Reportée de ${quarterLabel(from)}`, `Carried from ${quarterLabel(from)}`)}
                    </span>
                  )}
                  <PriorityPlan priority={p} actions={acts} ownerId={userId} week={week} huddleId={huddleId ?? null} canAdd={canEdit} addWeekInQuarter={pQuarter === quarter} nextOrder={nextOrder} />
                  {canManage && p.status !== 'completed' && (
                    copied.has(p.id) ? (
                      <span className="faint">{t('Déjà copiée au trimestre suivant', 'Already copied to the next quarter')}</span>
                    ) : (
                      <button type="button" className="btn btn-ghost btn-sm" disabled={copyBusy} onClick={() => void copyToNext([p])}>
                        {t(`Copier au ${quarterLabel(nextQuarter)}`, `Copy to ${quarterLabel(nextQuarter)}`)}
                      </button>
                    )
                  )}
                </div>
                </div>
                );
              })}
            </div>
          )}
        </Collapsible>

        <Collapsible id="member.plan" info={{ what: t("Le plan d'action de la semaine : actions hebdo ou actions objectif trimestriel. Une action peut être assignée à n'importe quel membre (par défaut, celui qui la crée).", "The week's action plan: weekly or quarterly goal actions. An action can be assigned to any member (by default, its creator)."), source: t("Align › Tâches hebdo, semaine choisie, assignées à cette personne.", "Align › Weekly tasks, selected week, assigned to this person.") }} title={t("Plan d'action de la semaine", 'Action plan for the week')} icon={<ListTodo size={16} />} count={openTaskCount}>
          <TaskComposer key={userId} ownerId={userId} week={week} huddleId={huddleId} rocks={quarterRocks} priorities={activePriorities} nextOrder={nextOrder} preferredIds={nav.ids} />
          {toCarry.length > 0 && (
            <div className="align-carry-box">
              <div className="row row-wrap align-carry">
                <span className="small muted">
                  {t(`${toCarry.length} action(s) non terminée(s) la semaine dernière`, `${toCarry.length} unfinished action(s) last week`)}
                </span>
                {canEdit && toCarry.length > 1 && (
                  <button className="btn btn-sm" disabled={carryBusy} onClick={() => void carryOver()}>
                    {t('Tout reporter à cette semaine', 'Carry all over')}
                  </button>
                )}
              </div>
              <ul className="align-carry-list">
                {toCarry.map((x) => {
                  const next = (x.postponed ?? 0) + 1;
                  return (
                    <li key={x.id}>
                      <span className="align-carry-title">{x.title}</span>
                      {(x.postponed ?? 0) > 0 && <span className={`align-stale ${x.postponed! >= 2 ? 'is-alert' : 'is-warn'}`}>{t('Reportée', 'Postponed')} <span className="align-stale-n">×{x.postponed}</span></span>}
                      {canEdit && (
                        <button
                          className="btn btn-sm"
                          disabled={carryBusy}
                          onClick={() => void carryOver([x])}
                          title={next >= 2 ? t(`Reportée ${next} fois : elle clignotera en rouge.`, `Postponed ${next} times: it will flash red.`) : t('Reportée une fois : elle sera en jaune.', 'Postponed once: it will be yellow.')}
                        >
                          {t('Reporter', 'Carry over')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {planGroups.groups.map(({ priority: p, tasks: list }) => (
            <div key={p.id} className="align-plan-group">
              <div className="align-plan-head">
                <Target size={14} aria-hidden="true" />
                <span className="align-plan-title" title={p.title}>{p.title}</span>
                <span className={`align-plan-due${isOverdue(p) ? ' is-late' : ''}`} title={t('Date ultime de la priorité', 'Priority deadline')}>
                  {p.dueDate ? fmtDay(p.dueDate, lang) : t('sans date', 'no date')}
                </span>
                <span className="small muted">{list.filter((x) => !x.done).length}</span>
              </div>
              <TaskList tasks={list} rockById={rockById} priorityById={prioById} dropOwnerId={userId} dropPriorityId={p.id} emptyText={t('Aucune action cette semaine pour cette priorité', 'No action this week for this priority')} />
            </div>
          ))}
          <div className="align-plan-group is-parking">
            <div className="align-plan-head">
              <CircleParking size={14} aria-hidden="true" />
              <span className="align-plan-title">{t('Parking lot', 'Parking lot')}</span>
              <span className="small muted">{t('non prioritaire', 'not a priority')} · {planGroups.parking.filter((x) => !x.done).length}</span>
            </div>
            <TaskList tasks={planGroups.parking} rockById={rockById} priorityById={prioById} dropOwnerId={userId} dropPriorityId={null} emptyText={t('Rien dans le Parking lot', 'Nothing in the Parking lot')} />
          </div>
        </Collapsible>
      </div>
    </Page>
  );
}
