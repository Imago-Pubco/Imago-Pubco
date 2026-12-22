/**
 * The Business Central vendors, to pick the supplier of a requisition. READ ONLY: nothing here writes to Business Central.
 * With the server the list comes live from Business Central; in the browser-only dev version it is fictional demo data.
 */
import { API_MODE, api } from '@/data/db';

export interface BcVendorLite {
  no: string;
  name: string;
}

const DEMO: BcVendorLite[] = [
  { no: 'F00010', name: 'Cascades Papiers' },
  { no: 'F00011', name: 'Atelier Matrices Québec' },
  { no: 'F00012', name: 'Adhésifs Laval' },
  { no: 'F00013', name: 'Encres et Vernis du Nord' },
  { no: 'F00014', name: 'Emballages Rive-Sud' },
];

let cache: Promise<BcVendorLite[]> | null = null;

/** Every vendor of Business Central (loaded once, kept for the session). */
export function listBcVendors(): Promise<BcVendorLite[]> {
  if (!cache) {
    cache = (API_MODE ? api<BcVendorLite[]>('/bc/pick/vendors') : Promise.resolve(DEMO)).catch(() => {
      cache = null;
      return [];
    });
  }
  return cache;
}
