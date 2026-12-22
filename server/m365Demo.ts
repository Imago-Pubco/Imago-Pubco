/**
 * Fictitious Microsoft 365 for development (M365_MODE=demo): answers the few Graph addresses of m365.ts in Microsoft's own
 * format, so the same code reads the demonstration and the real mailboxes. Nothing here touches Microsoft.
 */
import { createHash } from 'node:crypto';
import type { User } from '../src/data/types.ts';
import { TIME_ZONE, addDays, todayIn } from '../src/modules/tasks/model.ts';
import type { DirectoryPerson } from '../src/modules/workspace/model.ts';
import { HttpError } from './ms.ts';

export const DEMO_TENANT = 'de300000-0000-4000-8000-000000000001';
export interface DemoAccount { objectId: string; upn: string; mail: string; name: string }

const guid = (v: string) => createHash('sha256').update(v).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-8$4-$5');
export async function demoAccount(u: Pick<User, 'email' | 'displayName'>): Promise<Omit<DemoAccount, 'name'>> {
  const mail = (u.email ?? '').trim().toLowerCase();
  if (!mail) throw new HttpError(409, 'no_mailbox');
  return { objectId: guid(`demo:${mail}`), upn: mail, mail };
}
/** The demonstration directory: the Imago users themselves. */
export async function demoDirectory(users: User[]): Promise<DirectoryPerson[]> {
  return Promise.all(users.filter((u) => u.email).map(async (u) => ({ ...(await demoAccount(u)), tenantId: DEMO_TENANT, name: u.displayName, enabled: true })));
}

type Row = [conv: string, folder: 'inbox' | 'sentitems', daysAgo: number, name: string, subject: string, text: string, more?: Record<string, unknown>];
const MINE: Row[] = [
  ['quai', 'inbox', 3, 'Julie Tremblay', 'Porte-6 bouteilles : date de livraison', 'Bonjour, pouvez-vous me confirmer la date de livraison du porte-6 ? Notre lancement est le mois prochain.', { isRead: false, importance: 'high' }],
  ['lumen', 'inbox', 9, 'Marc Dubé', 'Étuis savon 100 g', 'Merci pour la soumission. Je la présente à mon équipe cette semaine.'],
  ['lumen', 'sentitems', 6, 'Marc Dubé', 'RE: Étuis savon 100 g', 'Bonjour Marc, avez-vous eu le retour de votre équipe sur les étuis ? Bonne journée.'],
  ['nordet', 'inbox', 2, 'Sophie Nadeau', 'Coffret 12 pièces', 'Il nous faudrait une nouvelle version avec la fenêtre plus grande.'],
  ['nordet', 'sentitems', 1, 'Sophie Nadeau', 'RE: Coffret 12 pièces', 'Bonjour Sophie, bien reçu. Je vous envoie la nouvelle maquette demain. À bientôt.'],
  ['oree', 'inbox', 0, 'Karim Haddad', 'Visite de l’usine', 'Nous serons quatre personnes. Le stationnement est-il du côté nord ?', { isRead: false }],
  ['paie', 'inbox', 1, 'Ressources humaines', 'Dossier personnel', 'Information confidentielle.', { sensitivity: 'confidential' }],
  ['bulletin', 'inbox', 4, 'Infolettre Emballage', 'Tendances du carton recyclé', 'Voulez-vous découvrir les tendances du mois ?', { from: { emailAddress: { name: 'Infolettre Emballage', address: 'infolettre@exemple.test' } } }],
];
const SHARED: Row[] = [
  ['s1', 'inbox', 1, 'Boulangerie Côté', 'Demande de prix : boîtes à gâteau', 'Bonjour, quel serait votre prix pour 2 500 boîtes à gâteau de 10 pouces ?', { isRead: false }],
  ['s2', 'inbox', 2, 'Vignoble du Lac', 'Suivi de commande', 'Pouvez-vous nous dire quand la commande partira ?', { isRead: false }],
  ['s3', 'inbox', 5, 'Cidrerie des Pins', 'Présentoir comptoir', 'Nous acceptons la modification proposée.'],
];
const address = (name: string) => `${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, '.')}@client.test`;

function message([conv, folder, days, name, subject, text, more = {}]: Row, box: string) {
  const at = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - days * 86_400_000 - 40 * 60_000).toISOString();
  const other = { emailAddress: { name, address: address(name) } }, me = { emailAddress: { name: box, address: box } };
  const id = `${conv}-${folder}-${days}`;
  return {
    id, internetMessageId: `<${id}.${box}>`, conversationId: conv, subject, from: folder === 'inbox' ? other : me, toRecipients: folder === 'inbox' ? [me] : [other],
    receivedDateTime: at, sentDateTime: at, bodyPreview: text, isRead: true, isDraft: false, importance: 'normal', sensitivity: 'normal',
    webLink: 'https://outlook.office.com/mail/', parentFolderId: folder, ...more,
  };
}

const wall = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'medium' }).format(d).replace(' ', 'T');
function events(from: string, to: string) {
  const today = todayIn();
  const at = (n: number, h: string, end: string, subject: string, more: Record<string, unknown> = {}) => ({
    id: `ev-${n}-${h}`, subject, start: { dateTime: `${addDays(today, n)}T${h}:00.0000000` }, end: { dateTime: `${addDays(today, n)}T${end}:00.0000000` }, isAllDay: false, isCancelled: false,
    sensitivity: 'normal', showAs: 'busy', location: { displayName: '' }, onlineMeeting: null, webLink: 'https://outlook.office.com/calendar/', responseStatus: { response: 'accepted' }, ...more,
  });
  return [
    at(0, '10:00', '10:45', 'Laboratoires Orée : visite préparatoire', { onlineMeeting: { joinUrl: 'https://teams.microsoft.com/exemple' } }),
    at(0, '15:30', '16:00', 'Rendez-vous personnel', { sensitivity: 'private' }),
    at(1, '09:00', '10:00', 'Revue des maquettes', { location: { displayName: 'Salle Érable' } }),
    at(1, '13:00', '14:00', 'Rencontre annulée', { isCancelled: true }),
    at(2, '11:00', '11:30', 'Brasserie du Quai : appel', { responseStatus: { response: 'notResponded' } }),
    at(3, '00:00', '00:00', 'Salon de l’emballage', { isAllDay: true, end: { dateTime: `${addDays(today, 5)}T00:00:00.0000000` } }),
  ].filter((e) => e.end.dateTime > from && e.start.dateTime < to);
}

/** Same questions, same answers as https://graph.microsoft.com/v1.0. */
export async function demoGraph(me: Omit<DemoAccount, 'name'>, path: string): Promise<unknown> {
  const url = new URL(path, 'https://demo.invalid');
  const shared = /^\/users\/([^/]+)\//.exec(url.pathname);
  const box = shared ? decodeURIComponent(shared[1]) : me.mail;
  // One shared mailbox Microsoft refuses, although Imago lists the person as a member.
  if (box.startsWith('refuse')) throw new HttpError(403, 'mailbox_refused');
  if (url.pathname === '/me/calendarView') return { value: events(wall(new Date(url.searchParams.get('startDateTime')!)), wall(new Date(url.searchParams.get('endDateTime')!))) };
  const all = (shared ? SHARED : MINE).map((r) => message(r, box));
  const folder = /\/mailFolders\/(inbox|sentitems)\/messages$/.exec(url.pathname)?.[1];
  if (folder) return { value: all.filter((m) => m.parentFolderId === folder).sort((a, b) => b.receivedDateTime.localeCompare(a.receivedDateTime)) };
  const one = all.find((m) => url.pathname.endsWith(`/messages/${m.id}`));
  if (!one) throw new HttpError(404, 'mailbox_refused');
  return one;
}
