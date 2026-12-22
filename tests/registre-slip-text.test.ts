import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSlipText, type TextItem } from '../src/modules/registre/slipText.ts';

// Positions as pdf.js gives them for a slip printed to PDF from Business Central (L28237 layout).
const t = (x: number, y: number, str: string): TextItem => ({ x, y, str });
const L28237: TextItem[] = [
  t(515, 744, 'L28237'), t(372, 744, 'SHIPMENT'), t(373, 727, 'DATE:'), t(421, 727, '(yyyy-mm-dd)'), t(520, 724, '2026-11-26'), t(255, 719, '(L28237)'),
  t(372, 692, 'Transporteur'), t(372, 679, 'P.O. Number'), t(484, 679, '67368'), t(372, 666, 'SalesPerson:'), t(484, 667, 'SÉBASTIEN'),
  t(372, 652, 'Our Order No.'), t(483, 652, 'C24471'), t(372, 639, 'Votre référence'), t(483, 639, 'CARTES 11X7'),
  t(32, 614.7, 'Facturé à'), t(93, 614.7, 'C2126'), t(333, 614.7, 'Expédié à'),
  t(32, 594, 'CopyCo (VMX)'), t(32, 582, 'Pierre Demers'), t(32, 570, '3195 rue de Miniac'), t(32, 558, 'St-Laurent, QC H4S 1S9'), t(32, 546, 'Canada'),
  t(333, 592.7, 'Entreposage Herger Logistique'), t(333, 581, 'Félix Guillet'), t(333, 569, '3655 boul. Losch'), t(333, 557, 'Saint-Hubert, QC J3Y 5T7'), t(333, 545, 'Canada'),
  t(32, 507, '(514) 331-3000'),
  t(35, 452, 'No. article'), t(118, 452, 'Description'), t(361, 452, 'Unit'), t(402, 452, 'Qté com'), t(462, 464, 'Qty'), t(454, 452, 'Shipped'), t(521, 452, 'BO'),
  t(35, 433, 'PRES'), t(118, 433, 'CARTES 11X7'), t(359, 433, 'Unité'), t(407, 433, '21000'), t(525, 433, '0'),
  t(35, 414, 'PRES'), t(118, 414, 'LIVRAISON'), t(359, 414, 'Unité'), t(417, 414, '1'), t(468, 414, '1'), t(525, 414, '0'),
  t(34, 94, 'TERMES ET CONDITIONS : Aucun matériel retournable sans notre autorisation.'), t(282, 32, 'Page : 1/1'),
];

test('reads the printed slip: order, customer, ship-to, lines', () => {
  const r = parseSlipText(L28237)!;
  const b = r.shipment;
  assert.equal(b.no, 'L28237');
  assert.equal(b.orderNo, 'C24471');
  assert.equal(b.date, '2026-11-26');
  assert.equal(b.customerNo, 'C2126');
  assert.equal(b.customerName, 'CopyCo (VMX)');
  assert.equal(b.customerPo, '67368');
  assert.equal(b.salesperson, 'SÉBASTIEN');
  assert.deepEqual(b.shipTo, { name: 'Entreposage Herger Logistique', contact: 'Félix Guillet', address: '3655 boul. Losch', city: 'Saint-Hubert', region: 'QC', postalCode: 'J3Y 5T7', country: 'Canada' });
  // Shipped column blank on the first line: the ordered quantity is used.
  assert.deepEqual(b.lines.map((l) => [l.quantity, l.description]), [[21000, 'CARTES 11X7'], [1, 'LIVRAISON']]);
  assert.equal(r.carrier, '');
});

test('English labels, a carrier code and a wrapped description', () => {
  const items = L28237.map((i) => ({ ...i, str: ({ Transporteur: 'Ship Via:', 'Facturé à': 'Bill to', 'Expédié à': 'Ship to', 'Votre référence': 'Your Reference' } as Record<string, string>)[i.str] ?? i.str }));
  items.push(t(483, 691, 'FEDFREIGHT'), t(118, 424, 'premium bullion'));
  const r = parseSlipText(items)!;
  assert.equal(r.carrier, 'FEDFREIGHT');
  assert.equal(r.shipment.shipTo.name, 'Entreposage Herger Logistique');
  assert.equal(r.shipment.lines[0].description, 'CARTES 11X7 premium bullion');
});

test('a page without an L number (a scan, another document) is not a slip', () => {
  assert.equal(parseSlipText([]), undefined);
  assert.equal(parseSlipText([t(10, 10, 'Bonjour')]), undefined);
});
