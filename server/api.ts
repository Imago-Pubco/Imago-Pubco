/**
 * REST API. `/api/c/:collection` mirrors the front end's Collection<T> contract; each
 * collection has read/write permission rules enforced here, on the server.
 */
import { randomBytes } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { ZodObject } from 'zod';
import { effectivePermissions } from '../src/auth/permissions.ts';
import { TOOLS_SCHEMAS } from '../src/modules/tools/schemas.ts';
import { PM_SCHEMAS } from '../src/modules/tools/pm/schemas.ts';
import { ALIGN_SCHEMAS } from '../src/modules/align/schemas.ts';
import { RH_SCHEMAS } from '../src/modules/rh/employeeSchema.ts';
import type { Account } from '../src/modules/sales/accounts.ts';
import { MENU_LAYOUT_ID, MenuLayoutSchema } from '../src/layout/menuSchema.ts';
import { deleteAlign, guardAlign, guardAlignDelete, isAlignCollection } from './alignGuard.ts';
import { importAlignFromKpi } from './alignImport.ts';
import { alignDataStatus, eraseAlign, reloadAlignArchive, restoreAlign, takeAlignSnapshot } from './alignData.ts';
import { guardPm, guardPmDelete, isPmCollection } from './pmGuard.ts';
import type { Group, User } from '../src/data/types.ts';
import {
  burnPasswordCheck,
  clearLoginFailures,
  ipBlocked,
  recordIpFailure,
  restoreParentSession,
  createSession,
  destroySession,
  destroyUserSessions,
  hashPassword,
  loginBlocked,
  publicUser,
  recordLoginFailure,
  requireAuth,
  verifyPassword,
  type AuthInfo,
} from './auth.ts';
import * as bc from './bc.ts';
import * as bcCustomers from './bcCustomers.ts';
import * as hubspot from './hubspot.ts';
import { SEARCH_SOURCES, queryWords, scoreRecord, type SearchHit } from '../src/search/searchSources.ts';
import * as bcItems from './bcItems.ts';
import * as bcPush from './bcPush.ts';
import * as o365 from './o365.ts';
import * as signatures from './signatures.ts';
import { PROFILE_KEYS, type O365Tenant } from '../src/modules/o365/types.ts';
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast, eventsHandler } from './events.ts';
import { syncMailbox, testMailbox } from './mailbox.ts';
import * as pipeline from './pipeline.ts';
import { runAutomation } from './automation.ts';
import { assertMail, defaultTemplate, getTemplate, renderTemplate, sampleVars, sendMail, sendTemplate, verifySmtp, type MailTemplate } from './mail.ts';
import { consumeToken, createToken, deleteUserTokens, humanDuration, peekToken } from './tokens.ts';
import * as kpiData from './kpiData.ts';
import { HttpError } from './ms.ts';
import { addressesInScope, cleanDomains, docInScope, personInScope, scopeOf } from './o365Scope.ts';
import { getBranding, inspectSite, resetBranding, saveBranding } from './branding.ts';
import { sandboxPreviewRoute, sandboxRoutes } from './sandbox.ts';
import { updateRoutes } from './updates.ts';
import { mayOpenFile } from './fileAccess.ts';
import { logRequestChange, registerActivityRoutes } from './activities.ts';
import { registerWorkspaceRoutes } from './workspace.ts';
import { revokeAccess } from './m365.ts';
import { IDENTITIES } from './identity.ts';
import { registerTaskRuleRoutes } from './taskRules.ts';
import { afterTask, changeTask, mayOpenTaskFile, registerTaskRoutes, TASKS } from './tasks.ts';
import type { Task } from '../src/modules/tools/pm/schemas.ts';
import type { SalesRequest } from '../src/modules/sales/types.ts';
import { registerSalesRoutes, salesPublicRouter } from './sales.ts';
import { registerQuoteCheckRoutes } from './quoteCheck.ts';
import { DEALS, registerOpportunityRoutes } from './opportunities.ts';
import { ACCOUNTS, ACCOUNT_SERVER_FIELDS, numberTaken, refuseAccountWrite, registerAccountRoutes } from './accounts.ts';
import { registerAiUsageRoutes, runAsUser } from './aiUsage.ts';
import { registerAssistantRoutes } from './assistant.ts';
import { registerTrackingRoutes } from './tracking.ts';
import { registerScanRoutes } from './registreScan.ts';
import { registerNcRoutes } from './nonconformity.ts';

const uid = (prefix: string) => prefix + randomBytes(8).toString('hex');
const now = () => new Date().toISOString();

type Check = (a: AuthInfo) => boolean;
const any = (...perms: string[]): Check => (a) => a.canAny(...perms);
const authed: Check = () => true;

interface Rule {
  read: Check;
  write: Check;
}

/** Collections the API serves. Anything else is a 404. */
const RULES: Record<string, Rule> = {
  groups: { read: authed, write: any('admin.groups.manage') },
  'app.settings': { read: authed, write: any('admin.access', 'it.settings') },

  'acc.invoices': {
    read: any('accounting.access'),
    write: any('accounting.invoices.import', 'accounting.invoices.edit', 'accounting.invoices.validate', 'accounting.invoices.approve', 'accounting.invoices.post'),
  },
  'acc.pos': { read: any('accounting.access'), write: any('accounting.po.process') },
  /** Local copy of Business Central data, written only by the server's sync. */
  'bc.salesOrders': { read: any('accounting.access'), write: () => false },
  'bc.invoices': { read: any('accounting.access'), write: () => false },
  'acc.settings': { read: any('accounting.access'), write: any('accounting.settings') },
  'acc.mailbox': { read: any('accounting.access'), write: any('accounting.inbox.view', 'accounting.invoices.import') },

  // RH → Employés: personal data and salaries, readable only with the right; every write is validated and stamped (guardTools).
  'rh.employees': { read: any('rh.employees'), write: any('rh.employees.edit') },

  'cmp.frameworks': { read: any('compliance.access'), write: any('compliance.frameworks') },
  'cmp.requirements': { read: any('compliance.access'), write: any('compliance.edit', 'compliance.frameworks') },
  'cmp.audits': { read: any('compliance.access'), write: any('compliance.audits') },
  'cmp.documents': { read: any('compliance.access'), write: any('compliance.documents') },

  'est.estimates': { read: any('estimating.access'), write: any('estimating.edit', 'estimating.approve') },
  // The accounts: every customer and prospect. Archived, linked and merged only through accounts.ts; never deleted.
  'est.clients': { read: any('estimating.access', 'sales.access', 'sales.customers', 'sales.accounts.match'), write: any('estimating.edit', 'estimating.approve', 'sales.edit') },
  'est.items': { read: any('estimating.access'), write: any('estimating.edit', 'estimating.approve') },
  'est.operations': { read: any('estimating.access'), write: any('estimating.catalog', 'estimating.edit') },
  'est.products': { read: any('estimating.access'), write: any('estimating.catalog', 'estimating.edit') },
  'est.destinations': { read: any('estimating.access'), write: any('estimating.catalog', 'estimating.edit') },
  'est.presses': { read: any('estimating.access'), write: any('estimating.catalog') },
  'est.workCentres': { read: any('estimating.access'), write: any('estimating.catalog', 'estimating.edit') },
  'est.productCatalog': { read: any('estimating.access'), write: any('estimating.catalog', 'estimating.edit') },
  'est.projectTypes': { read: any('estimating.access'), write: any('estimating.catalog') },
  'est.materials': { read: any('estimating.access'), write: any('estimating.catalog') },
  'est.settings': { read: any('estimating.access'), write: any('estimating.settings') },

  'pur.requisitions': { read: any('purchasing.access'), write: any('purchasing.requisition', 'purchasing.approve', 'purchasing.order') },
  'pur.orders': { read: any('purchasing.access'), write: any('purchasing.order') },
  'pur.planning': { read: any('purchasing.access'), write: any('purchasing.order', 'purchasing.approve', 'purchasing.requisition') },
  'pur.suppliers': { read: any('purchasing.access'), write: any('purchasing.order') },
  'pur.rfqs': { read: any('purchasing.access'), write: any('purchasing.order') },
  'pur.invoices': { read: any('purchasing.access'), write: any('purchasing.order') },
  'pur.prices': { read: any('purchasing.access'), write: any('purchasing.order') },

  // Sales. Stage, links and history change only through the server routes (SERVER_OWNED below).
  // Contacts kept in Imago for a BC customer (Ventes → Clients → fiche → Contacts): imported from HubSpot, a file or typed in.
  'sales.customerContacts': { read: any('sales.customers'), write: any('sales.customers.contacts') },
  // Pubco representatives (code = BC salesperson code), for the Clients filter and the customer editor.
  'sales.reps': { read: any('sales.customers', 'sales.orders'), write: any('sales.reps') },
  'sales.requests': { read: any('sales.access', 'estimating.access', 'workorders.access'), write: any('sales.edit', 'sales.studio', 'estimating.edit') },
  'sales.quotes': { read: any('sales.access'), write: () => false },
  'wo.orders': { read: any('workorders.access', 'sales.access'), write: any('workorders.manage', 'workorders.work') },

  'ship.labels': { read: any('shipping.access'), write: any('shipping.labels.create', 'shipping.labels.print', 'shipping.labels.void') },
  'ship.addresses': { read: any('shipping.access'), write: any('shipping.addresses.manage', 'shipping.labels.create') },
  'ship.upsSetups': { read: any('shipping.access'), write: any('shipping.labels.create') },
  'ship.upsBatches': { read: any('shipping.labels.create'), write: any('shipping.labels.create') },
  'ship.origins': { read: any('shipping.access'), write: any('shipping.settings') },

  // Development -> Registre Expéditions.
  'dev.shipRegister': { read: any('registre.access'), write: any('registre.edit') },
  'dev.shipRegisterSettings': { read: any('registre.access'), write: any('registre.edit') },
  // Development -> Non-conformité: written by server/nonconformity.ts only (number, trace, link with the production file).
  // Development -> Prod Floor: time cards, counts, machine changes; who works where is the supervisor's.
  'dev.floorCards': { read: any('floor.access', 'nc.access', 'workorders.access'), write: any('floor.access') },
  'dev.floorEntries': { read: any('floor.access', 'nc.access', 'workorders.access'), write: any('floor.access') },
  'dev.floorSteps': { read: any('floor.access', 'workorders.access'), write: any('floor.access') },
  'dev.floorPeople': { read: any('floor.access', 'workorders.access'), write: any('floor.supervise') },
  'dev.nonconformities': { read: any('nc.access'), write: () => false },

  'o365.tenants': { read: any('o365.access'), write: any('o365.tenants.manage') },
  // E-mail signatures: templates, assignment rules and settings (images go through the signature routes).
  'o365.sigTemplates': { read: any('o365.access'), write: any('o365.signatures.manage') },
  'o365.sigRules': { read: any('o365.access'), write: any('o365.signatures.manage') },
  'o365.sigSettings': { read: any('o365.signatures.manage'), write: any('o365.signatures.manage') },

  // Tools -> KPI: one permission for now (the module and the tool); every write is validated and stamped below.
  ...Object.fromEntries(Object.keys(TOOLS_SCHEMAS).map((k) => [k, { read: any('tools.kpi.access'), write: any('tools.kpi.access') } as Rule])),

  // Tools -> Gestion de projet. Reads need tools.pm.access; the guard in pmGuard.ts decides what each write may do.
  ...Object.fromEntries(Object.keys(PM_SCHEMAS).map((k) => [k, { read: any('tools.pm.access'), write: any('tools.pm.access') } as Rule])),
  'pm.clients': { read: any('tools.pm.access'), write: any('tools.pm.manage') },
  'pm.projects': { read: any('tools.pm.access'), write: any('tools.pm.manage') },
  'pm.expenses': { read: any('tools.pm.access'), write: any('tools.pm.manage') },
  'pm.staff': { read: any('tools.pm.access'), write: any('tools.pm.manage') },
  // Cost rates are confidential.
  'pm.rates': { read: any('tools.pm.reports', 'tools.pm.manage'), write: any('tools.pm.manage') },

  'mail.templates': { read: any('admin.mail'), write: any('admin.mail') },

  // Align (company goals). Reads need align.access; alignGuard.ts decides what each write may do.
  ...Object.fromEntries(Object.keys(ALIGN_SCHEMAS).map((k) => [k, { read: any('align.access'), write: any('align.access') } as Rule])),
};

/**
 * The sidebar menu (app.settings 'sidebar.layout') is organisation-wide: only admin.menu may save, change or delete it,
 * and its value must match the schema. `body` is null for a delete. Returns a refusal, or null.
 */
function guardMenuLayout(c: string, id: string, body: Record<string, unknown> | null, a: AuthInfo): { status: number; error: string } | null {
  if (c !== 'app.settings' || id !== MENU_LAYOUT_ID) return null;
  if (!a.can('admin.menu')) return { status: 403, error: 'Editing the menu requires the right to edit the menu.' };
  if (body && Object.keys(body).some((k) => k !== 'id' && k !== 'value')) return { status: 400, error: 'invalid data' };
  if (body && !MenuLayoutSchema.safeParse(body.value).success) return { status: 400, error: 'invalid menu' };
  return null;
}

/** Fields the generic API never accepts from the browser on users. */
const PROTECTED_USER_FIELDS = ['passwordHash', 'salt', 'lastLoginAt', 'createdAt'] as const;

/** Longest-standing rule of the portal: passwords are at least this long. */
const MIN_PASSWORD = 12;

/** Fields only the server may write, per collection (the generic API drops them from browser requests). */
const SERVER_OWNED: Record<string, string[]> = {
  'sales.requests': ['stage', 'revision', 'history', 'estimateId', 'quoteId', 'workOrderId', 'createdAt', 'createdBy', 'no', 'source', 'analysis', 'studio', 'accountId', 'accountLink', 'operationalStage', 'commercialStage', 'commercialHistory', 'opportunityType', 'lost', 'contactId', 'originRecommendationId'],
  'est.estimates': ['accountLink'],
  'est.clients': ACCOUNT_SERVER_FIELDS,
  'wo.orders': ['no', 'requestId', 'quoteId', 'estimateId', 'createdAt', 'accountId', 'accountLink', 'bcOrder'],
  'acc.pos': ['mailId', 'attIndex', 'fileId', 'direction', 'stage', 'match', 'bcOrderId', 'bcOrderNo', 'bcInvoiceId', 'bcInvoiceNo', 'approvedBy', 'approvedAt', 'overrideNote', 'automated', 'history', 'partyNo', 'createdAt'],
  // Registre Expéditions: the carrier's answer is written by server/tracking.ts only.
  'dev.shipRegister': ['tracking'],
  'acc.invoices': ['approvedBy', 'approvedAt', 'overrideNote', 'bcInvoiceNo', 'postedAt'],
  'pm.tasks': ['seriesId', 'followerIds', 'completedAt', 'completedBy', 'outcome', 'comments', 'attachments', 'history', 'auto', 'external', 'email'],
};
/** Tasks without a project belong to the people concerned: only server/tasks.ts serves them. */
const privateTask = (c: string, doc: unknown) => c === TASKS && !(doc as { projectId?: unknown } | null)?.projectId;
/** Ids the system uses for itself (the automation signs its actions as "system"). */
const RESERVED_IDS = new Set(['system']);

const STAMP_FIELDS = ['createdBy', 'createdAt', 'updatedBy', 'updatedAt'] as const;
/** Fields that name a document in the Tools collections: they never change after creation. */
const TOOLS_KEYS: Record<string, string[]> = {
  'tools.kpiValues': ['kpiId', 'period'],
  'tools.priorityUpdates': ['priorityId', 'week'],
  'tools.huddleEntries': ['huddleId', 'week', 'userId'],
};

/**
 * Tools collections: strict validation of the shape, ids that match the document's key (one value per period, one
 * check-in per person and week), a check-in only for oneself (or for the huddle's owner), and server-written stamps.
 */
async function guardTools(c: string, body: Record<string, unknown>, a: AuthInfo, existing?: Record<string, unknown>): Promise<{ doc: Record<string, unknown> } | { status: number; error: string }> {
  const schema = ({ ...TOOLS_SCHEMAS, ...RH_SCHEMAS } as Record<string, ZodObject>)[c];
  if (!schema) return { doc: body };
  const input = { ...body };
  for (const f of STAMP_FIELDS) delete input[f];
  // The id is the server's (set before this guard); RH schemas do not list it.
  if (existing || c in RH_SCHEMAS) delete input.id;
  const parsed = (existing ? schema.partial() : schema).safeParse(input);
  if (!parsed.success) return { status: 400, error: `invalid data: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'body'} ${i.message}`).join('; ')}` };
  const doc: Record<string, unknown> = { ...parsed.data };
  const keys = TOOLS_KEYS[c];
  if (existing) {
    for (const k of keys ?? []) if (k in doc && doc[k] !== existing[k]) return { status: 400, error: `${k} cannot be changed` };
  } else {
    doc.id = body.id;
    if (c === 'tools.kpiValues' && doc.id !== `${doc.kpiId}_${doc.period}`) return { status: 400, error: 'invalid id' };
    if (c === 'tools.priorityUpdates' && doc.id !== `${doc.priorityId}_${doc.week}`) return { status: 400, error: 'invalid id' };
    if (c === 'tools.huddleEntries' && doc.id !== `${doc.huddleId}_${doc.week}_${doc.userId}`) return { status: 400, error: 'invalid id' };
  }
  if (c === 'tools.huddles' && existing) {
    // Without this, anyone could make themselves owner of someone else's huddle and then write everybody's check-ins.
    const owner = (existing.ownerId as string | null | undefined) ?? null;
    if ('ownerId' in doc && doc.ownerId !== owner && owner && owner !== a.user.id && !a.can('*')) return { status: 403, error: 'Only the huddle owner can hand the huddle over.' };
  }
  if (c === 'tools.huddleEntries') {
    // Nobody writes another person's check-in, except the huddle's owner and super administrators.
    const owner = String((existing ?? doc).userId);
    const huddle = await db.getDoc<{ ownerId?: string | null }>('tools.huddles', String((existing ?? doc).huddleId));
    if (owner !== a.user.id && huddle?.ownerId !== a.user.id && !a.can('*')) return { status: 403, error: 'You can only write your own check-in.' };
  }
  const stamp = now();
  if (!existing) {
    doc.createdBy = a.user.id;
    doc.createdAt = stamp;
  }
  doc.updatedBy = a.user.id;
  doc.updatedAt = stamp;
  return { doc };
}

/**
 * Fields only some readers may see. RH → Employés: the salary needs rh.employees.salary; without it the server leaves the
 * salary out of every answer (it never reaches the browser) and marks the record salaryHidden.
 */
function redact<T>(c: string, doc: T, a: AuthInfo): T {
  // The e-mail a task was made from belongs to its mailbox: only server/tasks.ts decides who sees it.
  if (c === TASKS && doc && typeof doc === 'object' && 'email' in doc) { const { email: _mail, ...rest } = doc as Record<string, unknown>; return rest as T; }
  if (c !== 'rh.employees' || a.can('rh.employees.salary') || !doc || typeof doc !== 'object') return doc;
  const { annualSalary: _hidden, ...rest } = doc as Record<string, unknown>;
  return { ...rest, salaryHidden: true } as T;
}
/** Without rh.employees.salary, a write cannot set or change a salary (a new record gets none). */
function stripSalary(c: string, body: Record<string, unknown>, a: AuthInfo, creating: boolean) {
  if (c !== 'rh.employees' || a.can('rh.employees.salary')) return;
  delete body.salaryHidden;
  if (creating) body.annualSalary = null;
  else delete body.annualSalary;
}

/** Validation + stamping for the collections that have a guard (Tools KPI and Project management). */
const guardAny = (c: string, body: Record<string, unknown>, a: AuthInfo, existing?: Record<string, unknown>) =>
  isAlignCollection(c)
    ? guardAlign(c, body, a, existing as (Record<string, unknown> & db.Doc) | undefined)
    : isPmCollection(c)
      ? guardPm(c, body, a, existing)
      : guardTools(c, body, a, existing);

/** The permissions a set of groups would give. */
async function groupPerms(groupIds: unknown): Promise<Set<string>> {
  const ids = Array.isArray(groupIds) ? groupIds.map(String) : [];
  return effectivePermissions({ groupIds: ids } as User, await db.listDocs<Group>('groups'));
}

/** Everything one person has: their groups plus the rights given to them directly. */
async function userPerms(u: User): Promise<Set<string>> {
  return effectivePermissions(u, await db.listDocs<Group>('groups'));
}

/** Permission keys: letters, digits, dots and the wildcard. */
const validPerms = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 300 && v.every((p) => typeof p === 'string' && /^[a-z0-9_.*-]{1,100}$/i.test(p));

/** A profile photo: a small JPEG, PNG or WebP data URL (at most 200 000 characters). */
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const validPhoto = (v: unknown): v is string => typeof v === 'string' && v.length <= 200000 && PHOTO_RE.test(v);

/** Nobody can hand out, or take over, more than they hold themselves: "manage users" is not "be an administrator". */
const canGrant = (a: AuthInfo, perms: Iterable<string>) => [...perms].every((p) => a.can(p));

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

function forbid(res: Response) {
  return res.status(403).json({ error: 'forbidden' });
}

async function audit(userId: string, action: string, detail = '', ip = '') {
  await db.insertDoc('audit', { id: uid('a_'), at: now(), userId, action, detail, ip });
  broadcast('audit');
}

export function apiRouter() {
  const r = express.Router();
  // Uploads carry base64 files: a larger body limit on those two paths only.
  r.use('/sales/upload', express.json({ limit: '12mb' }));
  r.use('/public/upload', express.json({ limit: '6mb' }));
  r.use('/o365/signatures/assets', express.json({ limit: '3mb' }));
  r.use(express.json({ limit: '5mb' }));

  // CSRF protection: state-changing requests must carry a custom header, which a
  // cross-site form or image cannot send (and CORS is not enabled).
  r.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('X-Imago') !== '1') {
      return res.status(403).json({ error: 'missing X-Imago header' });
    }
    next();
  });

  r.get('/health', wrap(async (_req, res) => {
    await db.pool.query('select 1');
    res.json({ ok: true });
  }));

  /* ---------- auth ---------- */

  r.post('/auth/login', wrap(async (req, res) => {
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const key = `${req.ip}|${username}`;
    if (loginBlocked(key) || ipBlocked(req.ip ?? '')) return res.status(429).json({ error: 'too_many_attempts' });
    const user = (await db.listDocs<User>('users')).find((u) => u.username.toLowerCase() === username);
    let valid = false;
    if (user) valid = await verifyPassword(password, user.passwordHash);
    else await burnPasswordCheck(password); // same cost as a real check, so response time does not reveal which usernames exist
    if (!user || !valid) {
      recordLoginFailure(key);
      recordIpFailure(req.ip ?? '');
      await audit(user?.id ?? '', 'auth.login.failed', username, req.ip ?? '');
      return res.status(401).json({ error: 'invalid' });
    }
    if (!user.active) return res.status(403).json({ error: 'disabled' });
    clearLoginFailures(key);
    await createSession(res, req, user.id);
    await db.updateDoc<User>('users', user.id, { lastLoginAt: now() });
    broadcast('users');
    await audit(user.id, 'auth.login', user.username, req.ip ?? '');
    res.json({ user: publicUser(user) });
  }));

  r.post('/auth/logout', wrap(async (req, res) => {
    if (req.auth) await audit(req.auth.user.id, 'auth.logout', req.auth.user.username, req.ip ?? '');
    await destroySession(res, req.auth?.sessionId);
    res.json({ ok: true });
  }));

  /* ---------- password: forgotten / first choice (public) ---------- */

  /** Address used in e-mail links. The Host header is attacker-controlled: in production only APP_URL is trusted. */
  const baseUrl = (req: Request) => {
    if (config.appUrl) return config.appUrl;
    if (process.env.NODE_ENV === 'production') throw new HttpError(503, 'APP_URL is not set in .env: e-mail links cannot be built safely.');
    return `${req.protocol}://${req.get('host')}`;
  };
  const FORGOT_TTL = 3600_000;
  const WELCOME_TTL = 72 * 3600_000;
  const forgotHits = new Map<string, number[]>();
  const tooManyForgot = (key: string) => {
    const hits = (forgotHits.get(key) ?? []).filter((t) => Date.now() - t < 3600_000);
    hits.push(Date.now());
    forgotHits.set(key, hits);
    return hits.length > 5;
  };

  /** What the login page may offer: "forgot password" only exists when e-mail is configured. */
  r.get('/auth/options', (_req, res) => res.json({ forgotPassword: config.smtp.enabled }));

  r.post('/auth/forgot', wrap(async (req, res) => {
    const id = String(req.body?.identifier ?? '').trim().toLowerCase();
    // The answer never reveals whether the account exists.
    res.json({ ok: true });
    if (!id || !config.smtp.enabled || tooManyForgot(`ip|${req.ip}`) || tooManyForgot(`id|${id}`)) return;
    try {
      const user = (await db.listDocs<User>('users')).find((u) => u.active && (u.username.toLowerCase() === id || (u.email && u.email.toLowerCase() === id)));
      if (!user?.email) return;
      const token = await createToken(user.id, 'reset_password', FORGOT_TTL);
      await sendTemplate('password_reset', user.email, {
        nom: user.displayName,
        identifiant: user.username,
        portail: baseUrl(req),
        lien: `${baseUrl(req)}/reset-password?token=${token}`,
        expiration: humanDuration(FORGOT_TTL),
      });
      await audit(user.id, 'auth.password.forgot', user.username, req.ip ?? '');
    } catch (e) {
      console.error('[mail] password reset e-mail failed:', e instanceof Error ? e.message : e);
    }
  }));

  r.get('/auth/reset/check', wrap(async (req, res) => {
    const userId = await peekToken(String(req.query.token ?? ''));
    const user = userId ? await db.getDoc<User>('users', userId) : undefined;
    if (!user?.active) return res.status(400).json({ error: 'invalid_or_expired' });
    res.json({ ok: true, username: user.username, name: user.displayName });
  }));

  r.post('/auth/reset', wrap(async (req, res) => {
    const password = String(req.body?.password ?? '');
    if (password.length < MIN_PASSWORD) return res.status(400).json({ error: `password must be at least ${MIN_PASSWORD} characters` });
    const userId = await consumeToken(String(req.body?.token ?? ''));
    const user = userId ? await db.getDoc<User>('users', userId) : undefined;
    if (!user?.active) return res.status(400).json({ error: 'invalid_or_expired' });
    await db.updateDoc<User>('users', user.id, { passwordHash: await hashPassword(password), salt: '' });
    await destroyUserSessions(user.id);
    await audit(user.id, 'auth.password.reset', user.username, req.ip ?? '');
    broadcast('users');
    res.json({ ok: true, username: user.username });
    if (config.smtp.enabled && user.email) {
      sendTemplate('password_changed', user.email, { nom: user.displayName, identifiant: user.username, portail: baseUrl(req) }).catch((e) =>
        console.error('[mail] confirmation e-mail failed:', e instanceof Error ? e.message : e),
      );
    }
  }));

  r.get('/auth/me', (req, res) => {
    if (!req.auth) return res.status(401).json({ error: 'unauthenticated' });
    const by = req.auth.impersonatorId;
    res.json({ user: publicUser(req.auth.user), impersonatedBy: by ? { id: by } : undefined });
  });

  /* Sandbox preview: private token link, isolated document (server/sandbox.ts). */
  sandboxPreviewRoute(r, wrap);

  /* Branding: public (the sign-in page shows the logo and the name). */
  r.get('/branding', wrap(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.json(await getBranding());
  }));

  /* Everything below needs a signed-in user. */
  // Customer pages (request form, quote link): no sign-in, CSRF header already enforced above.
  r.use('/public', salesPublicRouter());
  r.use('/sig', signatures.sigPublicRouter(baseUrl));

  // "My profile": every signature placeholder a person can fill in themselves (used by templates that take values from the Imago profile).
  r.get('/me/sig-profile', wrap(async (req, res) => res.json(await signatures.myProfile(me(req).user))));
  r.put('/me/sig-profile', wrap(async (req, res) => {
    const fields = await signatures.saveMyProfile(me(req).user, req.body);
    await audit(me(req).user.id, 'profile.signature', 'own signature fields', req.ip ?? '');
    res.json(fields);
  }));
  r.get('/o365/signatures/local', wrap(async (req, res) => {
    if (!me(req).can('o365.signatures.manage')) return forbid(res);
    const scope = scopeOf(me(req));
    const all = await signatures.localByEmail();
    res.json(scope ? Object.fromEntries(Object.entries(all).filter(([mail]) => addressesInScope(scope, mail))) : all);
  }));

  r.use(requireAuth);
  const me = (req: Request) => req.auth!;
  // From here on, AI calls made while handling a request are charged to the signed-in user (monthly quotas).
  r.use((req, _res, next) => runAsUser(me(req).user.id, next));

  /* ---------- "view as": an administrator sees the portal exactly as another user does (read-only) ---------- */

  const IMPERSONATION_MINUTES = 30;

  /** Back to the administrator's own session. */
  r.post('/auth/impersonate/stop', wrap(async (req, res) => {
    const a = me(req);
    if (!a.impersonatorId) return res.status(400).json({ error: 'not viewing as another user' });
    await db.pool.query('delete from sessions where id = $1', [a.sessionId]);
    await restoreParentSession(res, a.parentSid, a.impersonatorId);
    await audit(a.impersonatorId, 'admin.impersonate.stop', a.user.username, req.ip ?? '');
    res.json({ ok: true });
  }));

  // While viewing as someone else nothing can be changed: no actions are ever taken in another person's name.
  r.use((req, res, next) => {
    if (req.auth?.impersonatorId && req.method !== 'GET' && req.method !== 'HEAD') {
      return res.status(403).json({ error: 'read_only_impersonation' });
    }
    next();
  });

  // After the rule above: these change records too.
  registerSalesRoutes(r, { wrap, me, forbid, baseUrl });
  registerQuoteCheckRoutes(r, { wrap, me, forbid });
  registerAccountRoutes(r, { wrap, me, forbid, audit });
  registerOpportunityRoutes(r, { wrap, me, forbid, audit });
  registerAiUsageRoutes(r, { wrap, me, forbid, audit });
  registerAssistantRoutes(r, { wrap, me, forbid, audit });
  registerTrackingRoutes(r, { wrap, me, forbid });
  registerScanRoutes(r, { wrap, me, forbid });

  // Automatic audit trail: every state-changing request by a signed-in user is logged
  // (successes as api.<METHOD>, refused attempts as api.denied). Bodies are never stored.
  r.use((req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || req.path === '/c/audit') return next();
    const userId = req.auth!.user.id;
    res.on('finish', () => {
      const ok = res.statusCode < 400;
      if (!ok && res.statusCode !== 403) return;
      audit(userId, ok ? `api.${req.method.toLowerCase()}` : 'api.denied', `${req.method} ${req.path} ${res.statusCode}`, req.ip ?? '').catch((e) =>
        console.error('[audit]', e),
      );
    });
    next();
  });

  registerActivityRoutes(r, { wrap, me, forbid });
  registerNcRoutes(r, { wrap, me, forbid, audit });
  registerWorkspaceRoutes(r, { wrap, me, forbid, audit, mayManage: async (a, u) => canGrant(a, await userPerms(u)) });
  registerTaskRuleRoutes(r, { wrap, me, forbid, audit });
  registerTaskRoutes(r, { wrap, me, forbid, reads: (a, c) => !!RULES[c]?.read(a) });

  /* Sandbox (user menu): requests, the agent, preview, submit, review — server/sandbox.ts. */
  sandboxRoutes(r, { me, audit, wrap, forbid, broadcast });

  /* Application updates (Administration › Système › Mise à jour): admin.system — server/updates.ts. */
  updateRoutes(r, { me, audit, wrap, forbid });

  /* Branding (Administration → Image de marque): admin.branding. */
  r.put('/branding', wrap(async (req, res) => {
    if (!me(req).can('admin.branding')) return forbid(res);
    const saved = await saveBranding(req.body);
    await audit(me(req).user.id, 'admin.branding.save', `${saved.appName} · logo ${saved.logo ? 'oui' : 'non'}`, req.ip ?? '');
    broadcast('branding');
    res.json(saved);
  }));
  r.delete('/branding', wrap(async (req, res) => {
    if (!me(req).can('admin.branding')) return forbid(res);
    const saved = await resetBranding();
    await audit(me(req).user.id, 'admin.branding.reset', '', req.ip ?? '');
    broadcast('branding');
    res.json(saved);
  }));
  /** Reads a public web site and suggests a name, logos, icons and colours (nothing is saved). */
  r.post('/branding/inspect', wrap(async (req, res) => {
    if (!me(req).can('admin.branding')) return forbid(res);
    const url = String((req.body as { url?: unknown })?.url ?? '').slice(0, 500);
    if (!url.trim()) return res.status(400).json({ error: 'url required' });
    await audit(me(req).user.id, 'admin.branding.inspect', url, req.ip ?? '');
    res.json(await inspectSite(url));
  }));

  r.get('/events', eventsHandler);

  r.get('/config', (_req, res) => {
    res.json({
      integrations: {
        businessCentral: config.bc.enabled ? { environment: config.bc.environment, postMode: config.bc.postMode, readOnly: config.bc.readOnly } : null,
        mailbox: config.graph.enabled ? { address: config.graph.mailbox } : null,
        extraction: config.ai.enabled ? { model: config.ai.model } : null,
        o365: config.o365.enabled ? { clientId: config.o365.clientId } : null,
        smtp: config.smtp.enabled ? { from: config.smtp.from, host: config.smtp.host } : null,
      },
    });
  });

  r.post('/admin/impersonate/:id', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('admin.impersonate')) return forbid(res);
    const target = await db.getDoc<User>('users', String(req.params.id));
    if (!target) return res.status(404).json({ error: 'not_found' });
    if (target.id === a.user.id) return res.status(400).json({ error: 'That is you.' });
    if (!target.active) return res.status(400).json({ error: 'This account is disabled.' });
    // Seeing someone with more rights than yours would be a way around the rule that you cannot give yourself more.
    if (!canGrant(a, await userPerms(target))) return res.status(403).json({ error: 'This account has more permissions than you.' });
    await createSession(res, req, target.id, { ttlSeconds: IMPERSONATION_MINUTES * 60, impersonatorId: a.user.id, parentSid: a.sessionId });
    await audit(a.user.id, 'admin.impersonate.start', `${target.username} (read-only, ${IMPERSONATION_MINUTES} min)`, req.ip ?? '');
    res.json({ ok: true });
  }));

  /* ---------- users (hashes never leave the server) ---------- */

  /** A person's directly-granted rights are shown to them and to those who manage users or groups, not to everyone. */
  const userView = (u: User, a: AuthInfo) =>
    u.id === a.user.id || a.canAny('admin.groups.manage', 'admin.users.manage') ? publicUser(u) : { ...publicUser(u), permissions: undefined };

  r.get('/c/users', wrap(async (req, res) => {
    res.json((await db.listDocs<User>('users')).map((u) => userView(u, me(req))));
  }));
  r.get('/c/users/:id', wrap(async (req, res) => {
    const u = await db.getDoc<User>('users', String(req.params.id));
    if (!u) return res.status(404).json({ error: 'not_found' });
    res.json(userView(u, me(req)));
  }));

  r.post('/c/users', wrap(async (req, res) => {
    if (!me(req).can('admin.users.manage')) return forbid(res);
    const body = { ...(req.body ?? {}) } as Partial<User> & { password?: string };
    const password = String(body.password ?? '');
    const username = String(body.username ?? '').trim().toLowerCase();
    if (!username) return res.status(400).json({ error: 'username required' });
    if (RESERVED_IDS.has(String(body.id ?? '').toLowerCase()) || RESERVED_IDS.has(username)) return res.status(400).json({ error: 'reserved name' });
    if (!canGrant(me(req), await groupPerms(body.groupIds))) return res.status(403).json({ error: 'You cannot give permissions you do not hold yourself.' });
    if (body.permissions !== undefined) {
      if (!validPerms(body.permissions)) return res.status(400).json({ error: 'invalid permissions' });
      if (body.permissions.length && !me(req).can('admin.groups.manage')) return forbid(res);
      if (!canGrant(me(req), body.permissions)) return res.status(403).json({ error: 'You cannot give permissions you do not hold yourself.' });
      body.permissions = [...new Set(body.permissions)].sort();
    }
    if ((body as Record<string, unknown>).o365Domains !== undefined) {
      const domains = cleanDomains((body as Record<string, unknown>).o365Domains);
      if (!domains || (domains.length && !me(req).can('admin.groups.manage'))) return res.status(400).json({ error: 'invalid domains' });
      (body as Record<string, unknown>).o365Domains = domains;
    }
    if (password.length < MIN_PASSWORD) return res.status(400).json({ error: `password must be at least ${MIN_PASSWORD} characters` });
    if ((await db.listDocs<User>('users')).some((u) => u.username.toLowerCase() === username)) {
      return res.status(409).json({ error: 'username exists' });
    }
    for (const f of PROTECTED_USER_FIELDS) delete body[f];
    delete body.password;
    const user = {
      ...body,
      id: body.id ?? uid('u_'),
      username,
      groupIds: body.groupIds ?? [],
      active: body.active ?? true,
      passwordHash: await hashPassword(password),
      salt: '',
      createdAt: now(),
    } as User;
    await db.insertDoc('users', user as unknown as db.Doc);
    broadcast('users');
    res.status(201).json(publicUser(user));
  }));

  r.patch('/c/users/:id', wrap(async (req, res) => {
    const id = String(req.params.id);
    const a = me(req);
    const body = { ...(req.body ?? {}) } as Partial<User> & { password?: string };
    const isAdmin = a.can('admin.users.manage');
    if (!isAdmin) {
      // Users may only change their own preferences and photo.
      const keys = Object.keys(body).filter((k) => k !== 'id');
      if (id !== a.user.id || keys.some((k) => k !== 'prefs' && k !== 'photo')) return forbid(res);
    }
    for (const f of PROTECTED_USER_FIELDS) delete body[f];
    delete (body as { id?: string }).id;
    // Photo: null or '' removes it; otherwise a small JPEG/PNG/WebP data URL (the browser resizes it first).
    const removePhoto = body.photo === null || body.photo === '';
    if (body.photo !== undefined && !removePhoto && !validPhoto(body.photo)) return res.status(400).json({ error: 'invalid photo' });
    if (isAdmin) {
      // You cannot change someone who holds more than you do (password reset = account takeover), nor give anyone more than you hold.
      const target = await db.getDoc<User>('users', id);
      if (!target) return res.status(404).json({ error: 'not_found' });
      if (id !== a.user.id && !canGrant(a, await userPerms(target))) return res.status(403).json({ error: 'This account has more permissions than you.' });
      if (body.groupIds !== undefined && !canGrant(a, await groupPerms(body.groupIds))) return res.status(403).json({ error: 'You cannot give permissions you do not hold yourself.' });
    }
    const password = body.password;
    delete body.password;
    if (body.username) {
      const username = String(body.username).trim().toLowerCase();
      if ((await db.listDocs<User>('users')).some((u) => u.username.toLowerCase() === username && u.id !== id)) {
        return res.status(409).json({ error: 'username exists' });
      }
      body.username = username;
    }
    if ((body as Record<string, unknown>).o365Domains !== undefined) {
      // Limiting someone to some e-mail domains is rights management.
      if (!a.can('admin.groups.manage')) return forbid(res);
      const domains = cleanDomains((body as Record<string, unknown>).o365Domains);
      if (!domains) return res.status(400).json({ error: 'invalid domains' });
      (body as Record<string, unknown>).o365Domains = domains;
    }
    let rightsDiff = '';
    if (body.permissions !== undefined) {
      // Giving rights directly is rights management: it needs the groups-management permission, and the same grant rule as groups.
      if (!a.can('admin.groups.manage')) return forbid(res);
      if (!validPerms(body.permissions)) return res.status(400).json({ error: 'invalid permissions' });
      if (!canGrant(a, body.permissions)) return res.status(403).json({ error: 'You cannot give permissions you do not hold yourself.' });
      body.permissions = [...new Set(body.permissions)].sort();
      const before = new Set((await db.getDoc<User>('users', id))?.permissions ?? []);
      const after = new Set(body.permissions);
      rightsDiff = [...[...after].filter((p) => !before.has(p)).map((p) => '+' + p), ...[...before].filter((p) => !after.has(p)).map((p) => '-' + p)].join(' ');
    }
    const patch: Partial<User> = { ...body };
    if (password !== undefined && password !== '') {
      if (password.length < MIN_PASSWORD) return res.status(400).json({ error: `password must be at least ${MIN_PASSWORD} characters` });
      patch.passwordHash = await hashPassword(password);
      patch.salt = '';
    }
    if (removePhoto) {
      // A merge cannot drop a key, so the photo field is removed from the stored document first.
      delete patch.photo;
      await db.pool.query(`update docs set data = data - 'photo' where collection = 'users' and id = $1`, [id]);
    }
    const updated = await db.updateDoc<User>('users', id, patch);
    if (!updated) return res.status(404).json({ error: 'not_found' });
    if (rightsDiff) await audit(a.user.id, 'admin.user.rights', `${updated.username}: ${rightsDiff}`, req.ip ?? '');
    // A password reset or deactivation signs the user out everywhere else.
    if (patch.passwordHash || updated.active === false) await destroyUserSessions(id, id === a.user.id ? a.sessionId : undefined);
    if (updated.active === false) await revokeAccess(id, a.user.id);
    broadcast('users');
    res.json(publicUser(updated));
  }));

  r.delete('/c/users/:id', wrap(async (req, res) => {
    const id = String(req.params.id);
    if (!me(req).can('admin.users.manage')) return forbid(res);
    if (id === me(req).user.id) return res.status(400).json({ error: 'cannot delete yourself' });
    const target = await db.getDoc<User>('users', id);
    if (target && !canGrant(me(req), await userPerms(target))) return res.status(403).json({ error: 'This account has more permissions than you.' });
    // Never delete the last super administrator: nobody could manage the portal afterwards.
    if (target && (await userPerms(target)).has('*')) {
      const others = (await db.listDocs<User>('users')).filter((u) => u.id !== id && u.active);
      let another = false;
      for (const u of others) if ((await userPerms(u)).has('*')) another = true;
      if (!another) return res.status(400).json({ error: 'This is the last administrator account and cannot be deleted.' });
    }
    await db.removeDoc('users', id);
    await destroyUserSessions(id);
    await deleteUserTokens(id);
    await revokeAccess(id, me(req).user.id);
    // Frees the employee record and the Microsoft account for a new user.
    await db.removeDoc(IDENTITIES, id);
    broadcast('users');
    res.status(204).end();
  }));

  /* ---------- e-mail: status, templates, test, welcome message ---------- */

  r.get('/mail/status', wrap(async (req, res) => {
    if (!me(req).canAny('admin.mail', 'admin.users.manage')) return forbid(res);
    const s = config.smtp;
    res.json({ enabled: s.enabled, host: s.host, port: s.port, secure: s.secure, user: s.user, from: s.from, fromName: s.fromName, appUrl: config.appUrl });
  }));

  /** Checks the SMTP connection and login, without sending anything. */
  r.post('/mail/verify', wrap(async (req, res) => {
    if (!me(req).can('admin.mail')) return forbid(res);
    await verifySmtp();
    res.json({ ok: true });
  }));

  /** Renders a template (possibly an unsaved draft from the editor) with sample values. */
  r.post('/mail/preview', wrap(async (req, res) => {
    if (!me(req).can('admin.mail')) return forbid(res);
    const base = await getTemplate(String(req.body?.id ?? ''));
    const draft = { ...base, ...(req.body?.draft ?? {}) } as MailTemplate;
    res.json(renderTemplate(draft, sampleVars(base)));
  }));

  /** Sends the template, filled with sample values, to an address (default: the signed-in person's). */
  r.post('/mail/test', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('admin.mail')) return forbid(res);
    assertMail();
    const base = await getTemplate(String(req.body?.id ?? ''));
    const draft = { ...base, ...(req.body?.draft ?? {}) } as MailTemplate;
    const to = String(req.body?.to ?? a.user.email ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return res.status(400).json({ error: 'A valid e-mail address is required.' });
    const rendered = renderTemplate(draft, sampleVars(base));
    await sendMail(to, { ...rendered, subject: `[TEST] ${rendered.subject}` });
    await audit(a.user.id, 'mail.test', `${base.id} -> ${to}`, req.ip ?? '');
    res.json({ ok: true, to });
  }));

  r.post('/mail/templates/:id/reset', wrap(async (req, res) => {
    if (!me(req).can('admin.mail')) return forbid(res);
    const def = defaultTemplate(String(req.params.id));
    if (!def) return res.status(404).json({ error: 'not_found' });
    const doc = { ...def, updatedAt: now(), updatedBy: me(req).user.id };
    await db.replaceAll('mail.templates', [...(await db.listDocs<MailTemplate>('mail.templates')).filter((t) => t.id !== def.id), doc]);
    await audit(me(req).user.id, 'mail.template.reset', def.id, req.ip ?? '');
    broadcast('mail.templates');
    res.json(doc);
  }));

  /** Sends (or re-sends) the welcome message: the person's identifier and a link to choose a password. */
  r.post('/users/:id/welcome-email', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('admin.users.manage')) return forbid(res);
    assertMail();
    const user = await db.getDoc<User>('users', String(req.params.id));
    if (!user) return res.status(404).json({ error: 'not_found' });
    if (!user.email) return res.status(400).json({ error: 'This user has no e-mail address.' });
    const groupNames = (await db.listDocs<Group>('groups')).filter((g) => user.groupIds.includes(g.id)).map((g) => g.name);
    const token = await createToken(user.id, 'set_password', WELCOME_TTL);
    const sent = await sendTemplate('welcome', user.email, {
      nom: user.displayName,
      identifiant: user.username,
      courriel: user.email,
      groupes: groupNames.join(', ') || '—',
      portail: baseUrl(req),
      lien: `${baseUrl(req)}/reset-password?token=${token}`,
      expiration: humanDuration(WELCOME_TTL),
    });
    if (!sent) return res.status(409).json({ error: 'The welcome template is disabled (Administration → Courriels).' });
    await audit(a.user.id, 'mail.welcome', `${user.username} <${user.email}>`, req.ip ?? '');
    res.json({ ok: true, to: user.email });
  }));

  /* ---------- Align: pictures inside rich text (what's up, weekly huddle description) ---------- */

  /** Real image types, recognized from the file's first bytes (the declared type is not trusted). */
  const imageType = (b: Buffer): string | null => {
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
    if (b.length > 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1'))) return 'image/gif';
    return null;
  };
  r.post(
    '/align/images',
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], limit: '3mb' }),
    wrap(async (req, res) => {
      if (!me(req).can('align.access')) return forbid(res);
      const body = req.body as unknown;
      if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'image required (JPEG, PNG, WebP or GIF, 3 MB max)' });
      const type = imageType(body);
      if (!type) return res.status(400).json({ error: 'not an image' });
      const id = uid('aimg_');
      await db.saveFile(id, `align-${id}`, type, body);
      await audit(me(req).user.id, 'align.image.upload', `${id} ${body.length} B`, req.ip ?? '');
      res.status(201).json({ id, url: `/api/align/images/${id}` });
    }),
  );
  r.get('/align/images/:id', wrap(async (req, res) => {
    if (!me(req).can('align.access')) return forbid(res);
    const id = String(req.params.id);
    if (!/^aimg_[a-f0-9]{16}$/.test(id)) return res.status(404).end();
    const f = await db.getFile(id);
    if (!f || !f.contentType.startsWith('image/')) return res.status(404).end();
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
    res.send(f.data);
  }));

  /* ---------- Align: fill rocks, priorities, notes and huddles from the KPI tool (replaces them) ---------- */
  r.post('/align/import-kpi', wrap(async (req, res) => {
    // The import replaces rocks, priorities, notes and huddles, and copies KPI data: it needs every right it overrides.
    const a = me(req);
    if (!['align.data', 'align.rocks.manage', 'align.priorities.manage', 'align.huddles.manage', 'tools.kpi.access'].every((p) => a.can(p))) return forbid(res);
    if (req.body?.confirm !== 'REMPLACER' && req.body?.confirm !== 'REPLACE') return res.status(400).json({ error: 'confirmation required' });
    const result = await importAlignFromKpi(me(req).user.id);
    await audit(me(req).user.id, 'align.import.kpi', JSON.stringify(result.written), req.ip ?? '');
    res.json(result);
  }));

  /* ---------- Align data management: status, snapshots, restore, archive reload, erase ---------- */
  // Reading the status and taking a snapshot need align.data; anything that replaces data also needs every
  // manage right it overrides.
  const ALIGN_REPLACE = ['align.data', 'align.rocks.manage', 'align.priorities.manage', 'align.huddles.manage', 'align.strategy.manage'];
  const alignAdmin = (req: Request, res: Response, replace = false) => {
    const a = me(req);
    if (!(replace ? ALIGN_REPLACE : ['align.data']).every((p) => a.can(p))) {
      forbid(res);
      return false;
    }
    return true;
  };
  r.get('/align/data', wrap(async (req, res) => {
    if (!alignAdmin(req, res)) return;
    res.json(await alignDataStatus());
  }));
  r.post('/align/snapshot', wrap(async (req, res) => {
    if (!alignAdmin(req, res)) return;
    try {
      const out = await takeAlignSnapshot(me(req).user.id, req.body?.overwrite === true);
      await audit(me(req).user.id, 'align.snapshot', out.name, req.ip ?? '');
      res.json(out);
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) return res.status(409).json({ error: e.message, overwrite: (e as HttpError & { overwrite?: unknown }).overwrite });
      throw e;
    }
  }));
  r.post('/align/restore', wrap(async (req, res) => {
    if (!alignAdmin(req, res, true)) return;
    if (req.body?.confirm !== 'REMPLACER' && req.body?.confirm !== 'REPLACE') return res.status(400).json({ error: 'confirmation required' });
    const source = req.body?.source === 'backup' ? ({ kind: 'backup' } as const) : ({ kind: 'snapshot', slot: Number(req.body?.slot) } as const);
    if (source.kind === 'snapshot' && ![1, 2, 3].includes(source.slot)) return res.status(400).json({ error: 'invalid slot' });
    const counts = await restoreAlign(source);
    await audit(me(req).user.id, 'align.restore', source.kind === 'backup' ? 'backup' : `snapshot ${source.slot}`, req.ip ?? '');
    res.json({ counts });
  }));
  r.post('/align/archive', wrap(async (req, res) => {
    if (!alignAdmin(req, res, true)) return;
    const parts = { strategy: req.body?.strategy === true, checklist: req.body?.checklist === true, rocks: req.body?.rocks === true };
    const result = await reloadAlignArchive(me(req).user.id, parts);
    await audit(me(req).user.id, 'align.archive.reload', JSON.stringify(result), req.ip ?? '');
    res.json(result);
  }));
  r.post('/align/erase', wrap(async (req, res) => {
    if (!alignAdmin(req, res, true)) return;
    if (req.body?.confirm !== 'EFFACER' && req.body?.confirm !== 'ERASE') return res.status(400).json({ error: 'confirmation required' });
    await eraseAlign();
    await audit(me(req).user.id, 'align.erase', '', req.ip ?? '');
    res.json({ ok: true });
  }));

  /* ---------- Tools -> KPI data management: import old data, snapshots, restore, erase ---------- */
  // Permission tools.kpi.data. The archive of the old data and the snapshots live in the meta table: they are never
  // served by the generic collection API and "erase" cannot reach them.

  const kpiAdmin = (req: Request, res: Response) => {
    if (!me(req).can('tools.kpi.data')) {
      forbid(res);
      return false;
    }
    return true;
  };

  r.get('/tools/kpi/data/status', wrap(async (req, res) => {
    if (!kpiAdmin(req, res)) return;
    res.json(await kpiData.status());
  }));

  r.post('/tools/kpi/data/import', wrap(async (req, res) => {
    if (!kpiAdmin(req, res)) return;
    res.json(await kpiData.importArchive(me(req).user.id));
  }));

  // Matching of the archived people to Imago users, and the incremental sync of their links (no re-import).
  r.get('/tools/kpi/data/people', wrap(async (req, res) => {
    if (!kpiAdmin(req, res)) return;
    res.json(await kpiData.getPeople());
  }));
  r.put('/tools/kpi/data/people', wrap(async (req, res) => {
    if (!kpiAdmin(req, res)) return;
    res.json(await kpiData.setPeopleChoices(me(req).user.id, req.body?.map));
  }));
  r.post('/tools/kpi/data/sync-people', wrap(async (req, res) => {
    if (!kpiAdmin(req, res)) return;
    res.json(await kpiData.syncPeople(me(req).user.id));
  }));

  r.post('/tools/kpi/data/snapshot', wrap(async (req, res) => {
    if (!kpiAdmin(req, res)) return;
    try {
      res.json(await kpiData.takeSnapshot(me(req).user.id, req.body?.overwriteSlot === undefined ? undefined : Number(req.body.overwriteSlot)));
    } catch (e) {
      // The screen asks the person to confirm overwriting the oldest snapshot (named in the answer), then asks again.
      if (e instanceof HttpError && e.status === 409) return res.status(409).json({ error: e.message, overwrite: (e as HttpError & { overwrite?: unknown }).overwrite });
      throw e;
    }
  }));

  r.post('/tools/kpi/data/restore', wrap(async (req, res) => {
    if (!kpiAdmin(req, res)) return;
    const b = req.body ?? {};
    if (b.source === 'archive') return res.json(await kpiData.restore(me(req).user.id, { source: 'archive' }));
    if (b.source === 'snapshot' && Number.isInteger(b.slot)) return res.json(await kpiData.restore(me(req).user.id, { source: 'snapshot', slot: b.slot }));
    res.status(400).json({ error: 'Choose what to restore from: the archive or a snapshot.' });
  }));

  r.post('/tools/kpi/data/erase', wrap(async (req, res) => {
    if (!kpiAdmin(req, res)) return;
    // A typed phrase, checked here as well as in the screen: a stray request cannot wipe the data.
    if (!['EFFACER', 'ERASE'].includes(String(req.body?.confirm ?? ''))) return res.status(400).json({ error: 'Type EFFACER (or ERASE) to confirm.' });
    res.json(await kpiData.eraseAll(me(req).user.id));
  }));

  /* ---------- audit log (append-only) ---------- */

  r.get('/c/audit', wrap(async (req, res) => {
    const rows = await db.listDocs<{ id: string; userId: string }>('audit');
    res.json(me(req).can('admin.audit.view') ? rows : rows.filter((x) => x.userId === me(req).user.id));
  }));
  r.post('/c/audit', wrap(async (req, res) => {
    const entry = {
      id: uid('a_'),
      at: now(),
      userId: me(req).user.id,
      // Entries sent by the browser are labelled: only the server's own entries (api.*, auth.*, automation) prove what happened.
      action: String(req.body?.action ?? '').replace(/[^a-z0-9_.:-]/gi, '_').slice(0, 100),
      detail: String(req.body?.detail ?? '').slice(0, 2000),
      ip: req.ip ?? '',
      via: 'ui',
    };
    await db.insertDoc('audit', entry);
    broadcast('audit');
    res.status(201).json(entry);
  }));

  /* ---------- groups: system groups cannot be deleted ---------- */

  r.post('/c/groups', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('admin.groups.manage')) return forbid(res);
    const body = { ...(req.body ?? {}) } as Partial<Group>;
    if (!validPerms(body.permissions ?? [])) return res.status(400).json({ error: 'invalid permissions' });
    if (!canGrant(a, body.permissions ?? [])) return res.status(403).json({ error: 'You cannot give permissions you do not hold yourself.' });
    delete body.system;
    const doc = { ...body, id: body.id ?? uid('g_'), permissions: body.permissions ?? [] } as unknown as db.Doc;
    try {
      await db.insertDoc('groups', doc);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') return res.status(409).json({ error: 'duplicate id' });
      throw e;
    }
    broadcast('groups');
    res.status(201).json(doc);
  }));

  r.patch('/c/groups/:id', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('admin.groups.manage')) return forbid(res);
    const g = await db.getDoc<Group>('groups', String(req.params.id));
    if (!g) return res.status(404).json({ error: 'not_found' });
    const body = { ...(req.body ?? {}) } as Partial<Group>;
    delete (body as { id?: string }).id;
    delete body.system;
    if (body.permissions !== undefined && !validPerms(body.permissions)) return res.status(400).json({ error: 'invalid permissions' });
    // A group that holds more than you do cannot be edited by you, and you cannot add to a group what you do not hold.
    if (!canGrant(a, g.permissions) || !canGrant(a, body.permissions ?? [])) return res.status(403).json({ error: 'You cannot give permissions you do not hold yourself.' });
    const updated = await db.updateDoc<Group>('groups', g.id, body);
    broadcast('groups');
    res.json(updated);
  }));

  r.delete('/c/groups/:id', wrap(async (req, res) => {
    if (!me(req).can('admin.groups.manage')) return forbid(res);
    const g = await db.getDoc<Group>('groups', String(req.params.id));
    if (g?.system) return res.status(400).json({ error: 'system group' });
    if (g && !canGrant(me(req), g.permissions)) return res.status(403).json({ error: 'This group has more permissions than you.' });
    await db.removeDoc('groups', String(req.params.id));
    broadcast('groups');
    res.status(204).end();
  }));

  /* ---------- Business Central (live, read-only collections + actions) ---------- */

  const bcRead: Check = any('accounting.access');
  r.get('/c/bc.vendors', wrap(async (req, res) => (bcRead(me(req)) ? res.json(await bc.listVendors()) : forbid(res))));
  r.get('/c/bc.purchaseOrders', wrap(async (req, res) =>
    bcRead(me(req)) ? res.json(await bc.listPurchaseOrders()) : forbid(res),
  ));
  r.get('/c/bc.purchaseInvoices', (req, res) => (bcRead(me(req)) ? res.json([]) : forbid(res)));

  r.get('/bc/vendors/find', wrap(async (req, res) => {
    if (!bcRead(me(req))) return forbid(res);
    const v = await bc.findVendor(req.query.email ? String(req.query.email) : undefined, String(req.query.name ?? ''), true);
    res.json(v ?? null);
  }));
  r.get('/bc/purchase-orders/:no', wrap(async (req, res) => {
    if (!bcRead(me(req))) return forbid(res);
    const po = await bc.getPurchaseOrder(String(req.params.no));
    res.json(po ?? null);
  }));
  // Posting to Business Central is not available: Imago only reads from BC.
  r.post('/bc/purchase-invoices', wrap(async (req, res) => {
    if (!me(req).can('accounting.invoices.post')) return forbid(res);
    bc.refuseBcWrite();
  }));
  // The vendor names of BC, to pick a supplier on a requisition (number and name only; read-only).
  const vendorPick: Check = any('purchasing.access', 'estimating.access', 'accounting.access');
  r.get('/bc/pick/vendors', wrap(async (req, res) => {
    if (!vendorPick(me(req))) return forbid(res);
    res.json((await bc.listVendors()).map((v) => ({ no: v.no, name: v.name })));
  }));
  // Read-only BC lists for Estimation (items, customers, vendors, orders, quotes, invoices).
  const bcData: Check = any('accounting.access', 'estimating.access');
  r.get('/bc/data/:kind', wrap(async (req, res) => {
    if (!bcData(me(req))) return forbid(res);
    const kind = String(req.params.kind) as bc.BcKind;
    if (!bc.BC_KINDS.includes(kind)) return res.status(404).json({ error: 'unknown list' });
    const category = req.query.category ? String(req.query.category) : undefined;
    const { rows, notes } = await bc.listBcData(kind, { category });
    res.json({ rows, notes, at: new Date().toISOString(), environment: config.bc.environment });
  }));
  // Stock of the items (on hand, available, reorder point, supplier) for the purchasing replenishment screen (read-only).
  r.get('/bc/stock', wrap(async (req, res) => {
    if (!any('purchasing.access', 'estimating.access', 'accounting.access')(me(req))) return forbid(res);
    const { rows, notes } = await bc.listBcData('items', {});
    res.json({
      rows: rows.filter((x) => !x.blocked).map((x) => ({
        no: x.no, name: x.name, unit: x.unit ?? '', category: x.category ?? '', inventory: x.inventory ?? 0, available: x.availableInventory, reorderPoint: x.reorderPoint,
        vendorNo: x.vendorNo ?? '', vendorName: x.vendorName ?? '', unitCost: x.unitCost ?? 0, blocked: false, genProdPostingGroup: x.genProdPostingGroup ?? '',
      })),
      notes,
    });
  }));
  // One record of those lists with every field BC gives and its lines (read-only).
  r.get('/bc/data/:kind/:id', wrap(async (req, res) => {
    if (!bcData(me(req))) return forbid(res);
    const kind = String(req.params.kind) as bc.BcKind;
    if (!bc.BC_KINDS.includes(kind)) return res.status(404).json({ error: 'unknown list' });
    const rec = await bc.getBcRecord(kind, String(req.params.id));
    if (!rec) return res.status(404).json({ error: 'not found in Business Central' });
    res.json({ ...rec, environment: config.bc.environment });
  }));
  // One vendor as a dashboard: its card, purchase invoices and purchase orders (read-only).
  r.get('/bc/vendors/:no', wrap(async (req, res) => {
    if (!bcData(me(req))) return forbid(res);
    const card = await bc.getVendorCard(String(req.params.no));
    if (!card) return res.status(404).json({ error: 'vendor not found' });
    res.json({ ...card, environment: config.bc.environment });
  }));
  // A file attached to a BC document: read from BC and sent as it is (GET only). Shown as a download, never run in the page.
  r.get('/bc/attachments/:id/content', wrap(async (req, res) => {
    if (!bcData(me(req))) return forbid(res);
    const f = await bc.getAttachmentContent(String(req.params.id));
    if (!f) return res.status(404).json({ error: 'attachment not found in Business Central' });
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.fileName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(f.bytes);
  }));
  r.get('/bc/item-categories', wrap(async (req, res) => (bcData(me(req)) ? res.json(await bc.listItemCategories()) : forbid(res))));
  // Push to BC: the only way Imago writes to Business Central. Needs the bc.push right; preview reads BC, apply writes the ticked records.
  const pushKind = (req: Request) => {
    const k = String(req.params.kind) as bcPush.PushKind;
    if (!bcPush.PUSH_KINDS.includes(k)) throw new HttpError(404, 'unknown push kind');
    return k;
  };
  const pushIds = (req: Request) => (Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]).map(String).slice(0, 200) : []);
  r.get('/bc/push/status', wrap(async (req, res) => res.json({ ...bcPush.pushStatus(), canPush: me(req).can('bc.push') })));
  r.get('/bc/push/:kind/candidates', wrap(async (req, res) => (me(req).can('bc.push') ? res.json(await bcPush.candidates(pushKind(req))) : forbid(res))));
  r.post('/bc/push/:kind/preview', wrap(async (req, res) => (me(req).can('bc.push') ? res.json(await bcPush.preview(pushKind(req), pushIds(req))) : forbid(res))));
  r.post('/bc/push/:kind/apply', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('bc.push')) return forbid(res);
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'confirmation required' });
    res.json(await bcPush.apply(pushKind(req), pushIds(req), a.user.id));
  }));
  // One BC customer edited on its card (Ventes → Clients): preview reads BC, apply writes only the changed fields.
  r.post('/bc/customers/:no/push/preview', wrap(async (req, res) => (me(req).can('bc.push') ? res.json(await bcPush.previewCustomerEdit(String(req.params.no), req.body?.fields)) : forbid(res))));
  r.post('/bc/customers/:no/push/apply', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('bc.push')) return forbid(res);
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'confirmation required' });
    const result = await bcPush.applyCustomerEdit(String(req.params.no), req.body?.fields, a.user.id);
    // The card and the lists show the change at once (no kept copy from before the push).
    bcCustomers.forgetCustomer(String(req.params.no));
    res.json(result);
  }));
  r.post('/bc/test', wrap(async (req, res) => {
    if (!me(req).canAny('admin.system', 'accounting.settings')) return forbid(res);
    bc.assertBc();
    res.json(await bc.testConnection());
  }));

  r.post('/bc/sync', wrap(async (req, res) => {
    if (!bcRead(me(req))) return forbid(res);
    const result = await pipeline.syncBc();
    runAutomation().catch((e) => console.error('[automation]', e.message));
    res.json(result);
  }));
  r.get('/bc/status', wrap(async (req, res) => {
    if (!bcRead(me(req))) return forbid(res);
    res.json({ enabled: config.bc.enabled, lastSync: (await db.getMeta<string>('bc.lastSync')) ?? null });
  }));

  /* ---------- Business Central customers (Ventes → Clients): GET only, nothing here writes to BC ---------- */

  const customersRead: Check = any('sales.customers', 'dev.bctest');
  // The quote's client search (Estimation, Projet) reads the list and one card; the documents stay with Ventes. GET only.
  const customersLookup: Check = any('sales.customers', 'dev.bctest', 'estimating.access', 'workorders.access');
  r.get('/bc/customers', wrap(async (req, res) => {
    if (!customersLookup(me(req))) return forbid(res);
    const top = Math.min(Math.max(Number(req.query.top) || 50, 1), 200);
    const skip = Math.max(Number(req.query.skip) || 0, 0);
    res.json(await bcCustomers.listCustomers(String(req.query.q ?? ''), skip, top, String(req.query.rep ?? '').trim().slice(0, 20), req.query.fresh === '1'));
  }));
  // Declared before :no. The salesperson codes used on customers, to fill Ventes → Clients → Représentants.
  r.get('/bc/customers/salespeople', wrap(async (req, res) => {
    if (!customersRead(me(req))) return forbid(res);
    res.json(await bcCustomers.customerSalespeople());
  }));
  // Declared before :no so that "probe" is not read as a customer number.
  r.get('/bc/customers/probe', wrap(async (req, res) => {
    if (!me(req).canAny('admin.system', 'sales.settings', 'dev.bctest')) return forbid(res);
    res.json(await bcCustomers.probe());
  }));
  r.get('/bc/customers/:no', wrap(async (req, res) => {
    if (!customersLookup(me(req))) return forbid(res);
    const card = await bcCustomers.getCustomer(String(req.params.no), req.query.fresh === '1', req.query.part === 'base' ? 'base' : 'all');
    if (!card) return res.status(404).json({ error: 'customer not found' });
    res.json(card);
  }));
  // The card's sales (history counts, five years of invoices): read apart so the card itself shows first.
  r.get('/bc/customers/:no/activity', wrap(async (req, res) => {
    if (!customersRead(me(req))) return forbid(res);
    res.json(await bcCustomers.getCustomerActivity(String(req.params.no), req.query.fresh === '1'));
  }));
  // The card's click-through: a customer's documents of one kind, and one document with its lines. GET only.
  const docType = (req: Request) => {
    const t = String(req.params.type);
    if (!bcCustomers.isDocType(t)) throw new HttpError(404, 'unknown document type');
    return t;
  };
  r.get('/bc/customers/:no/documents/:type', wrap(async (req, res) => {
    if (!customersRead(me(req))) return forbid(res);
    res.json(await bcCustomers.listDocuments(String(req.params.no), docType(req)));
  }));
  r.get('/bc/customers/:no/documents/:type/:docNo', wrap(async (req, res) => {
    if (!customersRead(me(req))) return forbid(res);
    const doc = await bcCustomers.getDocument(String(req.params.no), docType(req), String(req.params.docNo));
    if (!doc) return res.status(404).json({ error: 'document not found' });
    res.json(doc);
  }));
  // Ventes → Commandes: Business Central sales orders with their lines, shipments and invoices. GET only.
  const ordersRead: Check = any('sales.orders', 'dev.bctest');
  // Declared before :no so that "overview" is not read as an order number.
  r.get('/bc/sales-orders/overview', wrap(async (req, res) => {
    if (!ordersRead(me(req))) return forbid(res);
    res.json(await bcCustomers.ordersOverview(req.query.fresh === '1'));
  }));
  r.get('/bc/sales-orders/history', wrap(async (req, res) => {
    if (!ordersRead(me(req))) return forbid(res);
    res.json(await bcCustomers.ordersHistory(Number(req.query.years) || 1, req.query.fresh === '1'));
  }));
  r.get('/bc/sales-orders/:no', wrap(async (req, res) => {
    if (!ordersRead(me(req))) return forbid(res);
    const order = await bcCustomers.getOrder(String(req.params.no));
    if (!order) return res.status(404).json({ error: 'order not found' });
    res.json(order);
  }));
  // Contacts proposed for a customer from Imago's copy of HubSpot (Ventes → Leads → Importer), by e-mail domain or company name.
  r.get('/bc/customers/:no/contacts/hubspot', wrap(async (req, res) => {
    const a = me(req);
    if (!customersRead(a) || !a.can('sales.leads')) return forbid(res);
    res.json(await hubspot.contactsFor(String(req.query.domain ?? ''), String(req.query.company ?? '')));
  }));

  /* ---------- Platform-wide search (the assistant): only collections this person may already read ---------- */

  /**
   * Business Central customers are read live (they are not stored in Imago), GET only, for people who may see them.
   * The search tries the whole phrase ("royal canadian mint"), then its longest word; a slow or failing BC never
   * holds up the other results.
   */
  const CUSTOMER_WORDS = new Set(['client', 'clients', 'customer', 'customers', 'compte', 'account']);
  async function searchBcCustomers(a: AuthInfo, words: string[]): Promise<SearchHit[]> {
    if (!config.bc.enabled || !customersRead(a)) return [];
    const terms = words.filter((w) => !CUSTOMER_WORDS.has(w));
    if (!terms.length) return [];
    const longest = [...terms].sort((x, y) => y.length - x.length)[0];
    const attempt = async () => {
      let r = await bcCustomers.listCustomers(terms.join(' '), 0, 8);
      if (!r.rows.length && terms.length > 1) r = await bcCustomers.listCustomers(longest, 0, 8);
      return r.rows;
    };
    try {
      const rows = await Promise.race([attempt(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
      return rows.map((c) => {
        const name = c.name.toLowerCase();
        return {
          kind: { fr: 'Client (Business Central)', en: 'Customer (Business Central)' },
          title: [c.number, c.name].filter(Boolean).join(' · '),
          sub: [c.city, c.province, c.phone].filter(Boolean).join(' · '),
          url: `/sales/customers/${encodeURIComponent(c.number)}`,
          score: 6 + terms.filter((w) => name.includes(w)).length * 4,
        };
      });
    } catch (e) {
      console.warn('[search] Business Central customers:', e instanceof Error ? e.message : e);
      return [];
    }
  }

  r.get('/search', wrap(async (req, res) => {
    const a = me(req);
    const words = queryWords(String(req.query.q ?? '').slice(0, 200)).slice(0, 6);
    if (!words.length) return res.json({ hits: [] });
    const readable = SEARCH_SOURCES.filter((s) => (s.collection === hubspot.COLLECTION ? a.can('sales.leads') : RULES[s.collection]?.read(a)));
    // Accent-insensitive prefilter in SQL: records containing any of the words (some words name the kind of record,
    // e.g. "facture", and are not in the data). The exact match (all words) and the scoring happen below.
    const fold = `translate(lower(data::text), 'àâäáãéèêëíìîïóòôöõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')`;
    const likes = words.map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const rows = await db.pool.query(
      `select collection, data from docs where collection = any($1) and (${likes.map((_, i) => `${fold} like $${i + 2}`).join(' or ')}) limit 3000`,
      [readable.map((s) => s.collection), ...likes],
    );
    const byName = new Map(readable.map((s) => [s.collection, s]));
    const hits = rows.rows
      .filter((row) => !privateTask(row.collection as string, row.data))
      .map((row) => scoreRecord(byName.get(row.collection as string)!, row.data as Record<string, unknown>, words))
      .filter((h): h is NonNullable<typeof h> => !!h);
    hits.push(...(await searchBcCustomers(a, words)));
    hits.sort((x, y) => y.score - x.score);
    res.json({ hits: hits.slice(0, 30) });
  }));

  /* ---------- HubSpot leads (Ventes → Leads): HubSpot is only read; the import writes to Imago's own database ---------- */

  r.get('/hubspot/leads/status', wrap(async (req, res) => {
    if (!me(req).can('sales.leads')) return forbid(res);
    res.json(await hubspot.status());
  }));
  r.get('/hubspot/leads', wrap(async (req, res) => {
    if (!me(req).can('sales.leads')) return forbid(res);
    const top = Math.min(Math.max(Number(req.query.top) || 50, 1), 200);
    const skip = Math.max(Number(req.query.skip) || 0, 0);
    res.json(await hubspot.list(String(req.query.q ?? ''), skip, top));
  }));
  r.post('/hubspot/leads/import', wrap(async (req, res) => {
    if (!me(req).can('sales.leads.import')) return forbid(res);
    const result = await hubspot.importAll();
    await audit(me(req).user.id, 'hubspot.leads.import', `${result.count} contacts`, req.ip ?? '');
    res.json(result);
  }));

  // The HubSpot key (Administration › Système): it can be saved, replaced or removed, never read back.
  r.get('/hubspot/key', wrap(async (req, res) => {
    if (!me(req).can('admin.system')) return forbid(res);
    res.setHeader('Cache-Control', 'no-store');
    res.json(hubspot.keyStatus());
  }));
  r.put('/hubspot/key', wrap(async (req, res) => {
    if (!me(req).can('admin.system')) return forbid(res);
    const status = await hubspot.saveKey((req.body as { key?: unknown } | undefined)?.key, me(req).user.displayName);
    await audit(me(req).user.id, 'hubspot.key.save', '', req.ip ?? '');
    res.json(status);
  }));
  r.delete('/hubspot/key', wrap(async (req, res) => {
    if (!me(req).can('admin.system')) return forbid(res);
    const status = await hubspot.removeKey();
    await audit(me(req).user.id, 'hubspot.key.remove', '', req.ip ?? '');
    res.json(status);
  }));

  /* ---------- Business Central items (Base de données → Inventaire BC): GET only, nothing here writes to BC ---------- */

  const itemsRead: Check = any('estimating.access', 'dev.bctest', 'purchasing.access');
  r.get('/bc/items', wrap(async (req, res) => {
    if (!itemsRead(me(req))) return forbid(res);
    const top = Math.min(Math.max(Number(req.query.top) || 50, 1), 200);
    const skip = Math.max(Number(req.query.skip) || 0, 0);
    const type = String(req.query.type ?? '');
    res.json(
      await bcItems.listItems(String(req.query.q ?? ''), skip, top, {
        type: type === 'Inventory' || type === 'Service' || type === 'Non-Inventory' ? type : '',
        category: String(req.query.category ?? ''),
        inStock: req.query.inStock === '1',
        hideBlocked: req.query.hideBlocked === '1',
      }),
    );
  }));
  // Declared before :no so that "categories" is not read as an item number.
  r.get('/bc/items/categories', wrap(async (req, res) => {
    if (!itemsRead(me(req))) return forbid(res);
    res.json(await bcItems.listItemCategories());
  }));
  r.get('/bc/items/:no', wrap(async (req, res) => {
    if (!itemsRead(me(req))) return forbid(res);
    const item = await bcItems.getItem(String(req.params.no));
    if (!item) return res.status(404).json({ error: 'item not found' });
    res.json(item);
  }));

  /** Runs the automation now (what happens depends on the mode chosen in Comptabilité → Paramètres). */
  r.post('/accounting/automation/run', wrap(async (req, res) => {
    if (!me(req).can('accounting.settings')) return forbid(res);
    res.json(await runAutomation());
  }));

  /* ---------- purchase orders received by e-mail ---------- */

  r.post('/pos/process', wrap(async (req, res) => {
    if (!me(req).can('accounting.po.process')) return forbid(res);
    res.json(await pipeline.processPo(String(req.body?.mailId ?? ''), Number(req.body?.attIndex ?? 0), me(req).user.id));
  }));
  r.post('/pos/:id/match', wrap(async (req, res) => {
    if (!me(req).can('accounting.po.process')) return forbid(res);
    res.json(await pipeline.rematchPo(String(req.params.id), me(req).user.id));
  }));
  r.post('/pos/:id/approve', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('accounting.po.approve')) return forbid(res);
    const note = req.body?.overrideNote ? String(req.body.overrideNote) : undefined;
    // Approving despite a failed match is an override.
    if (note && !a.can('accounting.invoices.override')) return forbid(res);
    res.json(await pipeline.approvePo(String(req.params.id), a.user.id, note));
  }));
  r.post('/pos/:id/reject', wrap(async (req, res) => {
    if (!me(req).can('accounting.po.approve')) return forbid(res);
    res.json(await pipeline.rejectPo(String(req.params.id), me(req).user.id, String(req.body?.reason ?? '')));
  }));
  r.post('/pos/:id/reopen', wrap(async (req, res) => {
    if (!me(req).can('accounting.po.approve')) return forbid(res);
    res.json(await pipeline.reopenPo(String(req.params.id), me(req).user.id));
  }));

  /* ---------- mailbox ---------- */

  r.post('/mailbox/sync', wrap(async (req, res) => {
    if (!me(req).canAny('accounting.inbox.view', 'accounting.invoices.import')) return forbid(res);
    const added = await syncMailbox();
    if (added) broadcast('acc.mailbox');
    // New mail may be processed automatically (depending on the mode); never make the person wait for it.
    runAutomation().catch((e) => console.error('[automation]', e.message));
    res.json({ added });
  }));
  r.post('/mailbox/test', wrap(async (req, res) => {
    if (!me(req).canAny('admin.system', 'accounting.settings')) return forbid(res);
    res.json(await testMailbox());
  }));

  r.get('/files/:id', wrap(async (req, res) => {
    const a = me(req);
    if (!(await mayOpenFile(String(req.params.id), a.user.id, (c) => !!RULES[c]?.read(a))) && !(await mayOpenTaskFile(String(req.params.id), a))) return forbid(res);
    const f = await db.getFile(String(req.params.id));
    if (!f) return res.status(404).end();
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(f.data);
  }));

  /* ---------- Microsoft 365 management (module "Gestion O365") ---------- */

  /** Resolves :tid (Imago tenant record) to the Entra tenant id, after the permission check. */
  const o365Tenant = async (req: Request, res: Response, perm: string): Promise<string | undefined> => {
    if (!me(req).can(perm)) {
      forbid(res);
      return undefined;
    }
    o365.assertO365();
    const t = await db.getDoc<O365Tenant & { id: string }>('o365.tenants', String(req.params.tid));
    if (!t) {
      res.status(404).json({ error: 'tenant not found' });
      return undefined;
    }
    return t.tenantId;
  };
  const o365Route = (perm: string, fn: (tenantId: string, req: Request) => Promise<unknown>, status = 200) =>
    wrap(async (req, res) => {
      const tenantId = await o365Tenant(req, res, perm);
      if (!tenantId) return;
      const out = await fn(tenantId, req);
      if (out === undefined) res.status(204).end();
      else res.status(status).json(out);
    });
  const p = (req: Request, name: string) => String(req.params[name]);

  // Contacts and groups are organisation-wide: not for a domain-limited account.
  r.use(/^\/o365\/[^/]+\/(contacts|groups)(\/|$)/, (req, res, next) => (req.method !== 'GET' && scopeOf(me(req)) ? forbid(res) : next()));
  r.get('/o365/:tid/overview', o365Route('o365.access', (t) => o365.overview(t)));
  // A domain-limited account (User.o365Domains) sees and changes only the people of its domains.
  const assertTarget = async (tenantId: string, req: Request) => {
    const scope = scopeOf(me(req));
    if (scope && !personInScope(scope, await o365.getUser(tenantId, p(req, 'id')))) throw new HttpError(400, 'This person is outside the domains you manage.');
  };
  r.get('/o365/:tid/users', o365Route('o365.access', async (t, req) => {
    const scope = scopeOf(me(req));
    const all = await o365.listUsers(t);
    return scope ? all.filter((u) => personInScope(scope, u)) : all;
  }));
  r.post('/o365/:tid/users', o365Route('o365.users.manage', (t, req) => {
    if (!addressesInScope(scopeOf(me(req)), String(req.body?.userPrincipalName ?? ''), req.body?.mail ? String(req.body.mail) : undefined)) throw new HttpError(400, 'You can only create people in the domains you manage.');
    return o365.createUser(t, req.body);
  }, 201));
  // Full edit needs "manage users"; "edit user information" alone may change only the profile fields signatures use (no sign-in, no licenses).
  r.patch('/o365/:tid/users/:id', wrap(async (req, res) => {
    const full = me(req).can('o365.users.manage');
    const tenantId = await o365Tenant(req, res, full ? 'o365.users.manage' : 'o365.users.profile');
    if (!tenantId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const input = full ? body : Object.fromEntries(Object.entries(body).filter(([k]) => (PROFILE_KEYS as readonly string[]).includes(k)));
    const scope = scopeOf(me(req));
    if (scope) {
      if (!personInScope(scope, await o365.getUser(tenantId, p(req, 'id')))) return res.status(400).json({ error: 'This person is outside the domains you manage.' });
      if (!addressesInScope(scope, input.userPrincipalName ? String(input.userPrincipalName) : undefined, input.mail ? String(input.mail) : undefined) && (input.userPrincipalName || input.mail)) return res.status(400).json({ error: 'The new address must stay in the domains you manage.' });
    }
    await o365.updateUser(tenantId, p(req, 'id'), input);
    res.status(204).end();
  }));
  r.delete('/o365/:tid/users/:id', o365Route('o365.users.manage', (t, req) => assertTarget(t, req).then(() => o365.deleteUser(t, p(req, 'id')))));
  r.post('/o365/:tid/users/:id/password', o365Route('o365.users.manage', async (t, req) => {
    await assertTarget(t, req);
    const password = String(req.body?.password ?? '');
    if (password.length < MIN_PASSWORD) throw new HttpError(400, 'Password must be at least 8 characters.');
    return o365.resetPassword(t, p(req, 'id'), password, req.body?.forceChange !== false);
  }));
  r.post('/o365/:tid/users/:id/licenses', o365Route('o365.users.manage', (t, req) =>
    assertTarget(t, req).then(() => o365.setLicenses(t, p(req, 'id'), (req.body?.add ?? []).map(String), (req.body?.remove ?? []).map(String))),
  ));
  r.get('/o365/:tid/contacts', o365Route('o365.access', (t) => o365.listContacts(t)));
  r.post('/o365/:tid/contacts', o365Route('o365.contacts.manage', (t, req) => o365.createContact(t, req.body ?? {})));
  r.patch('/o365/:tid/contacts/:id', o365Route('o365.contacts.manage', (t, req) => o365.updateContact(t, p(req, 'id'), req.body ?? {})));
  r.delete('/o365/:tid/contacts/:id', o365Route('o365.contacts.manage', (t, req) => o365.deleteContact(t, p(req, 'id'))));
  r.get('/o365/:tid/groups', o365Route('o365.access', (t) => o365.listGroups(t)));
  r.get('/o365/:tid/groups/:id/members', o365Route('o365.access', (t, req) => o365.listMembers(t, p(req, 'id'))));
  r.post('/o365/:tid/groups/:id/members', o365Route('o365.groups.manage', (t, req) => o365.addMember(t, p(req, 'id'), String(req.body?.email ?? ''))));
  r.delete('/o365/:tid/groups/:id/members/:member', o365Route('o365.groups.manage', (t, req) =>
    o365.removeMember(t, p(req, 'id'), p(req, 'member')),
  ));
  r.get('/o365/:tid/signatures/groups', o365Route('o365.access', (t) => o365.listAllGroups(t)));
  r.get('/o365/:tid/signatures/membership/:uid', o365Route('o365.access', (t, req) => o365.userGroupIds(t, p(req, 'uid'))));
  r.post('/o365/:tid/signatures/preview', wrap(async (req, res) => {
    if (!me(req).can('o365.access')) return forbid(res);
    o365.assertO365();
    const t = await db.getDoc<O365Tenant & { id: string }>('o365.tenants', String(req.params.tid));
    if (!t) return res.status(404).json({ error: 'tenant not found' });
    const scope = scopeOf(me(req));
    if (scope && !personInScope(scope, await o365.getUser(t.tenantId, String(req.body?.userId ?? '')))) return forbid(res);
    res.json(await signatures.previewFor(t, String(req.body?.userId ?? ''), req.body?.kind === 'reply' ? 'reply' : 'new', baseUrl(req)));
  }));
  r.post('/o365/signatures/assets', wrap(async (req, res) => {
    if (!me(req).can('o365.signatures.manage')) return forbid(res);
    res.status(201).json(await signatures.saveSignatureImage(req.body?.name, req.body?.data));
  }));
  r.get('/o365/signatures/addin', wrap(async (req, res) => {
    if (!me(req).can('o365.signatures.manage') || scopeOf(me(req))) return forbid(res);
    res.json({ ...signatures.addinInfo(), addinId: signatures.ADDIN_ID });
  }));
  r.get('/o365/:tid/licenses', o365Route('o365.access', (t, req) => o365.listLicenses(t, req.query.paid === '1')));
  r.get('/o365/:tid/licenses/:sku/users', o365Route('o365.access', async (t, req) => {
    const scope = scopeOf(me(req));
    const rows = await o365.licenseHolders(t, p(req, 'sku'));
    return scope ? rows.filter((u) => personInScope(scope, u)) : rows;
  }));

  /* ---------- admin export ---------- */

  r.get('/admin/export', wrap(async (req, res) => {
    if (!me(req).can('admin.system')) return forbid(res);
    const out: Record<string, unknown[]> = {};
    for (const name of ['users', 'audit', ...Object.keys(RULES)]) {
      const rows = await db.listDocs<User>(name);
      out[name] = name === 'users' ? rows.map(publicUser) : name === TASKS ? rows.map((d) => redact(TASKS, d, me(req))) : rows;
    }
    res.setHeader('Content-Disposition', `attachment; filename="imago-export-${now().slice(0, 10)}.json"`);
    res.json(out);
  }));

  /* ---------- generic collections ---------- */

  const rule = (req: Request, res: Response): Rule | undefined => {
    const rl = RULES[String(req.params.c)];
    if (!rl) res.status(404).json({ error: 'unknown collection' });
    return rl;
  };

  /** Signature templates and rules carry a "domain" tag; a domain-limited account sees and writes only its own domains. */
  const SIG_DOCS = new Set(['o365.sigTemplates', 'o365.sigRules']);
  const sigVisible = (a: AuthInfo, c: string, doc: unknown) => {
    const scope = scopeOf(a);
    if (!scope) return true;
    if (c === 'o365.sigSettings') return false;
    return !SIG_DOCS.has(c) || docInScope(scope, (doc as { domain?: unknown } | null)?.domain);
  };
  /** Why a write must be refused for a domain-limited account (undefined: allowed). `existing`: null = not found, undefined = new. */
  const sigWriteRefusal = async (a: AuthInfo, c: string, incoming: Record<string, unknown> | null, existing?: unknown): Promise<string | undefined> => {
    const scope = scopeOf(a);
    if (!scope) return undefined;
    if (c === 'o365.sigSettings') return 'These settings are not available to a domain-limited account.';
    if (!SIG_DOCS.has(c) || existing === null) return undefined;
    if (existing !== undefined && !docInScope(scope, (existing as { domain?: unknown }).domain)) return 'This belongs to a domain you do not manage.';
    if (incoming) {
      const domain = incoming.domain !== undefined ? incoming.domain : (existing as { domain?: unknown } | undefined)?.domain;
      if (!docInScope(scope, domain)) return 'The domain must be one you manage.';
      if (c === 'o365.sigRules' && incoming.templateId !== undefined) {
        const tpl = await db.getDoc<db.Doc & { domain?: unknown }>('o365.sigTemplates', String(incoming.templateId));
        if (!tpl || !docInScope(scope, tpl.domain)) return 'That signature belongs to a domain you do not manage.';
      }
    }
    return undefined;
  };

  r.get('/c/:c', wrap(async (req, res) => {
    const rl = rule(req, res);
    if (!rl) return;
    if (!rl.read(me(req))) return forbid(res);
    const rows = await db.listDocs(String(req.params.c));
    const c = String(req.params.c);
    const visible = scopeOf(me(req)) || c === TASKS ? rows.filter((d) => sigVisible(me(req), c, d) && !privateTask(c, d)) : rows;
    res.json(visible.map((d) => redact(String(req.params.c), d, me(req))));
  }));

  r.get('/c/:c/:id', wrap(async (req, res) => {
    const rl = rule(req, res);
    if (!rl) return;
    if (!rl.read(me(req))) return forbid(res);
    const doc = await db.getDoc(String(req.params.c), String(req.params.id));
    if (!doc || privateTask(String(req.params.c), doc)) return res.status(404).json({ error: 'not_found' });
    if (!sigVisible(me(req), String(req.params.c), doc)) return forbid(res);
    res.json(redact(String(req.params.c), doc, me(req)));
  }));

  r.post('/c/:c', wrap(async (req, res) => {
    const rl = rule(req, res);
    if (!rl) return;
    if (!rl.write(me(req))) return forbid(res);
    if (String(req.params.c) === 'acc.pos') return forbid(res); // created by the server (/pos/process) from a received document
    const body = { ...(req.body ?? {}) } as Record<string, unknown>;
    for (const f of SERVER_OWNED[String(req.params.c)] ?? []) delete body[f];
    if (RESERVED_IDS.has(String(body.id ?? '').toLowerCase())) return res.status(400).json({ error: 'reserved id' });
    body.id = body.id ?? uid('');
    stripSalary(String(req.params.c), body, me(req), true);
    const sigRefusal = await sigWriteRefusal(me(req), String(req.params.c), body);
    if (sigRefusal) return res.status(403).json({ error: sigRefusal });
    const menuRefusal = guardMenuLayout(String(req.params.c), String(body.id), body, me(req));
    if (menuRefusal) return res.status(menuRefusal.status).json({ error: menuRefusal.error });
    if (String(req.params.c) === ACCOUNTS) {
      const refused = await refuseAccountWrite(String(body.id), body);
      if (refused) return res.status(refused.status).json({ error: refused.error });
    }
    const guarded = await guardAny(String(req.params.c), body, me(req));
    if ('status' in guarded) return res.status(guarded.status).json({ error: guarded.error });
    const doc = { ...guarded.doc, id: body.id } as db.Doc;
    try {
      await db.insertDoc(String(req.params.c), doc);
    } catch (e) {
      const conflict = e as { code?: string; constraint?: string };
      if (conflict.code === '23505') return res.status(409).json({ error: conflict.constraint === db.BC_NUMBER_INDEX ? numberTaken() : 'duplicate id' });
      throw e;
    }
    if (String(req.params.c) === TASKS) await afterTask(undefined, doc as unknown as Task, me(req).user.id);
    broadcast(String(req.params.c));
    res.status(201).json(redact(String(req.params.c), doc, me(req)));
  }));

  r.patch('/c/:c/:id', wrap(async (req, res) => {
    const rl = rule(req, res);
    if (!rl) return;
    if (!rl.write(me(req))) return forbid(res);
    const patch = { ...(req.body ?? {}) } as Record<string, unknown>;
    delete patch.id; // the document's identity never changes
    stripSalary(String(req.params.c), patch, me(req), false);
    const menuRefusal = guardMenuLayout(String(req.params.c), String(req.params.id), patch, me(req));
    if (menuRefusal) return res.status(menuRefusal.status).json({ error: menuRefusal.error });
    for (const f of SERVER_OWNED[String(req.params.c)] ?? []) delete patch[f];
    const sigPatchRefusal = await sigWriteRefusal(me(req), String(req.params.c), patch, await db.getDoc(String(req.params.c), String(req.params.id)));
    if (sigPatchRefusal) return res.status(403).json({ error: sigPatchRefusal });
    let toApply = patch;
    if (String(req.params.c) in TOOLS_SCHEMAS || String(req.params.c) in RH_SCHEMAS || isPmCollection(String(req.params.c)) || isAlignCollection(String(req.params.c))) {
      const existing = await db.getDoc<Record<string, unknown> & db.Doc>(String(req.params.c), String(req.params.id));
      if (!existing || privateTask(String(req.params.c), existing)) return res.status(404).json({ error: 'not_found' });
      const guarded = await guardAny(String(req.params.c), patch, me(req), existing);
      if ('status' in guarded) return res.status(guarded.status).json({ error: guarded.error });
      if (String(req.params.c) === TASKS) {
        // Same trace, notifications and recurrence as everywhere else a task is changed.
        const saved = await changeTask(existing as unknown as Task, guarded.doc as Partial<Task>, me(req).user.id);
        return saved ? res.json(redact(TASKS, saved, me(req))) : res.status(404).json({ error: 'not_found' });
      }
      toApply = guarded.doc;
    }
    if (String(req.params.c) === ACCOUNTS) {
      const existing = await db.getDoc<Account>(ACCOUNTS, String(req.params.id));
      if (!existing) return res.status(404).json({ error: 'not_found' });
      const refused = await refuseAccountWrite(existing.id, patch, existing);
      if (refused) return res.status(refused.status).json({ error: refused.error });
    }
    if (String(req.params.c) === 'est.estimates' && 'clientId' in patch) {
      // The estimator picked another client: the link confirmed in the account review no longer describes it.
      const existing = await db.getDoc<db.Doc & { clientId?: string; accountLink?: unknown }>('est.estimates', String(req.params.id));
      if (existing?.accountLink && (existing.clientId ?? null) !== (patch.clientId ?? null)) toApply = { ...patch, accountLink: null };
    }
    const requestBefore = String(req.params.c) === 'sales.requests' ? await db.getDoc<SalesRequest>('sales.requests', String(req.params.id)) : undefined;
    const doc = await db.updateDoc(String(req.params.c), String(req.params.id), toApply);
    if (!doc) return res.status(404).json({ error: 'not_found' });
    if (requestBefore) logRequestChange(requestBefore, doc as unknown as SalesRequest, me(req).user.id);
    broadcast(String(req.params.c));
    res.json(redact(String(req.params.c), doc, me(req)));
  }));

  r.delete('/c/:c/:id', wrap(async (req, res) => {
    const rl = rule(req, res);
    if (!rl) return;
    if (!rl.write(me(req))) return forbid(res);
    // Requests, estimates and production files point to it for good.
    if (String(req.params.c) === ACCOUNTS) return res.status(409).json({ error: 'Un compte s’archive, il ne se supprime pas. / An account is archived, never deleted.' });
    const sigDeleteRefusal = await sigWriteRefusal(me(req), String(req.params.c), null, await db.getDoc(String(req.params.c), String(req.params.id)));
    if (sigDeleteRefusal) return res.status(403).json({ error: sigDeleteRefusal });
    const menuRefusal = guardMenuLayout(String(req.params.c), String(req.params.id), null, me(req));
    if (menuRefusal) return res.status(menuRefusal.status).json({ error: menuRefusal.error });
    if (isPmCollection(String(req.params.c))) {
      const refused = await guardPmDelete(String(req.params.c), String(req.params.id), me(req));
      if (refused) return res.status(refused.status).json({ error: refused.error });
    }
    if (isAlignCollection(String(req.params.c))) {
      const refused = await guardAlignDelete(String(req.params.c), String(req.params.id), me(req));
      if (refused) return res.status(refused.status).json({ error: refused.error });
      // The document and its links go together (one transaction).
      for (const col of await deleteAlign(String(req.params.c), String(req.params.id))) broadcast(col);
      return res.status(204).end();
    }
    if (String(req.params.c) === 'tools.huddleEntries') {
      const existing = await db.getDoc<Record<string, unknown> & db.Doc>('tools.huddleEntries', String(req.params.id));
      if (existing) {
        const guarded = await guardTools('tools.huddleEntries', {}, me(req), existing);
        if ('status' in guarded) return res.status(guarded.status).json({ error: guarded.error });
      }
    }
    if (String(req.params.c) === 'tools.huddles') {
      const h = await db.getDoc<{ ownerId?: string | null }>('tools.huddles', String(req.params.id));
      if (h?.ownerId && h.ownerId !== me(req).user.id && !me(req).can('*')) return res.status(403).json({ error: 'Only the huddle owner can delete the huddle.' });
      // The history goes with it, in one place: a person who may not delete the huddle cannot half-delete it either.
      const hid = String(req.params.id);
      for (const [col, key] of [['tools.huddleItems', 'huddleId'], ['tools.huddleEntries', 'huddleId'], ['tools.tasks', 'huddleId']] as const) {
        for (const d of await db.listDocs<db.Doc & Record<string, unknown>>(col)) if (d[key] === hid) await db.removeDoc(col, d.id);
        broadcast(col);
      }
    }
    await db.removeDoc(String(req.params.c), String(req.params.id));
    if (String(req.params.c) === 'sales.requests') await db.removeDoc(DEALS, String(req.params.id)); // its amounts go with it
    broadcast(String(req.params.c));
    res.status(204).end();
  }));

  /**
   * Collections that hold people's work (estimates, production files, purchases, sales, people). The app never replaces them in
   * bulk: a bulk replace of one of these needs the explicit header below, so a stray call cannot wipe them.
   */
  const WORK_COLLECTIONS = new Set(['est.estimates', 'est.items', 'est.clients', 'wo.orders', 'pur.orders', 'pur.requisitions', 'pur.planning', 'pur.suppliers', 'pur.rfqs', 'pur.invoices', 'pur.prices', 'sales.quotes', 'sales.requests', 'sales.customerContacts', 'rh.employees', 'dev.nonconformities', 'users', 'groups', 'audit']);

  /** Bulk replace (data import). Super administrators only. */
  r.put('/c/:c', wrap(async (req, res) => {
    const rl = rule(req, res);
    if (!rl) return;
    if (!me(req).can('*') || !Array.isArray(req.body)) return forbid(res);
    if (WORK_COLLECTIONS.has(String(req.params.c)) && req.get('x-confirm-replace') !== String(req.params.c)) {
      console.warn(`[api] refused a bulk replace of ${String(req.params.c)} (${(req.body as unknown[]).length} documents)`);
      return res.status(409).json({ error: 'bulk_replace_refused' });
    }
    // Align data is validated document by document; its bulk path is the KPI import (/align/import-kpi).
    if (isAlignCollection(String(req.params.c))) return forbid(res);
    // Accounts and quotes already sent to customers are never replaced as a whole, not even by an administrator.
    if ([ACCOUNTS, 'sales.quotes', TASKS].includes(String(req.params.c))) return forbid(res);
    await db.replaceAll(String(req.params.c), req.body as db.Doc[]);
    broadcast(String(req.params.c));
    res.status(204).end();
  }));

  /* unknown API route */
  r.use((_req, res) => res.status(404).json({ error: 'not_found' }));

  /* errors */
  r.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      console.warn(`[api] ${err.status} ${err.message}`);
      // Upstream 401/403 (Microsoft) must not look like an expired Imago session.
      const status = err.status === 401 || err.status === 403 || err.status < 400 || err.status >= 600 ? 502 : err.status;
      return res.status(status).json({ error: err.message });
    }
    // An unreadable or oversized request body: never log it, it may hold a password or a key.
    const parse = err as { type?: unknown; status?: unknown } | null;
    if (typeof parse?.type === 'string' && typeof parse.status === 'number' && parse.status >= 400 && parse.status < 500) {
      console.warn(`[api] ${parse.status} ${parse.type}`);
      return res.status(parse.status).json({ error: 'invalid request' });
    }
    console.error('[api]', err);
    res.status(500).json({ error: 'server error' });
  });

  return r;
}

