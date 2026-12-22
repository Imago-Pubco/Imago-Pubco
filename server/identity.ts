/**
 * Who each Imago user is: their employee record, manager, Business Central salesperson code and Microsoft identity.
 * Collection `core.identities`, one document per user, never served by the record API. Everything here is confirmed by a
 * person; what Imago recognises by e-mail or name is only proposed.
 */
import type { User } from '../src/data/types.ts';
import type { Employee } from '../src/modules/rh/employeeSchema.ts';
import type { Person } from '../src/modules/tasks/model.ts';
import type { Identity, IdentityRow, DirectoryPerson } from '../src/modules/workspace/model.ts';
import type { SalesRep } from '../src/modules/sales/customerTypes.ts';
import * as db from './db.ts';

export const IDENTITIES = 'core.identities';
export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9@.]+/g, ' ').trim();
const mail = (v: string | undefined) => (v ?? '').trim().toLowerCase();

/** The few fields of an employee record that may leave HR. */
export type Staff = Pick<Employee, 'id' | 'firstName' | 'lastName' | 'email' | 'department' | 'jobRole' | 'manager' | 'endDate'>;
export async function listStaff(): Promise<Staff[]> {
  const keys = ['id', 'firstName', 'lastName', 'email', 'department', 'jobRole', 'manager', 'endDate'];
  const q = await db.pool.query(`select ${keys.map((k) => `coalesce(data->>'${k}', '') as "${k}"`).join(', ')} from docs where collection = 'rh.employees' order by seq`);
  return q.rows as Staff[];
}
export const staffName = (e: Staff) => `${e.firstName} ${e.lastName}`.trim();
export const hasLeft = (e: Staff | undefined, today: string) => !!e?.endDate && e.endDate < today;

export const identityOf = (userId: string) => db.getDoc<Identity>(IDENTITIES, userId);

/** Adds to a person's identity and keeps the trace. Unique indexes (server/db.ts) refuse a second holder. */
export async function saveIdentity(id: string, patch: Partial<Identity>, by: string, what: string): Promise<void> {
  const line = JSON.stringify([{ at: new Date().toISOString(), by, what }]);
  await db.pool.query(
    `insert into docs (collection, id, data) values ('${IDENTITIES}', $1, $2::jsonb || jsonb_build_object('id', $1::text, 'history', $3::jsonb))
     on conflict (collection, id) do update set updated_at = now(), data = docs.data || $2::jsonb || jsonb_build_object('history', coalesce(docs.data->'history', '[]'::jsonb) || $3::jsonb)`,
    [id, JSON.stringify(patch), line]);
}

/** The employee record a user seems to be: same e-mail, or the only one with that name. */
export function guessStaff(u: Pick<User, 'email' | 'displayName'>, staff: Staff[]): Staff | undefined {
  const present = staff.filter((e) => !e.endDate);
  const byMail = mail(u.email) ? present.filter((e) => mail(e.email) === mail(u.email)) : [];
  if (byMail.length === 1) return byMail[0];
  const byName = present.filter((e) => norm(staffName(e)) === norm(u.displayName ?? ''));
  return byName.length === 1 ? byName[0] : undefined;
}

/** Active users with their department and manager: the confirmed employee record first, otherwise the one recognised. */
export async function listPeople(): Promise<Person[]> {
  const [users, staff, ids] = await Promise.all([db.listDocs<User>('users'), listStaff(), db.listDocs<Identity>(IDENTITIES)]);
  const byId = new Map(staff.map((e) => [e.id, e])), known = new Map(ids.map((i) => [i.id, i]));
  return users.map((u) => {
    const i = known.get(u.id);
    const e = i?.employeeId ? byId.get(i.employeeId) : guessStaff(u, staff);
    return { id: u.id, name: u.displayName || u.username, department: e?.department ?? '', active: u.active, ...(i?.managerId ? { managerId: i.managerId } : {}) };
  }).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** Everybody under this manager, at any level. */
export function reportsOf(people: Person[], id: string): Set<string> {
  const out = new Set<string>();
  for (let level = [id]; level.length;) {
    level = people.filter((p) => p.managerId && level.includes(p.managerId) && p.id !== id && !out.has(p.id)).map((p) => p.id);
    for (const x of level) out.add(x);
  }
  return out;
}

/** What the administration screen shows for each user. */
export function identityRows(users: User[], staff: Staff[], ids: Identity[], reps: SalesRep[], directory: DirectoryPerson[], connected: Set<string>, today: string): IdentityRow[] {
  const byId = new Map(staff.map((e) => [e.id, e])), known = new Map(ids.map((i) => [i.id, i])), dir = new Map(directory.map((d) => [d.objectId, d]));
  const taken = { employee: new Set(ids.map((i) => i.employeeId)), code: new Set(ids.map((i) => i.salesCode)), object: new Set(ids.map((i) => i.microsoft?.objectId)) };
  const named = (name: string) => { const hit = users.filter((x) => norm(x.displayName ?? '') === norm(name)); return hit.length === 1 ? hit[0].id : undefined; };
  const userOfStaff = (e: Staff) => ids.find((i) => i.employeeId === e.id)?.id ?? users.find((u) => mail(u.email) && mail(u.email) === mail(e.email))?.id ?? named(staffName(e));
  return users.map((u) => {
    const i = known.get(u.id), guess = i?.employeeId ? undefined : guessStaff(u, staff);
    const e = i?.employeeId ? byId.get(i.employeeId) : undefined, about = e ?? guess;
    const boss = about?.manager ? staff.filter((x) => norm(staffName(x)) === norm(about.manager)) : [];
    const managerId = boss.length === 1 ? userOfStaff(boss[0]) : about?.manager ? named(about.manager) : undefined;
    const rep = reps.filter((r) => r.active && mail(r.email) && mail(r.email) === mail(u.email));
    const acct = mail(u.email) ? directory.filter((d) => mail(d.mail) === mail(u.email) || mail(d.upn) === mail(u.email)) : [];
    const found: IdentityRow['found'] = {};
    if (guess && !taken.employee.has(guess.id)) found.employeeId = guess.id;
    if (!i?.managerId && managerId && managerId !== u.id) found.managerId = managerId;
    if (!i?.salesCode && rep.length === 1 && !taken.code.has(rep[0].code)) found.salesCode = rep[0].code;
    if (!i?.microsoft && !i?.noMailbox && acct.length === 1 && acct[0].enabled && !taken.object.has(acct[0].objectId)) found.objectId = acct[0].objectId;
    const alerts: IdentityRow['alerts'] = [];
    if (u.active && hasLeft(e, today)) alerts.push('left');
    if (i?.employeeId && !e) alerts.push('employee_gone');
    if (u.active && i?.microsoft && dir.get(i.microsoft.objectId)?.enabled === false) alerts.push('disabled');
    return {
      id: u.id, name: u.displayName || u.username, email: u.email ?? '', active: u.active, employeeId: i?.employeeId ?? '', employee: e ? staffName(e) : '', department: e?.department ?? '', title: e?.jobRole ?? '',
      managerId: i?.managerId ?? '', salesCode: i?.salesCode ?? '', noMailbox: !!i?.noMailbox,
      microsoft: i?.microsoft ? { address: i.microsoft.mail || i.microsoft.upn, objectId: i.microsoft.objectId, tenantId: i.microsoft.tenantId, source: i.microsoft.source } : null,
      connected: connected.has(u.id), found, alerts,
    };
  }).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'fr'));
}
