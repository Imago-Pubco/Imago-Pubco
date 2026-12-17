/** Reference lists for packaging specs (to be refined with the estimating team). */
import type { L } from '@/i18n';
import type { PackagingType } from './types';

export const PACKAGING_TYPES: { key: PackagingType; label: L; hint: L }[] = [
  { key: 'folding', label: { fr: 'Boîte pliante', en: 'Folding carton' }, hint: { fr: 'Carton plat, SBS / CRB', en: 'Paperboard, SBS / CRB' } },
  { key: 'corrugated', label: { fr: 'Carton ondulé', en: 'Corrugated box' }, hint: { fr: 'Cannelures B, C, E, BC', en: 'B, C, E, BC flutes' } },
  { key: 'rigid', label: { fr: 'Boîte rigide', en: 'Rigid box' }, hint: { fr: 'Carton gris recouvert', en: 'Wrapped chipboard' } },
  { key: 'display', label: { fr: 'Présentoir', en: 'Display' }, hint: { fr: 'Comptoir, plancher, PLV', en: 'Counter, floor, POP' } },
  { key: 'copacking', label: { fr: 'Co-packing', en: 'Co-packing' }, hint: { fr: 'Assemblage, kits, ensachage', en: 'Assembly, kitting, bagging' } },
];

export const STYLES: Record<PackagingType, { code: string; label: L }[]> = {
  folding: [
    { code: 'ECMA A20.20.03.01', label: { fr: 'Rabat inversé (RTE)', en: 'Reverse tuck end (RTE)' } },
    { code: 'ECMA A20.20.01.01', label: { fr: 'Rabat droit (STE)', en: 'Straight tuck end (STE)' } },
    { code: 'ECMA A60.20.00.01', label: { fr: 'Fond automatique', en: 'Auto-lock bottom' } },
    { code: 'ECMA F42', label: { fr: 'Plateau', en: 'Tray' } },
    { code: 'ECMA C10', label: { fr: 'Manchon', en: 'Sleeve' } },
    { code: 'GSF-2P', label: { fr: 'Gift set folder — 2 panneaux', en: 'Gift set folder — 2 panels' } },
    { code: 'GSF-3P', label: { fr: 'Gift set folder — 3 panneaux', en: 'Gift set folder — 3 panels' } },
  ],
  corrugated: [
    { code: 'FEFCO 0201', label: { fr: 'Caisse américaine (RSC)', en: 'Regular slotted container (RSC)' } },
    { code: 'FEFCO 0427', label: { fr: 'Boîte postale (mailer)', en: 'Mailer box' } },
    { code: 'FEFCO 0300', label: { fr: 'Boîte à couvercle', en: 'Telescope box' } },
    { code: 'FEFCO 0711', label: { fr: 'Fond automatique', en: 'Crash-lock bottom' } },
  ],
  rigid: [
    { code: 'RIG-LID', label: { fr: 'Couvercle et fond', en: 'Lid and base' } },
    { code: 'RIG-MAG', label: { fr: 'Aimantée (livre)', en: 'Magnetic book-style' } },
    { code: 'RIG-DRAW', label: { fr: 'Tiroir', en: 'Drawer' } },
  ],
  display: [
    { code: 'DSP-CTR', label: { fr: 'Présentoir de comptoir', en: 'Counter display' } },
    { code: 'DSP-FLR', label: { fr: 'Présentoir de plancher', en: 'Floor display' } },
    { code: 'DSP-PDQ', label: { fr: 'Plateau PDQ', en: 'PDQ tray' } },
    { code: 'DSP-SDK', label: { fr: 'Présentoir sidekick', en: 'Sidekick display' } },
    { code: 'DSP-PLT', label: { fr: 'Présentoir de palette', en: 'Pallet display' } },
    { code: 'DSP-SGN', label: { fr: 'Affichage / signalisation', en: 'Signage' } },
  ],
  copacking: [
    { code: 'CPK-KIT', label: { fr: 'Assemblage de kits', en: 'Kit assembly' } },
    { code: 'CPK-SHR', label: { fr: 'Emballage rétractable', en: 'Shrink wrapping' } },
    { code: 'CPK-FIL', label: { fr: 'Remplissage / insertion', en: 'Filling / insertion' } },
    { code: 'CPK-BLS', label: { fr: 'Blister pack', en: 'Blister pack' } },
    { code: 'CPK-FUL', label: { fr: 'Fulfilment', en: 'Fulfilment' } },
  ],
};

/** Material categories usable for each packaging family. */
export const MATERIAL_CATEGORIES: Record<PackagingType, string[]> = {
  folding: ['carton'], rigid: ['rigid'], corrugated: ['corrugated'], display: ['corrugated', 'carton'], copacking: ['carton', 'plastic'],
};

export const FINISHES: { key: string; label: L }[] = [
  { key: 'aqueous', label: { fr: 'Vernis aqueux', en: 'Aqueous coating' } },
  { key: 'uv', label: { fr: 'Vernis UV', en: 'UV coating' } },
  { key: 'spotuv', label: { fr: 'UV sélectif', en: 'Spot UV' } },
  { key: 'raiseduv', label: { fr: 'Raised UV (UV en relief)', en: 'Raised UV' } },
  { key: 'matte', label: { fr: 'Laminage mat', en: 'Matte lamination' } },
  { key: 'gloss', label: { fr: 'Laminage lustré', en: 'Gloss lamination' } },
  { key: 'foil', label: { fr: 'Dorure à chaud', en: 'Hot foil stamping' } },
  { key: 'emboss', label: { fr: 'Embossage (gaufrage)', en: 'Embossing' } },
];

export const OPTIONS: { key: string; label: L }[] = [
  { key: 'window', label: { fr: 'Fenêtre PET', en: 'PET window' } },
  { key: 'insert', label: { fr: 'Insert / calage', en: 'Insert' } },
  { key: 'handle', label: { fr: 'Poignée', en: 'Handle' } },
  { key: 'glue', label: { fr: 'Collage', en: 'Gluing' } },
  { key: 'assembly', label: { fr: 'Assemblage manuel', en: 'Hand assembly' } },
  { key: 'tape', label: { fr: 'Bande d’ouverture', en: 'Tear strip' } },
];

export const PRINT_PROCESSES: { key: 'offset' | 'flexo' | 'digital' | 'none'; label: L }[] = [
  { key: 'offset', label: { fr: 'Offset', en: 'Offset' } },
  { key: 'flexo', label: { fr: 'Flexographie', en: 'Flexo' } },
  { key: 'digital', label: { fr: 'Numérique', en: 'Digital' } },
  { key: 'none', label: { fr: 'Sans impression', en: 'No print' } },
];

/* ---------- Style families (drive the parametric blueprint in Dieline.tsx) ---------- */

export type StyleFamily = 'tuck' | 'tray' | 'sleeve' | 'rsc' | 'telescope' | 'rigid' | 'display' | 'generic';

/** Which drawing family a style code belongs to. Unknown codes fall back to a generic flat blank. */
export function styleFamily(code: string): StyleFamily {
  switch (code) {
    case 'ECMA A20.20.03.01': // reverse tuck end
    case 'ECMA A20.20.01.01': // straight tuck end
    case 'ECMA A60.20.00.01': // auto-lock bottom
      return 'tuck';
    case 'ECMA F42': // tray
      return 'tray';
    case 'ECMA C10': // sleeve
      return 'sleeve';
    case 'FEFCO 0201': // RSC
    case 'FEFCO 0427': // mailer
    case 'FEFCO 0711': // crash-lock bottom
      return 'rsc';
    case 'FEFCO 0300': // telescope (lid + tray)
      return 'telescope';
    case 'RIG-LID':
    case 'RIG-MAG':
    case 'RIG-DRAW':
      return 'rigid';
    case 'DSP-CTR':
    case 'DSP-FLR':
    case 'DSP-PDQ':
    case 'DSP-SDK':
    case 'DSP-PLT':
    case 'DSP-SGN':
      return 'display';
    default:
      return 'generic';
  }
}

export const FAMILY_LABEL: Record<StyleFamily, L> = {
  tuck: { fr: 'Boîte à rabat (plan de découpe)', en: 'Tuck-end carton (cutting plan)' },
  tray: { fr: 'Plateau (plan de découpe)', en: 'Tray (cutting plan)' },
  sleeve: { fr: 'Manchon (plan de découpe)', en: 'Sleeve (cutting plan)' },
  rsc: { fr: 'Caisse ondulée (plan de découpe)', en: 'Corrugated box (cutting plan)' },
  telescope: { fr: 'Boîte à couvercle (plan de découpe)', en: 'Telescope box (cutting plan)' },
  rigid: { fr: 'Boîte rigide (habillage)', en: 'Rigid box (wrap)' },
  display: { fr: 'Présentoir (plan de découpe)', en: 'Display (cutting plan)' },
  generic: { fr: 'Gabarit générique — à valider', en: 'Generic blank — to validate' },
};

/** Measurements an item type can ask for. */
export const DIMENSION_FIELDS: { key: string; label: L }[] = [
  { key: 'length', label: { fr: 'Longueur', en: 'Length' } },
  { key: 'width', label: { fr: 'Largeur', en: 'Width' } },
  { key: 'height', label: { fr: 'Hauteur / profondeur', en: 'Height / depth' } },
  { key: 'flat', label: { fr: 'Format ouvert (à plat)', en: 'Flat (open) size' } },
  { key: 'spine', label: { fr: 'Dos / épaisseur', en: 'Spine / thickness' } },
  { key: 'lidDepth', label: { fr: 'Profondeur du couvercle', en: 'Lid depth' } },
  { key: 'weight', label: { fr: 'Poids du contenu', en: 'Content weight' } },
];

/** Typical parts of a package or display (suggestions: the list is free text). */
export const COMPONENT_SUGGESTIONS: L[] = [
  { fr: 'Couvercle', en: 'Lid' },
  { fr: 'Fond / base', en: 'Base' },
  { fr: 'Manchon', en: 'Sleeve' },
  { fr: 'Insert / calage', en: 'Insert' },
  { fr: 'Plateau', en: 'Tray' },
  { fr: 'Carte d’en-tête', en: 'Header card' },
  { fr: 'Fenêtre', en: 'Window' },
  { fr: 'Aimant / fermoir', en: 'Magnet / closure' },
  { fr: 'Ruban / poignée', en: 'Ribbon / handle' },
  { fr: 'Support de présentation', en: 'Display stand' },
];

/** Shop operations an item can go through. */
export const OPERATIONS: { key: string; label: L }[] = [
  { key: 'prepress', label: { fr: 'Prépresse', en: 'Prepress' } },
  { key: 'print', label: { fr: 'Impression', en: 'Printing' } },
  { key: 'lamination', label: { fr: 'Laminage / vernis', en: 'Lamination / coating' } },
  { key: 'diecut', label: { fr: 'Découpe', en: 'Die cutting' } },
  { key: 'foil', label: { fr: 'Dorure / gaufrage', en: 'Foil / embossing' } },
  { key: 'glue', label: { fr: 'Collage', en: 'Gluing' } },
  { key: 'wrap', label: { fr: 'Recouvrement (rigide)', en: 'Wrapping (rigid)' } },
  { key: 'assembly', label: { fr: 'Assemblage manuel', en: 'Hand assembly' } },
  { key: 'kitting', label: { fr: 'Kitting / remplissage', en: 'Kitting / filling' } },
  { key: 'pack', label: { fr: 'Emballage / palettisation', en: 'Packing / palletizing' } },
];

/** Files to collect from the client for a new item. */
export const FILE_REQUESTS: L[] = [
  { fr: 'Fichier d’art (PDF)', en: 'Artwork (PDF)' },
  { fr: 'Gabarit / dieline', en: 'Dieline' },
  { fr: 'Photo ou croquis', en: 'Photo or sketch' },
  { fr: 'Échantillon physique', en: 'Physical sample' },
  { fr: 'Couleurs Pantone', en: 'Pantone colours' },
];

/** Starting point of the needs of a new project type, by packaging family. */
export function defaultNeeds(family: PackagingType): import('./types').ProjectTypeSpec {
  const base = { dimensions: ['length', 'width', 'height'], components: [] as string[], styles: [] as string[], files: ['Fichier d’art (PDF)'] };
  switch (family) {
    case 'folding':
      return { ...base, dimensions: [...base.dimensions, 'flat'], materials: ['carton'], printProcesses: ['offset', 'digital', 'none'], finishes: FINISHES.map((f) => f.key), options: ['window', 'insert', 'glue'], operations: ['prepress', 'print', 'lamination', 'diecut', 'glue', 'pack'] };
    case 'corrugated':
      return { ...base, materials: ['corrugated'], printProcesses: ['flexo', 'digital', 'none'], finishes: ['aqueous'], options: ['glue', 'insert', 'handle'], operations: ['prepress', 'print', 'diecut', 'glue', 'pack'] };
    case 'rigid':
      return { ...base, dimensions: [...base.dimensions, 'lidDepth'], components: ['Couvercle', 'Fond / base'], materials: ['rigid'], printProcesses: ['offset', 'digital', 'none'], finishes: FINISHES.map((f) => f.key), options: ['insert', 'handle', 'assembly'], operations: ['prepress', 'print', 'lamination', 'foil', 'diecut', 'wrap', 'assembly', 'pack'] };
    case 'display':
      return { ...base, dimensions: [...base.dimensions, 'weight'], components: ['Support de présentation', 'Plateau'], materials: ['corrugated', 'carton'], printProcesses: ['offset', 'flexo', 'digital'], finishes: ['aqueous', 'uv', 'matte', 'gloss'], options: ['glue', 'assembly', 'insert'], operations: ['prepress', 'print', 'diecut', 'glue', 'assembly', 'pack'] };
    default:
      return { ...base, dimensions: ['length', 'width', 'height', 'weight'], materials: ['carton', 'corrugated', 'plastic'], printProcesses: ['none'], finishes: [], options: ['assembly'], operations: ['kitting', 'assembly', 'pack'], files: ['Photo ou croquis'] };
  }
}
