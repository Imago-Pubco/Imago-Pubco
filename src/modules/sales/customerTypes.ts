/** Business Central customers (read-only). Shared by the server connector and the Ventes → Clients screens. */

export interface CustomerRow {
  id: string;
  number: string;
  name: string;
  city: string;
  province: string;
  country: string;
  phone: string;
  email: string;
  currency: string;
  balanceDue: number | null;
  /** BC "Blocked" value: empty, Ship, Invoice or All. */
  blocked: string;
  /** BC salesperson code (Pubco representative). */
  salesperson: string;
  /** Columns of the BC Customer List page: only filled when the OData list service is published (BC_ODATA_CUSTOMER_LIST). */
  responsibilityCenter?: string;
  locationCode?: string;
  contact?: string;
  overdue?: number | null;
  sales?: number | null;
  payments?: number | null;
}

/** A Pubco representative (Ventes → Clients filter), kept in Imago; `code` is the BC salesperson code. */
export interface SalesRep {
  id: string;
  code: string;
  name: string;
  email: string;
  active: boolean;
}

/** 'loading': not read yet (the card's sales come apart from the card, after it). */
export type SectionState = 'ok' | 'forbidden' | 'notFound' | 'notConfigured' | 'error' | 'loading';
export interface Section<T> {
  state: SectionState;
  /** HTTP status and BC message when it did not work: this is what to give to the BC administrator. */
  http?: number;
  message?: string;
  data?: T;
}
export type Rec = Record<string, unknown>;

/**
 * BC's "Blocked" value as a word, or '' when the customer is not blocked. BC sends "not blocked" as an empty string,
 * a space, "_blank_" or "_x0020_" (an encoded space) depending on the API.
 */
export const blockedValue = (v: unknown): string => {
  const s = String(v ?? '').replace(/_x0020_/gi, ' ').replace(/^_blank_$/i, '').trim();
  return /^(none|aucun)$/i.test(s) ? '' : s;
};

/** One sales invoice of the customer (posted or not), the little BC gives to draw the dashboard. */
/** The customer dashboard reads the invoices of the last INVOICE_YEARS full calendar years plus this year (at most INVOICE_MAX). */
export const INVOICE_YEARS = 5;
export const INVOICE_MAX = 5000;

export interface InvoiceLite {
  number: string;
  /** yyyy-mm-dd */
  invoiceDate: string;
  dueDate: string;
  /** Amount before tax, in the document currency. */
  total: number;
  totalIncl: number;
  /** What is still to be paid (0 when paid). */
  remaining: number;
  /** BC status: Draft, In Review, Open, Paid, Canceled, Corrective. */
  status: string;
  currency: string;
}

export interface CustomerCard {
  environment: string;
  /** True when the dedicated read-only app is used; false means the main (read and write) app is used. */
  dedicatedApp: boolean;
  /** Standard card fields as BC returns them (API v2.0). */
  standard: Section<Rec>;
  currency: Section<Rec | null>;
  paymentTerms: Section<Rec | null>;
  paymentMethod: Section<Rec | null>;
  shipmentMethod: Section<Rec | null>;
  financial: Section<Rec | null>;
  contacts: Section<Rec[]>;
  /** How many quotes, orders, invoices, credit memos and shipments the customer has (capped at 500 each). */
  history: Section<Record<'quotes' | 'orders' | 'invoices' | 'creditMemos' | 'shipments', number>>;
  /** The customer's sales invoices of the last INVOICE_YEARS years (plus older open ones): drives the dashboard charts. */
  invoices: Section<InvoiceLite[]>;
  /** Fields of the Customer Card page (includes the custom fields added by extensions), when the web service is published. */
  card: Section<Rec | null>;
  shipTo: Section<Rec[]>;
  /** Contacts from the contact web service, when published (richer than the API's). */
  contactsOData: Section<Rec[]>;
}

export interface ProbeLine {
  section: string;
  state: SectionState;
  http?: number;
  message?: string;
  fields?: number;
}
export interface ProbeResult {
  environment: string;
  dedicatedApp: boolean;
  customer?: string;
  lines: ProbeLine[];
}

/* ---------- customer documents (click-through from the card) ---------- */

export type DocType = 'quotes' | 'orders' | 'invoices' | 'creditMemos' | 'shipments';
export const DOC_TYPES: DocType[] = ['quotes', 'orders', 'invoices', 'creditMemos', 'shipments'];

/** One sales document of the customer, as listed. */
export interface DocRow {
  id: string;
  number: string;
  /** yyyy-mm-dd: document, order, invoice, credit memo or posting date. */
  date: string;
  dueDate: string;
  total: number;
  totalIncl: number;
  remaining: number | null;
  status: string;
  currency: string;
  externalNo: string;
}

/** A document with its lines; header and lines are BC's fields as returned. */
export interface DocDetail {
  type: DocType;
  id: string;
  number: string;
  header: Rec;
  lines: Rec[];
}

/** A contact kept in Imago for a BC customer (imported from HubSpot, a file or typed in). */
export interface CustomerContact {
  id: string;
  /** Business Central customer number; absent for a prospect. */
  customerNo?: string;
  /** The account (est.clients id): set on every contact added since accounts exist, and the only link for a prospect. */
  accountId?: string;
  name: string;
  email: string;
  phone: string;
  jobTitle: string;
  company: string;
  /** hubspot | file | manual */
  source: string;
  hubspotUrl?: string;
  importedAt: string;
  importedBy: string;
  /* Contact card (like a phone's address book); all optional, older contacts only have the fields above. */
  firstName?: string;
  lastName?: string;
  department?: string;
  /** Every number with its kind; `phone` above keeps the main one (the list and the export show it). */
  phones?: ContactPhone[];
  /** Other e-mail addresses (personal…); `email` above is the main one. */
  otherEmails?: string[];
  /** A personal address, other than the company's. */
  homeAddress?: ContactAddress;
  linkedinUrl?: string;
  birthday?: string;
  /** JPEG data URL, reduced to 256 px. */
  photo?: string;
  notes?: string;
  /** The Business Central contact this card completes (same e-mail), when it started from one. */
  bcKey?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type PhoneKind = 'work' | 'mobile' | 'home' | 'other';
export interface ContactPhone { kind: PhoneKind; number: string }
export interface ContactAddress { line1: string; line2: string; city: string; province: string; postalCode: string; country: string }

/** A contact proposed for import, before it is kept. */
export type ContactCandidate = Omit<CustomerContact, 'id' | 'customerNo' | 'accountId' | 'importedAt' | 'importedBy'>;
