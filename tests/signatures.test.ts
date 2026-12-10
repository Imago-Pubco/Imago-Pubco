import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { renderSignature, toProfile } from '../src/modules/o365/signatures/render.ts';
import { addressesInScope, cleanDomains, docInScope, personInScope } from '../server/o365Scope.ts';
import { pickChoices, pickTemplate, ruleMatches } from '../src/modules/o365/signatures/resolve.ts';
import { PRESETS, SAMPLE_PROFILE } from '../src/modules/o365/signatures/defaults.ts';
import type { SigRule, SigTemplate } from '../src/modules/o365/signatures/types.ts';

const profile = toProfile(SAMPLE_PROFILE);

test('render: fills variables, links phones and mail, drops empty lines', () => {
  const html = renderSignature(PRESETS[0].design(), { ...profile, mobilePhone: '' });
  assert.match(html, /Marie Tremblay/);
  assert.match(html, /href="tel:4185550100"/);
  assert.match(html, /href="mailto:marie\.tremblay@exemple\.ca"/);
  assert.doesNotMatch(html, /tel:undefined|\{\{/);
  // the mobile line is gone entirely, not an empty row with an icon
  assert.equal((html.match(/width="20"/g) ?? []).length, 2);
});

test('render: escapes HTML in directory data and refuses script links', () => {
  const d = PRESETS[1].design();
  const social = d.right.find((b) => b.type === 'social');
  if (social?.type === 'social') social.items = [{ network: 'web', url: 'javascript:alert(1)' }, { network: 'linkedin', url: 'linkedin.com/in/x' }];
  const html = renderSignature(d, { ...profile, displayName: '<img src=x onerror=alert(1)>' });
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /javascript:/i);
  assert.match(html, /href="https:\/\/linkedin\.com\/in\/x"/);
});

test('render: images only from this server or https, dated banners respect their dates', () => {
  const d = PRESETS[1].design();
  const img = d.left[0];
  if (img.type !== 'image') throw new Error('expected image');
  img.src = '/sig-img/sigimg_0123456789abcdef';
  assert.match(renderSignature(d, profile, { baseUrl: 'https://hub.example/' }), /src="https:\/\/hub\.example\/sig-img\/sigimg_0123456789abcdef"/);
  img.src = 'http://evil.example/x.png';
  assert.doesNotMatch(renderSignature(d, profile, { baseUrl: 'https://hub.example' }), /evil\.example/);
  img.src = '/sig-img/sigimg_0123456789abcdef';
  img.from = '2030-01-01';
  assert.doesNotMatch(renderSignature(d, profile, { baseUrl: 'https://hub.example', today: new Date('2026-06-01') }), /<img/);
  assert.match(renderSignature(d, profile, { baseUrl: 'https://hub.example', today: new Date('2030-02-01') }), /<img/);
});

const tpl = (id: string): SigTemplate => ({ id, tenant: 't', name: id, description: '', design: PRESETS[0].design(), createdAt: '', updatedAt: '' });
const rule = (id: string, order: number, templateId: string, targets: SigRule['targets'], appliesTo: SigRule['appliesTo'] = 'both', enabled = true): SigRule => ({
  id,
  tenant: 't',
  templateId,
  targets,
  appliesTo,
  order,
  enabled,
});

test('resolve: first matching rule in order wins; specific before general', () => {
  const templates = [tpl('everyone'), tpl('sales'), tpl('boss'), tpl('reply')];
  const rules = [
    rule('r1', 1, 'boss', [{ kind: 'user', value: 'U1', label: '' }]),
    rule('r2', 2, 'sales', [{ kind: 'group', value: 'G-sales', label: '' }, { kind: 'department', value: 'ventes', label: '' }]),
    rule('r3', 3, 'reply', [{ kind: 'all' }], 'reply'),
    rule('r4', 4, 'everyone', [{ kind: 'all' }]),
  ];
  const pick = (who: Parameters<typeof pickTemplate>[0], kind: 'new' | 'reply') => pickTemplate(who, kind, rules, templates)?.template.id;
  assert.equal(pick({ id: 'u1', groupIds: [] }, 'new'), 'boss'); // ids compare case-insensitively
  assert.equal(pick({ id: 'u2', groupIds: ['g-SALES'] }, 'new'), 'sales');
  assert.equal(pick({ id: 'u3', department: 'Ventes', groupIds: [] }, 'new'), 'sales');
  assert.equal(pick({ id: 'u4', groupIds: [] }, 'new'), 'everyone');
  assert.equal(pick({ id: 'u4', groupIds: [] }, 'reply'), 'reply');
  assert.equal(pick({ id: 'u2', groupIds: ['g-sales'] }, 'reply'), 'sales'); // r2 comes before the reply-only rule
});

test('resolve: disabled rules and rules whose template is gone are skipped; nobody matches an empty target list', () => {
  const rules = [rule('a', 1, 'gone', [{ kind: 'all' }]), rule('b', 2, 'x', [{ kind: 'all' }], 'both', false), rule('c', 3, 'x', [])];
  assert.equal(pickTemplate({ id: 'u', groupIds: [] }, 'new', rules, [tpl('x')]), undefined);
  assert.equal(ruleMatches(rules[2], { id: 'u', groupIds: [] }), false);
});

/* ---------- Microsoft token check and manifest ---------- */

process.env.O365_CLIENT_ID = '11111111-2222-3333-4444-555555555555';
process.env.O365_CLIENT_SECRET = 'secret';
process.env.APP_URL = 'https://hub.example.ca';
const { verifyEntraToken, addinInfo, serveManifest } = await import('../server/signatures.ts');

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })) as typeof fetch;

const TID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const OID = 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee';
function token(over: Record<string, unknown> = {}, key = privateKey) {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const body = b64({
    aud: process.env.O365_CLIENT_ID,
    iss: `https://login.microsoftonline.com/${TID}/v2.0`,
    tid: TID,
    oid: OID,
    scp: 'access_as_user',
    preferred_username: 'marie@exemple.ca',
    exp: Math.floor(Date.now() / 1000) + 600,
    ...over,
  });
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(key).toString('base64url');
  return `${head}.${body}.${sig}`;
}

test('token: a valid Microsoft token is accepted', async () => {
  assert.deepEqual(await verifyEntraToken(token()), { tid: TID, oid: OID, upn: 'marie@exemple.ca' });
  assert.equal((await verifyEntraToken(token({ aud: 'api://hub.example.ca/' + process.env.O365_CLIENT_ID }))).oid, OID);
});

test('token: forged, expired, wrong-audience, wrong-issuer and scope-less tokens are refused', async () => {
  await assert.rejects(verifyEntraToken(token({}, other.privateKey)), /signature/);
  await assert.rejects(verifyEntraToken(token({ exp: Math.floor(Date.now() / 1000) - 3600 })), /expired/);
  await assert.rejects(verifyEntraToken(token({ aud: 'someone-else' })), /not for this application/);
  await assert.rejects(verifyEntraToken(token({ iss: 'https://evil.example/' + TID })), /issuer/);
  await assert.rejects(verifyEntraToken(token({ scp: 'User.Read' })), /access_as_user/);
  await assert.rejects(verifyEntraToken('a.b'), /Invalid token/);
  await assert.rejects(verifyEntraToken('x.y.z'), /Invalid token/);
});

test('manifest: carries the server address, the SSO resource and the compose event', () => {
  const info = addinInfo();
  assert.deepEqual(info.issues, []);
  assert.equal(info.appIdUri, `api://hub.example.ca/${process.env.O365_CLIENT_ID}`);
  let body = '';
  const res = { setHeader() {}, status() { return this; }, type() { return this; }, send(b: string) { body = b; } };
  serveManifest({} as never, res as never, () => {});
  assert.match(body, /<Id>6f1d4c1e-8f6a-4b0e-9a57-3b2c5d7e9a41<\/Id>/);
  assert.match(body, /LaunchEvent Type="OnNewMessageCompose" FunctionName="onNewMessageCompose"/);
  assert.match(body, /<MobileFormFactor>[\s\S]*OnNewMessageCompose[\s\S]*<\/MobileFormFactor>/);
  assert.doesNotMatch(body, /MinVersion="1\.10"/);
  assert.match(body, /<Resource>api:\/\/hub\.example\.ca\/11111111-2222-3333-4444-555555555555<\/Resource>/);
  assert.match(body, /https:\/\/hub\.example\.ca\/addin\/commands\.js/);
  assert.doesNotMatch(body, /DefaultValue="http:\/\//);
});

/* ---------- rich text blocks ---------- */

const { sanitizeSigHtml } = await import('../server/sigSanitize.ts');
const { newBlock } = await import('../src/modules/o365/signatures/defaults.ts');
import type { SigDesign } from '../src/modules/o365/signatures/types.ts';

const oneBlock = (html: string, extra: Record<string, unknown> = {}): SigDesign => ({
  style: { font: 'Arial', size: 13, color: '#222222', accent: '#0f6cbd' },
  columns: 1,
  leftWidth: 140,
  left: [newBlock.rich(html, extra)],
  right: [],
  footer: [],
});
const rich = (html: string, p = profile, o: Record<string, unknown> = {}) =>
  renderSignature(oneBlock(html), p, { baseUrl: 'https://hub.example', sanitize: sanitizeSigHtml, ...o });

test('rich: keeps formatting, fills variables, styles links with the accent colour', () => {
  const html = rich('<p><strong style="color: #da291c; font-size: 16px">{{displayName}}</strong></p><p><a href="mailto:{{mail}}">{{mail}}</a></p><ul><li>un</li></ul>');
  assert.match(html, /<strong style="color:#da291c;font-size:16px">Marie Tremblay<\/strong>/);
  assert.match(html, /href="mailto:marie\.tremblay@exemple\.ca"/);
  assert.match(html, /<a [^>]*style="color:#0f6cbd;text-decoration:underline"/);
  assert.match(html, /<ul style="margin:0 0 4px 18px;padding:0">/);
});

test('rich: scripts, event handlers, bad links, bad CSS and outside pictures are stripped', () => {
  const html = rich(
    '<p onclick="x()" style="position:fixed;background:url(http://evil.example/a.png);color:red">hi<script>alert(1)</script></p>' +
      '<p><a href="javascript:alert(1)">bad</a> <a href="https://ok.example">ok</a></p>' +
      '<img src="http://evil.example/t.png"><img src="/sig-img/sigimg_0123456789abcdef"><iframe src="https://evil.example"></iframe>',
  );
  assert.doesNotMatch(html, /script|onclick|position|evil\.example|javascript:|iframe/i);
  assert.match(html, /href="https:\/\/ok\.example"/);
  assert.match(html, /src="https:\/\/hub\.example\/sig-img\/sigimg_0123456789abcdef"/);
});

test('rich: a variable put in a link cannot turn it into javascript:', () => {
  const html = rich('<p><a href="{{displayName}}">x</a></p>', { ...profile, displayName: 'javascript:alert(1)' });
  assert.doesNotMatch(html, /javascript:/);
});

test('rich: paragraphs made only of empty variables disappear; the block vanishes when nothing is left', () => {
  const html = rich('<p>{{displayName}}</p><p>{{mobilePhone}}</p>', { ...profile, mobilePhone: '' });
  assert.match(html, /Marie Tremblay/);
  assert.equal((html.match(/<p /g) ?? []).length, 1);
  assert.doesNotMatch(rich('<p>{{mobilePhone}}</p>', { ...profile, mobilePhone: '' }), /<p /);
});

test('rich: without a cleaner only the text is shown', () => {
  const html = renderSignature(oneBlock('<p><b onclick="x()">Bonjour</b> {{displayName}}</p><script>alert(1)</script>'), profile);
  assert.match(html, /Bonjour Marie Tremblay/);
  assert.doesNotMatch(html, /onclick|<script|<b /);
});

test('options: alignment, spacing, background; image radius and centring', () => {
  const d = oneBlock('<p>x</p>', { align: 'center', space: 6, bg: '#ffeeaa' });
  const html = renderSignature(d, profile, { sanitize: sanitizeSigHtml });
  assert.match(html, /padding:14px 10px 14px 10px;text-align:center;[^"]*background-color:#ffeeaa/);
  const img = newBlock.image();
  Object.assign(img, { src: '/sig-img/sigimg_0123456789abcdef', width: 100, radius: 12, align: 'center' });
  d.left = [img];
  const out = renderSignature(d, profile, { baseUrl: 'https://hub.example' });
  assert.match(out, /margin:0 auto;[^"]*border-radius:12px/);
});

test('editor mode: blocks are selectable and empty ones show a placeholder; emails never carry markers', () => {
  const d = oneBlock('<p>{{mobilePhone}}</p>');
  const id = d.left[0].id;
  const edit = renderSignature(d, { ...profile, mobilePhone: '' }, { editor: true, labels: { rich: '(Texte)' }, sanitize: sanitizeSigHtml });
  assert.match(edit, new RegExp(`data-sig-block="${id}"`));
  assert.match(edit, /\(Texte\)/);
  assert.doesNotMatch(renderSignature(d, profile, { sanitize: sanitizeSigHtml }), /data-sig-block/);
});

/* ---------- where a placeholder gets its value ---------- */

test('source: Microsoft 365 only, local only, and each one falling back to the other when empty', async () => {
  const { mergeProfile, toProfile } = await import('../src/modules/o365/signatures/render.ts');
  const o = toProfile({ displayName: 'Marie', jobTitle: '', businessPhone: '514-111-1111' });
  const local = { jobTitle: 'Directrice', businessPhone: '418-222-2222', department: 'Ventes' };
  assert.equal(mergeProfile(o, local, {}).jobTitle, '', 'default is Microsoft 365 only');
  assert.equal(mergeProfile(o, local, { source: 'local' }).businessPhone, '418-222-2222');
  assert.equal(mergeProfile(o, local, { source: 'local' }).displayName, '', 'local only: no local value means nothing');
  assert.equal(mergeProfile(o, local, { source: 'o365-local' }).jobTitle, 'Directrice');
  assert.equal(mergeProfile(o, local, { source: 'o365-local' }).businessPhone, '514-111-1111');
  assert.equal(mergeProfile(o, local, { source: 'local-o365' }).businessPhone, '418-222-2222');
  assert.equal(mergeProfile(o, local, { source: 'local-o365' }).displayName, 'Marie');
  const mixed = mergeProfile(o, local, { source: 'o365', fieldSource: { businessPhone: 'local' } });
  assert.equal(mixed.businessPhone, '418-222-2222');
  assert.equal(mixed.displayName, 'Marie');
});

test('sections: stacked, 1 to 3 columns, empty ones dropped from e-mail, old designs still render', async () => {
  const { newSection, withSections, sectionsOf } = await import('../src/modules/o365/signatures/layout.ts');
  const { newBlock } = await import('../src/modules/o365/signatures/defaults.ts');
  const base = PRESETS[0].design();
  const top = newSection(1, [[newBlock.text('TOP {{displayName}}')]]);
  const mid = newSection(3, [[newBlock.text('A1')], [newBlock.text('B1')], [newBlock.text('C1')]]);
  const empty = newSection(2);
  const d = withSections(base, [top, mid, empty]);
  const html = renderSignature(d, profile);
  assert.ok(html.indexOf('TOP Marie') < html.indexOf('A1') && html.indexOf('A1') < html.indexOf('B1') && html.indexOf('B1') < html.indexOf('C1'));
  assert.equal((html.match(/<td valign="top"/g) ?? []).length, 1 + 3);
  const ed = renderSignature(d, profile, { editor: true });
  assert.equal((ed.match(/data-sig-slot=/g) ?? []).length, 1 + 3 + 2);
  assert.equal(sectionsOf(base).length, 2); // legacy design: main + footer
});

test('validateRules: deleted template, nobody, hidden rule, overlapping rules, coverage', async () => {
  const { validateRules } = await import('../src/modules/o365/signatures/validate.ts');
  const tpl = (id: string) => ({ id, tenant: 't', name: id, description: '', design: PRESETS[0].design(), createdAt: '', updatedAt: '' }) as SigTemplate;
  const rule = (id: string, order: number, templateId: string, targets: SigRule['targets'], extra: Partial<SigRule> = {}): SigRule => ({ id, tenant: 't', templateId, targets, appliesTo: 'both', order, enabled: true, ...extra });
  const T = [tpl('a'), tpl('b')];
  const msgs = (r: SigRule[]) => validateRules(r, T).map((i) => i.level + ':' + i.rules.join(','));
  const G: SigRule['targets'] = [{ kind: 'group', value: 'g', label: 'G' }];
  assert.deepEqual(validateRules([], T).map((i) => i.level), ['error']);
  // everyone first hides the specific rule below it
  assert.ok(msgs([rule('1', 1, 'a', [{ kind: 'all' }]), rule('2', 2, 'b', G)]).includes('error:1,2'));
  // specific first, then everyone: intended pattern, only a warning about the overlap
  const ok = msgs([rule('1', 1, 'b', G), rule('2', 2, 'a', [{ kind: 'all' }])]);
  assert.ok(ok.includes('warn:1,2'));
  assert.ok(!ok.some((m) => m.startsWith('error')));
  assert.ok(msgs([rule('1', 1, 'zzz', [{ kind: 'all' }])]).includes('error:1'));
  assert.ok(msgs([rule('1', 1, 'a', [])]).includes('error:1'));
  assert.ok(msgs([rule('1', 1, 'a', [{ kind: 'all' }], { appliesTo: 'new' })]).includes('info:'));
  assert.ok(msgs([rule('1', 1, 'a', [{ kind: 'all' }], { enabled: false })]).includes('info:1'));
});

test('resolve: optional rules are offered, never applied automatically', () => {
  const templates = [tpl('main'), tpl('alt'), tpl('other')];
  const rules = [
    { ...rule('r1', 1, 'alt', [{ kind: 'all' }]), optional: true },
    rule('r2', 2, 'main', [{ kind: 'all' }]),
    { ...rule('r3', 3, 'other', [{ kind: 'user', value: 'U9', label: '' }]), optional: true },
  ];
  const who = { id: 'U1', groupIds: [] };
  assert.equal(pickTemplate(who, 'new', rules, templates)?.template.id, 'main');
  assert.deepEqual(pickChoices(who, 'new', rules, templates).map((c) => [c.template.id, c.auto]), [['main', true], ['alt', false]]);
});

test('resolve: a domain target matches the e-mail or sign-in domain', () => {
  const r = rule('d', 1, 'a', [{ kind: 'domain', value: 'pubco.ca', label: '@pubco.ca' }]);
  assert.equal(ruleMatches(r, { id: 'u', groupIds: [], domains: ['pubco.ca'] }), true);
  assert.equal(ruleMatches(r, { id: 'u', groupIds: [], domains: ['Autre.com', 'PUBCO.ca'] }), true);
  assert.equal(ruleMatches(r, { id: 'u', groupIds: [], domains: ['autre.com'] }), false);
  assert.equal(ruleMatches(r, { id: 'u', groupIds: [] }), false);
});

test('domain scope: rules filed under a domain only reach that domain, and never contradict other domains', async () => {
  const { validateRules } = await import('../src/modules/o365/signatures/validate.ts');
  const pubco = { ...rule('p', 1, 'a', [{ kind: 'all' }]), domain: 'pubco.ca' };
  const pc = { ...rule('c', 2, 'b', [{ kind: 'all' }]), domain: 'petitcoulou.com' };
  assert.equal(ruleMatches(pubco, { id: 'u', groupIds: [], domains: ['pubco.ca'] }), true);
  assert.equal(ruleMatches(pubco, { id: 'u', groupIds: [], domains: ['petitcoulou.com'] }), false);
  assert.equal(ruleMatches(pc, { id: 'u', groupIds: [], domains: ['petitcoulou.com'] }), true);
  const templates = [tpl('a'), tpl('b')];
  assert.equal(pickTemplate({ id: 'u', groupIds: [], domains: ['petitcoulou.com'] }, 'new', [pubco, pc], templates)?.template.id, 'b');
  const issues = validateRules([pubco, pc], templates);
  assert.ok(!issues.some((i) => i.level !== 'info'), JSON.stringify(issues));
});

test('domain scope: what a limited account may touch', () => {
  const scope = ['petitcoulou.com'];
  assert.equal(personInScope(scope, { mail: 'a@petitcoulou.com', userPrincipalName: 'a@x.onmicrosoft.com' }), true);
  assert.equal(personInScope(scope, { mail: 'a@pubco.ca', userPrincipalName: 'a@pubco.ca' }), false);
  assert.equal(personInScope(null, { mail: 'a@pubco.ca' }), true);
  assert.equal(addressesInScope(scope, 'b@PetitCoulou.com'), true);
  assert.equal(addressesInScope(scope, 'b@petitcoulou.com', 'b@pubco.ca'), false);
  assert.equal(addressesInScope(scope, ''), false);
  assert.equal(docInScope(scope, 'petitcoulou.com'), true);
  assert.equal(docInScope(scope, '@PetitCoulou.com'), true);
  assert.equal(docInScope(scope, undefined), false);
  assert.equal(docInScope(scope, 'pubco.ca'), false);
  assert.deepEqual(cleanDomains(['@PetitCoulou.com', 'petitcoulou.com']), ['petitcoulou.com']);
  assert.equal(cleanDomains(['not a domain']), null);
  assert.equal(cleanDomains('x'), null);
});
