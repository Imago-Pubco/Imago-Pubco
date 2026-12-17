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
  environment: string;
  /** What could not be read (e.g. shipments refused by the connection), to show instead of an empty table. */
  warnings: string[];
}
