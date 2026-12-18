/** Starting content of the production catalogs (taken from the previous system's lists). Everything is editable in the Database page; rates are placeholders. */
import type { Destination, OperationDef, OpKind, OpUnit, Press, ProductDef } from './types';

const INTERNAL_FAMILIES = [
  'CARTE', 'Collage', 'Control Qualité', 'Découpage', 'Divers', 'Emballage', 'Étiqueteuse', 'Fabrication de boite', 'GUILLOTINE',
  'Impression', 'INJECTION', 'LAMINATION', 'Lamination à froid', 'Main d’oeuvre', 'MATÉRIEL', 'Mise sous Cello', 'Montage de feuille',
  'Packaging', 'Studio', 'water base',
];
const EXTERNAL_FAMILIES = [
  'Collage', 'Découpage', 'Impression', 'MATÉRIEL', 'Matrice', 'Montage de feuille', 'Sous traitance', 'SUB Embossage', 'SUB Fabrication de boite',
  'SUB Finition', 'SUB FOIL', 'SUB Grand Format', 'SUB LAMINATION', 'SUB Pliage', 'SUB Super Lustre', 'SUB Thermoformage', 'SUB-Découpage', 'water base',
];

/** Families that are a labour rate per hour; the others default to a price per piece. */
const HOURLY = new Set(['CARTE', 'Collage', 'Control Qualité', 'Découpage', 'Divers', 'Emballage', 'Fabrication de boite', 'GUILLOTINE', 'Main d’oeuvre', 'Montage de feuille', 'Packaging', 'Studio']);

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function def(kind: OpKind, family: string): OperationDef {
  const hourly = kind === 'internal' && HOURLY.has(family);
  const unit: OpUnit = hourly ? 'hour' : kind === 'external' ? 'flat' : 'unit';
  return {
    id: `op_${kind}_${slug(family)}`,
    name: family,
    family,
    kind,
    unit,
    rate: 0,
    setup: 0,
    supplier: kind === 'external' ? '' : undefined,
  };
}

export const SEED_OPERATIONS: OperationDef[] = [
  ...INTERNAL_FAMILIES.map((f) => def('internal', f)),
  ...EXTERNAL_FAMILIES.map((f) => def('external', f)),
];

export const SEED_DESTINATIONS: Destination[] = ['Montréal', 'BAT UPS Account', 'transport montech', 'International', 'Ontario'].map((name) => ({
  id: `dest_${slug(name)}`,
  name,
}));

const box = (n: number, desc: string): ProductDef => ({ id: `prod_mp06_${n}`, code: `MP06-${String(n).padStart(3, '0')}`, category: 'Boite d’emballage', description: desc, unitCost: 0 });
const env = (n: number, desc: string): ProductDef => ({ id: `prod_mp19_${n}`, code: `MP19-${String(n).padStart(3, '0')}`, category: 'Enveloppe', description: desc, unitCost: 0 });

export const SEED_PRODUCTS: ProductDef[] = [
  box(1, 'Boite d’emballage Kraft 6,25 x 4 x 2,25'),
  box(2, 'Boite d’emballage Blanc 6,25 x 10 x 6,25'),
  box(3, 'Boite d’emballage Kraft 9 x 5 x 2'),
  box(4, 'Boite d’emballage Kraft 9 x 6,25 x 3,5'),
  box(5, 'Boite d’emballage Kraft 12 x 8 x 6'),
  box(6, 'Boite d’emballage Kraft 12 x 9 x 10'),
  box(7, 'Boite d’emballage Kraft 12,375 x 9 x 10'),
  box(8, 'Boite d’emballage Kraft 13 x 10 x 10'),
  box(10, 'Boite d’emballage Kraft 14 x 12 x 6'),
  env(15, 'Enveloppe pointillée Clair 7,625 x 17,875'),
  env(16, 'Enveloppe Clair 7,875 x 18'),
  env(17, 'Enveloppe Clair 9,125 x 18,0625'),
  env(18, 'Enveloppe Clair 9,25 x 9,25'),
  env(39, 'Enveloppe Noir 6 x 10'),
  { id: 'prod_pallet', code: 'PAL-001', category: 'Palette', description: 'Palette de bois 48 x 40', unitCost: 0 },
  { id: 'prod_wrap', code: 'WRP-001', category: 'Pellicule', description: 'Pellicule étirable (par palette)', unitCost: 0 },
];

export const SEED_PRESSES: Press[] = [
  { id: 'press_indigo', name: 'HP Indigo', process: 'digital', maxWidthIn: 20.5, maxHeightIn: 29.5 },
  { id: 'press_digital', name: 'Numérique (toner)', process: 'digital', maxWidthIn: 13, maxHeightIn: 19 },
  { id: 'press_offset', name: 'Offset 6 couleurs', process: 'offset', maxWidthIn: 29, maxHeightIn: 41 },
  { id: 'press_flexo', name: 'Flexographie', process: 'flexo', maxWidthIn: 20, maxHeightIn: 40 },
];

/** The shop's digital printing equipment (name, process, number of units), added once to a catalog that already has presses. */
export const SEED_PRESSES_V2: Press[] = [
  { id: 'press_hp_indigo_4c', name: 'HP INDIGO 4C', process: 'digital', units: 4 },
  { id: 'press_domino_ax150i', name: "Domino AX 150i x 3 (Jet d'encre)", process: 'digital', units: 1 },
  { id: 'press_hp_indigo_7c', name: 'HP INDIGO 7 c', process: 'digital', units: 7 },
  { id: 'press_hp_indigo_1c', name: 'HP iNDIGO 1C NOIRE', process: 'digital', units: 1 },
  { id: 'press_hp_indigo_4c_white', name: 'HP INDIGO 4C+WHITE+', process: 'digital', units: 4 },
  { id: 'press_canon_c710', name: 'Canon C710', process: 'digital', units: 4 },
  { id: 'press_hp_4c_test', name: 'HP 4C TEST', process: 'digital', units: 1 },
  { id: 'press_hp_indigo_commercial', name: 'HP INDIGO COMMERCIAL', process: 'digital', units: 4 },
];

export const SHIP_METHODS = ['Camion', 'Messagerie', 'UPS', 'FedEx', 'Purolator', 'Livraison interne', 'Autre'];
