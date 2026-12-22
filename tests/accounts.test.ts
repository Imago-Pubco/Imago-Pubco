import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMatching, buildOverview, companyDomain, idsOf, mergeRefusal, normName, pairKey, resolveAccount, type Account, type MatchData } from '../src/modules/sales/accounts.ts';

const acc = (id: string, name: string, over: Partial<Account> = {}): Account => ({ id, name, contacts: [], syncDynamics: 'none', createdAt: '2026-01-01', ...over });
const req = (id: string, over: object = {}) => ({ id, no: id, customer: '', email: '', project: '', createdAt: '2026-01-01', ...over });
const match = (d: Partial<Record<keyof MatchData, unknown>>) => buildMatching({ accounts: [], contacts: [], requests: [], estimates: [], workOrders: [], notDuplicates: [], ...d } as MatchData);

test('names are compared without accents, punctuation or legal form', () => {
  assert.equal(normName('Imprimerie Élan Ltée.'), normName('IMPRIMERIE ELAN inc.'));
  assert.notEqual(normName('Pubco Québec'), normName('Pubco Ontario'));
  assert.equal(normName('Inc.'), 'inc');
});

test('a public mailbox is not a company', () => {
  assert.equal(companyDomain('a@gmail.com'), '');
  assert.equal(companyDomain('A@Mint.CA '), 'mint.ca');
});

test('a merged account leads to the one kept, and a loop leads nowhere', () => {
  const m = new Map([acc('a', 'A', { mergedInto: 'b' }), acc('b', 'B', { mergedInto: 'c' }), acc('c', 'C'), acc('x', 'X', { mergedInto: 'y' }), acc('y', 'Y', { mergedInto: 'x' })].map((a) => [a.id, a]));
  assert.equal(resolveAccount(m, 'a')?.id, 'c');
  assert.equal(resolveAccount(m, 'x'), undefined);
  assert.deepEqual(idsOf(m, 'c').sort(), ['a', 'b', 'c']);
});

test('proposals: the client of the estimate, then e-mail, domain, name; nothing when several fit', () => {
  const accounts = [acc('a', 'Alpha inc.', { contacts: [{ id: 'c', name: 'M', email: 'marie@alpha.ca' }] }), acc('b', 'Beta'), acc('g1', 'Gamma'), acc('g2', 'GAMMA ltée'), acc('old', 'Vieux', { archived: true })];
  const estimates = [{ ...req('e1'), clientId: 'b', requestId: 'r1' }, { ...req('e6'), clientId: 'b', requestId: 'r6' }];
  const { rows } = match({ accounts, estimates, requests: [
    req('r1', { estimateId: 'e1', customer: 'Beta' }), req('r2', { email: 'marie@alpha.ca' }), req('r3', { email: 'paul@alpha.ca' }), req('r4', { customer: 'ALPHA' }), req('r5', { customer: 'gamma' }),
    req('r6', { estimateId: 'e6', customer: 'Autre nom' }), req('r7', { customer: 'Vieux' }), req('r8', { accountId: 'a' }),
  ] });
  const by = Object.fromEntries(rows.map((r) => [r.id, [r.level, r.reason, r.candidates[0]?.id]]));
  assert.deepEqual(by, {
    r1: ['certain', 'estimate', 'b'], r2: ['probable', 'email', 'a'], r3: ['probable', 'domain', 'a'], r4: ['probable', 'name', 'a'], r5: ['none', 'several', 'g1'],
    r6: ['probable', 'estimate', 'b'], r7: ['none', '', undefined],
  });
});

test('an estimate or file of a request is not listed twice', () => {
  const { rows } = match({ requests: [req('r1')], estimates: [{ ...req('e1'), requestId: 'r1' }, req('e2')], workOrders: [{ ...req('w1'), requestId: 'r1', estimateId: '' }, { ...req('w2'), requestId: '', estimateId: '' }] });
  assert.deepEqual(rows.map((r) => r.id).sort(), ['e2', 'r1', 'w2']);
});

test('duplicates: the BC customer is kept, two BC customers never proposed, a refusal is remembered', () => {
  const accounts = [acc('p', 'Zeta'), acc('bc-1', 'ZETA inc.', { dynamicsNo: '1' }), acc('bc-2', 'Zeta ltd', { dynamicsNo: '2' })];
  assert.deepEqual(match({ accounts }).duplicates.map((d) => [d.keep.id, d.other.id]), [['bc-1', 'p']]);
  assert.equal(match({ accounts, notDuplicates: [pairKey('p', 'bc-1')] }).duplicates.length, 0);
  assert.equal(mergeRefusal(accounts[0], accounts[1]), '');
  assert.equal(mergeRefusal(accounts[1], accounts[0]), 'keep_the_bc_customer');
  assert.equal(mergeRefusal(accounts[0], accounts[0]), 'same_account');
});

test('the page gathers a prospect’s records, by itself and by its merged duplicate, and only what the person may read', () => {
  const a = acc('a', 'A');
  const d = {
    requests: [req('r1', { accountId: 'a' }), req('r2', { accountId: 'dup' }), req('r3', { accountId: 'other' })],
    estimates: [{ ...req('e1'), requestId: 'r1' }, { ...req('e3'), requestId: 'r3', clientId: 'a' }, { ...req('e4'), clientId: 'a' }],
    quotes: [{ id: 'q1', no: 'q1', requestId: 'r1', status: 'accepted', sentAt: '', currency: 'CAD', project: '', lines: [{ quantity: 1, total: 10 }, { quantity: 2, total: 15 }], response: { quantity: 2 } }],
    workOrders: [{ ...req('w1'), requestId: 'r1', estimateId: 'e1' }, { ...req('w4'), requestId: '', estimateId: 'e4' }],
  } as never;
  const all = { requests: true, estimates: true, quotes: true, workOrders: true };
  const o = buildOverview(a, ['a', 'dup'], d, all);
  assert.deepEqual(o.requests!.map((x) => x.id).sort(), ['r1', 'r2']);
  assert.deepEqual(o.estimates!.map((x) => x.id).sort(), ['e1', 'e4']);
  assert.deepEqual(o.workOrders!.map((x) => x.id).sort(), ['w1', 'w4']);
  assert.equal(o.quotes![0].total, 15);
  const less = buildOverview(a, ['a'], d, { ...all, estimates: false, quotes: false });
  assert.equal('estimates' in less || 'quotes' in less, false);
});
