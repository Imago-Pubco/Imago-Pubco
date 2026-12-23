import { API_MODE, collection } from '@/data/db';
import type { Destination, EstClient, Estimate, EstimateItem, EstimatingSettings, Material, OperationDef, Press, ProductCatalogEntry, ProductDef, ProjectType, WorkCentre } from './types';
import { DEFAULT_EST_SETTINGS, resolveSettings } from './defaults';
import { validationStatus } from './setup/validation';
import { seedEstimates, seedMaterials } from './seed';
import type { ValidationState } from './types';

export { DEFAULT_EST_SETTINGS };

export const estimates = collection<Estimate>('est.estimates');
/** Clients saved from the estimating tool (name, contacts, address, Dynamics sync request). */
export const estClients = collection<EstClient>('est.clients');
/** Items saved to the library, to reuse in other estimates. */
export const estItems = collection<EstimateItem>('est.items');
/** Kinds of project (folding box, slipcase…), managed in the Database page. */
export const projectTypes = collection<ProjectType>('est.projectTypes');
/** Production catalogs, managed in the Database page. */
export const estOperations = collection<OperationDef>('est.operations');
export const estProducts = collection<ProductDef>('est.products');
export const estDestinations = collection<Destination>('est.destinations');
export const estPresses = collection<Press>('est.presses');
export const workCentres = collection<WorkCentre>('est.workCentres');
/** Product types, styles and box styles added in the product generator. */
export const productCatalog = collection<ProductCatalogEntry>('est.productCatalog');
export const materials = collection<Material>('est.materials');
export const estSettings = collection<EstimatingSettings>('est.settings');

/** Stored settings merged over the defaults, so documents saved before a field existed keep working. */
export async function getEstSettings(): Promise<EstimatingSettings> {
  return resolveSettings((await estSettings.get('settings')) ?? null);
}

/** State ('confirmed' | 'estimate') of each settings group, for the banner and the settings page. */
export async function getSettingsValidation(): Promise<Record<string, ValidationState>> {
  return validationStatus(await getEstSettings());
}

export async function nextEstimateNo() {
  const yy = String(new Date().getFullYear()).slice(2);
  const all = await estimates.list();
  const max = all.reduce((m, e) => Math.max(m, parseInt(e.no.split('-').pop() ?? '0', 10) || 0), 0);
  return `S${yy}-${String(max + 1).padStart(4, '0')}`;
}

/** Quote numbers used to be EST-26-0004 (items EST-26-0004.1); they are now S26-0004 (S26-0004.1). Browser data only. */
const OLD_NO = /^EST-(\d{2})-(\d{4})(\.\d+)?$/;
const newNo = (no?: string) => (no && OLD_NO.test(no) ? no.replace(OLD_NO, 'S$1-$2$3') : no);
async function renumberOldEstimates() {
  if (API_MODE) return;
  const rows = await estimates.list();
  for (const e of rows) {
    const no = newNo(e.no);
    const changedItems = (e.items ?? []).some((it) => newNo(it.no) !== it.no);
    if (no !== e.no || changedItems) await estimates.update(e.id, { no: no ?? e.no, items: (e.items ?? []).map((it) => ({ ...it, no: newNo(it.no) })) });
  }
  const saved = await estItems.list();
  for (const it of saved) if (newNo(it.no) !== it.no) await estItems.update(it.id, { no: newNo(it.no) });
}

/** Module-level seed so existing browsers get the new module's demo data without a full reset. */
const SEED_KEY = 'imago:seed:estimating';
export async function ensureEstimatingSeeded(force = false) {
  // Demo data is for the browser backend only. On the real server this would replace every estimate, material and setting.
  if (API_MODE) return;
  await renumberOldEstimates();
  if (!force && localStorage.getItem(SEED_KEY) === '1') return;
  await materials.replaceAll(seedMaterials);
  await estimates.replaceAll(seedEstimates);
  await estSettings.replaceAll([DEFAULT_EST_SETTINGS]);
  localStorage.setItem(SEED_KEY, '1');
}
