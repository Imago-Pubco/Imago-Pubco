/** Packaging estimate — structure is a first draft; business rules will be supplied later. */
import type { LostInfo } from './lost';

export type PackagingType = 'folding' | 'corrugated' | 'rigid' | 'display' | 'copacking';

/** draft -> costing -> review (ready for the estimating manager) -> approved (back to sales as a quote) -> sent -> won | lost. */
export type EstimateStatus = 'draft' | 'costing' | 'review' | 'approved' | 'sent' | 'revision' | 'won' | 'lost';
// Shown to users as 6 stages (see EST_STAGES): Demande, En traitement (costing, review, approved), Soumis (sent),
// Révision (the client asked for changes), Approuvé (won, accepted by the client), Perdue (lost).

export interface PackagingSpec {
  type: PackagingType;
  /** Industry style code, e.g. ECMA A20.20.03.01 (reverse tuck end) or FEFCO 0201 (RSC). */
  style: string;
  /** Interior dimensions, millimetres. */
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  materialId: string;
  printProcess: 'offset' | 'flexo' | 'digital' | 'none';
  colorsOutside: number;
  colorsInside: number;
  finishes: string[];
  options: string[];
  /** New cutting die needed (tooling cost). */
  newDie: boolean;
  notes: string;
  /** Press sheet chosen on the dieline tab (mm); empty = the material's sheet, then the shop's default sheet. */
  sheetWidthMm?: number;
  sheetHeightMm?: number;
  /** Imposition drawing of the item: margins of the press sheet and bleed (mm). When present, it replaces the shop's gripper margin. */
  imposition?: ImpositionSetup;
}

export interface ImpositionSetup {
  /** Bleed added around each piece. */
  bleedMm: number;
  /** Strip kept at the top of the sheet for the colour bar. */
  colorbarMm: number;
  leftMm: number;
  rightMm: number;
  /** Gripper margin, at the bottom edge of the sheet. */
  gripperMm: number;
}

export interface PhotoAnalysis {
  fileName: string;
  /** Filled by the future AI analysis. */
  status: 'pending' | 'done';
  suggested?: Partial<PackagingSpec>;
}

export interface EstimateHistory {
  at: string;
  userId: string;
  action: string;
  note?: string;
}

/** A person at a client company. */
export interface EstContact {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role?: string;
}

/** A client saved for estimating. Everything but the name is optional. */
export interface EstClient {
  id: string;
  name: string;
  contacts: EstContact[];
  street?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  country?: string;
  /** Business / tax number. */
  businessNo?: string;
  /** 'pending' = the user asked to create this client in Dynamics 365 / O365; the connector has not pushed it yet. */
  syncDynamics: 'none' | 'pending' | 'synced';
  /** Dynamics 365 customer number once synced. */
  dynamicsNo?: string;
  /** Read from Business Central when the client comes from there (BC stays the source; this is a copy). */
  phone?: string;
  email?: string;
  paymentTerms?: string;
  currency?: string;
  salesperson?: string;
  bcSyncedAt?: string;
  createdAt: string;
  /* This record is the customer's or prospect's permanent account: its id never changes. Server-owned from here on. */
  /** Out of the lists and searches; never deleted, so what points to it still opens. */
  archived?: boolean;
  archivedAt?: string;
  /** The account kept when this one turned out to be a duplicate. */
  mergedInto?: string;
}

/** Who tied a record to its account in the review, and why. */
export interface AccountLink {
  by: string;
  at: string;
  reason: string;
}

/** What an item of this project type needs: the first draft of its definition (refined later with the team). */
export interface ProjectTypeSpec {
  /** Measurements asked for (keys of DIMENSION_FIELDS in catalog.ts). */
  dimensions: string[];
  /** Parts the item is made of (lid, base, insert…). Free text, with suggestions. */
  components: string[];
  /** Material categories that can be used. */
  materials: Material['category'][];
  /** Print processes allowed. */
  printProcesses: ('offset' | 'flexo' | 'digital' | 'none')[];
  /** Finishes and converting options offered (keys of FINISHES / OPTIONS). */
  finishes: string[];
  options: string[];
  /** Shop operations the item goes through (keys of OPERATIONS in catalog.ts). */
  operations: string[];
  /** Style codes offered (empty = all styles of the family). */
  styles: string[];
  /** Artwork / files to collect from the client. */
  files: string[];
}

/** A kind of project the shop builds (folding box, slipcase…). Managed in the Database page; drives the item chooser. */
export interface ProjectType {
  id: string;
  name: string;
  /** Packaging family used for the spec and the pricing model. */
  family: PackagingType;
  description?: string;
  /** What this type needs; absent = everything of its family. */
  needs?: ProjectTypeSpec;
  active: boolean;
}

/* ---------- Production catalogs and what an item is made of ---------- */

export type OpKind = 'internal' | 'external';
/** Operator of a quantity rule: × multiply, ÷ divide, + add. */
export type QtyOp = 'x' | '/' | '+';
/** hour: amount = hours; unit: amount = times per piece; thousand: amount = times per 1 000 pieces; flat: amount = count. */
export type OpUnit = 'hour' | 'unit' | 'thousand' | 'flat';

/** An operation of the catalog: done in the shop (internal) or by a supplier (external). */
export interface OperationDef {
  id: string;
  name: string;
  /** Operation family (CARTE, Collage, Découpage, SUB Finition…). */
  family: string;
  kind: OpKind;
  unit: OpUnit;
  /** Rate per unit ($ / hour, $ / piece, $ / 1 000 or $ per flat charge). */
  rate: number;
  /** One-time set-up cost. */
  setup: number;
  supplier?: string;
  /** External operations: shown to the customer on the proposal, and the supplier's minimum charge ($). */
  showOnProposal?: boolean;
  minCost?: number;

  /* ---- Standard operation sheet (all optional: older operations keep working) ---- */
  /** Off = hidden from the pickers, kept in the catalog. Default on. */
  active?: boolean;
  /** Machine the operation runs on (e.g. "Eve", "Lamineuse AMIGA"); empty = read from the notes, or none. */
  machine?: string;
  /** Names shown to the customer on the quote. */
  nameFr?: string;
  nameEn?: string;
  /** How the work is counted: by the hour or by area; on the finished product or on press sheets. */
  calc?: 'hour' | 'area';
  basis?: 'finished' | 'sheets';
  /** Hourly cost to the shop ($/h); `rate` stays the selling rate. */
  costRate?: number;
  speed?: number;
  speedUnit?: 'unit' | 'sheet' | 'sqft' | 'm';
  /** Times as HH:MM:SS. */
  minTime?: string;
  makeReady?: string;
  makeReadyLot?: string;
  /** Number of people working the operation. */
  crew?: number;
  /** Quantity rule: the quantity is multiplied / divided / added with the factor. */
  qtyOp?: QtyOp;
  qtyFactor?: number;
  /** Paper formats the machine accepts, inches. */
  paperMax?: { w: number; h: number };
  paperMin?: { w: number; h: number };
  /** Speed penalty on thin / thick stock: caliper in inches, reduction in %. */
  slowThinBelow?: number;
  slowThinPct?: number;
  slowThickAbove?: number;
  slowThickPct?: number;
  /** Waste: starting sheets and minimum sheets. */
  wasteStart?: number;
  wasteMin?: number;
  /** Run-length tiers: from / to quantity, waste %, speed. */
  runs?: { id: string; from: number; to: number; pct: number; speed: number }[];
  /** Photo of the machine (data URL, at most about 100 kB). */
  image?: string;
  /** Materials consumed by the operation, with the quantity factor. */
  materials?: { id: string; materialId: string; op?: QtyOp; factor: number }[];
  /** Free notes: the machine, its source capacity and limits, anything the sheet has no field for. */
  notes?: string;
}

/** An operation used by an item, attached to a component or global to the item. Values are copied from the catalog and can be changed. */
export interface ItemOperation {
  id: string;
  defId?: string;
  name: string;
  family: string;
  kind: OpKind;
  unit: OpUnit;
  rate: number;
  setup: number;
  supplier?: string;
  /** Supplier's minimum charge ($), copied from the catalog. */
  minCost?: number;
  /** Subcontract operations: shipping to and from the supplier ($), and the subcontract / purchase reference. */
  transport?: number;
  subRef?: string;
  /** Hours, or times per piece / per 1 000 pieces, or count — see OpUnit. */
  amount: number;
  notes?: string;
  /**
   * Step of the base price model this operation takes the place of (print, die, cut, glue, pack, assemble, fin:<finish>):
   * the base cost of that step is removed so it is not counted twice.
   */
  replaces?: string;

  /* ---- Quantity of the operation (like the shop's operation sheet): units → waste → rule → total quantity → time ---- */
  /** Units the operation works on; empty = the quantity of the item (use the sheets here for a press-sheet speed). */
  units?: number;
  /** Counted on the finished pieces or on press sheets (pieces ÷ the ups of the component). */
  basis?: 'finished' | 'sheets';
  /** Ups of the component the operation belongs to, kept up to date by the component. */
  ups?: number;
  /** Extra units needed to start and set up (waste). */
  waste?: number;
  /** The units (with the waste) are multiplied / divided / added with the factor to get the total quantity. */
  qtyOp?: QtyOp;
  qtyFactor?: number;
  /** Speed per hour (in `speedUnit`), efficiency in % (100 = full speed). */
  speed?: number;
  speedUnit?: 'unit' | 'sheet' | 'sqft' | 'm';
  efficiency?: number;
  /** Helpers needed (information). */
  crew?: number;
  /** Make-ready, minutes. */
  makeReadyMin?: number;
  /** Total quantity typed by hand instead of the computed one (the field turns amber), and the same for the material's. */
  qtyOverride?: number;
  matQtyOverride?: number;
  /** Hours typed by hand (the pencil next to the total time) instead of the computed ones. */
  hoursOverride?: number;
  /** Press sheet the operation runs on (inches). */
  pressH?: number;
  pressW?: number;

  /* ---- Material linked to the operation (primer, film, glue…): base quantity ÷ or × a factor, times its cost ---- */
  materialId?: string;
  matName?: string;
  matOp?: QtyOp;
  matFactor?: number;
  /** Cost of one unit of the material (copied from the material when chosen, editable). */
  matUnitCost?: number;
  matUnit?: string;
  /** Miscellaneous costs. */
  miscDesc?: string;
  miscCost?: number;
  /** Margin (%) on the material and miscellaneous costs, and on the labour unless a selling price is typed. */
  marginPct?: number;
  sellOverride?: number;
  /** Cost of the operation typed in the quote breakdown (approved there) instead of the computed one. */
  costOverride?: number;
}

/** A product of the catalog used to pack or ship the item (box, envelope, pallet…). */
export interface ProductDef {
  id: string;
  code: string;
  category: string;
  description: string;
  /** Cost of one package. */
  unitCost: number;
  supplier?: string;
  /** Business Central item number, category and values at the last sync (see bcProducts.ts). */
  bcNo?: string;
  bcCategory?: string;
  bc?: { description: string; unitCost: number; syncedAt: string };
  /* ---- product sheet (product wizard); all optional: products imported from BC only have the fields above ---- */
  /** Key of the product type (packaging, paper…) and the finer descriptor within its category. */
  type?: string;
  descriptif?: string;
  maker?: string;
  finish?: string;
  colour?: string;
  caliperIn?: string;
  widthIn?: number;
  lengthIn?: number;
  heightIn?: number;
  /** Packaging: time required and average weight, or a fixed quantity. */
  timeRequired?: number;
  avgWeightLb?: number;
  fixedQty?: number;
  /** Paper: base size, M weight at the base size, purchase format (inches). */
  paperBase?: string;
  weightMBase?: number;
  purchaseWidthIn?: number;
  purchaseHeightIn?: number;
  /** Quantity per package (carton, pallet…), "set of", and whether orders are rounded up to whole packages. */
  packQty?: number;
  packUnit?: string;
  setOf?: number;
  autoRound?: boolean;
  notes?: string;
  specFiles?: AttachedFile[];
  suppliers?: { id: string; name: string; unit: string; cost: number }[];
  saleUnit?: string;
  marginPct?: number;
  glPurchase?: string;
  oldBcCode?: string;
  createdAt?: string;
}

/** A packaging line of an item: what the product is shipped in. */
export interface ItemPackaging {
  id: string;
  productId?: string;
  code: string;
  category: string;
  description: string;
  unitCost: number;
  /** Finished pieces per package: the number of packages is the quantity divided by this, rounded up. */
  perPackage: number;
  notes?: string;
  /** Weight of one full package, in pounds. */
  weightLb?: number;
  /** Labour to pack the whole quantity (total minutes) and its cost per hour. */
  labourMin?: number;
  labourRate?: number;
  /** Margin shown for the material line and the labour line of the packaging sheet (indicative: the quote margin is the item's). */
  matMarginPct?: number;
  labMarginPct?: number;
}

/** A place to ship to (customer, carrier account, warehouse…). */
export interface Destination {
  id: string;
  name: string;
  address?: string;
  /** Usual cost of a shipment there (optional). */
  defaultCost?: number;
}

export interface ItemShipment {
  id: string;
  destinationId?: string;
  name: string;
  address?: string;
  method?: string;
  cost: number;
}

export interface ItemShipping {
  /** The customer picks the order up: no shipment. */
  pickup: boolean;
  shipments: ItemShipment[];
}

/** A press of the shop (for the Press dropdown of a component). */
/**
 * A product type, product style or box style added by the user in the product generator (on top of the built-in ones).
 * type -> its styles (parent = type id) -> their box styles / models (parent = style id). Ids start with "pc_".
 */
export interface ProductCatalogEntry {
  id: string;
  kind: 'type' | 'style' | 'variant';
  /** style: id of its type (built-in key or custom id); variant: key of its style. */
  parent?: string;
  name: string;
  /** Packaging family the pricing model uses (type and style). */
  family?: PackagingType;
  /** Style code the price and the cutting plan are worked out from (one of STYLES[family]). */
  code?: string;
  /** Typical size, inches. */
  dims?: [number, number, number];
  /** Picture as a data URL; empty = "photo to come". */
  photo?: string;
  /** Cut-out product: show the whole picture on a light background. */
  contain?: boolean;
  createdAt?: string;
}

/** A work centre (station) of the shop: the machines and operations assigned to it. A machine or an operation belongs to one centre. */
export interface WorkCentre {
  id: string;
  name: string;
  description?: string;
  active?: boolean;
  /** Logo (key of CENTRE_ICONS) and color (one of CENTRE_COLORS); empty = chosen from the name. */
  icon?: string;
  color?: string;
  /** Names of the machines (see `machineOf`). */
  equipment: string[];
  /** Operations of the catalog (OperationDef ids). */
  operationIds: string[];
}

export interface Press {
  id: string;
  name: string;
  process: 'offset' | 'flexo' | 'digital';
  /** Largest sheet, inches. */
  maxWidthIn?: number;
  maxHeightIn?: number;
  /** Printing units (colours / heads) of the machine: 4 for a 4-colour press. */
  units?: number;
}

/** One proof of the prepress (type, quantity, sell price of one, total cost). */
export interface PrepressProof {
  id: string;
  type: string;
  qty: number;
  unitSell: number;
  cost: number;
  /** Files attached to this proof (PDF, image…). */
  files?: AttachedFile[];
}

/** A file uploaded and attached to something (its id on the server, and the name it had). */
export interface AttachedFile {
  id: string;
  name: string;
}

export interface PrepressInfo {
  /** Kept in step with `proofs` (the production file reads it). */
  proof: 'none' | 'digital' | 'physical';
  artworkReady: boolean;
  /** Time of Traitement des fichiers (h). */
  hours: number;
  /** Time of Infographie (h). */
  graphicsHours?: number;
  proofs?: PrepressProof[];
  /** Dieline files of this component. */
  dielineFiles?: AttachedFile[];
  /** Notes of the Infographie and Traitement des fichiers cards (the pencil icon of each). */
  graphicsNotes?: string;
  filesNotes?: string;
  notes: string;
}

/** One part of an item (lid, base, insert, booklet…): its sizes, print setup, operations and packaging. Sizes are in inches. */
export interface ItemComponent {
  id: string;
  name: string;
  finished: { h: number; w: number; d: number };
  open: { h: number; w: number };
  printProcess: 'offset' | 'flexo' | 'digital' | 'none';
  /** Lost margins (bleed) used for the layout. */
  bleed: boolean;
  bleedIn: number;
  forms: number;
  pagesPerForm: number;
  booklet: boolean;
  cover: boolean;
  lots: number;
  sets: number;
  /** Share of the item quantity this component covers (0.8 = 800 of 1 000): for an item made of several lots. Empty = the whole quantity. Kept as a share so it follows each quantity break. */
  share?: number;
  materialId?: string;
  printSize: { h: number; w: number };
  /** Pieces per sheet. */
  ups: number;
  /** The ups were typed by hand; otherwise they follow the open format and the sheet. */
  upsManual?: boolean;
  pressId?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  inksFront: number;
  inksBack: number;
  prepress: PrepressInfo;
  /* ---- Support & Impression sheet (each one is automatic until typed; see componentPrint.ts) ---- */
  /** Print sheets cut from one purchased sheet ("Nb mcx"). */
  pieces?: number;
  baseQty?: number;
  wasteMet?: number;
  wasteRun?: number;
  wasteFinish?: number;
  unitPrice?: number;
  marginPct?: number;
  perCarton?: number;
  breakCarton?: boolean;
  roundCarton?: boolean;
  efficiency?: number;
  speed?: number;
  minHours?: number;
  simultaneous?: string;
  /** Notes of the Support à imprimer and Impression cards. */
  supportNotes?: string;
  printNotes?: string;
  operations: ItemOperation[];
  packaging: ItemPackaging[];
}

/** The production template (press, operations, subcontracting) proposed for an item, and where the estimator's review stands. */
export interface ItemProduction {
  /** proposed = applied to the item, waiting for the estimator; confirmed = reviewed and accepted. */
  status: 'proposed' | 'confirmed';
  at: string;
  confirmedAt?: string;
  /** Quantity the before / after prices are given for. */
  qty: number;
  beforeUnit: number;
  beforeTotal: number;
  pressId?: string;
  /** Operations the proposal added to the item (ids of `operations`). */
  opIds: string[];
  /** Component the proposal created to hold the press (removed again if the proposal is withdrawn). */
  compId?: string;
}

/** One thing to build in an estimate (a box, a display…), with its own spec, quantities and price. */
/** Texts of the customer proposal typed over the generated ones (absent = generated), and how the price is shown. */
/** The price table of the proposal: one label per row, one column per quantity (each column holds one cell per row). */
export interface ProposalTable {
  labels: string[];
  cols: string[][];
}

export interface ItemProposal {
  intro?: string;
  project?: string;
  formats?: string;
  paper?: string;
  print?: string;
  supplied?: string;
  proof?: string;
  operations?: string;
  packaging?: string;
  delivery?: string;
  notes?: string;
  /** Terms printed at the foot and who signs ("Par …"), typed over the defaults. */
  terms?: string;
  signedBy?: string;
  /** The price table typed by hand (columns and rows added, cells changed). Absent = built from the quantities. */
  table?: ProposalTable;
  /** Date printed on the proposal (default: today). */
  date?: string;
  /** Price column: per unit (default) or per 1 000. */
  priceMode?: 'unit' | 'thousand';
  /** Look of the printed page: v1 (the shop's classic), v2 (clean, Imago green), v3 (premium, Pubco black and red). */
  template?: 'v1' | 'v2' | 'v3' | 'v4';
}

/** One approved change made from the quote breakdown: who, when, what, and the price before and after. */
export interface ItemEditLog {
  id: string;
  at: string;
  by: string;
  lines: string[];
  qty: number;
  before: number;
  after: number;
}

export interface EstimateItem {
  id: string;
  /** Changes approved from the quote breakdown. */
  edits?: ItemEditLog[];
  /** Item number inside the estimate, e.g. S26-0004.1 (set when the estimate gets its number). */
  no?: string;
  name: string;
  /** Project type this item was created from. */
  projectTypeId?: string;
  spec: PackagingSpec;
  /** The quantity chosen for this item (the one that counts in the estimate total). */
  quantity?: number;
  /** Quantity breaks shown for comparison, to give an idea of the price curve. Always includes the chosen quantity. */
  quantities: number[];
  marginPct: number;
  photo?: PhotoAnalysis;
  notes?: string;
  dielineFileIds?: string[];
  studioNotes?: string;
  /** Extra description shown with the item. */
  description?: string;
  /** Parts of the item. Each has its own sizes, print setup and operations. */
  components?: ItemComponent[];
  /** Operations that apply to the whole item. */
  operations?: ItemOperation[];
  /** What the finished item is shipped in. */
  packaging?: ItemPackaging[];
  shipping?: ItemShipping;
  /** Production template proposed for this item (see production.ts). */
  production?: ItemProduction;
  /** Customer proposal texts typed over the generated ones. */
  proposal?: ItemProposal;
}

export interface Estimate {
  id: string;
  no: string;
  status: EstimateStatus;
  customer: string;
  /** Saved client this estimate is for (absent for a one-time client typed in by hand). */
  clientId?: string;
  /** Server-owned: set when the client was confirmed in the account review (Ventes → Correspondances). */
  accountLink?: AccountLink | null;
  contact: string;
  email: string;
  project: string;
  dueDate: string;
  ownerId: string;
  /** Mirror of the first item (the list, the server and the sales module read these). */
  spec: PackagingSpec;
  quantities: number[];
  marginPct: number;
  photo?: PhotoAnalysis;
  /** The things to build. Estimates saved before items existed have none: the editor builds one from `spec`. */
  items?: EstimateItem[];
  internalNotes: string;
  /** Why the quote was lost (set when the status becomes `lost`, see lost.ts). */
  lost?: LostInfo;
  /** Quote this one is a revision of (its number is the original's plus -R1, -R2…). */
  revisionOf?: string;
  /** Date and time the request came in (defaults to the creation time). */
  requestedAt?: string;
  /** What the project is, in a few lines (the name goes in `project`). */
  projectDescription?: string;
  /** Notes for the quote, typed next to the client. */
  quoteNotes?: string;
  /** Language of the quote. */
  language?: 'fr' | 'en';
  /** Sales representative of the client (user id). */
  representativeId?: string;
  /** "Facturé à": same as the client by default; otherwise another name and contact. */
  billToSame?: boolean;
  billToCustomer?: string;
  /** Saved client behind "Facturé à" (absent when the name was typed by hand). */
  billToClientId?: string;
  billToContact?: string;
  /** What the client gives us: key of SUPPLIED_MATERIAL in ClientSection. */
  suppliedMaterial?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  history: EstimateHistory[];
  /** Sales request this estimate answers (set by the server when it is built from a request). */
  requestId?: string;
  /** Built automatically from a request: the estimator must check it before approving. */
  autoGenerated?: boolean;
  /** What the automatic build had to assume (shown at the top of the review). */
  assumptions?: string[];
  /** Uploaded images / PDFs from the request, and sketches / dielines from the studio (ids in `files`). */
  sourceFileIds?: string[];
  dielineFileIds?: string[];
  studioNotes?: string;
}

export interface Material {
  id: string;
  code: string;
  name: string;
  category: 'carton' | 'corrugated' | 'rigid' | 'plastic';
  caliper: string;
  /** Price per m² of stock (provisional until the owner enters real supplier prices). */
  costPerM2: number;
  /** Size of the sheet the material is bought in, mm. Falls back to the settings sheet size. */
  sheetWidthMm?: number;
  sheetHeightMm?: number;
  supplier?: string;
  leadTimeDays?: number;
  minOrder?: number;
  /** Business Central item number, when this material was imported from BC. */
  bcNo?: string;
  /** BC item category the item was imported from (re-read by "Sync with BC"). */
  bcCategory?: string;
  /** BC unit cost (per sheet); Cost / m² is derived from it and the sheet size. */
  bcUnitCost?: number;
  /** What BC said at the last import: lets the portal tell unchanged BC data from portal edits. */
  bc?: { name: string; unitCost: number; syncedAt: string };
}

export type PressType = 'offset' | 'flexo' | 'digital';

/** Rates for one printing process. Every number here is provisional until confirmed in the setup wizard. */
export interface PressRate {
  /** Machine + operator cost per hour of press time. */
  hourlyRate: number;
  /** Rated speed at full colour units (sheets per hour). */
  sheetsPerHour: number;
  /** Colour units on the press: more colours than this need an extra pass. */
  units: number;
  /** Make-ready time per colour (minutes). */
  makeReadyMinPerColor: number;
  /** Waste sheets run during make-ready, per colour and per piece. */
  makeReadySheetsPerColor: number;
  /** Plate cost per colour and per piece ($). */
  platePerColor: number;
  /** Ink or toner per sheet and per colour ($). */
  inkPerSheetPerColor: number;
}

/** Material waste (%) for quantities up to `upToQty` (curve: the first step that covers the quantity applies). */
export interface WasteStep {
  upToQty: number;
  pct: number;
}

/** Finishing cost: set-up per job and run cost per 1 000 units ($). */
export interface FinishRate {
  setup: number;
  perThousand: number;
}

export interface MarginTier {
  minQty: number;
  marginPct: number;
}

export type ValidationState = 'confirmed' | 'estimate';

export interface EstimatingSettings {
  id: 'settings';
  /* ---- Legacy fields (kept so existing documents keep working; the model uses the richer fields below) ---- */
  defaultMarginPct: number;
  /** @deprecated replaced by `wasteCurve`. */
  wastePct: number;
  /** @deprecated replaced by `pressRates`. */
  printSetupPerColor: number;
  /** @deprecated replaced by `pressRates`. */
  printRunPerColorUnit: number;
  /** @deprecated replaced by `dieCostByType`. */
  dieCost: number;
  /** @deprecated replaced by `finishRates`. */
  finishSetup: number;
  /** @deprecated replaced by `finishRates`. */
  finishRunUnit: number;
  /** @deprecated replaced by `assemblyRatePerHour` / `packingSecondsPerUnit`. */
  laborPerUnit: number;
  freightPct: number;

  /* ---- Company ---- */
  companyName?: string;
  /** ISO currency code used for display. */
  currency?: string;

  /* ---- Boards, sheets and waste ---- */
  /** Default sheet the stock is bought in, mm (used when a material has no size). */
  sheetWidthMm?: number;
  sheetHeightMm?: number;
  /** Gripper / trim margin on each side of the printed sheet, mm. */
  gripperMarginMm?: number;
  /** Space between two pieces on the sheet (bleed / gutter), mm. */
  gutterMm?: number;
  /** Waste curve: percentage of extra sheets as the quantity grows. */
  wasteCurve?: WasteStep[];

  /* ---- Printing ---- */
  pressRates?: Record<PressType, PressRate>;

  /* ---- Die-cutting and tooling ---- */
  /** One-time cutting die (or wrap jig for rigid boxes) cost per type, $. Only charged when the spec says "new die". */
  dieCostByType?: Record<PackagingType, number>;
  /** Die-cutter output, sheets per hour, per type. */
  dieCutSheetsPerHour?: Record<PackagingType, number>;
  dieCutHourlyRate?: number;

  /* ---- Finishing ---- */
  /** Set-up and run cost per finish key (see FINISHES in catalog.ts). */
  finishRates?: Record<string, FinishRate>;

  /* ---- Gluing, assembly and packing ---- */
  /** Hourly rate of a manual operator (hand assembly, packing). */
  assemblyRatePerHour?: number;
  /** Hourly rate of the gluer / die-cutting line for gluing. */
  machineHourlyRate?: number;
  /** Gluer output, units per hour. */
  gluerUnitsPerHour?: number;
  /** Packing time per unit (counting, bagging, cartoning), seconds. */
  packingSecondsPerUnit?: number;
  /** Extra hand assembly time for each additional part of a display or kit, seconds. */
  secondsPerExtraPart?: number;
  /** Base hand-assembly time per style code, seconds per unit. */
  styleAssemblySeconds?: Record<string, number>;
  /** Hand-assembly time per converting option key (see OPTIONS in catalog.ts), seconds per unit. */
  optionSeconds?: Record<string, number>;

  /* ---- Overhead, freight and margin ---- */
  overheadPct?: number;
  /** Margin by quantity: the highest `minQty` reached applies (used to suggest a margin). */
  marginTiers?: MarginTier[];
  /** Margin by product type (overrides the tiers when set). */
  marginByType?: Partial<Record<PackagingType, number>>;

  /* ---- Validation ---- */
  /** State per setting group id (see SETTING_GROUPS in defaults.ts). Missing = 'estimate'. */
  validated?: Record<string, ValidationState>;
  /** Set when the owner finishes the setup wizard. */
  wizardCompletedAt?: string;
}

/** One input to a calculation, with where it came from, so the report can show how a number was reached. */
export interface TraceInput {
  label: string;
  /** English label, used by the report when the interface is in English. */
  labelEn?: string;
  value: string | number;
  unit?: string;
  source: 'spec' | 'setting' | 'material' | 'derived' | 'default';
}

/** One calculation step: what was computed, the formula in words, the inputs and the result. */
export interface TraceStep {
  key: string;
  /** French wording (primary). */
  title: string;
  /** Formula in words, French. */
  formula: string;
  inputs: TraceInput[];
  result: number;
  unit?: string;
  /** French note. */
  note?: string;
  /** English wording, used by the report when the interface is in English. */
  en?: { title: string; formula: string; note?: string };
  /** True when it uses a value that has not been validated yet (see the setup wizard). */
  provisional?: boolean;
}
