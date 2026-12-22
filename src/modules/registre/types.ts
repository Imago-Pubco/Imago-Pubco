import type { TrackingInfo } from './tracking';

/** One line of the shipment register: what left the plant, for whom, how, and where it stands. */
export type ShipmentStatus = 'planned' | 'shipped' | 'delivered' | 'cancelled';

/**
 * Who pays the freight:
 *  - rebill: Pubco pays the carrier and rebills the customer, cost + markup (25 %);
 *  - client_account: shipped on the customer's own carrier account (e.g. RCM), nothing to rebill;
 *  - included: Pubco pays, the freight is included in the selling price (e.g. USM), nothing to rebill.
 */
export type BillingMode = 'rebill' | 'client_account' | 'included';

export type PackageType = 'box' | 'envelope' | 'skid' | 'other';

/** Quality check of form F-5.10 D.1: conforming, non-conforming, not applicable. */
export type Inspection = 'C' | 'NC' | 'NA' | '';

/** A posted sales shipment (L number) as read from Business Central. */
export interface BcShipment {
  /** L number, e.g. L28237. */
  no: string;
  /** Sales order, e.g. C24471. */
  orderNo: string;
  /** Customer PO (External Document No.). */
  customerPo: string;
  yourReference: string;
  salesperson: string;
  /** Posting / shipment date (YYYY-MM-DD). */
  date: string;
  customerNo: string;
  customerName: string;
  shipTo: { name: string; contact: string; address: string; city: string; region: string; postalCode: string; country: string };
  lines: { itemNo: string; description: string; uom: string; quantity: number }[];
}

/** What was read on a scanned slip (handwriting), kept for the reviewer. */
export interface SlipReading {
  page: number;
  lNumber: string;
  carrier: string;
  service: string;
  trackingNumbers: string[];
  boxes: number;
  packageType: PackageType | '';
  freightCost: number | null;
  /** The slip says the customer pays (customer account, "compte client", "RCM ACC"...). */
  clientPaid: boolean;
  appearance: Inspection;
  truckInspection: Inspection;
  initials: string;
  notes: string;
  /** Fields the reader is not sure about (names of the fields above). */
  uncertain: string[];
}

export interface ScanRef {
  fileId: string;
  name: string;
  contentType: string;
  page: number;
  source: 'email' | 'upload';
  from?: string;
  receivedAt: string;
}

export interface ReviewInfo {
  state: 'to_review' | 'confirmed';
  /** Problems found automatically: 'bc_not_found', 'duplicate', 'tracking_check', 'tracking_format', 'no_l_number', plus uncertain field names. */
  flags: string[];
  reading?: SlipReading;
  confirmedBy?: string;
  confirmedAt?: string;
}

export interface ShipmentEntry {
  id: string;
  /** Register number, EXP-000001. */
  no: string;
  status: ShipmentStatus;
  /** Planned or actual ship date (YYYY-MM-DD). */
  shipDate: string;
  customer: string;
  destination: string;
  jobNo: string;
  customerPo: string;
  carrier: string;
  service?: string;
  trackingNo: string;
  /** Number of boxes (or envelopes / packages, see packageType). */
  packages: number;
  /** Skids (palettes), counted apart from boxes. */
  skids?: number;
  /** What was shipped, in a few words (manual entries without an L slip). */
  description?: string;
  packageType?: PackageType;
  weightKg: number;
  notes: string;
  /** Posted sales shipments (L numbers) travelling together, read from Business Central. */
  bcShipments?: BcShipment[];
  billing?: BillingMode;
  /** What the carrier charges Pubco (before markup). */
  freightCost?: number;
  /** Customer account the freight goes on, for client_account (e.g. "RCM"). */
  clientAccount?: string;
  appearance?: Inspection;
  truckInspection?: Inspection;
  /** Why something was non-conforming. */
  ncNote?: string;
  /** The scanned slip this line came from. */
  scan?: ScanRef;
  /** Set for lines created from a scan: they wait in "À valider" until someone confirms them. */
  review?: ReviewInfo;
  /** Last answer from the carrier (written by the server only). */
  tracking?: TrackingInfo;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
}

/** Register settings (one document, id 'settings'). */
export interface RegisterSettings {
  id: string;
  /** Markup on rebilled freight, in percent (25). */
  markupPct: number;
  /** Default billing per customer: the first rule whose text is found in the customer's name or number wins. */
  billingRules: { match: string; mode: BillingMode; account?: string }[];
}

/** An open sales order (C number) as read from Business Central, for entries without an L slip. */
export interface BcOrder {
  no: string;
  customerNo: string;
  customerName: string;
  customerPo: string;
  shipToName: string;
  city: string;
  region: string;
  /** The order lines' descriptions, joined (what is being shipped). */
  description: string;
}
