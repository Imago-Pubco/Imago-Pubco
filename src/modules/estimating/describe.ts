/**
 * Product generator by description: the salesperson or estimator writes what the customer wants and attaches files; the AI proposes
 * the product configuration. With the Imago server the AI reads the text and the files (POST /api/estimating/generate-product).
 * In demo mode (no server) a simple keyword reader fills the same shape so the flow can be tried.
 */
import { API_MODE, api } from '@/data/db';
import { uploadFile } from '@/modules/sales/stores';
import type { PackagingType } from './types';

export interface ProductReading {
  type: PackagingType | '';
  /** A style code of catalog.ts (e.g. ECMA A20.20.03.01, FEFCO 0427, DSP-FLR, GSF-3P, CPK-BLS). */
  style: string;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  materialId: string;
  printProcess: 'offset' | 'flexo' | 'digital' | 'none' | '';
  colorsOutside: number;
  colorsInside: number;
  /** Keys of FINISHES. */
  finishes: string[];
  options: string[];
  quantities: number[];
  summary: string;
  assumptions: string[];
  questions: string[];
  confidence: 'low' | 'medium' | 'high';
  /** 'ai' = read by the AI model; 'demo' = simple keyword reading (no server). */
  source: 'ai' | 'demo';
}

interface ServerAnswer {
  spec?: Partial<Pick<ProductReading, 'type' | 'style' | 'lengthMm' | 'widthMm' | 'heightMm' | 'materialId' | 'printProcess' | 'colorsOutside' | 'colorsInside' | 'finishes' | 'options'>>;
  quantities?: number[];
  summary?: string;
  assumptions?: string[];
  questions?: string[];
  confidence?: ProductReading['confidence'];
}

export const aiAvailable = API_MODE;

/** Reads the description (and files) and returns the proposed product. Throws when the AI is off, over quota or failed. */
export async function generateProduct(text: string, files: File[]): Promise<ProductReading> {
  if (!API_MODE) return readDescriptionLocally(text);
  const fileIds: string[] = [];
  for (const f of files) fileIds.push(await uploadFile(f));
  const res = await api<ServerAnswer>('/estimating/generate-product', { method: 'POST', body: { text, fileIds } });
  const s = res.spec ?? {};
  return {
    type: s.type ?? '',
    style: s.style ?? '',
    lengthMm: s.lengthMm ?? 0,
    widthMm: s.widthMm ?? 0,
    heightMm: s.heightMm ?? 0,
    materialId: s.materialId ?? '',
    printProcess: s.printProcess ?? '',
    colorsOutside: s.colorsOutside ?? 0,
    colorsInside: s.colorsInside ?? 0,
    finishes: Array.isArray(s.finishes) ? s.finishes : [],
    options: Array.isArray(s.options) ? s.options : [],
    quantities: Array.isArray(res.quantities) ? res.quantities : [],
    summary: res.summary ?? '',
    assumptions: Array.isArray(res.assumptions) ? res.assumptions : [],
    questions: Array.isArray(res.questions) ? res.questions : [],
    confidence: res.confidence ?? 'medium',
    source: 'ai',
  };
}

/* ---------------------------------------------------------------- demo reader (keywords only) */

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const has = (s: string, re: RegExp) => re.test(s);
const FINISH_FR: Record<string, string> = { foil: 'estampage', matte: 'laminage mat', gloss: 'laminage brillant', spotuv: 'spot UV', raiseduv: 'raised UV', emboss: 'embossage', uv: 'vernis UV', aqueous: 'vernis aqueux' };

export function readDescriptionLocally(text: string): ProductReading {
  const s = plain(text);
  const assumptions: string[] = [];
  const questions: string[] = [];

  // product type and style code
  let type: PackagingType = 'folding';
  let style = 'ECMA A20.20.03.01';
  let label = 'boîte pliante';
  if (has(s, /blister/)) { type = 'copacking'; style = 'CPK-BLS'; label = 'blister pack'; }
  else if (has(s, /fulfil|co-?pack|assemblage|kitting/)) { type = 'copacking'; style = 'CPK-FUL'; label = 'fulfilment'; }
  else if (has(s, /gift ?set|folder|coffret/)) { style = has(s, /\b(3|trois)\s*(panneaux?|panels?|volets?)/) ? 'GSF-3P' : 'GSF-2P'; label = style === 'GSF-3P' ? 'gift set folder 3 panneaux' : 'gift set folder 2 panneaux'; }
  else if (has(s, /affichage|signalisation|enseigne|affiche|poster/)) { type = 'display'; style = 'DSP-SGN'; label = 'affichage'; }
  else if (has(s, /display|presentoir|comptoir|counter|sidekick|hangsell|palette|pallet|plancher|floor/)) {
    type = 'display';
    if (has(s, /sidekick|hangsell|crochet/)) { style = 'DSP-SDK'; label = 'sidekick display'; }
    else if (has(s, /palette|pallet/)) { style = 'DSP-PLT'; label = 'pallet display'; }
    else if (has(s, /plancher|floor|sol\b|sur pied/)) { style = 'DSP-FLR'; label = 'floor display'; }
    else { style = 'DSP-CTR'; label = 'counter display'; }
  } else if (has(s, /rigide|rigid|aimant|magnet|tiroir|epaulement/)) { type = 'rigid'; style = has(s, /aimant|magnet/) ? 'RIG-MAG' : has(s, /tiroir|drawer/) ? 'RIG-DRAW' : 'RIG-LID'; label = 'boîte rigide'; }
  else if (has(s, /ondul|corrugat|caisse|rsc|postale|mailer|expedition|shipping/)) { type = 'corrugated'; style = has(s, /caisse|rsc|expedition|shipping/) ? 'FEFCO 0201' : has(s, /plateau|tray/) ? 'FEFCO 0711' : 'FEFCO 0427'; label = 'carton ondulé'; }
  else if (!has(s, /pliante|folding|boite|etui|carton/)) assumptions.push('Type de produit non précisé : boîte pliante par défaut.');

  // dimensions L x W x H (inches by default)
  let l = 0, w = 0, h = 0;
  const dim = s.match(/(\d+(?:[.,]\d+)?)\s*(?:x|×|\*)\s*(\d+(?:[.,]\d+)?)\s*(?:x|×|\*)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|po|in|"|pouces?)?/);
  let dimText = '';
  if (dim) {
    dimText = dim[0];
    const f = dim[4] === 'mm' ? 1 : dim[4] === 'cm' ? 10 : 25.4;
    [l, w, h] = [dim[1], dim[2], dim[3]].map((n) => Number(n.replace(',', '.')) * f);
    if (!dim[4]) assumptions.push('Dimensions sans unité : lues en pouces.');
  } else questions.push('Quelles sont les dimensions (L × l × H) ?');

  // quantities: numbers with a quantity word, else any other number >= 100
  const rest = dimText ? s.replace(dimText, ' ') : s;
  const qtys = new Set<number>();
  for (const m of rest.matchAll(/(\d{1,3}(?:[  .,]\d{3})+|\d{3,7})\s*(?:unites?|units?|pcs|pieces?|ex\b|exemplaires?|qte|quantites?)?/g)) {
    const n = Number(m[1].replace(/[  .,]/g, ''));
    if (n >= 100 && n <= 5_000_000 && !(n >= 1990 && n <= 2100 && !m[0].match(/unit|pcs|piece|ex|qte|quant/))) qtys.add(n);
  }
  const quantities = [...qtys].sort((a, b) => a - b).slice(0, 4);
  if (!quantities.length) questions.push('Quelles quantités faut-il chiffrer ?');

  // finishes
  const finishes: string[] = [];
  if (has(s, /estamp|dorure|foil|hot ?stamp/)) finishes.push('foil');
  if (has(s, /laminat|lamine|laminage|pelliculage/)) finishes.push(has(s, /mat\b|matte/) && !has(s, /brillant|gloss|lustr/) ? 'matte' : 'gloss');
  if (has(s, /raised ?uv|uv en relief|uv epais/)) finishes.push('raiseduv');
  else if (has(s, /spot ?uv|uv selectif|uv partiel/)) finishes.push('spotuv');
  if (has(s, /emboss|gaufr/)) finishes.push('emboss');
  if (has(s, /vernis/) && !has(s, /spot ?uv|uv selectif/)) finishes.push(has(s, /vernis uv/) ? 'uv' : 'aqueous');

  // print
  let printProcess: ProductReading['printProcess'] = 'offset';
  let outside = 4, inside = 0;
  if (has(s, /sans impression|non imprime|pas d.impression|blanc nu/)) { printProcess = 'none'; outside = 0; }
  else if (has(s, /pantone|1 couleur|une couleur/)) outside = 1;
  else if (has(s, /numerique|digital/)) printProcess = 'digital';
  if (has(s, /recto.?verso|deux cotes|2 cotes|both sides/)) inside = outside || 4;

  const parts = [`${label}`, dim ? `${Math.round(l)} × ${Math.round(w)} × ${Math.round(h)} mm` : '', quantities.length ? `${quantities.join(' / ')} unités` : '', finishes.length ? `finitions : ${finishes.map((f) => FINISH_FR[f] ?? f).join(', ')}` : ''].filter(Boolean);
  return {
    type, style, lengthMm: Math.round(l), widthMm: Math.round(w), heightMm: Math.round(h), materialId: '', printProcess, colorsOutside: outside, colorsInside: inside,
    finishes, options: has(s, /fenetre|window/) ? ['window'] : [], quantities, source: 'demo',
    summary: `Lecture simple des mots-clés (mode démo, sans IA) : ${parts.join(', ')}.`,
    assumptions, questions, confidence: dim && quantities.length ? 'medium' : 'low',
  };
}
