import { useEffect, useRef, useState } from 'react';
import { Ban, Bell, Check, Link2, Mail, Paperclip, Plus, RotateCcw, Send, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Modal } from '@/components/ui';
import { API_MODE } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { MailLinkOut } from '@/modules/workspace/bits';
import { TASK_NATURE, TASK_PRIORITY, type Recurrence, type TaskEvent, type TaskStatus } from '@/modules/tools/pm/schemas';
import { PersonPicker, Pop, PRIORITY_LABEL, STATUS_LABEL, usePersonName, useRun, useTaskText } from './bits';
import { addDays, LINK_FIELDS, LINK_LABEL, NATURE_LABEL, postponedCount, todayIn, type LinkField, type LinkView, type TaskDetail, type TaskNature } from './model';
import { attachToTask, closeTask, commentTask, createTask, findLinks, patchTask, reopenTask, useLive, type TaskInput } from './store';
import type { NewTask } from './TaskProvider';

const EMPTY: TaskInput = { name: '', description: '', assigneeIds: [], status: 'todo', priority: 'normal', dueDate: '', reminders: [], recurrence: null, nature: 'action', counterpart: '' };
const REPEAT: { key: string; r: Recurrence | null; label: L }[] = [
  { key: '', r: null, label: { fr: 'Ne se répète pas', en: 'Does not repeat' } },
  { key: 'day1', r: { unit: 'day', every: 1, until: '' }, label: { fr: 'Chaque jour', en: 'Every day' } },
  { key: 'weekday1', r: { unit: 'weekday', every: 1, until: '' }, label: { fr: 'Du lundi au vendredi', en: 'Monday to Friday' } },
  { key: 'week1', r: { unit: 'week', every: 1, until: '' }, label: { fr: 'Chaque semaine', en: 'Every week' } },
  { key: 'week2', r: { unit: 'week', every: 2, until: '' }, label: { fr: 'Toutes les deux semaines', en: 'Every two weeks' } },
  { key: 'month1', r: { unit: 'month', every: 1, until: '' }, label: { fr: 'Chaque mois', en: 'Every month' } },
  { key: 'month3', r: { unit: 'month', every: 3, until: '' }, label: { fr: 'Tous les trois mois', en: 'Every three months' } },
  { key: 'year1', r: { unit: 'year', every: 1, until: '' }, label: { fr: 'Chaque année', en: 'Every year' } },
];
const repeatKey = (r: Recurrence | null) => (r ? `${r.unit}${r.every}` : '');
/** Same clock as the person's computer, for the date and time field. */
const toLocal = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

/** The kinds of records this person may link, by the right that opens them. */
const NEEDS: Record<LinkField, string> = { accountId: 'sales.access', contactId: 'sales.customers', requestId: 'sales.access', quoteId: 'sales.access', estimateId: 'estimating.access', projectId: 'tools.pm.access', workOrderId: 'workorders.access' };

function LinkSearch({ fields, onPick }: { fields: LinkField[]; onPick: (f: LinkField, id: string, label: string) => void }) {
  const { t } = useI18n();
  const [field, setField] = useState(fields[0]);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<{ id: string; label: string; sub: string }[]>();
  useEffect(() => {
    let live = true;
    const wait = window.setTimeout(() => findLinks(field, q).then((r) => live && setRows(r), () => live && setRows([])), 200);
    return () => { live = false; clearTimeout(wait); };
  }, [field, q]);
  return (
    <>
      <select className="select" value={field} onChange={(e) => { setRows(undefined); setField(e.target.value as LinkField); }} aria-label={t('Type d’élément', 'Kind of record')}>
        {fields.map((f) => <option key={f} value={f}>{t(LINK_LABEL[f])}</option>)}
      </select>
      <input className="input input-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Nom ou numéro', 'Name or number')} aria-label={t('Nom ou numéro', 'Name or number')} />
      <div className="tk-pop-list">
        {rows?.map((r) => <button key={r.id} type="button" className="tk-pop-item" onClick={() => onPick(field, r.id, r.label)}><span>{r.label}</span><span className="faint small">{r.sub}</span></button>)}
        {rows && !rows.length && <p className="muted small">{t('Rien trouvé.', 'Nothing found.')}</p>}
      </div>
    </>
  );
}

function eventText(e: TaskEvent, t: (fr: string, en: string) => string, name: (id: string) => string, day: (d: string) => string): string {
  const people = (v?: string) => (v ? v.split(',').map(name).join(', ') : '—');
  switch (e.kind) {
    case 'created': return t('Tâche créée', 'Task created');
    case 'edited': return t('Détails modifiés', 'Details changed');
    case 'assigned': return t(`Confiée à ${people(e.to)}`, `Handed over to ${people(e.to)}`);
    case 'due': return e.to ? t(`Échéance : ${day(e.to)}${e.from ? ` (était ${day(e.from)})` : ''}`, `Due ${day(e.to)}${e.from ? ` (was ${day(e.from)})` : ''}`) : t('Échéance retirée', 'Due date removed');
    case 'priority': return t(`Priorité : ${PRIORITY_LABEL[e.to as keyof typeof PRIORITY_LABEL]?.fr ?? ''}`, `Priority: ${PRIORITY_LABEL[e.to as keyof typeof PRIORITY_LABEL]?.en ?? ''}`);
    case 'status': return t(STATUS_LABEL[e.to as TaskStatus]?.fr ?? '', STATUS_LABEL[e.to as TaskStatus]?.en ?? '');
    case 'completed': return t('Terminée', 'Completed');
    case 'reopened': return t('Rouverte', 'Reopened');
    case 'cancelled': return t('Annulée', 'Cancelled');
    case 'obsolete': return t('Fermée : plus nécessaire', 'Closed: no longer needed');
  }
}

export function TaskDialog({ id, from, onClose }: { id?: string; from?: NewTask; onClose: () => void }) {
  const { t, fmtDate } = useI18n();
  const { user, can } = useAuth();
  const { run, busy } = useRun();
  const { title, format } = useTaskText();
  const name = usePersonName();
  const { data: live, failed } = useLive<TaskDetail>(id ? `/tasks/${encodeURIComponent(id)}` : null, 'pm.tasks');
  const { mail, mailLabel, ...start } = from ?? {};
  const [saved, setSaved] = useState<TaskDetail>();
  const [f, setF] = useState<TaskInput>({ ...EMPTY, assigneeIds: user ? [user.id] : [], ...start });
  /** Only what this person changed is sent: a colleague's change made meanwhile is kept. */
  const [edits, setEdits] = useState<Partial<TaskInput>>({});
  const [labels, setLabels] = useState<Partial<Record<LinkField, string>>>({});
  const [comment, setComment] = useState('');
  const [more, setMore] = useState(!!id);
  const fileInput = useRef<HTMLInputElement>(null);
  const today = todayIn();

  useEffect(() => { if (live) setSaved(live); }, [live]);
  // Names of the records the new task starts with.
  useEffect(() => {
    if (id || !from) return;
    for (const k of LINK_FIELDS) if (from[k]) findLinks(k, '').then((r) => { const hit = r.find((x) => x.id === from[k]); if (hit) setLabels((l) => ({ ...l, [k]: hit.label })); }, () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const d = id ? saved : undefined;
  const v: TaskInput = d ? { name: title(d), description: d.description, assigneeIds: d.assigneeIds, status: d.status, priority: d.priority, dueDate: d.dueDate, reminders: d.reminders, recurrence: d.recurrence, nature: d.nature, counterpart: d.counterpart, ...edits } : { ...f };
  const set = (p: Partial<TaskInput>) => (id ? setEdits((e) => ({ ...e, ...p })) : setF((x) => ({ ...x, ...p })));
  const locked = !!id && (!d?.mayEdit || d.status === 'done');
  const changed = Object.keys(edits).length > 0;
  const valid = !!v.name.trim() && v.assigneeIds.length > 0 && (!v.recurrence || !!v.dueDate);
  const links: LinkView[] = id
    ? [...(d?.links ?? []).filter((l) => !(l.field in edits)), ...LINK_FIELDS.filter((k) => edits[k]).map((k) => ({ field: k, id: edits[k]!, label: labels[k] ?? '…', url: '' }))]
    : LINK_FIELDS.filter((k) => f[k]).map((k) => ({ field: k, id: f[k]!, label: labels[k] ?? t('Élément ouvert à l’écran', 'Record on screen'), url: '' }));
  const linkable = LINK_FIELDS.filter((k) => can(NEEDS[k]) && !(id && k === 'projectId'));

  const save = async () => {
    if (!valid || busy) return;
    if (!id) { if (await run(() => createTask({ ...f, counterpart: f.nature === 'action' ? '' : f.counterpart, name: f.name.trim(), ...(mail ? { mail } : {}) }), t('Tâche créée', 'Task created'))) onClose(); return; }
    const r = await run(() => patchTask(id, edits), t('Enregistré', 'Saved'));
    if (r) { setSaved(r); setEdits({}); }
  };
  const act = async (fn: () => Promise<TaskDetail>, done: string, leave = false) => {
    const r = await run(fn, done);
    if (r) { setSaved(r); if (leave) onClose(); }
  };
  const quit = () => { if ((id ? changed || comment.trim() : f.name.trim() && f.name !== start?.name) && !window.confirm(t('Fermer sans enregistrer ?', 'Close without saving?'))) return; onClose(); };

  const history = d ? [...d.history].reverse() : [];
  return (
    <Modal open large={!!id} onClose={quit} title={id ? t('Tâche', 'Task') : t('Nouvelle tâche', 'New task')}
      footer={!API_MODE ? undefined : id ? (d?.mayEdit ? (
        <>
          {d.status !== 'done' && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void act(() => closeTask(id, 'cancelled'), t('Tâche annulée', 'Task cancelled'), true)}><Ban size={15} aria-hidden="true" /> {t('Annuler la tâche', 'Cancel the task')}</button>}
          <span className="spacer" />
          {changed && <button type="button" className="btn" disabled={!valid || busy} onClick={() => void save()}>{t('Enregistrer', 'Save')}</button>}
          {d.status === 'done'
            ? <button type="button" className="btn" disabled={busy} onClick={() => void act(() => reopenTask(id), t('Tâche rouverte', 'Task reopened'))}><RotateCcw size={15} aria-hidden="true" /> {t('Rouvrir', 'Reopen')}</button>
            : <button type="button" className="btn btn-primary" disabled={busy || changed} title={changed ? t('Enregistrez d’abord vos changements', 'Save your changes first') : undefined} onClick={() => void act(() => closeTask(id), t('Terminée', 'Completed'), true)}><Check size={15} aria-hidden="true" /> {t('Terminer', 'Complete')}</button>}
        </>
      ) : undefined) : (
        <>
          <button type="button" className="btn" onClick={quit}>{t('Annuler', 'Cancel')}</button>
          <button type="submit" form="tk-form" className="btn btn-primary" disabled={!valid || busy}>{t('Créer la tâche', 'Create task')}</button>
        </>
      )}>
      {id && !d ? <p className="muted">{failed ? t('Cette tâche n’existe plus ou ne vous concerne plus.', 'This task no longer exists or no longer concerns you.') : t('Chargement…', 'Loading…')}</p> : (
        <div className={id ? 'tk-dialog' : ''}>
          <form id="tk-form" className="tk-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {d?.status === 'done' && <p className="tk-closed">{d.outcome === 'obsolete' ? t('Fermée automatiquement : la situation est réglée.', 'Closed automatically: the situation is resolved.') : d.outcome === 'cancelled' ? t('Annulée', 'Cancelled') : t('Terminée', 'Completed')}{d.completedAt ? `, ${fmtDate(d.completedAt, true)}` : ''}{d.completedBy && d.outcome !== 'obsolete' ? `, ${name(d.completedBy)}` : ''}</p>}
            {(mail || d?.email) && <p className="tk-mail"><Mail size={14} aria-hidden="true" /> {d?.email?.hidden ? t('Tirée du courriel d’un collègue', 'Made from a colleague’s e-mail') : d?.email ? <MailLinkOut url={d.email.url} subject={`${d.email.who} : ${d.email.subject}`} /> : <span>{mailLabel} <span className="faint small">{t('(ce lien ne sera visible que dans cette boîte)', '(this link will be visible only in that mailbox)')}</span></span>}</p>}
            <fieldset disabled={locked}>
              <label className="field">
                <span>{t('Quoi faire', 'What to do')}</span>
                <input className="input" autoFocus={!id} maxLength={200} value={v.name} onChange={(e) => set({ name: e.target.value })} />
              </label>
              <div className="field">
                <span>{t('Pour qui', 'Who')}</span>
                <div className="tk-chips">
                  {v.assigneeIds.map((p) => <span key={p} className="tk-chip">{name(p)}{!locked && <button type="button" aria-label={t(`Retirer ${name(p)}`, `Remove ${name(p)}`)} onClick={() => set({ assigneeIds: v.assigneeIds.filter((x) => x !== p) })}><X size={12} /></button>}</span>)}
                  {!locked && <Pop label={t('Ajouter une personne', 'Add a person')} className="btn btn-sm" icon={<><Plus size={13} aria-hidden="true" /> {t('Ajouter', 'Add')}</>}>{(close) => <PersonPicker exclude={v.assigneeIds} onPick={(p) => { close(); set({ assigneeIds: [...v.assigneeIds, p] }); }} />}</Pop>}
                </div>
              </div>
              <div className="tk-two">
                <label className="field">
                  <span>{t('Nature', 'Nature')}</span>
                  <select className="select" value={v.nature} onChange={(e) => set({ nature: e.target.value as TaskNature })}>{TASK_NATURE.map((k) => <option key={k} value={k}>{t(NATURE_LABEL[k])}</option>)}</select>
                </label>
                {v.nature !== 'action' && <label className="field"><span>{v.nature === 'waiting' ? t('Qui doit répondre', 'Who must answer') : t('Promis à', 'Promised to')}</span><input className="input" maxLength={200} value={v.counterpart} onChange={(e) => set({ counterpart: e.target.value })} /></label>}
              </div>
              <div className="tk-two">
                <div className="field">
                  <span id="tk-due-l">{t('Échéance', 'Due')}</span>
                  <input aria-labelledby="tk-due-l" className="input" type="date" value={v.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
                  {!locked && !id && <div className="tk-chips">{([[t('Aujourd’hui', 'Today'), today], [t('Demain', 'Tomorrow'), addDays(today, 1)], [t('Dans une semaine', 'In a week'), addDays(today, 7)]] as const).map(([l, x]) => <button key={x} type="button" className={`tk-day ${v.dueDate === x ? 'on' : ''}`} onClick={() => set({ dueDate: x })}>{l}</button>)}</div>}
                </div>
                <label className="field">
                  <span>{t('Priorité', 'Priority')}</span>
                  <select className="select" value={v.priority} onChange={(e) => set({ priority: e.target.value as TaskInput['priority'] })}>{[...TASK_PRIORITY].reverse().map((p) => <option key={p} value={p}>{t(PRIORITY_LABEL[p])}</option>)}</select>
                </label>
              </div>
              <div className="field">
                <span>{t('Lié à', 'Linked to')}</span>
                <div className="tk-chips">
                  {links.map((l) => <span key={l.field} className="tk-chip"><span className="faint">{t(LINK_LABEL[l.field])}</span> {l.hidden ? t('accès réservé', 'restricted') : l.url ? <Link to={l.url} onClick={onClose}>{l.label}</Link> : l.label}{!locked && !l.hidden && !(id && l.field === 'projectId') && <button type="button" aria-label={t(`Retirer ${l.label}`, `Remove ${l.label}`)} onClick={() => set({ [l.field]: id ? null : undefined })}><X size={12} /></button>}</span>)}
                  {!locked && linkable.length > 0 && <Pop label={t('Lier un élément', 'Link a record')} className="btn btn-sm" icon={<><Link2 size={13} aria-hidden="true" /> {t('Lier', 'Link')}</>}>{(close) => <LinkSearch fields={linkable} onPick={(k, x, label) => { close(); setLabels((l) => ({ ...l, [k]: label })); set({ [k]: x }); }} />}</Pop>}
                  {locked && !links.length && <span className="muted small">{t('Rien', 'Nothing')}</span>}
                </div>
              </div>
              {!more && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMore(true)}><Plus size={13} aria-hidden="true" /> {t('Détails, rappel, répétition', 'Details, reminder, repeat')}</button>}
              {more && (
                <>
                  <label className="field"><span>{t('Détails', 'Details')}</span><textarea className="textarea" rows={3} maxLength={4000} value={v.description} onChange={(e) => set({ description: e.target.value })} /></label>
                  <div className="tk-two">
                    {id && d?.status !== 'done' && (
                      <label className="field"><span>{t('Avancement', 'Progress')}</span>
                        <select className="select" value={v.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>{(['todo', 'doing', 'review'] as const).map((k) => <option key={k} value={k}>{t(STATUS_LABEL[k])}</option>)}</select>
                      </label>
                    )}
                    <label className="field"><span>{t('Répétition', 'Repeat')}</span>
                      <select className="select" value={repeatKey(v.recurrence)} onChange={(e) => set({ recurrence: REPEAT.find((x) => x.key === e.target.value)?.r ?? null })}>
                        {v.recurrence && !REPEAT.some((x) => x.key === repeatKey(v.recurrence)) && <option value={repeatKey(v.recurrence)}>{t('Personnalisée', 'Custom')}</option>}
                        {REPEAT.map((x) => <option key={x.key} value={x.key}>{t(x.label)}</option>)}
                      </select>
                      {v.recurrence && !v.dueDate && <span className="small tk-warn">{t('Choisissez d’abord une échéance.', 'Choose a due date first.')}</span>}
                    </label>
                    {v.recurrence && <label className="field"><span>{t('Jusqu’au (facultatif)', 'Until (optional)')}</span><input className="input" type="date" min={v.dueDate || today} value={v.recurrence.until} onChange={(e) => set({ recurrence: { unit: v.recurrence!.unit, every: v.recurrence!.every, until: e.target.value } })} /></label>}
                  </div>
                  <div className="field">
                    <span>{t('Rappels', 'Reminders')}</span>
                    {v.reminders.map((r, i) => (
                      <div key={i} className="row" style={{ gap: 6 }}>
                        <input className="input" type="datetime-local" aria-label={t('Rappel', 'Reminder')} value={toLocal(r)} onChange={(e) => e.target.value && set({ reminders: v.reminders.map((x, k) => (k === i ? new Date(e.target.value).toISOString() : x)) })} />
                        {!locked && <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer le rappel', 'Remove the reminder')} onClick={() => set({ reminders: v.reminders.filter((_, k) => k !== i) })}><X size={14} /></button>}
                      </div>
                    ))}
                    {!locked && v.reminders.length < 5 && <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ reminders: [...v.reminders, new Date(`${v.dueDate && v.dueDate > today ? v.dueDate : addDays(today, 1)}T09:00`).toISOString()] })}><Bell size={13} aria-hidden="true" /> {t('Ajouter un rappel', 'Add a reminder')}</button>}
                    {locked && !v.reminders.length && <span className="muted small">{t('Aucun', 'None')}</span>}
                  </div>
                </>
              )}
            </fieldset>
          </form>
          {id && d && (
            <div className="tk-side">
              <section>
                <h4>{t('Commentaires', 'Comments')}</h4>
                {d.commentList.map((c) => <div key={c.id} className="tk-comment"><div className="small"><strong>{name(c.by)}</strong> <span className="faint">{fmtDate(c.at, true)}</span></div><p>{c.text}</p></div>)}
                <form className="tk-say" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) void run(() => commentTask(id, comment)).then((r) => { if (r) { setSaved(r); setComment(''); } }); }}>
                  <textarea className="textarea" rows={2} maxLength={4000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('Écrire un commentaire', 'Write a comment')} aria-label={t('Écrire un commentaire', 'Write a comment')} />
                  <button className="btn btn-icon" disabled={!comment.trim() || busy} aria-label={t('Publier le commentaire', 'Post the comment')} title={t('Publier', 'Post')}><Send size={15} /></button>
                </form>
              </section>
              <section>
                <h4>{t('Fichiers', 'Files')}</h4>
                {d.fileList.map((x) => <a key={x.id} className="tk-file" href={`/api/files/${x.id}`} target="_blank" rel="noreferrer"><Paperclip size={13} aria-hidden="true" /> {x.name}</a>)}
                {d.mayEdit && <><input ref={fileInput} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void act(() => attachToTask(id, file), t('Fichier ajouté', 'File added')); }} /><button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => fileInput.current?.click()}><Paperclip size={13} aria-hidden="true" /> {t('Joindre une image ou un PDF', 'Attach an image or a PDF')}</button></>}
              </section>
              <section>
                <h4>{t('Historique', 'History')}</h4>
                <p className="small muted">{t(`Demandée par ${name(d.createdBy)}`, `Requested by ${name(d.createdBy)}`)}{postponedCount(d) > 0 && ` · ${t(`reportée ${postponedCount(d)} fois`, `postponed ${postponedCount(d)} times`)}`}</p>
                <ol className="tk-history">{history.slice(0, 30).map((e, i) => <li key={i}><span>{eventText(e, t, name, (x) => format(x, { day: 'numeric', month: 'short' }))}{e.note && e.kind !== 'created' ? ` : ${e.note}` : ''}</span><span className="faint small">{name(e.by)}, {fmtDate(e.at, true)}</span></li>)}</ol>
              </section>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
