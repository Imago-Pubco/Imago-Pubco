import assert from 'node:assert/strict';
import test from 'node:test';
import { answered, deadlineIn, detect, ownWords, promiseIn, reduce, type Identity, type MailView } from '../src/modules/workspace/model.ts';
import { guessStaff, identityRows, reportsOf, type Staff } from '../server/identity.ts';
import { dayStart, eventView, mailView, mayReadSource, readIdToken } from '../server/m365.ts';
import { sideOf } from '../src/modules/tasks/model.ts';

const TODAY = '2026-12-22'; // a Tuesday
const msg = (over: Partial<MailView>): MailView => ({ id: 'm', key: 'k', conversationId: 'c', folder: 'received', subject: 'S', who: 'Julie', address: 'julie@client.test', at: '2026-12-18T15:00:00.000Z', preview: '', unread: false, important: false, private: false, url: '', ...over });

test('a deadline is read from the day the message was written', () => {
  assert.equal(deadlineIn('Je vous envoie la maquette demain.', '2026-12-31'), '2027-01-01');
  assert.equal(deadlineIn('I will send it by Friday', TODAY), '2026-12-25');
  assert.equal(deadlineIn('Je reviens vers vous mardi', TODAY), '2026-12-29');
  assert.equal(deadlineIn("d'ici la fin de la semaine", TODAY), '2026-12-25');
  assert.equal(deadlineIn('la semaine prochaine', TODAY), '2026-12-28');
  assert.equal(deadlineIn('bientôt', TODAY), '');
});

test('a promise is a statement, not a question or the other person’s words', () => {
  assert.equal(promiseIn('Bien reçu. Je vous envoie la nouvelle maquette demain. Merci.'), 'Je vous envoie la nouvelle maquette demain.');
  assert.equal(promiseIn("Thanks! I'll send the quote tomorrow."), "I'll send the quote tomorrow.");
  assert.equal(promiseIn('Voulez-vous que je vous envoie la maquette ?'), '');
  assert.equal(promiseIn('Pouvez-vous me confirmer la date ?'), '');
});

test('what a detector may receive: recent, own words, never private, no address', () => {
  const rows = reduce([msg({ id: '1', preview: 'Bonjour ?\nDe : Paul Secret' }), msg({ id: '2', private: true }), msg({ id: '3', at: '2026-10-01T12:00:00Z' }), msg({ id: '4', address: 'no-reply@x.test' })], TODAY);
  assert.deepEqual(rows.map((r) => [r.id, r.address, r.preview]), [['1', '', 'Bonjour ?']]);
  assert.equal(reduce(Array.from({ length: 500 }, (_, i) => msg({ id: String(i) })), TODAY).length, 100);
  assert.equal(ownWords('Oui.\n> ancien message'), 'Oui.');
});

test('silence both ways, and only the last word of a conversation counts', () => {
  const ask = msg({ key: 'a', preview: 'Quelle est la date ?' });
  assert.deepEqual(detect([ask], TODAY).map((s) => [s.kind, s.days]), [['reply', 4]]);
  assert.deepEqual(detect([ask, msg({ key: 'b', folder: 'sent', at: '2026-12-19T15:00:00.000Z', preview: 'Le 12.' })], TODAY), []);
  assert.deepEqual(detect([msg({ folder: 'sent', preview: 'Avez-vous eu un retour ?' })], TODAY).map((s) => s.kind), ['waiting']);
  assert.deepEqual(detect([msg({ folder: 'sent', at: '2026-12-21T15:00:00.000Z', preview: 'Avez-vous eu un retour ?' })], TODAY), []);
});

test('a promise is proposed with its date, until something else is sent', () => {
  const said = msg({ folder: 'sent', key: 'p', at: '2026-12-21T15:00:00.000Z', preview: 'Je vous envoie la maquette demain.' });
  const [s] = detect([said], TODAY);
  assert.deepEqual([s.kind, s.dueDate, s.origin], ['commitment', '2026-12-22', 'rule']);
  assert.deepEqual(detect([said, msg({ folder: 'sent', key: 'q', at: '2026-12-22T10:00:00.000Z', preview: 'Voici.' })], TODAY), []);
});

test('an awaited answer is only signalled when it came after', () => {
  const w = [{ taskId: 't1', conversationId: 'c', at: '2026-12-18T15:00:00.000Z' }];
  assert.equal(answered(w, [msg({})], TODAY).length, 0);
  assert.equal(answered(w, [msg({ at: '2026-12-20T15:00:00.000Z' })], TODAY)[0].taskId, 't1');
  assert.equal(answered(w, [msg({ at: '2026-12-20T15:00:00.000Z', private: true, preview: 'x' })], TODAY)[0].quote, '');
});

test('a private message or event gives away nothing', () => {
  const m = mailView({ id: '1', internetMessageId: '<a>', subject: 'S', bodyPreview: 'secret', sensitivity: 'confidential', receivedDateTime: '2026-12-18T15:00:00Z', webLink: 'javascript:alert(1)' }, 'received', { ownerId: 'u' });
  assert.deepEqual([m.preview, m.private, m.url], ['', true, '']);
  const e = eventView({ id: '1', subject: 'Médecin', sensitivity: 'private', location: { displayName: 'Clinique' }, start: { dateTime: '2026-12-22T15:30:00.0000000' }, end: { dateTime: '2026-12-22T16:00:00.0000000' } });
  assert.ok(!JSON.stringify(e).includes('Médecin') && !JSON.stringify(e).includes('Clinique'));
  assert.deepEqual([e.day, e.start, e.end], ['2026-12-22', '15:30', '16:00']);
});

test('the same message has a different key in each mailbox', () => {
  const g = { id: '1', internetMessageId: '<a>', receivedDateTime: '2026-12-18T15:00:00Z' };
  assert.notEqual(mailView(g, 'received', { ownerId: 'u' }).key, mailView(g, 'received', { ownerId: 'v' }).key);
  assert.equal(mailView(g, 'received', { sharedId: 's' }).key, mailView({ ...g, id: '2' }, 'received', { sharedId: 's' }).key);
});

test('a day starts at midnight in Toronto, summer and winter', () => {
  assert.equal(dayStart('2026-12-22'), '2026-12-22T05:00:00.000Z');
  assert.equal(dayStart('2026-07-01'), '2026-07-01T04:00:00.000Z');
  assert.equal(dayStart('2026-03-08'), '2026-03-08T05:00:00.000Z');
  assert.equal(dayStart('2026-11-01'), '2026-11-01T04:00:00.000Z');
});

test('the Microsoft identity token must be ours, for this request and this tenant', () => {
  const T = '11111111-1111-4111-8111-111111111111', O = '22222222-2222-4222-8222-222222222222';
  const want = { clientId: 'app', tenantId: T, nonce: 'n', issuer: `https://login.microsoftonline.com/${T}/v2.0` };
  const make = (over: object) => `x.${Buffer.from(JSON.stringify({ aud: 'app', tid: T, oid: O, iss: want.issuer, nonce: 'n', exp: Date.now() / 1000 + 60, ...over })).toString('base64url')}.y`;
  assert.equal(readIdToken(make({}), want).objectId, O);
  for (const bad of [{ aud: 'other' }, { tid: O }, { iss: 'https://evil.test' }, { nonce: 'z' }, { exp: 1 }, { oid: 'x' }]) assert.throws(() => readIdToken(make(bad), want));
  assert.throws(() => readIdToken('junk', want));
});

test('who may read the e-mail of a task: its mailbox only, never somebody viewing as them', () => {
  const a = { user: { id: 'u' } } as Parameters<typeof mayReadSource>[1];
  assert.equal(mayReadSource({ ownerId: 'u' }, a, new Set()), true);
  assert.equal(mayReadSource({ ownerId: 'v' }, a, new Set()), false);
  assert.equal(mayReadSource({ sharedId: 's' }, a, new Set(['s'])), true);
  assert.equal(mayReadSource({ ownerId: 'u' }, { ...a, impersonatorId: 'admin' }, new Set()), false);
});

const emp = (id: string, first: string, last: string, over: Partial<Staff> = {}): Staff => ({ id, firstName: first, lastName: last, email: '', department: 'Ventes', jobRole: '', manager: '', endDate: '', ...over });
test('an employee record is recognised by e-mail, or by a name only one person has', () => {
  const staff = [emp('1', 'Ana', 'Roy', { email: 'ANA@x.test' }), emp('2', 'Léo', 'Côté'), emp('3', 'Jo', 'Li'), emp('4', 'Jo', 'Li')];
  assert.equal(guessStaff({ email: 'ana@x.test', displayName: 'Autre' }, staff)?.id, '1');
  assert.equal(guessStaff({ email: '', displayName: 'leo cote' }, staff)?.id, '2');
  assert.equal(guessStaff({ email: '', displayName: 'Jo Li' }, staff), undefined);
});

test('managers: every level below, and a loop does not hang', () => {
  const p = (id: string, managerId?: string) => ({ id, name: id, department: '', active: true, managerId });
  assert.deepEqual([...reportsOf([p('a'), p('b', 'a'), p('c', 'b'), p('d')], 'a')].sort(), ['b', 'c']);
  assert.deepEqual([...reportsOf([p('a', 'b'), p('b', 'a')], 'a')], ['b']);
});

test('proposals never offer what another user already holds, and departures show', () => {
  const user = (id: string, email: string) => ({ id, username: id, displayName: id, email, active: true }) as never;
  const ids: Identity[] = [{ id: 'x', employeeId: '1' }, { id: 'z', employeeId: '9' }];
  const rows = identityRows([user('x', 'x@t.test'), user('y', 'ana@x.test'), user('z', '')], [emp('1', 'Ana', 'Roy', { email: 'ana@x.test' }), emp('9', 'Z', 'Z', { endDate: '2026-12-01' })], ids, [], [], new Set(), TODAY);
  assert.deepEqual(rows.find((r) => r.id === 'y')!.found, {});
  assert.deepEqual(rows.find((r) => r.id === 'z')!.alerts, ['left']);
});

test('the four sides of a task', () => {
  assert.equal(sideOf({ assigneeIds: ['me'], nature: 'action' }, 'me'), 'mine');
  assert.equal(sideOf({ assigneeIds: ['me'], nature: 'commitment' }, 'me'), 'commitment');
  assert.equal(sideOf({ assigneeIds: ['me'], nature: 'waiting' }, 'me'), 'waiting');
  assert.equal(sideOf({ assigneeIds: ['you'], nature: 'waiting' }, 'me'), 'delegated');
});
