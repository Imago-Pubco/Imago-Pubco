/**
 * From a customer's distribution list to the file UPS imports (Batch File Shipping). Pure: no React, no storage.
 * UPS's rules: comma-separated, no header row, every column present in UPS's order, no comma inside a value, at most 250
 * shipments, one package per shipment, same origin and payment for the whole file (both picked on ups.com, not in it).
 */

export type FieldId = 'contact' | 'company' | 'address1' | 'address2' | 'address3' | 'city' | 'province' | 'postal' | 'country' | 'phone' | 'email' | 'ref1' | 'ref2' | 'qty' | 'weight' | 'length' | 'width' | 'height' | 'goods' | 'residential';

export interface Field {
  id: FieldId;
  fr: string;
  en: string;
  max: number;
  /** Position in UPS's file, from 1. None for what only helps to prepare it. */
  at?: number;
  /** Words a heading uses for it, without accents. */
  names: RegExp;
}

/** In the order headings are recognized: the most precise first. */
export const FIELDS: Field[] = [
  { id: 'email', fr: 'Courriel', en: 'Email', max: 50, at: 13, names: /e-?mail|courriel/ },
  { id: 'phone', fr: 'Téléphone', en: 'Phone', max: 15, at: 10, names: /phone|\btel\b|telephone|cell/ },
  { id: 'postal', fr: 'Code postal', en: 'Postal code', max: 10, at: 9, names: /postal|\bzip\b|\bc\.?p\.?$/ },
  { id: 'address3', fr: 'Adresse 3 (unité, code d’accès)', en: 'Address 3 (unit, entry code)', max: 35, at: 6, names: /ad+res+e?s?\s*(line|ligne)?\s*3/ },
  { id: 'address2', fr: 'Adresse 2', en: 'Address 2', max: 35, at: 5, names: /ad+res+e?s?\s*(line|ligne)?\s*2|suite|\bunit|appartement/ },
  { id: 'address1', fr: 'Adresse', en: 'Address', max: 35, at: 4, names: /ad+res|street|\brue\b/ },
  { id: 'city', fr: 'Ville', en: 'City', max: 30, at: 7, names: /\bcity\b|ville|municipal|\btown\b/ },
  { id: 'province', fr: 'Province', en: 'Province', max: 30, at: 8, names: /prov|\bstate\b|\bst\b|\betat\b/ },
  { id: 'country', fr: 'Pays', en: 'Country', max: 2, at: 3, names: /country|\bpays\b/ },
  { id: 'company', fr: 'Entreprise', en: 'Company', max: 35, at: 2, names: /company|entreprise|compagnie|\bstore( name)?$|magasin|succursale|banniere/ },
  { id: 'contact', fr: 'Nom du destinataire', en: 'Recipient name', max: 35, at: 1, names: /contact|attention|\battn\b|destinataire|recipient|^name$|^nom$|full name|nom complet/ },
  { id: 'weight', fr: 'Poids', en: 'Weight', max: 5, at: 16, names: /weight|poids/ },
  { id: 'length', fr: 'Longueur', en: 'Length', max: 4, at: 17, names: /length|longueur/ },
  { id: 'width', fr: 'Largeur', en: 'Width', max: 4, at: 18, names: /width|largeur/ },
  { id: 'height', fr: 'Hauteur', en: 'Height', max: 4, at: 19, names: /height|hauteur/ },
  { id: 'qty', fr: 'Quantité', en: 'Quantity', max: 9, names: /\bqty\b|quantit|\bqte\b|pieces/ },
  { id: 'ref1', fr: 'Référence 1', en: 'Reference 1', max: 35, at: 33, names: /^ref|\bpo\b|store (no|number|#)|no\.? magasin|territor/ },
  { id: 'ref2', fr: 'Référence 2', en: 'Reference 2', max: 35, at: 34, names: /(?!)/ },
  { id: 'residential', fr: 'Résidence', en: 'Residence', max: 1, at: 12, names: /resid|^res\b/ },
  { id: 'goods', fr: 'Description du contenu', en: 'Description of goods', max: 35, at: 21, names: /description of goods/ },
];
export const fieldOf = (id: FieldId) => FIELDS.find((f) => f.id === id)!;
const COLUMNS = 79;
export const MAX_SHIPMENTS = 250;

/** Within Canada, from Canada to elsewhere, or both. */
type Reach = 'ca' | 'abroad' | 'both';
/**
 * Codes under the names UPS gives them for shipments from Canada. UPS's template uses the American names (13 is "Next Day
 * Air Saver" there), and refuses a worldwide code such as 65 between two Canadian addresses.
 */
export const SERVICES: [code: string, name: string, reach: Reach][] = [
  ['11', 'Standard', 'both'], ['02', 'Expedited', 'ca'], ['13', 'Express Saver', 'ca'], ['01', 'Express', 'ca'], ['14', 'Express Early', 'ca'],
  ['12', '3 Day Select (US)', 'abroad'], ['08', 'Worldwide Expedited', 'abroad'], ['65', 'Worldwide Saver', 'abroad'], ['07', 'Worldwide Express', 'abroad'], ['54', 'Worldwide Express Plus', 'abroad'],
];
/** Can this service go to all these countries, from Canada? */
export function serviceFits(code: string, countries: string[]): boolean {
  const reach = SERVICES.find(([c]) => c === code)?.[2];
  return !!reach && (reach === 'both' || countries.every((c) => !c || (c === 'CA') === (reach === 'ca')));
}
export const PACKAGING: [string, string, string][] = [
  ['2', 'Votre propre boîte', 'Your own box'], ['1', 'Enveloppe UPS', 'UPS envelope'], ['4', 'UPS PAK', 'UPS PAK'], ['3', 'Tube UPS', 'UPS tube'], ['S', 'UPS Express Box (petite)', 'UPS Express Box (small)'], ['M', 'UPS Express Box (moyenne)', 'UPS Express Box (medium)'], ['L', 'UPS Express Box (grande)', 'UPS Express Box (large)'],
];

/** Where a field comes from: columns of the list (joined), else one value for every shipment. */
export interface Source {
  cols: string[];
  fixed: string;
}
export type Mapping = Partial<Record<FieldId, Source>>;

/** What the list does not say, the same for the whole file. */
export interface Options {
  service: string;
  packaging: string;
  units: 'KG' | 'LB';
  /** Boxes for each recipient: the same number for all, or their quantity divided by what fits in a box, rounded up. */
  boxMode: 'fixed' | 'qty';
  boxes: number;
  perBox: number;
  /** Which addresses are homes: what the list says (Imago's reading when it says nothing), Imago's reading, all, none. */
  homes: 'list' | 'auto' | 'yes' | 'no';
  /** UPS emails the recipient when it ships and when there is a problem. */
  notify: boolean;
  signature: '' | 'S' | 'A';
  /** Name of the UPS account to bill. A reminder: UPS asks for it on its site, the file has no place for it. */
  account: string;
}
export const NEW_OPTIONS: Options = { service: '', packaging: '2', units: 'KG', boxMode: 'fixed', boxes: 1, perBox: 0, homes: 'list', notify: false, signature: '', account: '' };

export interface Setup {
  id: string;
  name: string;
  map: Mapping;
  options: Options;
}

/* ---------------- reading the list ---------------- */

export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'];
const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' ');
const PROVINCE_NAMES: Record<string, string> = {
  quebec: 'QC', qc: 'QC', pq: 'QC', que: 'QC', ontario: 'ON', ont: 'ON', alberta: 'AB', alta: 'AB', 'british columbia': 'BC', 'colombie-britannique': 'BC', manitoba: 'MB', saskatchewan: 'SK', sask: 'SK',
  'nova scotia': 'NS', 'nouvelle-ecosse': 'NS', 'new brunswick': 'NB', 'nouveau-brunswick': 'NB', 'newfoundland and labrador': 'NL', newfoundland: 'NL', 'terre-neuve-et-labrador': 'NL', nf: 'NL',
  'prince edward island': 'PE', pei: 'PE', 'ile-du-prince-edouard': 'PE', yukon: 'YT', nunavut: 'NU', 'northwest territories': 'NT', 'territoires du nord-ouest': 'NT',
};
/** First letter of a Canadian postal code, and the provinces it serves. */
const POSTAL_OF: Record<string, string[]> = { A: ['NL'], B: ['NS'], C: ['PE'], E: ['NB'], G: ['QC'], H: ['QC'], J: ['QC'], K: ['ON'], L: ['ON'], M: ['ON'], N: ['ON'], P: ['ON'], R: ['MB'], S: ['SK'], T: ['AB'], V: ['BC'], X: ['NT', 'NU'], Y: ['YT'] };
const CA_POSTAL = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/;
const US_POSTAL = /^\d{5}(-?\d{4})?$/;
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** The row with the headings: the one that names the most fields. Titles above it are common. */
export function findHeader(rows: string[][]): number {
  let best = 0;
  let most = 0;
  rows.slice(0, 25).forEach((r, i) => {
    // An address is not a heading, even when its words look like one ("STORAGE - UNIT 3", "VINE STREET").
    if (r.some((c) => EMAIL.test(c) || CA_POSTAL.test(clean('postal', c)))) return;
    const cells = r.map(fold);
    const n = FIELDS.filter((f) => cells.some((c) => c && c.length < 40 && f.names.test(c))).length;
    if (n > most) [best, most] = [i, n];
  });
  return best;
}

export interface Column {
  /** Its heading, numbered when the list repeats it: how a saved setup finds it again. */
  key: string;
  at: number;
}
export function columnsOf(rows: string[][], header: number): Column[] {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const seen = new Map<string, number>();
  const out: Column[] = [];
  for (let at = 0; at < width; at++) {
    const name = rows[header]?.[at] ?? '';
    if (!name && !rows.slice(header + 1).some((r) => r[at])) continue;
    const base = name || `(${at + 1})`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({ key: n > 1 ? `${base} (${n})` : base, at });
  }
  return out;
}

/** Proposes a column for each field: by its heading, and only if what is under it looks right. */
export function guess(rows: string[][], header: number): Mapping {
  const cols = columnsOf(rows, header);
  const body = rows.slice(header + 1);
  const used = new Set<string>();
  const map: Mapping = {};
  const take = (id: FieldId, c: Column | undefined) => {
    if (!c) return;
    used.add(c.key);
    map[id] = { cols: [c.key], fixed: '' };
  };
  const looks = (id: FieldId, at: number) => {
    const v = body.map((r) => r[at] ?? '').filter(Boolean);
    return v.length > 0 && v.filter((x) => fits(id, x)).length >= v.length * 0.6;
  };
  for (const f of FIELDS) take(f.id, cols.find((c) => !used.has(c.key) && f.names.test(fold(rows[header]?.[c.at] ?? '')) && looks(f.id, c.at)));
  // Some lists repeat "Street Address" for each line of it.
  for (const id of ['address2', 'address3'] as const) if (!map[id] && map.address1) take(id, cols.find((c) => !used.has(c.key) && fieldOf('address1').names.test(fold(rows[header]?.[c.at] ?? ''))));
  // No heading said so, but the values cannot be anything else.
  for (const id of ['postal', 'email', 'province', 'phone'] as const) if (!map[id]) take(id, cols.find((c) => !used.has(c.key) && looks(id, c.at)));
  // An address without headings: the city is just before the province, the street lines before the city.
  if (!map.address1 && !map.city && map.province) {
    const to = cols.findIndex((c) => c.key === map.province!.cols[0]);
    let from = to;
    while (from > 0 && !used.has(cols[from - 1].key) && !rows[header]?.[cols[from - 1].at] && to - from < 4) from--;
    const run = cols.slice(from, to);
    take('city', run.pop());
    (['address1', 'address2', 'address3'] as const).forEach((id, i) => take(id, run[i]));
  }
  if (!map.country) map.country = { cols: [], fixed: 'CA' };
  return map;
}

/** Words of a place of business, without accents. A door number is a loading door. */
const BUSINESS = /storage|entrepos|entrepot|warehouse|u-?haul|\bmini store|\b(mart|store|shop|magasin|boutique|depanneur|office|bureau|ltd|ltee|limited|inc|corp|co|lp|llc|enr|tobacco|tabac|transport|logisti\w+|industri\w+|mall|plaza|hotel|motel|restaurant|cafe|pharmac\w+|clini\w+|hospital|hopital|school|ecole|university|universite|college|garage|door|porte|dock|quai)\b/;
export type Place = 'home' | 'business' | 'unsure';
/** A home or a business, from the words of the address. Unsure when a company we cannot place is at a plain street address. */
export function placeOf(v: Record<FieldId, string>): Place {
  const lines = fold([v.address1, v.address2, v.address3].join(' '));
  const company = fold(v.company);
  if (BUSINESS.test(lines) || BUSINESS.test(company)) return 'business';
  // Living there: the person's name is in the address, or it is an apartment.
  const name = fold(v.contact).split(/[\s.]+/).filter((w) => w.length > 2);
  if (/\b(app|apt|apartment|appartement|basement|sous-sol)\b/.test(lines) || (name.length > 1 && name.every((w) => lines.includes(w)))) return 'home';
  // No company, the person's own name, or only a sales territory ("50101 - NORTH").
  return !company || company === fold(v.contact) || /^\d+ - /.test(company) ? 'home' : 'unsure';
}

/** A value as UPS wants it. */
export function clean(id: FieldId, raw: string): string {
  // Commas and quotes break the file; accents may, depending on how UPS reads it.
  const s = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`]/g, "'").replace(/[–—]/g, '-').replace(/œ/g, 'oe').replace(/[,;"\r\n\t]/g, ' ').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
  if (id === 'postal') return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (id === 'province') return PROVINCE_NAMES[fold(raw).replace(/\.$/, '')] ?? s.toUpperCase().replace(/\./g, '');
  if (id === 'country') return ({ canada: 'CA', can: 'CA', 'united states': 'US', 'etats-unis': 'US', usa: 'US' } as Record<string, string>)[fold(raw)] ?? s.toUpperCase();
  if (id === 'residential') {
    const v = fold(raw);
    return /^(1|y|yes|o|oui|true|vrai|x)$|^resid|maison|domicile|\bhome\b|appart/.test(v) ? '1' : /^(0|n|no|non|false|faux)$|commerc|^business/.test(v) || BUSINESS.test(v) ? '0' : '';
  }
  if (id === 'phone') return s.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (id === 'weight' || id === 'length' || id === 'width' || id === 'height' || id === 'qty') {
    const n = parseFloat(raw.replace(/\s/g, '').replace(',', '.'));
    if (!(n > 0)) return '';
    // Never under what the box is: UPS bills the difference.
    return String(id === 'weight' ? Math.ceil(n * 10 - 1e-9) / 10 : Math.ceil(n - 1e-9));
  }
  return s;
}

/** Does this value look like that field? */
export function fits(id: FieldId, raw: string): boolean {
  const v = clean(id, raw);
  if (!v) return false;
  switch (id) {
    case 'postal': return CA_POSTAL.test(v) || US_POSTAL.test(v);
    case 'province': return PROVINCES.includes(v) || STATES.includes(v);
    case 'country': return /^[A-Z]{2}$/.test(v);
    case 'phone': return v.length >= 10 && v.length <= 15;
    case 'email': return EMAIL.test(raw.trim());
    case 'residential': return true;
    case 'city': return !/\d/.test(v);
    case 'contact': return /[a-z]/i.test(v) && !EMAIL.test(v);
    case 'weight': case 'length': case 'width': case 'height': case 'qty': return Number(v) > 0;
    default: return /[a-z0-9]/i.test(v);
  }
}

/* ---------------- shipments ---------------- */

export type Level = 'error' | 'warn';
export interface Problem {
  field: FieldId;
  level: Level;
  code: 'missing' | 'long' | 'invalid' | 'province' | 'handling';
  /** long: how many characters over. */
  over?: number;
}
export interface Shipment {
  /** Row of the sheet, from 1, as Excel shows it. */
  row: number;
  values: Record<FieldId, string>;
  boxes: number;
  problems: Problem[];
  /** To confirm: a home or a business. The list says one thing and the address another, or nothing tells. */
  place?: Place;
}
export type Fixes = Record<number, Partial<Record<FieldId, string>>>;

export function rawValue(cells: string[], cols: Column[], src: Source | undefined): string {
  if (!src) return '';
  const text = src.cols.map((k) => cells[cols.find((c) => c.key === k)?.at ?? -1] ?? '').filter(Boolean).join(' ');
  return src.cols.length ? text : src.fixed;
}

function check(v: Record<FieldId, string>, o: Options): Problem[] {
  const out: Problem[] = [];
  const add = (field: FieldId, code: Problem['code'], level: Level = 'error', over?: number) => out.push({ field, code, level, ...(over ? { over } : {}) });
  const abroad = v.country !== 'CA';
  const needed: FieldId[] = ['company', 'address1', 'city', 'country', ...(['CA', 'US'].includes(v.country) ? (['province', 'postal'] as const) : []), ...(abroad ? (['contact', 'phone', 'goods'] as const) : []), ...(o.packaging === '2' ? (['weight'] as const) : []), ...(o.notify ? (['email'] as const) : []), ...(o.boxMode === 'qty' ? (['qty'] as const) : [])];
  for (const id of needed) if (!v[id]) add(id, 'missing');
  // A person standing in for the company is corrected once, as the recipient.
  for (const f of FIELDS) if (f.at && v[f.id].length > f.max && !(f.id === 'company' && v.company === v.contact)) add(f.id, 'long', 'error', v[f.id].length - f.max);
  if (v.country && !/^[A-Z]{2}$/.test(v.country)) add('country', 'invalid');
  if (v.country === 'CA' && v.postal && !CA_POSTAL.test(v.postal)) add('postal', 'invalid');
  else if (v.country === 'US' && v.postal && !US_POSTAL.test(v.postal)) add('postal', 'invalid');
  if (v.province && ((v.country === 'CA' && !PROVINCES.includes(v.province)) || (v.country === 'US' && !STATES.includes(v.province)))) add('province', 'invalid');
  else if (v.country === 'CA' && CA_POSTAL.test(v.postal) && v.province && !POSTAL_OF[v.postal[0]]?.includes(v.province)) for (const id of ['postal', 'province'] as const) add(id, 'province');
  if (v.phone && (v.phone.length < 10 || v.phone.length > 15)) add('phone', 'invalid', abroad ? 'error' : 'warn');
  if (v.email && !EMAIL.test(v.email)) add('email', 'invalid', o.notify ? 'error' : 'warn');
  if (Number(v.weight) > (o.units === 'KG' ? 32 : 70)) add('weight', 'handling', 'warn');
  return out;
}

/** Every line of the list with an address becomes a shipment; totals and blank lines are set aside, and counted. */
export function shipmentsOf(rows: string[][], header: number, map: Mapping, o: Options, fixes: Fixes = {}): { list: Shipment[]; ignored: { row: number; text: string }[] } {
  const cols = columnsOf(rows, header);
  const list: Shipment[] = [];
  const ignored: { row: number; text: string }[] = [];
  rows.forEach((cells, i) => {
    if (i <= header || !cells.some(Boolean)) return;
    const row = i + 1;
    const from = (id: FieldId) => rawValue(cells, cols, map[id]?.cols.length ? map[id] : undefined);
    if (!fixes[row] && !from('address1') && !from('city') && !from('postal')) return ignored.push({ row, text: cells.filter(Boolean).slice(0, 3).join(' · ') });
    const values = Object.fromEntries(FIELDS.map((f) => [f.id, clean(f.id, fixes[row]?.[f.id] ?? rawValue(cells, cols, map[f.id]))])) as Record<FieldId, string>;
    // UPS requires the first address line: lists sometimes start on the second.
    const lines = [values.address1, values.address2, values.address3].filter(Boolean);
    if (!values.address1) [values.address1 = '', values.address2 = '', values.address3 = ''] = lines;
    // UPS wants a company or a name: a person at home is both.
    if (!values.company) values.company = values.contact;
    const place = placeOf(values);
    const said = fixes[row]?.residential !== undefined || o.homes === 'list' ? values.residential : '';
    values.residential = said || (o.homes === 'yes' || (o.homes !== 'no' && place === 'home') ? '1' : '0');
    const doubt = fixes[row]?.residential === undefined && ['list', 'auto'].includes(o.homes) && (said ? place !== 'unsure' && (said === '1') !== (place === 'home') : place === 'unsure');
    const qty = Number(values.qty) || 0;
    list.push({ row, values, boxes: o.boxMode === 'qty' ? (o.perBox > 0 && qty > 0 ? Math.ceil(qty / o.perBox) : 1) : Math.max(1, o.boxes), problems: check(values, o), ...(doubt ? { place } : {}) });
  });
  return { list, ignored };
}

/** The address line that tells the driver how to get in: a gate, a lock, a key. */
export function accessLine(v: Record<FieldId, string>): FieldId | undefined {
  return (['address3', 'address2', 'address1'] as const).find((id) => /\b(code|lock|cadenas|buzzer|key|cle)\b|\b(gate|barriere|sonnette)\b\s*[:#*\d]/i.test(v[id]));
}

/** How many lines give a value that looks right for the field, among those shipped. */
export function match(rows: string[][], header: number, map: Mapping, list: Shipment[], id: FieldId) {
  const cols = columnsOf(rows, header);
  const raw = list.map((s) => rawValue(rows[s.row - 1], cols, map[id])).filter(Boolean);
  return { filled: raw.length, good: raw.filter((x) => fits(id, x)).length, of: list.length };
}

/** The files to upload: UPS's columns, no headings, 250 shipments in each. */
export function batchFiles(list: Shipment[], o: Options): string[] {
  const lines = list.flatMap((s) => {
    const cells: string[] = Array(COLUMNS).fill('');
    const put = (at: number, v: string) => { cells[at - 1] = v; };
    for (const f of FIELDS) if (f.at) put(f.at, s.values[f.id]);
    if (o.packaging !== '2') for (const id of ['length', 'width', 'height'] as const) put(fieldOf(id).at!, '');
    put(12, s.values.residential || '0');
    put(14, o.packaging);
    put(20, o.units);
    put(25, o.service);
    put(26, o.signature);
    if (o.notify) [s.values.email, '1', '1', '0'].forEach((v, i) => put(36 + i, v));
    return Array<string>(s.boxes).fill(cells.join(','));
  });
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += MAX_SHIPMENTS) out.push(lines.slice(i, i + MAX_SHIPMENTS).join('\r\n') + '\r\n');
  return out;
}

/** The saved setup made for lists with these headings: all its columns are there. The most complete one wins. */
export function setupFor(setups: Setup[], cols: Column[]): Setup | undefined {
  const keys = new Set(cols.map((c) => c.key));
  const used = (s: Setup) => Object.values(s.map).flatMap((x) => x.cols);
  return setups.filter((s) => used(s).length > 3 && used(s).every((k) => keys.has(k))).sort((a, b) => used(b).length - used(a).length)[0];
}

/** A finished list, kept so both files can be made again. */
export interface SavedBatch {
  id: string;
  name: string;
  at: string;
  by: string;
  options: Options;
  list: Shipment[];
}
export const boxesOf = (list: Shipment[]) => list.reduce((n, s) => n + s.boxes, 0);

/** The finished list for people, in Excel: the corrected addresses and what was chosen for the boxes. */
export function listTable(list: Shipment[], o: Options, lang: 'fr' | 'en'): { columns: { header: string; width: number; type?: 'text' | 'number' }[]; rows: (string | number)[][] } {
  const fr = lang === 'fr';
  const shown = FIELDS_SHOWN.filter((id) => list.some((s) => s.values[id])).map(fieldOf);
  const number = (id: FieldId) => ['weight', 'length', 'width', 'height', 'qty'].includes(id);
  const service = SERVICES.find(([c]) => c === o.service)?.[1] ?? o.service;
  return {
    columns: [
      { header: fr ? 'Ligne' : 'Row', width: 7, type: 'number' },
      ...shown.map((f) => ({ header: fr ? f.fr : f.en, width: number(f.id) ? 10 : Math.min(36, Math.max(12, ...list.map((s) => s.values[f.id].length + 2))), type: number(f.id) ? ('number' as const) : ('text' as const) })),
      { header: fr ? 'Boîtes' : 'Boxes', width: 8, type: 'number' },
      { header: fr ? 'Unités' : 'Units', width: 9 },
      { header: 'Service UPS', width: 20 },
      { header: fr ? 'Compte UPS' : 'UPS account', width: 16 },
    ],
    rows: list.map((s) => [s.row, ...shown.map((f) => (number(f.id) ? (s.values[f.id] ? Number(s.values[f.id]) : '') : f.id === 'residential' ? (s.values[f.id] === '1' ? (fr ? 'Oui' : 'Yes') : (fr ? 'Non' : 'No')) : s.values[f.id])), s.boxes, o.units === 'KG' ? 'kg / cm' : 'lb / po', service, o.account]),
  };
}
const FIELDS_SHOWN: FieldId[] = ['contact', 'company', 'address1', 'address2', 'address3', 'city', 'province', 'postal', 'country', 'phone', 'email', 'ref1', 'ref2', 'qty', 'weight', 'length', 'width', 'height', 'goods', 'residential'];
