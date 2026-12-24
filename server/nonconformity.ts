/**
 * Non-conformité: every write goes through here, so the number, the trace (who, when) and the link with the production file are the
 * server's. Production people may raise and complete a report from a job; the rest needs nc.edit, and deleting needs nc.delete.
 */
import { randomBytes } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { User } from '../src/data/types.ts';
import { effectivePermissions, hasPermission } from '../src/auth/permissions.ts';
import type { Group } from '../src/data/types.ts';
import { changeReport, checkJob, isLate, jobNoOf, newReport, type JobRef, type NcDetails, type NcPatch, type Nonconformity } from '../src/modules/nonconformity/model.ts';
import { hourIn, SYSTEM, todayIn } from '../src/modules/tasks/model.ts';
import type { AuthInfo } from './auth.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { HttpError } from './ms.ts';
import { NOTICES, notify } from './notices.ts';
import { sniffType } from './registreScan.ts';

export const NCS = 'dev.nonconformities';
const JOBS = 'wo.orders';
type Job = JobRef & { managerId?: string };

/** One write at a time: two reports never get the same number, and a correction never undoes another. */
let last: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = last.then(fn, fn);
  last = run.catch(() => undefined);
  return run;
}

const PHOTO_ID = /^ncp_[a-f0-9]{24}$/;
const qty = z.number().finite().min(0).max(1e9);
const Details = z.object({
  jobNo: z.string().max(40), step: z.string().max(60), qtyIn: qty, extraPct: qty, extraQty: qty.nullish(), scrap: qty, rejects: qty,
  description: z.string().max(5000), owner: z.object({ id: z.string().max(80) }).nullish(), dueDate: z.union([z.literal(''), z.iso.date()]).optional(),
  photos: z.array(z.object({ id: z.string().regex(PHOTO_ID), name: z.string().max(200) })).max(40).optional(),
});
const Change = z.object({
  patch: Details.partial().extend({ cause: z.string().max(5000).optional(), action: z.string().max(5000).optional(), costs: z.object({ loss: qty.nullable(), rework: qty, other: qty }).optional() }),
  act: z.enum(['complete', 'close', 'reopen']).optional(),
  note: z.string().max(2000).optional(),
});
const Check = z.object({ workOrderId: z.string().max(80), opKey: z.string().min(1).max(200), opLabel: z.string().max(300), step: z.string().max(60), qtyIn: qty, extraQty: qty, rejects: qty, lossUnit: z.array(z.object({ label: z.string().max(200), amount: qty })).max(60).optional() });

function read<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const p = schema.safeParse(body);
  if (!p.success) throw new HttpError(400, `Données invalides / Invalid data: ${p.error.issues.slice(0, 2).map((i) => i.path.join('.')).join(', ')}`);
  return p.data;
}
/** The rules speak to the person: their refusals are shown as they are. */
function rule<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    throw new HttpError(409, e instanceof Error ? e.message : String(e));
  }
}

/** The name always comes from the account, never from the browser. */
async function withOwner<T extends { owner?: { id: string } | null }>(d: T): Promise<T & { owner?: { id: string; name: string } | null }> {
  if (!d.owner) return d as T & { owner?: null };
  const u = await db.getDoc<User>('users', d.owner.id);
  if (!u) throw new HttpError(400, 'Responsable inconnu / Unknown person');
  return { ...d, owner: { id: u.id, name: u.displayName } };
}

async function save(n: Nonconformity) {
  if (!(await db.updateDoc<Nonconformity>(NCS, n.id, n))) await db.insertDoc(NCS, n);
  broadcast(NCS);
}

/* ---------- alerts ---------- */

const urlOf = (n: Nonconformity) => `/non-conformites?nc=${encodeURIComponent(n.id)}`;
const requiredKey = (id: string) => `nc-required:${id}`;

/** Past the limit: the people who handle nonconformities, and the manager of the production file. */
async function alertRequired(n: Nonconformity, job: Job, actorId: string) {
  const groups = await db.listDocs<Group>('groups');
  const quality = (await db.listDocs<User>('users')).filter((u) => u.active && u.id !== actorId && hasPermission(effectivePermissions(u, groups), 'nc.edit')).map((u) => u.id);
  const title = { fr: `rapport requis, ${n.jobNo} ${n.opLabel} (${n.rejects} de perte)`, en: `report required, ${n.jobNo} ${n.opLabel} (${n.rejects} wasted)` };
  await notify(quality, { kind: 'quality', title, by: SYSTEM, url: urlOf(n) }, requiredKey(n.id));
  if (job.managerId && job.managerId !== actorId && !quality.includes(job.managerId)) {
    await notify([job.managerId], { kind: 'quality', title, by: SYSTEM, url: `/workorders/dossier/${encodeURIComponent(job.id)}` }, requiredKey(n.id));
  }
}
async function alertOwner(before: Nonconformity | undefined, n: Nonconformity, actorId: string) {
  if (!n.owner || n.owner.id === actorId) return;
  const reopened = before?.status === 'closed' && n.status === 'open';
  if (before?.owner?.id === n.owner.id && !reopened) return;
  const title = reopened ? { fr: `${n.no} (${n.jobNo}) est rouverte`, en: `${n.no} (${n.jobNo}) was reopened` } : { fr: `${n.no} (${n.jobNo}) vous est confiée`, en: `${n.no} (${n.jobNo}) is assigned to you` };
  await notify([n.owner.id], { kind: 'quality', title, by: SYSTEM, url: urlOf(n) });
}
/** An alert that fails never undoes the report. */
const quietly = (p: Promise<unknown>) => void p.catch((e) => console.error('[nc] alert:', e instanceof Error ? e.message : e));

/** Once per due date, from 7 a.m.: the report is late. */
export async function remindLate(at = new Date()) {
  if (hourIn(at) < 7) return;
  const today = todayIn(at);
  for (const n of await db.listDocs<Nonconformity>(NCS)) {
    if (n.owner && isLate(n, today)) await notify([n.owner.id], { kind: 'quality', title: { fr: `${n.no} (${n.jobNo}) est en retard`, en: `${n.no} (${n.jobNo}) is overdue` }, by: SYSTEM, url: urlOf(n) }, `nc-late:${n.id}:${n.dueDate}`);
  }
}
export function startNcReminders() {
  const tick = () => quietly(remindLate());
  setTimeout(tick, 30_000);
  setInterval(tick, 30 * 60_000);
}

/* ---------- routes ---------- */

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
  audit: (userId: string, action: string, detail?: string, ip?: string) => Promise<void>;
}

export function registerNcRoutes(r: express.Router, { wrap, me, forbid, audit }: Helpers) {
  const works = (a: AuthInfo) => a.canAny('workorders.manage', 'workorders.work');

  /** The reports of one production file, for the people who work on it. */
  r.get('/nc/job/:id', wrap(async (req, res) => {
    if (!me(req).canAny('nc.access', 'workorders.access')) return forbid(res);
    const id = String(req.params.id);
    res.json((await db.listDocs<Nonconformity>(NCS)).filter((n) => n.workOrderId === id));
  }));

  /** Called after a waste is recorded on a job. */
  r.post('/nc/job-check', wrap(async (req, res) => {
    const a = me(req);
    if (!works(a)) return forbid(res);
    const { workOrderId, ...op } = read(Check, req.body);
    const report = await exclusive(async () => {
      const job = await db.getDoc<Job & db.Doc>(JOBS, workOrderId);
      if (!job) throw new HttpError(404, 'Dossier introuvable / Docket not found');
      const all = await db.listDocs<Nonconformity>(NCS);
      const out = checkJob(all, job, op, a.user.displayName, new Date().toISOString());
      if (out.removeId) {
        await db.removeDoc(NCS, out.removeId);
        await db.pool.query('delete from docs where collection = $1 and starts_with(id, $2)', [NOTICES, `${requiredKey(out.removeId)}:`]);
        broadcast(NCS);
        broadcast(NOTICES);
      } else if (out.save) {
        const raised = !all.some((n) => n.id === out.save!.id);
        await save(out.save);
        if (raised) {
          await audit(a.user.id, 'nc.required', `${jobNoOf(job)} ${op.opLabel}: ${op.rejects}`, req.ip ?? '');
          quietly(alertRequired(out.save, job, a.user.id));
        }
      }
      return out.report;
    });
    res.json({ report });
  }));

  r.post('/nc/reports', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('nc.edit')) return forbid(res);
    const d = await withOwner(read(Details, req.body));
    const n = await exclusive(async () => {
      const [all, jobs] = [await db.listDocs<Nonconformity>(NCS), await db.listDocs<Job>(JOBS)];
      const doc = rule(() => newReport(all, jobs, 'nc_' + randomBytes(8).toString('hex'), d as NcDetails, a.user.displayName, new Date().toISOString()));
      await save(doc);
      return doc;
    });
    quietly(alertOwner(undefined, n, a.user.id));
    res.status(201).json(n);
  }));

  r.post('/nc/reports/:id', wrap(async (req, res) => {
    const a = me(req);
    const body = read(Change, req.body);
    const patch = await withOwner(body.patch);
    const out = await exclusive(async () => {
      const now = await db.getDoc<Nonconformity & db.Doc>(NCS, String(req.params.id));
      if (!now) throw new HttpError(404, 'Cette non-conformité n’existe plus. / This nonconformity no longer exists.');
      // From a job, production may complete the report it raised; anything after that is for the people who handle them.
      if (!a.can('nc.edit') && !(works(a) && now.status === 'draft' && body.act === 'complete')) return undefined;
      const [all, jobs] = [await db.listDocs<Nonconformity>(NCS), await db.listDocs<Job>(JOBS)];
      const n = rule(() => changeReport(all, jobs, now, patch as NcPatch, body.act, body.note ?? '', a.user.displayName, new Date().toISOString()));
      await save(n);
      return { now, n };
    });
    if (!out) return forbid(res);
    if (body.act) await audit(a.user.id, `nc.${body.act}`, `${out.n.no} ${out.n.jobNo}`, req.ip ?? '');
    quietly(alertOwner(out.now, out.n, a.user.id));
    res.json(out.n);
  }));

  r.delete('/nc/reports/:id', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('nc.delete')) return forbid(res);
    const n = await exclusive(async () => {
      const doc = await db.getDoc<Nonconformity & db.Doc>(NCS, String(req.params.id));
      if (doc) await db.removeDoc(NCS, doc.id);
      return doc;
    });
    if (!n) return res.status(404).json({ error: 'not_found' });
    const photos = (n.photos ?? []).map((p) => p.id).filter((id) => PHOTO_ID.test(id));
    if (photos.length) await db.pool.query('delete from files where id = any($1::text[])', [photos]);
    await audit(a.user.id, 'nc.delete', `${n.no || '(à compléter)'} ${n.jobNo} ${n.step}: ${n.description}`.slice(0, 500), req.ip ?? '');
    broadcast(NCS);
    res.status(204).end();
  }));

  /* photos: the browser resizes them first; the report only keeps their ids */
  r.post(
    '/nc/photos',
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }),
    wrap(async (req, res) => {
      const a = me(req);
      if (!a.can('nc.edit') && !works(a)) return forbid(res);
      const data = req.body as unknown;
      // The type comes from the file's first bytes: the declared one is not trusted.
      const type = Buffer.isBuffer(data) ? sniffType(data) : null;
      if (!Buffer.isBuffer(data) || !type?.startsWith('image/')) return res.status(400).json({ error: 'Photo requise : JPEG, PNG ou WebP, 5 Mo max. / Photo required: JPEG, PNG or WebP, 5 MB max.' });
      const id = 'ncp_' + randomBytes(12).toString('hex');
      await db.saveFile(id, id, type, data);
      res.status(201).json({ id });
    }),
  );

  /** Only photos of reports (ncp_ ids): this route opens no other file. */
  r.get('/nc/photos/:id', wrap(async (req, res) => {
    if (!me(req).canAny('nc.access', 'workorders.access')) return forbid(res);
    const id = String(req.params.id);
    if (!PHOTO_ID.test(id)) return res.status(404).end();
    const f = await db.getFile(id);
    if (!f) return res.status(404).end();
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
    res.send(f.data);
  }));
}
