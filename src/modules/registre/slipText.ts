import type { BcShipment } from './types';

/** One piece of text on a PDF page, with its position (PDF points, y grows upward). */
export interface TextItem {
  x: number;
  y: number;
  str: string;
  /** Width of the text, when known. */
  w?: number;
}

/** What the printed slip says: the posted shipment itself, plus the carrier if someone typed it in BC. */
export interface PrintedSlip {
  shipment: BcShipment;
  /** "Transporteur" printed on the slip (often empty: it is handwritten). */
  carrier: string;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const COUNTRY = /^(canada|usa|u\.s\.a\.|united states|etats-unis|mexique|mexico)$/i;
const CITY_LINE = /^(.*?),?\s+([A-Z]{2})\s+([A-Z]\d[A-Z] ?\d[A-Z]\d|\d{5}(-\d{4})?)$/;

/**
 * Reads a Pubco "SHIPMENT" slip (Posted Sales Shipment printed from Business Central) from the text of one page.
 * Works on the PDF's own text (a slip printed to PDF), not on a photo or a scan: those have no text and return undefined.
 */
export function parseSlipText(raw: TextItem[]): PrintedSlip | undefined {
  const items = raw.map((i) => ({ ...i, str: i.str.trim() })).filter((i) => i.str);
  const find = (label: string) => items.find((i) => norm(i.str) === norm(label));
  const findStart = (label: string) => items.find((i) => norm(i.str).startsWith(norm(label)));
  /** The text printed to the right of a label, on the same line. */
  const label = (...names: string[]) => names.map((n) => find(n) ?? findStart(n)).find(Boolean);
  const valueOf = (...names: string[]) => {
    const l = label(...names);
    if (!l) return '';
    const same = items.filter((i) => i !== l && Math.abs(i.y - l.y) <= 3 && i.x > l.x + 20 && i.x < l.x + 260).sort((a, b) => a.x - b.x);
    return same.map((i) => i.str).join(' ');
  };

  // The L number is printed big at the top; "(L28351)" under the barcode is the same number in brackets.
  const no = items.find((i) => /^L\d{4,}$/i.test(i.str))?.str.toUpperCase() ?? '';
  if (!no) return undefined;
  const date = items.find((i) => /^\d{4}-\d{2}-\d{2}$/.test(i.str))?.str ?? '';

  // Address blocks: the lines under "Facturé à" (bill-to) and "Expédié à" (ship-to), in their own column.
  const block = (...names: string[]) => {
    const l = label(...names);
    if (!l) return [];
    const col = items.filter((i) => i.y < l.y - 3 && Math.abs(i.x - l.x) <= 6).sort((a, b) => b.y - a.y);
    const out: string[] = [];
    let lastY = l.y;
    for (const i of col) {
      // The first line sits about 21 pt under the label, the next ones 12 pt apart: a bigger gap ends the block.
      if (lastY - i.y > (out.length ? 18 : 30) || out.length >= 7) break;
      out.push(i.str);
      lastY = i.y;
    }
    return out;
  };
  const address = (lines: string[]) => {
    const rest = [...lines];
    const country = rest.length && COUNTRY.test(rest[rest.length - 1]) ? rest.pop()! : '';
    let city = '';
    let region = '';
    let postalCode = '';
    const m = rest.length ? CITY_LINE.exec(rest[rest.length - 1]) : null;
    if (m) {
      rest.pop();
      [city, region, postalCode] = [m[1].trim(), m[2], m[3]];
    }
    const name = rest.shift() ?? '';
    // Name, then a contact person when there is more than a street left.
    const contact = rest.length >= 2 ? rest.shift()! : '';
    return { name, contact, address: rest.join(', '), city, region, postalCode, country };
  };
  const billTo = address(block('Facturé à', 'Bill to'));
  const shipTo = address(block('Expédié à', 'Ship to'));

  // Lines: under the column headers, until the terms at the bottom.
  const header = find('Description');
  const lines: BcShipment['lines'] = [];
  if (header) {
    const col = (label: string) => items.find((i) => norm(i.str) === norm(label) && Math.abs(i.y - header.y) <= 14)?.x;
    const xItem = col('No. article') ?? col('Item No.') ?? 0;
    const xDesc = header.x;
    const xUnit = col('Unit') ?? col('Unité') ?? xDesc + 240;
    const xOrdered = col('Qté com') ?? col('Qty Ord') ?? xUnit + 40;
    const xShipped = col('Shipped') ?? col('Qty') ?? xOrdered + 50;
    const xBo = col('BO') ?? xShipped + 65;
    const terms = items.find((i) => /^termes et conditions/i.test(norm(i.str)))?.y ?? 0;
    const body = items.filter((i) => i.y < header.y - 5 && i.y > terms + 5);
    const rows = new Map<number, typeof body>();
    for (const i of body) {
      const key = [...rows.keys()].find((y) => Math.abs(y - i.y) <= 3) ?? i.y;
      rows.set(key, [...(rows.get(key) ?? []), i]);
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a)) {
      const row = rows.get(y)!;
      const at = (from: number, to: number) => row.filter((i) => i.x >= from - 6 && i.x < to - 6).map((i) => i.str).join(' ');
      const description = at(xDesc, xUnit);
      if (!description || /^page\s*:/i.test(description)) continue;
      // Shipped quantity; when that column is blank, the ordered quantity.
      const qty = (t: string) => (t && Number.isFinite(Number(t.replace(/\s/g, '').replace(',', '.'))) ? Number(t.replace(/\s/g, '').replace(',', '.')) : 0);
      const quantity = qty(at(xShipped - 10, xBo)) || qty(at(xOrdered, xShipped - 10));
      const itemNo = at(xItem, xDesc);
      const uom = at(xUnit, xOrdered);
      const prev = lines[lines.length - 1];
      if (prev && !itemNo && !uom && !quantity) prev.description += ` ${description}`;
      else lines.push({ itemNo, description, uom, quantity });
    }
  }

  return {
    shipment: {
      no,
      orderNo: valueOf('Our Order No.', 'Notre no de commande').toUpperCase(),
      customerPo: valueOf('P.O. Number'),
      yourReference: valueOf('Votre référence', 'Your Reference'),
      salesperson: valueOf('SalesPerson'),
      date,
      customerNo: valueOf('Facturé à', 'Bill to'),
      customerName: billTo.name || shipTo.name,
      shipTo: shipTo.name ? shipTo : billTo,
      lines,
    },
    carrier: valueOf('Transporteur', 'Ship Via'),
  };
}
