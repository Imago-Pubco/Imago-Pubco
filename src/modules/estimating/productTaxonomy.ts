/**
 * Types and categories of the product catalogue, and which fields the product form shows for each type.
 * Only Emballage (packaging) and Papier have their own forms for now; the other types use the generic one until their forms are given.
 */
export interface ProductTypeDef {
  key: string;
  fr: string;
  en: string;
  categories: string[];
  /** Blocks of the form: dims3 = width × length × height, time + weightOrQty = packaging, paper = base / purchase format / M weight, pack = quantity per package. */
  blocks: ('dims3' | 'time' | 'weightOrQty' | 'paper' | 'pack')[];
}

export const PRODUCT_TYPES: ProductTypeDef[] = [
  { key: 'packaging', fr: 'Emballage', en: 'Packaging', categories: ['Boite D’emballage', 'Enveloppe', 'Étiquette', 'Palette', 'Sac', 'Tape'], blocks: ['dims3', 'time', 'weightOrQty'] },
  { key: 'envelope', fr: 'Enveloppe', en: 'Envelope', categories: ['Enveloppe standard', 'Enveloppe à fenêtre', 'Enveloppe à bulles', 'Enveloppe cartonnée', 'Pochette'], blocks: ['dims3', 'pack'] },
  { key: 'film', fr: 'Film', en: 'Film', categories: ['Film de lamination', 'Film étirable', 'Film rétractable', 'Acétate', 'Film adhésif'], blocks: ['dims3', 'pack'] },
  { key: 'general', fr: 'Général', en: 'General', categories: ['Colle et adhésifs', 'Encre et vernis', 'Fournitures', 'Pièces et accessoires', 'Autre'], blocks: ['pack'] },
  { key: 'large', fr: 'Grand format', en: 'Large format', categories: ['Bannière', 'Affiche', 'Panneau rigide', 'Autocollant grand format', 'Toile'], blocks: ['dims3', 'pack'] },
  { key: 'paper', fr: 'Papier', en: 'Paper', categories: ['FSC MIX', 'FSC 100 %', 'Sans certification FSC', 'Recyclé', 'Couché', 'Non couché', 'Carton', 'Autocollant'], blocks: ['paper', 'pack'] },
  { key: 'binding', fr: 'Reliure Documents', en: 'Document binding', categories: ['Spirale', 'Anneaux', 'Couverture', 'Reliure à chaud', 'Onglets'], blocks: ['pack'] },
];

/** Standard base sizes of paper (inches): the size at which the weight of 1 000 sheets (M weight) is given. */
export const PAPER_BASES: { key: string; label: string; w: number; h: number }[] = [
  { key: 'bond', label: 'Bond / écriture · 17 × 22', w: 17, h: 22 },
  { key: 'text', label: 'Texte / livre · 25 × 38', w: 25, h: 38 },
  { key: 'cover', label: 'Couverture · 20 × 26', w: 20, h: 26 },
  { key: 'bristol', label: 'Bristol · 22,5 × 28,5', w: 22.5, h: 28.5 },
  { key: 'index', label: 'Index · 25,5 × 30,5', w: 25.5, h: 30.5 },
  { key: 'tag', label: 'Tag · 24 × 36', w: 24, h: 36 },
];

export const FINISHES = ['Mat', 'Lustré', 'Brillant', 'Soft touch', 'Naturel', 'Vernis', 'Laminé'];
export const COLOURS = ['Blanc', 'Naturel / kraft', 'Noir', 'Gris', 'Transparent', 'Couleur'];
export const PACK_UNITS = ['Carton', 'Palette', 'Boîte', 'Rouleau', 'Paquet', 'Sac'];
export const SALE_UNITS = ['unité', 'feuille', 'boîte', 'palette', 'rouleau', 'paquet', 'M (1 000)', 'kg', 'lb', 'L'];
export const PURCHASE_UNITS = ['unité', 'feuille', 'carton', 'palette', 'boîte', 'rouleau', 'paquet', 'M (1 000)', 'kg', 'lb', 'L'];
export const DESCRIPTIFS: Record<string, string[]> = {
  'Boite D’emballage': ['RSC (ondulée)', 'Pliante', 'Télescopique', 'Poste', 'Sur mesure'],
};
