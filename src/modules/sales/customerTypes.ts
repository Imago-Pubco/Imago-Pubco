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
  /** Columns of the BC Customer List page: only filled when the OData list service is published (BC_ODATA_CUSTOMER_LIST). */
  responsibilityCenter?: string;
  locationCode?: string;
  contact?: string;
  overdue?: number | null;
  sales?: number | null;
  payments?: number | null;
}

export type SectionState = 'ok' | 'forbidden' | 'notFound' | 'notConfigured' | 'error';
export interface Section<T> {
  state: SectionState;
  /** HTTP status and BC message when it did not work: this is what to give to the BC administrator. */
  http?: number;
  message?: string;
  data?: T;
}
export type Rec = Record<string, unknown>;

/** One sales invoice of the customer (posted or not), the little BC gives to draw the dashboard. */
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
  /** The customer's latest sales invoices (up to 500): drives the dashboard charts. */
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
