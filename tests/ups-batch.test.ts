import test from 'node:test';
import assert from 'node:assert/strict';
import { NEW_OPTIONS, accessLine, batchFiles, clean, columnsOf, findHeader, guess, match, placeOf, serviceFits, setupFor, shipmentsOf, type Options } from '../src/modules/shipping/ups/batch.ts';
import { readCsv, readXlsx } from '../src/modules/shipping/ups/xlsxRead.ts';
import { buildXlsx } from '../src/modules/registre/xlsx.ts';

const LIST = [
  ['# of Stores by Territory'], ['Source: 605 stores'], ['', '', '', '30'],
  ['Primary Territory', 'Resource', '# of Stores', '# of signs', 'Name', 'Adress1', 'adress2', 'adress3', 'Municipality', 'province', 'Postal code', 'phone #', 'email'],
  ['50101 - NORTH', 'ANNE TREMBLAY', '13', '17', 'ANNE TREMBLAY', 'CITY STORAGE - UNIT G27', '69 EXAMPLE AVENUE', '', 'WINDSOR', 'ON', 'N9B1Z1', '519-555-0101', 'anne@example.com'],
  ['50102 - SOUTH', "PAT O'NEIL", '10', '45', "PAT O'NEIL", '12, RUE DE L’ÉGLISE', '', '', 'Montréal', 'Québec', 'h2x 1y4', '(514) 555-0102', "pat_o'neil@example.com"],
  ['Grand Total', '', '23', '62'],
  ['Main office', 'Main office', '', '20', 'SAM ROY', 'EXAMPLE CO. LTD', '30 SAMPLE COURT', 'UNIT 1', 'BRAMPTON', 'ON', 'L6T5T8', '437-555-0103', 'sam@example.com'],
];
const o: Options = { ...NEW_OPTIONS, service: '11' };
const h = findHeader(LIST);
const map = { ...guess(LIST, h), weight: { cols: [], fixed: '2,31' }, length: { cols: [], fixed: '30' } };

test('the headings are found under the titles, and each column goes to its field', () => {
  assert.equal(h, 3);
  const got = Object.fromEntries(Object.entries(map).filter(([, s]) => s.cols.length).map(([k, s]) => [k, s.cols[0]]));
  assert.deepEqual(got, { email: 'email', phone: 'phone #', postal: 'Postal code', address3: 'adress3', address2: 'adress2', address1: 'Adress1', city: 'Municipality', province: 'province', contact: 'Name', ref1: 'Primary Territory' });
});
test('totals are set aside; lines after them are kept; nothing is wrong', () => {
  const { list, ignored } = shipmentsOf(LIST, h, map, o);
  assert.deepEqual(list.map((s) => s.row), [5, 6, 8]);
  assert.deepEqual(ignored.map((x) => x.row), [7]);
  assert.deepEqual(list.flatMap((s) => s.problems), []);
  assert.deepEqual(match(LIST, h, map, list, 'postal'), { filled: 3, good: 3, of: 3 });
});
test('the file: 79 columns in the order of UPS, no headings, no commas inside', () => {
  const lines = batchFiles(shipmentsOf(LIST, h, map, { ...o, notify: true }).list, { ...o, notify: true })[0].trimEnd().split('\r\n');
  assert.equal(lines.length, 3);
  const c = lines[1].split(',');
  assert.equal(c.length, 79);
  assert.deepEqual(c.slice(0, 20), ["PAT O'NEIL", "PAT O'NEIL", 'CA', "12 RUE DE L'EGLISE", '', '', 'Montreal', 'QC', 'H2X1Y4', '5145550102', '', '1', "pat_o'neil@example.com", '2', '', '2.4', '30', '', '', 'KG']);
  assert.deepEqual([c[24], c[32], c[35], c[36], c[37], c[38]], ['11', '50102 - SOUTH', "pat_o'neil@example.com", '1', '1', '0']);
});
test('a quantity over a full box makes several shipments; 250 to a file', () => {
  const m = { ...map, qty: { cols: ['# of signs'], fixed: '' } };
  assert.deepEqual(shipmentsOf(LIST, h, m, { ...o, boxMode: 'qty', perBox: 20 }).list.map((s) => s.boxes), [1, 3, 1]);
  const { list } = shipmentsOf(LIST, h, map, o);
  const many = Array.from({ length: 251 }, () => list[0]);
  assert.deepEqual(batchFiles(many, o).map((f) => f.trimEnd().split('\r\n').length), [250, 1]);
});
test('mistakes are caught line by line, and a correction clears them', () => {
  const bad = [...LIST, ['X', '', '', '', 'A NAME FAR TOO LONG TO FIT ON ONE UPS LABEL', '1 MAIN', '', '', 'TORONTO', 'QC', 'M5V 2T6', '12', ''], ['Y', '', '', '', 'B', '2 MAIN', '', '', '', 'ON', '12345', '', '']];
  const { list } = shipmentsOf(bad, h, map, o);
  const codes = (row: number, l = list) => l.find((s) => s.row === row)!.problems.map((p) => `${p.field}:${p.code}:${p.level}`);
  assert.deepEqual(codes(9), ['contact:long:error', 'postal:province:error', 'province:province:error', 'phone:invalid:warn']);
  assert.deepEqual(codes(10), ['city:missing:error', 'postal:invalid:error']);
  assert.deepEqual(codes(10, shipmentsOf(bad, h, map, o, { 10: { city: 'Toronto', postal: 'M5V2T6' } }).list), []);
  assert.deepEqual(shipmentsOf(LIST, h, { ...map, weight: undefined }, o).list[0].problems.map((p) => p.field), ['weight']);
});
test('another country asks for customs details', () => {
  const m = { ...map, country: { cols: [], fixed: 'US' } };
  assert.ok(shipmentsOf(LIST, h, m, o).list[0].problems.some((p) => p.field === 'goods' && p.code === 'missing'));
});
test('repeated headings stay apart, and a saved setup is recognized', () => {
  const rows = [['Contact Name', 'Street Address', 'Street Address', 'City', 'St/Prov', 'Postal Cd'], ['A', 'STORAGE', '1 MAIN', 'SURREY', 'BC', 'V3S1A1']];
  assert.deepEqual(columnsOf(rows, 0).map((c) => c.key).slice(1, 3), ['Street Address', 'Street Address (2)']);
  const g = guess(rows, 0);
  assert.deepEqual([g.address1?.cols, g.address2?.cols, g.province?.cols], [['Street Address'], ['Street Address (2)'], ['St/Prov']]);
  const s = { id: '1', name: 'X', map, options: o };
  assert.equal(setupFor([s], columnsOf(LIST, h))?.name, 'X');
  assert.equal(setupFor([s], columnsOf(rows, 0)), undefined);
});
test('reading: Excel, and CSV with semicolons and quotes', async () => {
  const x = buildXlsx('Liste', [{ header: 'Nom', width: 10 }, { header: 'Ville', width: 10 }] as never, [['Zoé & Fils', 'Lévis']]);
  const [s] = await readXlsx(x.buffer.slice(x.byteOffset, x.byteOffset + x.length) as ArrayBuffer);
  assert.deepEqual([s.name, s.rows[1]], ['Liste', ['Zoé & Fils', 'Lévis']]);
  assert.deepEqual(readCsv('a;b\r\n"x;""y""";2\r\n'), [['a', 'b'], ['x;"y"', '2']]);
  assert.equal(clean('weight', '2,31'), '2.4');
});
test('an address that starts on the second line moves up', () => {
  const rows = [...LIST, ['Z', '', '', '', 'C', '', '3 MAIN', 'UNIT 2', 'TORONTO', 'ON', 'M5V2T6', '', '']];
  const v = shipmentsOf(rows, h, map, o).list.at(-1)!;
  assert.deepEqual([v.values.address1, v.values.address2, v.values.address3, v.problems], ['3 MAIN', 'UNIT 2', '', []]);
});
test('a list whose address columns have no headings', () => {
  const rows = [
    ['SHIPPING'], ['Company Name', 'Contact Name', '', '', '', '', '', '', '', '', '', 'Residential Indicator'],
    ['501 - WEST', 'ANNE TREMBLAY', 'CITY STORAGE - UNIT 3', '72 VINE STREET SOUTH', 'LOCK CODE: ABCD', 'WINDSOR', 'ON', 'N9B1Z1', 'CA', '519-555-0101', 'anne@example.com', 'Storage Unit'],
    ['502 - EAST', 'SAM ROY', '30 SAMPLE COURT', '', '', 'BRAMPTON', 'ON', 'L6T5T8', 'CA', '437-555-0103', 'sam@example.com', 'Residential'],
  ];
  assert.equal(findHeader(rows), 1);
  const { list } = shipmentsOf(rows, 1, guess(rows, 1), { ...o, packaging: '1' });
  assert.deepEqual(list.map((s) => [s.values.contact, s.values.address1, s.values.address2, s.values.address3, s.values.city, s.values.phone, s.problems.length]), [
    ['ANNE TREMBLAY', 'CITY STORAGE - UNIT 3', '72 VINE STREET SOUTH', 'LOCK CODE: ABCD', 'WINDSOR', '5195550101', 0],
    ['SAM ROY', '30 SAMPLE COURT', '', '', 'BRAMPTON', '4375550103', 0],
  ]);
});
test('entry codes are recognized, streets are not, and a code typed for one shipment is in the file', () => {
  const v = (address1: string, address2 = '', address3 = '') => accessLine({ address1, address2, address3 } as never);
  assert.deepEqual([v('A', 'B', 'GATE: *1234# / LOCK: 1234'), v('A', 'B', 'UNIT 42 - CODE 0000'), v('A', '(get key from office)')], ['address3', 'address3', 'address2']);
  assert.deepEqual([v('30 HAVELOCK STREET'), v('154 GATELAND DR.'), v('2 GATE STREET', 'UNIT 7')], [undefined, undefined, undefined]);
  const { list } = shipmentsOf(LIST, h, map, o, { 5: { address3: 'GATE: *1234# / LOCK: 1234' } });
  assert.equal(batchFiles(list, o)[0].split('\r\n')[0].split(',')[5], 'GATE: *1234# / LOCK: 1234');
});
test('a worldwide service is refused between Canadian addresses, as UPS does', () => {
  assert.deepEqual(['11', '02', '13', '01', '14', '65', '08', '07', '03', ''].map((c) => serviceFits(c, ['CA', 'CA'])), [true, true, true, true, true, false, false, false, false, false]);
  assert.deepEqual(['11', '13', '65'].map((c) => serviceFits(c, ['US'])), [true, false, true]);
  assert.deepEqual(['11', '13', '65'].map((c) => serviceFits(c, ['CA', 'US'])), [true, false, false]);
});
test('homes and businesses: read from the address, from the list, and shown when they disagree', () => {
  const p = (contact: string, company: string, address1: string, address2 = '') => placeOf({ contact, company, address1, address2, address3: '' } as never);
  assert.deepEqual([p('ANNE ROY', '501 - NORTH', '10 WHITE COURT'), p('ANNE ROY', '', '1 MAIN'), p('ANNE ROY', 'X', 'p-ENT ANNE ROY', '27 RUE CITADEL'), p('A', 'X', '1 MAIN', 'APP 2')], ['home', 'home', 'home', 'home']);
  assert.deepEqual([p('ANNE ROY', '501 - NORTH', 'CITY STORAGE - UNIT 3'), p('A', 'EXAMPLE CO. LTD', '1 MAIN'), p('A', '', 'ENTREPÔT PUBLIC', 'PORTE #4'), p('A', '', 'INSTORAGE LP')], ['business', 'business', 'business', 'business']);
  assert.equal(p('ANNE ROY', 'SUNSET', '1 MAIN'), 'unsure');
  const rows = [['Name', 'Address', 'City', 'Province', 'Postal code', 'Res Ind'], ['ANNE ROY', '1 MAIN ST', 'TORONTO', 'ON', 'M5V2T6', '0'], ['SAM LEE', 'CITY STORAGE', 'TORONTO', 'ON', 'M5V2T6', 'Storage Unit'], ['PAT LEE', '2 MAIN ST', 'TORONTO', 'ON', 'M5V2T6', 'Residential'], ['JO LEE', '3 MAIN ST', 'TORONTO', 'ON', 'M5V2T6', '']];
  const m = guess(rows, 0);
  assert.deepEqual(m.residential?.cols, ['Res Ind']);
  const run = (x: Partial<Options>, f = {}) => shipmentsOf(rows, 0, m, { ...o, packaging: '1', ...x }, f).list.map((s) => s.values.residential + (s.place ? '?' : '')).join(' ');
  assert.equal(run({}), '0? 0 1 1');
  assert.equal(run({ homes: 'auto' }), '1 0 1 1');
  assert.equal(run({ homes: 'no' }), '0 0 0 0');
  assert.equal(run({}, { 2: { residential: '1' } }), '1 0 1 1');
  assert.equal(batchFiles(shipmentsOf(rows, 0, m, { ...o, homes: 'auto' }).list, o)[0].split('\r\n')[0].split(',')[11], '1');
});
test('a fixed number of boxes ignores the quantity; a missing quantity is asked for', () => {
  const m = { ...map, qty: { cols: ['# of signs'], fixed: '' } };
  assert.deepEqual(shipmentsOf(LIST, h, m, { ...o, boxes: 2, perBox: 20 }).list.map((s) => s.boxes), [2, 2, 2]);
  const { list } = shipmentsOf(LIST, h, { ...m, qty: { cols: ['adress3'], fixed: '' } }, { ...o, boxMode: 'qty', perBox: 20 });
  assert.deepEqual(list[0].problems, [{ field: 'qty', code: 'missing', level: 'error' }]);
});
