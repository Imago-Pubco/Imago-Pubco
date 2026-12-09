/**
 * E-mail signature manager (Gestion O365): the server side.
 *
 *  - The Outlook add-in (public/addin) asks POST /api/sig/resolve for the signature of whoever is writing.
 *    The caller proves who they are with the Office single sign-on token (a Microsoft Entra access token), which is
 *    verified here (signature, audience, issuer, expiry). Only a tenant registered in the module is served.
 *  - Templates and assignment rules live in the o365.sig* collections and are resolved with the same code the editor uses.
 *  - Images used by signatures are stored as files and served publicly (they must load in the recipient's mail client).
 *  - The add-in manifest is generated here so it always carries this server's address.
 */
import { createPublicKey, randomBytes, verify as cryptoVerify } from 'node:crypto';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type { O365Tenant } from '../src/modules/o365/types.ts';
import { renderSignature, mergeProfile, toProfile, IMAGE_PATH } from '../src/modules/o365/signatures/render.ts';
import { SIG_VARIABLES } from '../src/modules/o365/signatures/types.ts';
import type { User } from '../src/data/types.ts';
import { domainOf, pickChoices, pickTemplate, type ComposeKind } from '../src/modules/o365/signatures/resolve.ts';
import type { SigProfile, SigRule, SigSettings, SigTemplate } from '../src/modules/o365/signatures/types.ts';
import { config } from './config.ts';
import { sanitizeSigHtml } from './sigSanitize.ts';
import * as db from './db.ts';
import * as o365 from './o365.ts';
import { HttpError } from './ms.ts';

type Tenant = O365Tenant & { id: string };

/** Fixed id of the add-in: it must never change, or Microsoft 365 treats a new manifest as a different app. */
export const ADDIN_ID = '6f1d4c1e-8f6a-4b0e-9a57-3b2c5d7e9a41';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ---------- Microsoft token validation ---------- */

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
}

let jwks: { keys: Jwk[]; at: number } | undefined;

async function signingKey(kid: string) {
  const find = () => jwks?.keys.find((k) => k.kid === kid);
  if (!jwks || Date.now() - jwks.at > 24 * 3600_000 || !find()) {
    // An unknown kid triggers one refresh, at most every minute (keys rotate; a flood of bad tokens must not hammer Microsoft).
    if (!jwks || Date.now() - jwks.at > 60_000) {
      const res = await fetch('https://login.microsoftonline.com/common/discovery/v2.0/keys');
      if (!res.ok) throw new HttpError(503, 'Cannot reach Microsoft to check the sign-in.');
      jwks = { keys: ((await res.json()) as { keys: Jwk[] }).keys, at: Date.now() };
    }
  }
  const jwk = find();
  if (!jwk) throw new HttpError(401, 'Unknown signing key.');
  return createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: 'jwk' });
}

export interface TokenClaims {
  tid: string;
  oid: string;
  upn: string;
}

/** The audiences this server accepts: the app registration's id, and its Application ID URI on this host. */
export function acceptedAudiences(): string[] {
  const id = config.o365.clientId;
  const out = [id, id.toLowerCase()];
  try {
    if (config.appUrl) out.push(`api://${new URL(config.appUrl).host}/${id}`);
  } catch {
    /* APP_URL is checked elsewhere */
  }
  return out;
}

/** Verifies an Office SSO token (RS256, audience, issuer, expiry, scope) and returns who it is for. */
export async function verifyEntraToken(token: string): Promise<TokenClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new HttpError(401, 'Invalid token.');
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(401, 'Invalid token.');
  }
  if (header.alg !== 'RS256' || !header.kid) throw new HttpError(401, 'Invalid token.');
  const key = await signingKey(header.kid);
  const ok = cryptoVerify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new HttpError(401, 'Invalid token signature.');

  const nowS = Date.now() / 1000;
  const tid = String(claims.tid ?? '').toLowerCase();
  const oid = String(claims.oid ?? '').toLowerCase();
  if (typeof claims.exp !== 'number' || claims.exp < nowS - 60) throw new HttpError(401, 'Token expired.');
  if (typeof claims.nbf === 'number' && claims.nbf > nowS + 60) throw new HttpError(401, 'Token not valid yet.');
  if (!GUID.test(tid) || !GUID.test(oid)) throw new HttpError(401, 'Invalid token.');
  if (!acceptedAudiences().includes(String(claims.aud ?? ''))) throw new HttpError(401, 'Token is not for this application.');
  const iss = String(claims.iss ?? '').toLowerCase();
  if (iss !== `https://login.microsoftonline.com/${tid}/v2.0` && iss !== `https://sts.windows.net/${tid}/`) throw new HttpError(401, 'Invalid token issuer.');
  const scopes = String(claims.scp ?? '').split(' ');
  if (!scopes.includes('access_as_user')) throw new HttpError(401, 'Token does not carry the access_as_user permission.');
  return { tid, oid, upn: String(claims.preferred_username ?? claims.upn ?? '') };
}

/* ---------- Which tenant, which person ---------- */

async function tenantsOf(): Promise<Tenant[]> {
  return db.listDocs<Tenant>('o365.tenants');
}

/** The registered tenant whose Entra id is `guid`. */
async function tenantByGuid(guid: string): Promise<Tenant | undefined> {
  for (const t of await tenantsOf()) {
    if (GUID.test(t.tenantId) ? t.tenantId.toLowerCase() === guid : (await o365.tenantIdentity(t.tenantId).catch(() => undefined))?.guid === guid) return t;
  }
  return undefined;
}

/** The registered tenant that owns an e-mail domain. */
async function tenantByDomain(domain: string): Promise<Tenant | undefined> {
  for (const t of await tenantsOf()) {
    if ((await o365.tenantIdentity(t.tenantId).catch(() => undefined))?.domains.includes(domain)) return t;
  }
  return undefined;
}

interface Person {
  user: Awaited<ReturnType<typeof o365.getUser>>;
  groupIds: string[];
  groupsError?: string;
}

const people = new Map<string, Person & { at: number }>();

/** The directory profile and group memberships of a person; cached 5 minutes. `fresh` skips the cache (admin tests). */
async function person(tenant: Tenant, id: string, fresh = false): Promise<Person> {
  const key = `${tenant.id}|${id}`;
  const hit = people.get(key);
  if (!fresh && hit && Date.now() - hit.at < 300_000) return hit;
  const user = await o365.getUser(tenant.tenantId, id);
  let groupIds: string[] = [];
  let groupsError: string | undefined;
  try {
    groupIds = await o365.userGroupIds(tenant.tenantId, user.id);
  } catch (e) {
    // Without the group permission only "everyone", "user" and "department" rules can match.
    groupsError = e instanceof Error ? e.message : String(e);
  }
  const out = { user, groupIds, groupsError, at: Date.now() };
  people.set(key, out);
  if (people.size > 2000) people.delete(people.keys().next().value as string);
  return out;
}

/* ---------- The person's own (Imago) profile values ---------- */

const LOCAL = 'o365.sigLocal';

interface LocalDoc {
  id: string; // the Imago user's id
  fields: Partial<SigProfile>;
  updatedAt: string;
}

/** Keeps only the known placeholders, as short trimmed text. */
export function cleanLocal(body: unknown): Partial<SigProfile> {
  const src = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const out: Partial<SigProfile> = {};
  for (const { key } of SIG_VARIABLES) {
    const v = typeof src[key] === 'string' ? (src[key] as string).trim().slice(0, 200) : '';
    if (v) out[key] = v;
  }
  return out;
}

const mailKey = (s: string | undefined | null) => (s ?? '').trim().toLowerCase();

/** The Imago account that owns a Microsoft 365 address (by e-mail), if there is one. */
async function imagoUserByMail(...addresses: (string | undefined)[]): Promise<User | undefined> {
  const wanted = new Set(addresses.map(mailKey).filter(Boolean));
  return (await db.listDocs<User>('users')).find((u) => u.active && wanted.has(mailKey(u.email)));
}

/** What the person typed in their Imago profile, found through their Microsoft 365 address. */
async function localFor(mail: string, upn: string): Promise<Partial<SigProfile> | undefined> {
  const iu = await imagoUserByMail(mail, upn);
  return iu ? (await db.getDoc<LocalDoc>(LOCAL, iu.id))?.fields : undefined;
}

/** For the template editor's preview: Imago profile values by e-mail address. */
export async function localByEmail(): Promise<Record<string, Partial<SigProfile>>> {
  const [users, docs] = await Promise.all([db.listDocs<User>('users'), db.listDocs<LocalDoc>(LOCAL)]);
  const byId = new Map(docs.map((d) => [d.id, d.fields]));
  const out: Record<string, Partial<SigProfile>> = {};
  for (const u of users) if (u.active && u.email && byId.has(u.id)) out[mailKey(u.email)] = byId.get(u.id)!;
  return out;
}

/** "My profile": my own values, and what Microsoft 365 holds for the same address (when it is found). */
export async function myProfile(user: User): Promise<{ email: string; local: Partial<SigProfile>; o365: SigProfile | null; tenant: string | null }> {
  const local = (await db.getDoc<LocalDoc>(LOCAL, user.id))?.fields ?? {};
  let found: { profile: SigProfile; tenant: string } | undefined;
  if (config.o365.enabled && user.email) {
    for (const t of await tenantsOf()) {
      try {
        found = { profile: toProfile(await o365.getUser(t.tenantId, user.email.trim().toLowerCase())), tenant: t.name };
        break;
      } catch {
        /* not in this tenant */
      }
    }
  }
  return { email: user.email, local, o365: found?.profile ?? null, tenant: found?.tenant ?? null };
}

export async function saveMyProfile(user: User, body: unknown): Promise<Partial<SigProfile>> {
  const fields = cleanLocal(body);
  const doc: LocalDoc = { id: user.id, fields, updatedAt: new Date().toISOString() };
  if (await db.getDoc(LOCAL, user.id)) await db.pool.query('update docs set data = $3::jsonb, updated_at = now() where collection = $1 and id = $2', [LOCAL, user.id, doc]);
  else await db.insertDoc(LOCAL, doc);
  people.clear();
  return fields;
}

/* ---------- Building a signature ---------- */

export interface BuiltSignature {
  html: string | null;
  templateName: string | null;
  ruleId: string | null;
  groupsError?: string;
  /** Everything this person may pick from (automatic one first), when asked for. */
  choices?: { id: string; name: string; auto: boolean; html: string }[];
}

export async function buildSignature(tenant: Tenant, p: Person, kind: ComposeKind, baseUrl: string, withChoices = false): Promise<BuiltSignature> {
  const [templates, rules] = await Promise.all([db.listDocs<SigTemplate>('o365.sigTemplates'), db.listDocs<SigRule>('o365.sigRules')]);
  const hit = pickTemplate(
    { id: p.user.id, department: p.user.department, groupIds: p.groupIds },
    kind,
    rules.filter((r) => r.tenant === tenant.id),
    templates.filter((t) => t.tenant === tenant.id),
  );
  const who = { id: p.user.id, department: p.user.department, groupIds: p.groupIds, domains: [domainOf(p.user.mail), domainOf(p.user.userPrincipalName)].filter(Boolean) };
  const mine = rules.filter((r) => r.tenant === tenant.id);
  const tpls = templates.filter((t) => t.tenant === tenant.id);
  const local = await localFor(p.user.mail, p.user.userPrincipalName);
  const render = (tpl: SigTemplate) => {
    const d = tpl.design;
    const usesLocal = d.source && d.source !== 'o365' ? true : Object.values(d.fieldSource ?? {}).some((s) => s !== 'o365');
    const profile = usesLocal ? mergeProfile(toProfile(p.user), local, d) : toProfile(p.user);
    return renderSignature(d, profile, { baseUrl, sanitize: sanitizeSigHtml });
  };
  const choices = withChoices ? pickChoices(who, kind, mine, tpls).map((c) => ({ id: c.template.id, name: c.template.name, auto: c.auto, html: render(c.template) })) : undefined;
  if (!hit) return { html: null, templateName: null, ruleId: null, groupsError: p.groupsError, choices };
  return { html: render(hit.template), templateName: hit.template.name, ruleId: hit.rule.id, groupsError: p.groupsError, choices };
}

/** Admin test: what would this person get, right now, from the real pipeline. */
export async function previewFor(tenant: Tenant, userId: string, kind: ComposeKind, baseUrl: string) {
  if (!GUID.test(userId)) throw new HttpError(400, 'Invalid user.');
  return buildSignature(tenant, await person(tenant, userId, true), kind, baseUrl);
}

/* ---------- The add-in's endpoint (public: it authenticates with the Microsoft token) ---------- */

const hits = new Map<string, number[]>();
const tooMany = (ip: string) => {
  const list = (hits.get(ip) ?? []).filter((t) => Date.now() - t < 60_000);
  list.push(Date.now());
  hits.set(ip, list);
  if (hits.size > 5000) hits.delete(hits.keys().next().value as string);
  return list.length > 90;
};

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) =>
    fn(req, res).catch(next);

export function sigPublicRouter(baseUrl: (req: Request) => string) {
  const r = express.Router();
  r.post(
    '/resolve',
    wrap(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (tooMany(req.ip ?? '')) return res.status(429).json({ error: 'too_many_requests' });
      if (!config.o365.enabled) return res.status(503).json({ error: 'not_configured' });
      const kind: ComposeKind = req.body?.kind === 'reply' ? 'reply' : 'new';
      const bearer = /^Bearer (.+)$/i.exec(req.get('Authorization') ?? '')?.[1];

      let tenant: Tenant | undefined;
      let who: string;
      if (bearer) {
        const claims = await verifyEntraToken(bearer);
        tenant = await tenantByGuid(claims.tid);
        who = claims.oid;
      } else {
        // Without a token the caller only claims an address; allowed only if the tenant's administrator turned that on.
        const email = String(req.body?.email ?? '').trim().toLowerCase();
        const domain = /^[^\s@]+@([^\s@]+)$/.exec(email)?.[1];
        if (!domain) return res.status(401).json({ error: 'unauthenticated' });
        tenant = await tenantByDomain(domain);
        const settings = tenant ? await db.getDoc<SigSettings>('o365.sigSettings', tenant.id) : undefined;
        if (!tenant || !settings?.allowUnauthenticated) return res.status(401).json({ error: 'unauthenticated' });
        who = email;
      }
      if (!tenant) return res.status(403).json({ error: 'unknown_tenant' });
      // A shared mailbox: the signature is the mailbox's own, not the signed-in delegate's. Only with a verified token,
      // and only for an address of the same tenant (the directory lookup fails otherwise).
      const mailbox = String(req.body?.mailbox ?? '').trim().toLowerCase();
      if (bearer && /^[^\s@]+@[^\s@]+$/.test(mailbox) && mailbox.length <= 254) who = mailbox;
      let out: BuiltSignature;
      try {
        out = await buildSignature(tenant, await person(tenant, who), kind, baseUrl(req), req.body?.list === true);
      } catch (e) {
        if (e instanceof HttpError && e.status === 404) return res.status(404).json({ error: 'unknown_user' });
        throw e;
      }
      res.json({ html: out.html, name: out.templateName, choices: out.choices });
    }),
  );
  return r;
}

/* ---------- Images ---------- */

const MAX_IMAGE = 1.5 * 1024 * 1024;
const MAGIC: { type: string; test: (b: Buffer) => boolean }[] = [
  { type: 'image/png', test: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 },
  { type: 'image/jpeg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/gif', test: (b) => b.length > 6 && b.subarray(0, 4).toString('latin1') === 'GIF8' },
];

/** Stores an uploaded logo or banner (PNG, JPEG or GIF) and returns its public path. */
export async function saveSignatureImage(name: unknown, data: unknown): Promise<{ url: string }> {
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(data) || data.length > MAX_IMAGE * 1.4) throw new HttpError(400, 'Invalid image (PNG, JPEG or GIF, 1.5 MB at most).');
  const buf = Buffer.from(data, 'base64');
  if (buf.length > MAX_IMAGE) throw new HttpError(400, 'The image is larger than 1.5 MB.');
  const type = MAGIC.find((m) => m.test(buf))?.type;
  if (!type) throw new HttpError(400, 'Only PNG, JPEG and GIF images are accepted.');
  const id = 'sigimg_' + randomBytes(8).toString('hex');
  await db.saveFile(id, String(name ?? 'image').slice(0, 120), type, buf);
  return { url: IMAGE_PATH + id };
}

/** GET /sig-img/:id — public, images only, unguessable ids. */
export const serveSignatureImage: RequestHandler = wrap(async (req, res) => {
  const id = String(req.params.id);
  if (!/^sigimg_[0-9a-f]{16}$/.test(id)) return void res.status(404).end();
  const f = await db.getFile(id);
  if (!f || !/^image\/(png|jpeg|gif)$/.test(f.contentType)) return void res.status(404).end();
  res.setHeader('Content-Type', f.contentType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(f.data);
});

/* ---------- Add-in manifest ---------- */

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface AddinInfo {
  appUrl: string;
  manifestUrl: string;
  clientId: string;
  appIdUri: string;
  scopeUri: string;
  /** Things to fix before the add-in can work. */
  issues: string[];
}

export function addinInfo(): AddinInfo {
  const issues: string[] = [];
  let host = '';
  try {
    const u = new URL(config.appUrl);
    host = u.host;
    if (u.protocol !== 'https:') issues.push('APP_URL must be an https:// address: Outlook refuses add-ins served over plain HTTP.');
  } catch {
    issues.push('APP_URL is not set in .env (the public https address of this portal).');
  }
  if (!config.o365.enabled) issues.push('O365_CLIENT_ID / O365_CLIENT_SECRET are not set in .env.');
  const appIdUri = host && config.o365.clientId ? `api://${host}/${config.o365.clientId}` : '';
  return {
    appUrl: config.appUrl,
    manifestUrl: config.appUrl ? `${config.appUrl.replace(/\/$/, '')}/addin/manifest.xml` : '',
    clientId: config.o365.clientId,
    appIdUri,
    scopeUri: appIdUri ? `${appIdUri}/access_as_user` : '',
    issues,
  };
}

/** GET /addin/manifest.xml */
export const serveManifest: RequestHandler = (_req, res) => {
  const info = addinInfo();
  if (info.issues.length) return void res.status(503).type('text/plain').send(`The add-in is not ready:\n- ${info.issues.join('\n- ')}`);
  const base = info.appUrl.replace(/\/$/, '');
  const u = (p: string) => xml(`${base}/addin/${p}`);
  const sso = info.clientId
    ? `
      <WebApplicationInfo>
        <Id>${xml(info.clientId)}</Id>
        <Resource>${xml(info.appIdUri)}</Resource>
        <Scopes>
          <Scope>profile</Scope>
        </Scopes>
      </WebApplicationInfo>`
    : '';
  res.setHeader('Cache-Control', 'no-cache');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0"
  xmlns:mailappor="http://schemas.microsoft.com/office/mailappversionoverrides/1.0"
  xsi:type="MailApp">
  <Id>${ADDIN_ID}</Id>
  <Version>1.1.0.0</Version>
  <ProviderName>Imago</ProviderName>
  <DefaultLocale>fr-CA</DefaultLocale>
  <DisplayName DefaultValue="Signatures Imago"/>
  <Description DefaultValue="Ajoute automatiquement la signature de courriel de l'organisation aux nouveaux messages et aux réponses."/>
  <IconUrl DefaultValue="${u('icon-64.png')}"/>
  <HighResolutionIconUrl DefaultValue="${u('icon-128.png')}"/>
  <SupportUrl DefaultValue="${xml(base)}"/>
  <AppDomains>
    <AppDomain>${xml(base)}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Mailbox"/>
  </Hosts>
  <Requirements>
    <Sets>
      <Set Name="Mailbox" MinVersion="1.5"/>
    </Sets>
  </Requirements>
  <FormSettings>
    <Form xsi:type="ItemRead">
      <DesktopSettings>
        <SourceLocation DefaultValue="${u('taskpane.html')}"/>
        <RequestedHeight>250</RequestedHeight>
      </DesktopSettings>
    </Form>
  </FormSettings>
  <Permissions>ReadWriteItem</Permissions>
  <Rule xsi:type="RuleCollection" Mode="Or">
    <Rule xsi:type="ItemIs" ItemType="Message" FormType="Edit"/>
  </Rule>
  <DisableEntityHighlighting>false</DisableEntityHighlighting>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/mailappversionoverrides" xsi:type="VersionOverridesV1_0">
    <VersionOverrides xmlns="http://schemas.microsoft.com/office/mailappversionoverrides/1.1" xsi:type="VersionOverridesV1_1">
      <Requirements>
        <bt:Sets DefaultMinVersion="1.5">
          <bt:Set Name="Mailbox"/>
        </bt:Sets>
      </Requirements>
      <Hosts>
        <Host xsi:type="MailHost">
          <Runtimes>
            <Runtime resid="WebViewRuntime.Url">
              <Override type="javascript" resid="JSRuntime.Url"/>
            </Runtime>
          </Runtimes>
          <DesktopFormFactor>
            <SupportsSharedFolders>true</SupportsSharedFolders>
            <FunctionFile resid="Commands.Url"/>
            <ExtensionPoint xsi:type="LaunchEvent">
              <LaunchEvents>
                <LaunchEvent Type="OnNewMessageCompose" FunctionName="onNewMessageCompose"/>
              </LaunchEvents>
              <SourceLocation resid="WebViewRuntime.Url"/>
            </ExtensionPoint>
            <ExtensionPoint xsi:type="MessageComposeCommandSurface">
              <OfficeTab id="TabDefault">
                <Group id="imagoSignatureGroup">
                  <Label resid="Group.Label"/>
                  <Control xsi:type="Button" id="imagoInsertSignature">
                    <Label resid="Insert.Label"/>
                    <Supertip>
                      <Title resid="Insert.Label"/>
                      <Description resid="Insert.Tip"/>
                    </Supertip>
                    <Icon>
                      <bt:Image size="16" resid="Icon.16"/>
                      <bt:Image size="32" resid="Icon.32"/>
                      <bt:Image size="80" resid="Icon.80"/>
                    </Icon>
                    <Action xsi:type="ExecuteFunction">
                      <FunctionName>insertSignature</FunctionName>
                    </Action>
                  </Control>
                  <Control xsi:type="Button" id="imagoChooseSignature">
                    <Label resid="Choose.Label"/>
                    <Supertip>
                      <Title resid="Choose.Label"/>
                      <Description resid="Choose.Tip"/>
                    </Supertip>
                    <Icon>
                      <bt:Image size="16" resid="Icon.16"/>
                      <bt:Image size="32" resid="Icon.32"/>
                      <bt:Image size="80" resid="Icon.80"/>
                    </Icon>
                    <Action xsi:type="ShowTaskpane">
                      <SourceLocation resid="Taskpane.Url"/>
                    </Action>
                  </Control>
                </Group>
              </OfficeTab>
            </ExtensionPoint>
          </DesktopFormFactor>
          <!-- Outlook on Android and iOS (4.2352.0 or later): same event, same page. -->
          <MobileFormFactor>
            <ExtensionPoint xsi:type="LaunchEvent">
              <LaunchEvents>
                <LaunchEvent Type="OnNewMessageCompose" FunctionName="onNewMessageCompose"/>
              </LaunchEvents>
              <SourceLocation resid="WebViewRuntime.Url"/>
            </ExtensionPoint>
          </MobileFormFactor>
        </Host>
      </Hosts>
      <Resources>
        <bt:Images>
          <bt:Image id="Icon.16" DefaultValue="${u('icon-16.png')}"/>
          <bt:Image id="Icon.32" DefaultValue="${u('icon-32.png')}"/>
          <bt:Image id="Icon.80" DefaultValue="${u('icon-80.png')}"/>
        </bt:Images>
        <bt:Urls>
          <bt:Url id="Taskpane.Url" DefaultValue="${u('taskpane.html')}"/>
          <bt:Url id="Commands.Url" DefaultValue="${u('commands.html')}"/>
          <bt:Url id="WebViewRuntime.Url" DefaultValue="${u('commands.html')}"/>
          <bt:Url id="JSRuntime.Url" DefaultValue="${u('commands.js')}"/>
        </bt:Urls>
        <bt:ShortStrings>
          <bt:String id="Group.Label" DefaultValue="Signature"/>
          <bt:String id="Insert.Label" DefaultValue="Insérer la signature"/>
          <bt:String id="Choose.Label" DefaultValue="Choisir une signature"/>
        </bt:ShortStrings>
        <bt:LongStrings>
          <bt:String id="Insert.Tip" DefaultValue="Insère la signature de l'organisation dans ce message."/>
          <bt:String id="Choose.Tip" DefaultValue="Choisir parmi les signatures qui vous sont offertes."/>
        </bt:LongStrings>
      </Resources>${sso}
    </VersionOverrides>
  </VersionOverrides>
</OfficeApp>
`);
};

/**
 * GET /addin/commands.js — the static add-in script with this server's address in front of it, because the
 * lightweight JavaScript runtime used by Outlook on Windows has no page address to call back.
 */
export function serveCommands(file: string): RequestHandler {
  return wrap(async (_req, res) => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(file, 'utf8');
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/javascript').send(`self.__IMAGO_ORIGIN__ = ${JSON.stringify(config.appUrl.replace(/\/$/, ''))};\n${src}`);
  });
}

/** CORS for the add-in endpoint only: it is called with a bearer token (never cookies), possibly from a runtime with no origin. */
export const sigCors: RequestHandler = (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Imago');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '600');
  if (req.method === 'OPTIONS') return void res.status(204).end();
  next();
};
