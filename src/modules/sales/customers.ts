/**
 * Access to the Business Central customers. READ ONLY: this file has no function that creates, changes or deletes anything.
 * With the server (API mode) the data comes live from Business Central; with `npm run dev` it is fictional demo data.
 */
import { API_MODE, api } from '@/data/db';
import type { CustomerCard, CustomerRow, ProbeResult, Rec, Section } from './customerTypes';

const PAGE = 50;

/* ---------- demo data (browser mode only) ---------- */

const ok = <T,>(data: T): Section<T> => ({ state: 'ok', data });
const DEMO: { row: CustomerRow; standard: Rec; extra: Partial<CustomerCard> }[] = [
  {
    row: { id: 'd1', number: 'C00010', name: 'Maison Élégance Cosmétiques', city: 'Montréal', province: 'QC', country: 'CA', phone: '514 555-0142', email: 'achats@elegance.example', currency: 'CAD', balanceDue: 18420.5, blocked: '' },
    standard: { number: 'C00010', displayName: 'Maison Élégance Cosmétiques', type: 'Company', addressLine1: '1200 rue Sherbrooke O.', city: 'Montréal', state: 'QC', country: 'CA', postalCode: 'H3G 1H5', phoneNumber: '514 555-0142', email: 'achats@elegance.example', website: 'https://elegance.example', salespersonCode: 'JT', taxRegistrationNumber: '123456789 RT0001', taxLiable: true, creditLimit: 50000, balanceDue: 18420.5, blocked: '', lastModifiedDateTime: '2026-11-18T14:02:00Z' },
    extra: {
      paymentTerms: ok({ code: 'NET30', displayName: 'Net 30 jours', dueDateCalculation: '30D', discountPercent: 0 }),
      currency: ok({ code: 'CAD', displayName: 'Dollar canadien', symbol: '$' }),
      paymentMethod: ok({ code: 'EFT', displayName: 'Virement' }),
      shipmentMethod: ok({ code: 'FOB-MTL', displayName: 'FAB Montréal' }),
      financial: ok({ balance: 18420.5, totalSalesExcludingTax: 212400, overdueAmounts: 3200, creditLimit: 50000 }),
      contacts: ok([
        { number: 'CT000112', displayName: 'Julie Tremblay', type: 'Person', email: 'julie@elegance.example', phoneNumber: '514 555-0143', jobTitle: 'Directrice des achats' },
        { number: 'CT000113', displayName: 'Marc Lavoie', type: 'Person', email: 'marc@elegance.example', phoneNumber: '514 555-0144', jobTitle: 'Contrôleur' },
      ]),
      card: ok({ No: 'C00010', Name: 'Maison Élégance Cosmétiques', Pubco_Segment: 'Cosmétiques', Pubco_Packaging_Contact: 'Julie Tremblay', Pubco_FSC_Required: true, Pubco_Annual_Volume: 480000 }),
      shipTo: ok([
        { Code: 'ENTREPOT', Name: 'Entrepôt Laval', Address: '4100 boul. Industriel', City: 'Laval', County: 'QC', Post_Code: 'H7L 4S3', Contact: 'Réception' },
        { Code: 'BOUTIQUE', Name: 'Boutique Vieux-Montréal', Address: '88 rue Saint-Paul E.', City: 'Montréal', County: 'QC', Post_Code: 'H2Y 1G6', Contact: 'Gérante' },
      ]),
    },
  },
  {
    row: { id: 'd2', number: 'C00024', name: 'Distribution Nordet', city: 'Québec', province: 'QC', country: 'CA', phone: '418 555-0110', email: 'marc@nordet.example', currency: 'CAD', balanceDue: 0, blocked: '' },
    standard: { number: 'C00024', displayName: 'Distribution Nordet', type: 'Company', addressLine1: '55 rue des Entrepreneurs', city: 'Québec', state: 'QC', country: 'CA', postalCode: 'G1P 4C8', phoneNumber: '418 555-0110', email: 'marc@nordet.example', salespersonCode: 'MG', taxLiable: true, creditLimit: 25000, balanceDue: 0, blocked: '', lastModifiedDateTime: '2026-10-02T09:15:00Z' },
    extra: {
      paymentTerms: ok({ code: 'NET45', displayName: 'Net 45 jours', dueDateCalculation: '45D', discountPercent: 0 }),
      currency: ok({ code: 'CAD', displayName: 'Dollar canadien', symbol: '$' }),
      financial: ok({ balance: 0, totalSalesExcludingTax: 88100, overdueAmounts: 0, creditLimit: 25000 }),
      contacts: ok([{ number: 'CT000201', displayName: 'Marc Gagnon', type: 'Person', email: 'marc@nordet.example', phoneNumber: '418 555-0111', jobTitle: 'Acheteur' }]),
      // Shows what the screen says when a section cannot be read.
      shipTo: { state: 'forbidden', http: 403, message: 'The permission set does not allow reading table "Ship-to Address" (222).' },
    },
  },
  {
    row: { id: 'd3', number: 'C00031', name: 'Great Lakes Retail Co.', city: 'Toronto', province: 'ON', country: 'CA', phone: '416 555-0188', email: 'emma@greatlakes.example', currency: 'USD', balanceDue: 6150, blocked: 'Ship' },
    standard: { number: 'C00031', displayName: 'Great Lakes Retail Co.', type: 'Company', addressLine1: '200 Bay Street', city: 'Toronto', state: 'ON', country: 'CA', postalCode: 'M5J 2J2', phoneNumber: '416 555-0188', email: 'emma@greatlakes.example', salespersonCode: 'JT', taxLiable: false, creditLimit: 15000, balanceDue: 6150, blocked: 'Ship', lastModifiedDateTime: '2026-09-21T16:40:00Z' },
    extra: {
      paymentTerms: ok({ code: 'NET30', displayName: 'Net 30 jours', dueDateCalculation: '30D', discountPercent: 0 }),
      currency: ok({ code: 'USD', displayName: 'Dollar américain', symbol: '$' }),
      financial: ok({ balance: 6150, totalSalesExcludingTax: 41200, overdueAmounts: 6150, creditLimit: 15000 }),
      contacts: ok([{ number: 'CT000305', displayName: 'Emma Wilson', type: 'Person', email: 'emma@greatlakes.example', phoneNumber: '416 555-0189', jobTitle: 'Buyer' }]),
    },
  },
];

/** The extra columns of the BC Customer List (served by the optional OData list service). */
const LIST_EXTRA: Record<string, Partial<CustomerRow>> = {
  C00010: { responsibilityCenter: '', locationCode: 'MTL', contact: 'Julie Tremblay', overdue: 3200, sales: 212400, payments: 193979.5 },
  C00024: { responsibilityCenter: '', locationCode: 'MTL', contact: 'Marc Gagnon', overdue: 0, sales: 88100, payments: 88100 },
  C00031: { responsibilityCenter: 'ONT', locationCode: 'MTL', contact: 'Emma Wilson', overdue: 6150, sales: 41200, payments: 35050 },
};

const demoCard =(d: (typeof DEMO)[number]): CustomerCard => ({
  environment: 'Démonstration',
  dedicatedApp: true,
  standard: ok(d.standard),
  currency: d.extra.currency ?? ok(null),
  paymentTerms: d.extra.paymentTerms ?? ok(null),
  paymentMethod: d.extra.paymentMethod ?? ok(null),
  shipmentMethod: d.extra.shipmentMethod ?? ok(null),
  financial: d.extra.financial ?? ok(null),
  contacts: d.extra.contacts ?? ok([]),
  history: ok(
    d.row.number === 'C00010' ? { quotes: 2, orders: 3, invoices: 17, creditMemos: 1, shipments: 25 } : d.row.number === 'C00024' ? { quotes: 0, orders: 1, invoices: 9, creditMemos: 0, shipments: 12 } : { quotes: 1, orders: 0, invoices: 4, creditMemos: 0, shipments: 5 },
  ),
  card: d.extra.card ?? { state: 'notConfigured', message: 'BC_ODATA_CUSTOMER_CARD' },
  shipTo: d.extra.shipTo ?? { state: 'notConfigured', message: 'BC_ODATA_SHIPTO' },
  contactsOData: { state: 'notConfigured', message: 'BC_ODATA_CONTACTS' },
});

/* ---------- read-only access ---------- */

/** Search by number or name. `skip` pages through the results. */
export async function listCustomers(q: string, skip = 0): Promise<{ rows: CustomerRow[]; hasMore: boolean }> {
  if (API_MODE) return api(`/bc/customers?${new URLSearchParams({ q, skip: String(skip), top: String(PAGE) })}`);
  const s = q.trim().toLowerCase();
  const rows = DEMO.map((d) => ({ ...d.row, ...LIST_EXTRA[d.row.number] })).filter((r) => !s || r.number.toLowerCase().startsWith(s) || r.name.toLowerCase().includes(s));
  return { rows: rows.slice(skip, skip + PAGE), hasMore: rows.length > skip + PAGE };
}

export async function getCustomer(number: string): Promise<CustomerCard | null> {
  if (API_MODE) {
    try {
      return await api<CustomerCard>(`/bc/customers/${encodeURIComponent(number)}`);
    } catch (e) {
      if ((e as { status?: number }).status === 404) return null;
      throw e;
    }
  }
  const d = DEMO.find((x) => x.row.number.toLowerCase() === number.toLowerCase());
  return d ? demoCard(d) : null;
}

/** For the administrator: what the connection can and cannot read. */
export async function probeCustomers(): Promise<ProbeResult> {
  if (API_MODE) return api('/bc/customers/probe');
  const c = demoCard(DEMO[1]);
  return {
    environment: 'Démonstration',
    dedicatedApp: true,
    customer: 'C00024 — Distribution Nordet',
    lines: [
      { section: 'API v2.0 · customers', state: 'ok', fields: Object.keys(DEMO[1].standard).length },
      { section: 'API v2.0 · customerFinancialDetails', state: 'ok', fields: 4 },
      { section: 'API v2.0 · contacts', state: 'ok', fields: 5 },
      { section: 'OData · fiche client (champs personnalisés)', state: c.card.state, message: c.card.message },
      { section: 'OData · adresses de livraison', state: c.shipTo.state, http: c.shipTo.http, message: c.shipTo.message },
    ],
  };
}

export const IS_DEMO = !API_MODE;
