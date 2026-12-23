/** Tasks on the browser side: server calls and live reading. Everything needs the server (nothing in demo mode). */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, API_MODE, ApiError, collection } from '@/data/db';
import type { Entity } from '@/data/db';
import type { L } from '@/i18n';
import type { Recurrence, TaskPriorityKey, TaskStatus } from '@/modules/tools/pm/schemas';
import type { LinkField, Person, TaskDetail, TaskLinks, TaskNature } from './model';

export interface TaskInput extends TaskLinks {
  name: string; description: string; assigneeIds: string[]; status: TaskStatus; priority: TaskPriorityKey; dueDate: string; reminders: string[]; recurrence: Recurrence | null; nature: TaskNature; counterpart: string;
}
/** An e-mail to make the task from; the server reads it again itself. */
export interface FromMail { box: string; id: string; folder: 'received' | 'sent' }
const at = (id: string, rest = '') => `/tasks/${encodeURIComponent(id)}${rest}`;
export const createTask = (b: Partial<TaskInput> & Pick<TaskInput, 'name' | 'assigneeIds'> & { mail?: FromMail }) => api<TaskDetail>('/tasks', { method: 'POST', body: b });
export const patchTask = (id: string, b: Partial<TaskInput> & { note?: string }) => api<TaskDetail>(at(id), { method: 'PATCH', body: b });
export const closeTask = (id: string, outcome: 'done' | 'cancelled' = 'done') => api<TaskDetail>(at(id, '/close'), { method: 'POST', body: { outcome } });
export const reopenTask = (id: string) => patchTask(id, { status: 'todo' });
export const commentTask = (id: string, text: string) => api<TaskDetail>(at(id, '/comments'), { method: 'POST', body: { text } });
export const saveOrder = (ids: string[]) => api('/tasks/order', { method: 'PUT', body: { ids } });
export const findLinks = (field: LinkField, q: string) => api<{ id: string; label: string; sub: string }[]>(`/tasks/links?field=${field}&q=${encodeURIComponent(q)}`);
export async function attachToTask(id: string, file: File): Promise<TaskDetail> {
  const dataBase64 = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => no(r.error);
    r.readAsDataURL(file);
  });
  return api<TaskDetail>(at(id, '/files'), { method: 'POST', body: { name: file.name, contentType: file.type, dataBase64 } });
}

const ERR: Record<string, L> = {
  assignee_required: { fr: 'Choisissez au moins une personne.', en: 'Choose at least one person.' },
  assignee_unknown: { fr: 'Cette personne n’est plus active dans Imago.', en: 'This person is no longer active in Imago.' },
  due_required: { fr: 'Une tâche récurrente a besoin d’une échéance.', en: 'A recurring task needs a due date.' },
  link_forbidden: { fr: 'Vous n’avez pas accès à cet élément.', en: 'You do not have access to this record.' },
  link_unknown: { fr: 'Cet élément n’existe plus.', en: 'This record no longer exists.' },
  task_closed: { fr: 'Cette tâche est déjà fermée.', en: 'This task is already closed.' },
  another_open: { fr: 'Un suivi plus récent est déjà ouvert pour le même sujet.', en: 'A newer follow-up is already open for the same subject.' },
  not_found: { fr: 'Cette tâche n’existe plus ou ne vous concerne plus.', en: 'This task no longer exists or no longer concerns you.' },
  unsupported_type: { fr: 'Images et PDF seulement.', en: 'Images and PDF only.' },
  content_mismatch: { fr: 'Ce fichier n’est pas une image ou un PDF valide.', en: 'This file is not a valid image or PDF.' },
  too_large: { fr: 'Fichier trop lourd (8 Mo au maximum).', en: 'File too large (8 MB at most).' },
  too_many_files: { fr: '20 fichiers au maximum par tâche.', en: '20 files at most per task.' },
  read_only_impersonation: { fr: 'Lecture seule : vous voyez Imago comme une autre personne.', en: 'Read only: you are viewing Imago as somebody else.' },
  activity_in_future: { fr: 'La date ne peut pas être dans le futur.', en: 'The date cannot be in the future.' },
  reason_required: { fr: 'Indiquez une raison.', en: 'Give a reason.' },
  already_processed: { fr: 'Ce courriel a déjà été traité.', en: 'This e-mail has already been handled.' },
  mailbox_refused: { fr: 'Microsoft ne donne plus accès à ce message.', en: 'Microsoft no longer gives access to this message.' },
  disconnected: { fr: 'Outlook n’est plus connecté.', en: 'Outlook is no longer connected.' },
  expired: { fr: 'La connexion à Outlook a pris fin.', en: 'The connection to Outlook has ended.' },
  no_mailbox: { fr: 'Votre profil n’a pas d’adresse courriel.', en: 'Your profile has no e-mail address.' },
  already_linked: { fr: 'Déjà lié à un autre utilisateur.', en: 'Already linked to another user.' },
  manager_loop: { fr: 'Cette personne relève déjà de l’utilisateur.', en: 'This person already reports to the user.' },
  unlink_first: { fr: 'Déliez d’abord le compte Microsoft actuel.', en: 'Unlink the current Microsoft account first.' },
  account_unknown: { fr: 'Ce compte n’est plus dans l’annuaire Microsoft.', en: 'This account is no longer in the Microsoft directory.' },
  successor_required: { fr: 'Choisissez qui reprend les tâches et l’équipe.', en: 'Choose who takes over the tasks and the team.' },
  invalid_mailbox: { fr: 'Vérifiez le nom et l’adresse.', en: 'Check the name and address.' },
  box_address: { fr: 'Écrivez l’adresse complète de la boîte.', en: 'Write the full address of the mailbox.' },
  box_refused: { fr: 'Microsoft ne vous donne pas accès à cette boîte. Vérifiez l’adresse, ou demandez l’accès à votre administrateur Microsoft 365.', en: 'Microsoft does not give you access to this mailbox. Check the address, or ask your Microsoft 365 administrator for access.' },
  box_personal: { fr: 'C’est la boîte personnelle d’une personne. Seules les boîtes partagées s’ajoutent ici.', en: 'This is somebody’s own mailbox. Only shared mailboxes can be added here.' },
  box_off: { fr: 'Un administrateur a retiré cette boîte d’Imago.', en: 'An administrator has removed this mailbox from Imago.' },
  box_by_admin: { fr: 'Un administrateur d’Imago doit ajouter cette boîte.', en: 'An Imago administrator must add this mailbox.' },
  box_exists: { fr: 'Cette adresse est déjà dans la liste.', en: 'This address is already in the list.' },
  changed: { fr: 'Déjà traité dans une autre fenêtre.', en: 'Already handled in another window.' },
};
export const boxError = (k: 'box_refused' | 'box_personal' | 'box_off'): L => ERR[k];
export const errorText = (e: unknown): L => (e instanceof ApiError && ERR[e.message]) || (e instanceof ApiError && e.status === 403 ? { fr: 'Vous n’avez pas ce droit.', en: 'You do not have this right.' } : { fr: 'Une erreur est survenue. Réessayez.', en: 'Something went wrong. Try again.' });

/** Reads an address and reads it again when one of these collections changes. What is on screen stays until the answer comes. */
export function useLive<T>(path: string | null, on: string) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const last = useRef(0);
  const reload = useCallback(async () => {
    if (!path || !API_MODE) return;
    const n = ++last.current;
    try {
      const d = await api<T>(path);
      // An older answer never replaces a newer one.
      if (n === last.current) { setData(d); setFailed(false); }
    } catch {
      if (n === last.current) setFailed(true);
    }
  }, [path]);
  useEffect(() => {
    setData(undefined);
    void reload();
    if (!path || !API_MODE) return;
    let timer = 0;
    const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => void reload(), 300); };
    const visible = () => document.visibilityState === 'visible' && soon();
    const off = on.split(' ').map((c) => collection<Entity>(c).subscribe(soon));
    document.addEventListener('visibilitychange', visible);
    const slow = window.setInterval(visible, 5 * 60_000); // approvals, meetings and midnight
    return () => { clearTimeout(timer); clearInterval(slow); document.removeEventListener('visibilitychange', visible); off.forEach((f) => f()); };
  }, [path, on, reload]);
  return { data, failed, reload };
}

let peopleOnce: Promise<Person[]> | undefined;
/** Active people, read once per page load and again after five minutes. */
export function usePeople(): Person[] {
  const [rows, setRows] = useState<Person[]>([]);
  useEffect(() => {
    if (!API_MODE) return;
    if (!peopleOnce) {
      peopleOnce = api<Person[]>('/tasks/people');
      peopleOnce.catch(() => { peopleOnce = undefined; });
      window.setTimeout(() => { peopleOnce = undefined; }, 5 * 60_000);
    }
    let live = true;
    peopleOnce.then((r) => live && setRows(r), () => undefined);
    return () => { live = false; };
  }, []);
  return rows;
}
