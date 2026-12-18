import type { ItemComponent, PrepressInfo, PrepressProof } from './types';

/**
 * Prepress of a component: two timed jobs (Infographie, Traitement des fichiers) and a list of proofs.
 * The hourly rates are the shop's, from its quote screen (cost 40 $/h, sell 115 $/h); they will move to the settings.
 */
export const PREPRESS_RATE = { cost: 40, sell: 115 };

/** Proof types offered; any other text can be typed. */
export const PROOF_TYPES = [
  'Création Dieline',
  'Épreuve haute résolution EPSON (po2)',
  'Épreuve physique',
  'Présentation 3D - Complet',
  'Présentation 3D - Générique (sans logo)',
  'Prototype facile',
  'Épreuve numérique (PDF)',
  'Épreuve couleur (contractuelle)',
  'Maquette blanche',
];

const fin = (n: number) => (Number.isFinite(n) ? n : 0);
const r2 = (n: number) => Math.round(fin(n) * 100) / 100;

/** Hours of Traitement des fichiers: the field that was called "Heures de prépresse". */
export const filesHoursOf = (p: PrepressInfo) => fin(p.hours);
export const graphicsHoursOf = (p: PrepressInfo) => fin(p.graphicsHours ?? 0);

export const proofSell = (x: PrepressProof) => r2(fin(x.qty) * fin(x.unitSell));

export interface PrepressTotals {
  graphics: { cost: number; sell: number };
  files: { cost: number; sell: number };
  proofs: { cost: number; sell: number };
  cost: number;
  sell: number;
}

export function prepressTotals(p: PrepressInfo | undefined): PrepressTotals {
  const pp: PrepressInfo = p ?? { proof: 'none', artworkReady: true, hours: 0, notes: '' };
  const g = graphicsHoursOf(pp);
  const f = filesHoursOf(pp);
  const graphics = { cost: r2(g * PREPRESS_RATE.cost), sell: r2(g * PREPRESS_RATE.sell) };
  const files = { cost: r2(f * PREPRESS_RATE.cost), sell: r2(f * PREPRESS_RATE.sell) };
  const proofs = { cost: r2((pp.proofs ?? []).reduce((s, x) => s + fin(x.cost), 0)), sell: r2((pp.proofs ?? []).reduce((s, x) => s + proofSell(x), 0)) };
  return { graphics, files, proofs, cost: r2(graphics.cost + files.cost + proofs.cost), sell: r2(graphics.sell + files.sell + proofs.sell) };
}

/** Cost of the prepress of every component of an item (what the item's price carries). */
export const itemPrepressCost = (comps: ItemComponent[] | undefined) => r2((comps ?? []).reduce((s, c) => s + prepressTotals(c.prepress).cost, 0));

/** The single `proof` flag the production file reads, kept in step with the list. */
export const proofKind = (proofs: PrepressProof[]): PrepressInfo['proof'] =>
  proofs.some((x) => /physi|prototyp|maquette/i.test(x.type)) ? 'physical' : proofs.length ? 'digital' : 'none';

/** "1:30" or "1.5" → hours. */
export function parseHours(s: string): number {
  const v = s.trim().replace(',', '.');
  if (!v) return 0;
  const m = /^(\d+):(\d{1,2})$/.exec(v);
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Hours as h:mm. */
export function fmtHours(h: number): string {
  const m = Math.round(fin(h) * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}
