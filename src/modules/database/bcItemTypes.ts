/** Shapes shared by the screen (Base de données → Inventaire BC) and the server that reads the Business Central items. READ ONLY. */

/** One line of the Business Central item list. */
export interface BcItemRow {
  id: string;
  number: string;
  name: string;
  name2: string;
  /** Inventory, Service or Non-Inventory, as the BC API words it. */
  type: string;
  category: string;
  unit: string;
  /** Quantity in stock (null for a service, which has none). */
  inventory: number | null;
  unitCost: number | null;
  unitPrice: number | null;
  blocked: boolean;
  gtin: string;
  genProdGroup: string;
  invPostingGroup: string;
  modified: string;
  /* The columns of Business Central's own item list (page 31). They come from the Item List web service: empty without it. */
  itemReference?: string;
  reorderPoint?: number | null;
  availableInventory?: number | null;
  parentCategory?: string;
  substitutesExist?: boolean;
  assemblyBom?: boolean;
  productionBomNo?: string;
  qtyOnProdOrder?: number | null;
  qtyOnSalesOrder?: number | null;
  routingNo?: string;
}

export interface BcItemsPage {
  rows: BcItemRow[];
  hasMore: boolean;
  /** Whether the extra columns of the item list were read (the web service is named in BC_ODATA_ITEM_LIST). */
  listColumns?: boolean;
}

export interface BcItemFilters {
  type?: '' | 'Inventory' | 'Service' | 'Non-Inventory';
  category?: string;
  inStock?: boolean;
  hideBlocked?: boolean;
}

export interface BcItemCategory {
  code: string;
  name: string;
}
