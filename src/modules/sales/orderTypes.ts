/** Business Central sales orders as Ventes → Commandes shows them (read only). Shared by the server and the screens. */
import type { Rec } from './customerTypes';

export interface OrderRow {
  number: string;
  /** yyyy-mm-dd */
  orderDate: string;
  requestedDeliveryDate: string;
  customerNumber: string;
  customerName: string;
  /** The customer's PO number. */
  externalDocumentNumber: string;
  salesperson: string;
  status: string;
  fullyShipped: boolean;
  total: number;
  totalIncl: number;
  currency: string;
}

export interface OrderLine {
  sequence: number;
  lineType: string;
  itemNo: string;
  description: string;
  description2: string;
  quantity: number;
  uom: string;
  unitPrice: number;
  discountPercent: number;
  amount: number;
  shipped: number;
  invoiced: number;
  shipmentDate: string;
  location: string;
}

/** One order and everything attached to it in BC. Raw header kept so no field is lost. */
export interface OrderDetail {
  row: OrderRow;
  header: Rec;
  lines: OrderLine[];
  /** Posted shipments of this order (salesShipments with this order number). */
  shipments: Rec[];
  /** Invoices of this order (posted or draft, salesInvoices with this order number). */
  invoices: Rec[];
  /** Readable names of the payment terms and shipment method, when BC gives them. */
  paymentTerms: string;
  shipmentMethod: string;
  /** From the Sales Order page (42) web service; null when it is not published (BC_ODATA_SALES_ORDER). */
  page: { yourReference: string; dueDate: string } | null;
  environment: string;
  /** What could not be read (e.g. shipments refused by the connection), to show instead of an empty table. */
  warnings: string[];
}

/* ---------- Ventes → Commandes overview: every open order, its quantities and invoices, plus this month's invoiced orders ---------- */

/** An invoice linked to an order (BC salesInvoices.orderNumber). */
export interface InvoiceRef {
  number: string;
  /** yyyy-mm-dd */
  date: string;
  total: number;
  totalIncl: number;
  remaining: number;
  status: string;
}

/** Where an order stands: invoiced (from this month's invoices), shipped but not all invoiced, partly shipped, or nothing shipped yet. */
export type OrderState = 'invoiced' | 'toInvoice' | 'partial' | 'open';

export interface OverviewOrder extends OrderRow {
  state: OrderState;
  /** Before tax: what is shipped and not invoiced yet, and what is left to ship. */
  shippedNotInvoiced: number;
  toShipAmount: number;
  invoices: InvoiceRef[];
}

/**
 * Orders invoiced over the last 1 to 5 years, rebuilt from their invoices (BC deletes an order once it is fully shipped
 * and invoiced, so the invoices are what is left of it). One row per order number, state 'invoiced'; orderDate is empty
 * (the invoices do not carry it): the list shows the date of the first invoice instead.
 */
export interface OrdersHistory {
  years: number;
  /** yyyy-mm-dd: invoices from this day on. */
  since: string;
  orders: OverviewOrder[];
  loadedAt: string;
  environment: string;
  truncated: boolean;
}

export interface OrdersOverview {
  /** Open sales orders (BC deletes an order once it is fully shipped and invoiced). */
  orders: OverviewOrder[];
  /** Orders invoiced this month, rebuilt from the month's invoices (state 'invoiced'; amounts are the invoices'). */
  invoicedThisMonth: OverviewOrder[];
  /** yyyy-mm-dd, first day of the current month. */
  monthStart: string;
  loadedAt: string;
  environment: string;
  /** More than the limit: the lists are cut. */
  truncated: boolean;
  /** What could not be read (e.g. the invoices), shown above the list. */
  warnings: string[];
}
