/**
 * What the assistant's platform-wide search looks through, shared by the server (live data) and the browser demo.
 *
 * Each source is one collection: what to call its records, how to title them and which Imago page opens them.
 * Who may see a source is decided elsewhere, by the same read rules as the rest of the API: a person only ever finds
 * records they could already open. Collections that hold settings, rates or other confidential data are not listed.
 */

export type Rec = Record<string, unknown>;
type L = { fr: string; en: string };

export interface SearchSource {
  collection: string;
  kind: L;
  /** The page that shows this record (a same-origin path). */
  url: (d: Rec) => string;
  /** Main line, then secondary line (both plain text). */
  title: (d: Rec) => string;
  sub?: (d: Rec) => string;
}

export interface SearchHit {
  kind: L;
  title: string;
  sub: string;
  url: string;
  /** Higher is better. */
  score: number;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const pick = (d: Rec, ...keys: string[]) => keys.map((k) => str(d[k])).find(Boolean) ?? '';
const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');
const id = (d: Rec) => encodeURIComponent(str(d.id));
const nested = (d: Rec, key: string, field: string) => (d[key] && typeof d[key] === 'object' ? str((d[key] as Rec)[field]) : '');

/** A sensible title for any record: its number or code with its name. */
const generic = (d: Rec) => join(pick(d, 'no', 'number', 'code'), pick(d, 'name', 'title', 'displayName', 'subject', 'customer', 'vendorName', 'client')) || str(d.id);

export const SEARCH_SOURCES: SearchSource[] = [
  // Sales
  { collection: 'sales.requests', kind: { fr: 'Demande', en: 'Request' }, url: (d) => `/sales/requests/${id(d)}`, title: (d) => join(str(d.no), str(d.customer)), sub: (d) => str(d.description) },
  { collection: 'sales.quotes', kind: { fr: 'Soumission', en: 'Quote' }, url: (d) => (d.requestId ? `/sales/requests/${encodeURIComponent(str(d.requestId))}` : '/sales/requests'), title: (d) => join(str(d.no), str(d.customer)) },
  { collection: 'hubspotLeads', kind: { fr: 'Lead', en: 'Lead' }, url: (d) => `/sales/leads?q=${encodeURIComponent(str(d.email) || str(d.name))}`, title: (d) => str(d.name), sub: (d) => join(str(d.company), str(d.email), str(d.city)) },
  // Production
  { collection: 'wo.orders', kind: { fr: 'Bon de travail', en: 'Work order' }, url: (d) => `/workorders/${id(d)}`, title: (d) => join(str(d.no), str(d.customer)), sub: (d) => pick(d, 'description', 'title', 'product') },
  { collection: 'est.estimates', kind: { fr: 'Estimation', en: 'Estimate' }, url: (d) => `/estimating/${id(d)}`, title: generic, sub: (d) => pick(d, 'clientName', 'client', 'customer', 'description') },
  { collection: 'est.clients', kind: { fr: 'Client (estimation)', en: 'Client (estimating)' }, url: () => '/estimating/list', title: generic, sub: (d) => pick(d, 'city', 'email', 'phone') },
  { collection: 'est.productCatalog', kind: { fr: 'Produit', en: 'Product' }, url: () => '/estimating/materials', title: generic, sub: (d) => str(d.description) },
  { collection: 'est.materials', kind: { fr: 'Matériau', en: 'Material' }, url: () => '/estimating/materials', title: generic, sub: (d) => pick(d, 'description', 'supplier') },
  { collection: 'pur.requisitions', kind: { fr: 'Réquisition', en: 'Requisition' }, url: () => '/purchasing/requisitions', title: generic, sub: (d) => pick(d, 'description', 'supplier', 'vendorName') },
  { collection: 'pur.orders', kind: { fr: 'Commande d’achat', en: 'Purchase order' }, url: () => '/purchasing/orders', title: generic, sub: (d) => pick(d, 'supplier', 'vendorName', 'description') },
  { collection: 'ship.labels', kind: { fr: 'Étiquette d’expédition', en: 'Shipping label' }, url: (d) => `/shipping/${id(d)}`, title: (d) => join(str(d.no), nested(d, 'to', 'name') || nested(d, 'shipTo', 'name')), sub: (d) => join(nested(d, 'to', 'city'), pick(d, 'carrier', 'trackingNumber', 'reference')) },
  { collection: 'ship.addresses', kind: { fr: 'Adresse', en: 'Address' }, url: () => '/shipping/addresses', title: (d) => join(str(d.code), str(d.name)), sub: (d) => join(str(d.city), str(d.province ?? d.state)) },
  // Accounting
  { collection: 'acc.invoices', kind: { fr: 'Facture fournisseur', en: 'Vendor invoice' }, url: (d) => `/accounting/invoices/${id(d)}`, title: (d) => join(str(d.vendorName), str(d.invoiceNo)), sub: (d) => pick(d, 'poNumber', 'stage', 'status') },
  { collection: 'acc.pos', kind: { fr: 'Bon de commande (courriel)', en: 'Purchase order (e-mail)' }, url: (d) => `/accounting/po/${id(d)}`, title: (d) => join(pick(d, 'poNumber', 'bcOrderNo', 'no'), pick(d, 'customer', 'customerName', 'vendorName', 'partyName')), sub: (d) => pick(d, 'subject', 'stage') },
  { collection: 'bc.salesOrders', kind: { fr: 'Commande client (BC)', en: 'Sales order (BC)' }, url: () => '/accounting/customers/purchase-orders', title: (d) => join(str(d.no ?? d.number), pick(d, 'customerName', 'customer')) },
  { collection: 'bc.invoices', kind: { fr: 'Facture client (BC)', en: 'Customer invoice (BC)' }, url: () => '/accounting/customers/invoices', title: (d) => join(str(d.no ?? d.number), pick(d, 'customerName', 'customer')) },
  // Projects and goals
  { collection: 'pm.projects', kind: { fr: 'Projet', en: 'Project' }, url: (d) => `/tools/pm/projects/${id(d)}`, title: generic, sub: (d) => pick(d, 'clientName', 'status', 'description') },
  { collection: 'pm.clients', kind: { fr: 'Client (projets)', en: 'Client (projects)' }, url: () => '/tools/pm/clients', title: generic },
  { collection: 'pm.tasks', kind: { fr: 'Tâche de projet', en: 'Project task' }, url: (d) => (d.projectId ? `/tools/pm/projects/${encodeURIComponent(str(d.projectId))}` : '/tools/pm/tasks'), title: generic, sub: (d) => pick(d, 'status', 'description') },
  { collection: 'align.rocks', kind: { fr: 'Objectif trimestriel', en: 'Quarterly goal' }, url: (d) => `/align/rocks/${id(d)}`, title: generic, sub: (d) => pick(d, 'description', 'status') },
  { collection: 'align.tasks', kind: { fr: 'Tâche hebdo', en: 'Weekly task' }, url: () => '/align/tasks', title: generic },
  { collection: 'align.huddles', kind: { fr: 'Huddle', en: 'Huddle' }, url: (d) => `/align/huddles/${id(d)}`, title: generic },
  { collection: 'cmp.frameworks', kind: { fr: 'Référentiel de conformité', en: 'Compliance framework' }, url: (d) => `/compliance/frameworks/${id(d)}`, title: generic },
  { collection: 'cmp.documents', kind: { fr: 'Document de conformité', en: 'Compliance document' }, url: () => '/compliance', title: generic },
  // Microsoft 365
  { collection: 'o365.tenants', kind: { fr: 'Locataire Microsoft 365', en: 'Microsoft 365 tenant' }, url: () => '/o365', title: (d) => pick(d, 'name', 'displayName', 'domain'), sub: (d) => pick(d, 'domain', 'tenantId') },
  { collection: 'o365.sigTemplates', kind: { fr: 'Signature de courriel', en: 'E-mail signature' }, url: (d) => `/o365/signatures/${id(d)}`, title: generic },
];

/** Fields never searched (internal ids, file data, history). */
const SKIP_KEYS = new Set(['id', 'passwordHash', 'salt', 'fileId', 'history', 'data', 'image', 'images', 'logo', 'html', 'attachments', 'analysis']);

/** Every text value of a record (nested objects and lists included), for matching. */
export function textOf(d: unknown, depth = 0): string {
  if (depth > 3 || d == null) return '';
  if (typeof d === 'string') return d;
  if (typeof d === 'number') return String(d);
  if (Array.isArray(d)) return d.slice(0, 50).map((v) => textOf(v, depth + 1)).join(' ');
  if (typeof d === 'object')
    return Object.entries(d as Rec)
      .filter(([k]) => !SKIP_KEYS.has(k))
      .map(([, v]) => textOf(v, depth + 1))
      .join(' ');
  return '';
}

/** Lower case, accents removed: "Équipe" matches "equipe". */
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** The words of a question worth searching for (short filler words in French and English dropped). */
const STOP = new Set(
  'le la les un une des du de d l au aux et ou en dans pour sur avec par est sont qui que quoi ou trouve trouver cherche chercher montre montrer voir afficher donne moi mon ma mes the a an of to in on for with and or is are find show me my where what which look looking search get open give all tout tous toutes'.split(' '),
);
export function queryWords(q: string): string[] {
  return norm(q)
    .split(/[^a-z0-9@._-]+/)
    .filter((w) => w.length >= 2 && !STOP.has(w));
}

/** Scores one record against the words: every word must appear; words in the title count more. */
export function scoreRecord(src: SearchSource, d: Rec, words: string[]): SearchHit | null {
  if (!words.length) return null;
  const title = src.title(d) || generic(d);
  const sub = src.sub?.(d) ?? '';
  // The record's kind counts too: "facture cascades" finds the Cascades vendor invoices.
  const hay = `${norm(textOf(d))} ${norm(`${src.kind.fr} ${src.kind.en}`)}`;
  if (!words.every((w) => hay.includes(w))) return null;
  const t = norm(title);
  let score = 1;
  for (const w of words) {
    if (t.includes(w)) score += 3;
    if (t.startsWith(w) || t.includes(` ${w}`)) score += 2;
    if (norm(sub).includes(w)) score += 1;
  }
  return { kind: src.kind, title, sub: sub.slice(0, 140), url: src.url(d), score };
}
