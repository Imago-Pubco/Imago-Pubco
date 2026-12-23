import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, billingFor, rebillAmount } from '../src/modules/registre/billing.ts';
import { matchCarrier } from '../src/modules/registre/carriers.ts';
import { entryFromReading, normalizeLNumber } from '../src/modules/registre/intake.ts';
import { checkTracking } from '../src/modules/registre/tracking.ts';
import type { BcShipment, ScanRef, SlipReading } from '../src/modules/registre/types.ts';

test('25 % markup only when Pubco pays and rebills', () => {
  assert.equal(rebillAmount('rebill', 42.1, 25), 52.63);
  assert.equal(rebillAmount('client_account', 42.1, 25), 0);
  assert.equal(rebillAmount('included', 42.1, 25), 0);
  assert.equal(rebillAmount('rebill', undefined, 25), 0);
});

test('default billing per customer: RCM on its account, USM included, others none', () => {
  assert.deepEqual(billingFor('Royal Canadian Mint', 'C0410', DEFAULT_SETTINGS), { mode: 'client_account', account: 'RCM' });
  assert.deepEqual(billingFor('RCM', '', DEFAULT_SETTINGS), { mode: 'client_account', account: 'RCM' });
  assert.equal(billingFor('USM Canada', 'C0999', DEFAULT_SETTINGS)?.mode, 'included');
  assert.equal(billingFor('CopyCo (VMX)', 'C2126', DEFAULT_SETTINGS), undefined);
  // Whole words only: "Ferco" does not match "RCM", "MUSMAN" does not match "USM".
  assert.equal(billingFor('Fercom Inc', '', DEFAULT_SETTINGS), undefined);
  assert.equal(billingFor('MUSMAN', '', DEFAULT_SETTINGS), undefined);
});

test('carrier names as written in the old register', () => {
  assert.deepEqual(matchCarrier('UPS  WORLDWIDE EXPRESS'), { carrier: 'UPS', service: 'Worldwide Express' });
  assert.deepEqual(matchCarrier('UPS EXPRESSS'), { carrier: 'UPS', service: 'Express' });
  assert.deepEqual(matchCarrier('ups saver'), { carrier: 'UPS', service: 'Express Saver' });
  assert.equal(matchCarrier('FEDEX FREIGHT')?.carrier, 'FedEx Freight');
  assert.equal(matchCarrier('FedEx')?.carrier, 'FedEx');
  assert.equal(matchCarrier('KERRY LOGISITICS')?.carrier, 'Kerry Logistics');
  assert.equal(matchCarrier('PICKUP')?.carrier, 'Ramassage client');
  assert.equal(matchCarrier('ODL DOMINION FREIGHT LINE INC')?.carrier, 'Old Dominion');
  assert.equal(matchCarrier('xyz'), undefined);
});

test('UPS check digit catches a misread character', () => {
  assert.equal(checkTracking('UPS', '1Z999AA10123456784'), 'ok');
  assert.equal(checkTracking('UPS', '1Z999AA10123456785'), 'bad_check_digit');
  assert.equal(checkTracking('UPS', '1Z999AA1012345678'), 'bad_format');
  assert.equal(checkTracking('Canpar', 'D420352470003117657001'), 'ok');
  assert.equal(checkTracking('Ryder', 'anything'), 'unchecked');
});

test('L numbers as written', () => {
  assert.equal(normalizeLNumber('l 28237'), 'L28237');
  assert.equal(normalizeLNumber('L-28237'), 'L28237');
  assert.equal(normalizeLNumber('C24471'), '');
});

const bc: BcShipment = {
  no: 'L28237',
  orderNo: 'C24471',
  customerPo: '67368',
  yourReference: 'CARTES 11X7',
  salesperson: 'SÉBASTIEN',
  date: '2026-11-26',
  customerNo: 'C2126',
  customerName: 'CopyCo (VMX)',
  shipTo: { name: 'Entreposage Herger Logistique', contact: '', address: '3655 boul. Losch', city: 'Saint-Hubert', region: 'QC', postalCode: 'J3Y 5T7', country: 'CA' },
  lines: [],
};
const scan: ScanRef = { fileId: 'rs_1', name: 'scan.pdf', contentType: 'application/pdf', page: 1, source: 'email', receivedAt: '2026-12-16T15:00:00Z' };
const reading = (p: Partial<SlipReading>): SlipReading => ({
  page: 1, lNumber: 'L28237', carrier: 'UPS', service: 'Standard', trackingNumbers: ['1Z999AA10123456784'], boxes: 3, packageType: 'box',
  freightCost: 42.1, clientPaid: false, appearance: 'C', truckInspection: 'NA', initials: '', notes: '', uncertain: [], ...p,
});

test('a clean slip: BC fields, rebilled, nothing to check', () => {
  const e = entryFromReading({ reading: reading({}), bc, settings: DEFAULT_SETTINGS, scan, known: new Set() });
  assert.equal(e.customer, 'CopyCo (VMX) → Entreposage Herger Logistique');
  assert.equal(e.destination, 'Saint-Hubert, QC');
  assert.equal(e.jobNo, 'C24471');
  assert.equal(e.shipDate, '2026-11-26');
  assert.equal(e.billing, 'rebill');
  assert.equal(e.freightCost, 42.1);
  assert.equal(e.review?.state, 'to_review');
  assert.deepEqual(e.review?.flags, []);
});

test('problems are flagged for the reviewer', () => {
  const e = entryFromReading({
    reading: reading({ trackingNumbers: ['1Z999AA10123456785'], freightCost: null, uncertain: ['trackingNumbers'] }),
    bc: undefined,
    settings: DEFAULT_SETTINGS,
    scan,
    known: new Set(['L28237']),
  });
  const flags = new Set(e.review?.flags);
  for (const f of ['bc_not_found', 'duplicate', 'tracking_check', 'no_billing', 'uncertain:trackingNumbers']) assert.ok(flags.has(f), f);
});

test('customer account written on the slip: no cost, no markup', () => {
  const e = entryFromReading({ reading: reading({ carrier: 'FedEx Freight', trackingNumbers: ['869284489-3'], freightCost: 80, clientPaid: true }), bc, settings: DEFAULT_SETTINGS, scan, known: new Set() });
  assert.equal(e.billing, 'client_account');
  assert.equal(e.freightCost, undefined);
});

test('manual entry checklist: nothing can be skipped', async () => {
  const { missingSteps, stepDone, NO_ORDER } = await import('../src/modules/registre/checklist.ts');
  const empty = { shipDate: '2026-12-16', jobNo: '', customer: '', carrier: '', trackingNo: '', packages: 0 };
  assert.deepEqual(missingSteps(empty).map((s) => s.key), ['order', 'customer', 'description', 'packages', 'carrier', 'tracking', 'freight', 'quality']);
  const full = { ...empty, jobNo: NO_ORDER, customer: 'Client', description: 'Échantillons', packages: 0, skids: 1, carrier: 'Ramassage client', billing: 'included' as const, appearance: 'C' as const, truckInspection: 'NA' as const };
  assert.deepEqual(missingSteps(full), []); // a pickup needs no tracking number; one skid is enough
  assert.equal(stepDone('freight', { ...full, billing: 'rebill' }), false); // rebilled needs a cost
  assert.equal(stepDone('freight', { ...full, billing: 'rebill', freightCost: 20 }), true);
  assert.equal(stepDone('quality', { ...full, appearance: 'NC' }), false); // NC needs a reason
  assert.equal(stepDone('tracking', { ...full, carrier: 'UPS' }), false);
  assert.equal(stepDone('tracking', { ...full, carrier: 'UPS', trackingNo: '1Z999AA10123456785' }), false); // bad check digit
  assert.equal(stepDone('tracking', { ...full, carrier: 'UPS', trackingNo: '1Z999AA10123456784' }), true);
});

test('register filters, totals and Excel export', async () => {
  const { matchesFilter, totals, customerList, registerXlsx, exportName, NO_FILTER } = await import('../src/modules/registre/registerExport.ts');
  const base = { status: 'shipped', destination: '', jobNo: '', customerPo: '', service: '', trackingNo: '', weightKg: 0, notes: '', createdAt: '', createdBy: '', packageType: 'box' } as const;
  const rows = [
    { ...base, id: '1', no: 'EXP-1', shipDate: '2026-11-05', customer: 'CopyCo (VMX) → Herger', carrier: 'UPS', packages: 3, billing: 'rebill', freightCost: 40 },
    { ...base, id: '2', no: 'EXP-2', shipDate: '2026-12-02', customer: 'Royal Canadian Mint', carrier: 'FedEx Freight', packages: 0, skids: 2, billing: 'client_account', clientAccount: 'RCM' },
    { ...base, id: '3', no: 'EXP-3', shipDate: '2026-12-10', customer: 'Copyco (VMX)', carrier: 'UPS', packages: 1, billing: 'rebill', freightCost: 10 },
  ] as never[];
  const pick = (f: object) => rows.filter((r) => matchesFilter(r, { ...NO_FILTER, ...f })).map((r: { no: string }) => r.no);
  assert.deepEqual(pick({ from: '2026-12-01', to: '2026-12-31' }), ['EXP-2', 'EXP-3']);
  assert.deepEqual(pick({ customer: 'copyco' }), ['EXP-1', 'EXP-3']); // case-insensitive
  assert.deepEqual(pick({ carrier: 'UPS', from: '2026-12-01' }), ['EXP-3']);
  // quick "to review" filters: no tracking number on a shipped line, rebilled without a cost, skids
  assert.deepEqual(pick({ flag: 'notracking' }), ['EXP-1', 'EXP-2', 'EXP-3']);
  assert.deepEqual(pick({ flag: 'costmissing' }), []);
  assert.deepEqual(pick({ flag: 'skids' }), ['EXP-2']);
  assert.deepEqual(pick({ flag: 'overdue' }), []);
  assert.deepEqual(customerList(rows), ['CopyCo (VMX)', 'Copyco (VMX)', 'Royal Canadian Mint'].sort((a, b) => (a.startsWith('Royal') ? 1 : b.startsWith('Royal') ? -1 : a.localeCompare(b))));
  assert.deepEqual(totals(rows, 25), { count: 3, boxes: 4, skids: 2, freightCost: 50, rebilled: 62.5 });
  const x = registerXlsx(rows, 25);
  assert.equal(String.fromCharCode(x[0], x[1]), 'PK');
  const text = new TextDecoder().decode(x);
  assert.match(text, /Royal Canadian Mint/);
  assert.match(text, /<v>46331<\/v>/); // 2026-11-05 as an Excel date
  assert.equal(exportName({ ...NO_FILTER, from: '2026-12-01', to: '2026-12-31', customer: 'Royal Canadian Mint' }), 'registre-expeditions_2026-12-01_2026-12-31_Royal-Canadian-Mint.xlsx');
});
