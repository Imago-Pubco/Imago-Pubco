/**
 * IA Quote: a conversation that builds a quote. The salesperson talks, the AI asks what is missing, and at any point the
 * quote can be created from what has been understood. With the Imago server the AI answers (POST /api/estimating/ai-quote,
 * which gets the whole conversation each time). In demo mode (no server) a simple interviewer asks the same questions
 * from keywords, so the flow can be tried.
 */
import { API_MODE, api } from '@/data/db';
import { MATERIAL_CATEGORIES, STYLES } from './catalog';
import { newItem } from './items';
import { readDescriptionLocally, type ProductReading } from './describe';
import type { EstimateItem, Material, PackagingType } from './types';

export interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
}

/** Everything understood so far, rebuilt from the whole conversation at every turn. */
export interface AiQuoteState {
  customer: string;
  contact: string;
  email: string;
  project: string;
  dueDate: string;
  reading: ProductReading;
}

export interface AiQuoteTurn {
  reply: string;
  /** Short answers to click instead of typing. */
  choices: string[];
  /** Type, dimensions and quantities are known: the quote can be created. */
  ready: boolean;
  state: AiQuoteState;
}

interface ServerTurn {
  reply?: string;
  choices?: string[];
  ready?: boolean;
  customer?: string;
  contact?: string;
  email?: string;
  project?: string;
  dueDate?: string;
  spec?: Partial<Pick<ProductReading, 'type' | 'style' | 'lengthMm' | 'widthMm' | 'heightMm' | 'materialId' | 'printProcess' | 'colorsOutside' | 'colorsInside' | 'finishes' | 'options'>>;
  quantities?: number[];
  assumptions?: string[];
}

export type Lang = 'fr' | 'en';

/** Asks the AI for its next message. Throws ApiError when the AI is off (503), over quota (429) or failed (502). */
export async function aiQuoteTurn(messages: ChatMsg[], lang: Lang): Promise<AiQuoteTurn> {
  if (!API_MODE) return demoTurn(messages, lang);
  const res = await api<ServerTurn>('/estimating/ai-quote', { method: 'POST', body: { messages } });
  const s = res.spec ?? {};
  return {
    reply: res.reply ?? '',
    choices: Array.isArray(res.choices) ? res.choices : [],
    ready: !!res.ready,
    state: {
      customer: res.customer ?? '',
      contact: res.contact ?? '',
      email: res.email ?? '',
      project: res.project ?? '',
      dueDate: res.dueDate ?? '',
      reading: {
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
        summary: '',
        assumptions: Array.isArray(res.assumptions) ? res.assumptions : [],
        questions: [],
        confidence: 'medium',
        source: 'ai',
      },
    },
  };
}

/* ---------------------------------------------------------------- the item built from the conversation */

const inchOf = (mm: number) => Math.round((mm / 25.4) * 8) / 8;
export const fmtInch = (mm: number) => String(inchOf(mm));

/** The quote item the conversation describes. `label` is the style's name; `notes` is what the salesperson said. */
export function itemFromReading(r: ProductReading, opts: { mats: Material[]; marginPct: number; label: string; notes: string }): EstimateItem {
  const type: PackagingType = r.type || 'folding';
  const style = r.style && STYLES[type].some((s) => s.code === r.style) ? r.style : STYLES[type][0].code;
  const cats = MATERIAL_CATEGORIES[type];
  const material = opts.mats.find((m) => m.id === r.materialId && cats.includes(m.category)) ?? opts.mats.find((m) => cats.includes(m.category));
  const base = newItem({ type, materialId: material?.id ?? r.materialId ?? '', marginPct: opts.marginPct });
  const q = r.quantities.filter((n) => n > 0).slice(0, 6);
  const process = r.printProcess || 'offset';
  const outside = r.colorsOutside || (process === 'none' ? 0 : 4);
  const [l, w, h] = [r.lengthMm || 127, r.widthMm || 127, r.heightMm || 51];
  return {
    ...base,
    name: `${opts.label} ${fmtInch(l)} × ${fmtInch(w)} × ${fmtInch(h)} po`,
    quantity: q[0] ?? 1000,
    quantities: q.length ? q : [1000, 5000, 10000],
    spec: {
      ...base.spec,
      type,
      style,
      options: r.options,
      materialId: material?.id ?? r.materialId ?? '',
      lengthMm: Math.round(l),
      widthMm: Math.round(w),
      heightMm: Math.round(h),
      printProcess: process,
      colorsOutside: outside,
      colorsInside: r.colorsInside,
      finishes: r.finishes,
      ...(opts.notes ? { notes: opts.notes } : {}),
    },
  };
}

/** Type, the three dimensions and at least one quantity: enough to build a quote item. */
export const readingComplete = (r: ProductReading) => !!r.type && r.lengthMm > 0 && r.widthMm > 0 && r.heightMm > 0 && r.quantities.some((n) => n > 0);

/* ---------------------------------------------------------------- demo interviewer (keywords only) */

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Words that mean the product kind was actually named (the keyword reader otherwise falls back to a folding box). */
const KIND_WORD = /blister|fulfil|co-?pack|assemblage|kitting|gift ?set|folder|coffret|affichage|signalisation|enseigne|display|presentoir|comptoir|counter|sidekick|hangsell|palette|pallet|plancher|floor|rigide|rigid|aimant|magnet|tiroir|ondul|corrugat|caisse|rsc|postale|mailer|pliante|folding|boite|boîte|etui|étui|carton/;

function demoTurn(msgs: ChatMsg[], lang: Lang): AiQuoteTurn {
  const L = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const Q = {
    finish: L('Veux-tu des finitions ? (estampage, laminage mat ou brillant, spot UV, embossage, vernis)', 'Do you want any finishes? (foil, matte or gloss lamination, spot UV, embossing, varnish)'),
    customer: L('Pour quel client est la soumission ?', 'Which customer is the quote for?'),
    project: L('Comment s’appelle le projet ?', 'What is the project called?'),
    due: L('Pour quelle date de livraison ?', 'What delivery date?'),
  };
  const idxOf = (q: string) => msgs.findIndex((m) => m.role === 'assistant' && m.content.endsWith(q));
  const answer = (q: string) => {
    const i = idxOf(q);
    return i >= 0 && msgs[i + 1]?.role === 'user' ? msgs[i + 1].content.trim() : '';
  };
  const skip = new Set([idxOf(Q.customer) + 1, idxOf(Q.project) + 1, idxOf(Q.due) + 1].filter((n) => n > 0));
  const specText = msgs.filter((m, i) => m.role === 'user' && !skip.has(i)).map((m) => m.content).join('. ');
  const reading = readDescriptionLocally(specText);
  const kindNamed = KIND_WORD.test(plain(specText));
  // The keyword reader guesses a folding box when no product is named: that guess is not an answer.
  if (!kindNamed) reading.type = '';
  // Printing is only known when it was said: the keyword reader's offset 4-colour default is not an answer.
  if (!/impression|imprim|print|cmyk|cmjn|pantone|offset|numerique|digital|couleur|colou?r|recto/.test(plain(specText))) {
    reading.printProcess = '';
    reading.colorsOutside = 0;
    reading.colorsInside = 0;
  }
  const dateText = answer(Q.due);
  const state: AiQuoteState = {
    customer: answer(Q.customer),
    contact: '',
    email: '',
    project: answer(Q.project),
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? dateText : '',
    reading,
  };
  const has = { type: !!reading.type, dims: reading.lengthMm > 0, qty: reading.quantities.length > 0 };
  const ready = has.type && has.dims && has.qty;
  const seen = (q: string) => idxOf(q) >= 0;
  const done = (reply: string, choices: string[] = []): AiQuoteTurn => ({ reply, choices, ready, state });
  const said = reading.summary.replace(/^[^:]*:\s*/, '').replace(/[.\s]+$/, '');
  const heard = said ? L(`Compris : ${said}. `, `Got it: ${said}. `) : '';

  if (!has.type) {
    return done(L('Quel type de produit veux-tu soumissionner ?', 'What kind of product is the quote for?'), [
      L('Boîte pliante', 'Folding box'), L('Boîte rigide', 'Rigid box'), L('Carton ondulé', 'Corrugated'), L('Display', 'Display'), L('Gift set folder', 'Gift set folder'), L('Blister pack', 'Blister pack'),
    ]);
  }
  if (!has.dims) return done(`${heard}${L('Quelles sont les dimensions (longueur × largeur × hauteur) ? En pouces si tu n’indiques pas d’unité.', 'What are the dimensions (length × width × height)? Inches if you give no unit.')}`, ['5 × 5 × 2 po', '8 × 4 × 2 po', '12 × 9 × 4 po']);
  if (!has.qty) return done(`${heard}${L('Quelles quantités dois-je chiffrer ?', 'Which quantities should I price?')}`, ['1 000', '5 000, 10 000', '10 000, 25 000, 50 000']);
  if (!seen(Q.finish)) {
    return done(`${heard}${L('J’ai de quoi préparer la soumission. ', 'I have enough to prepare the quote. ')}${Q.finish}`, [L('Non, aucune', 'No, none'), L('Laminage mat', 'Matte lamination'), L('Estampage et laminage mat', 'Foil and matte lamination'), L('Spot UV', 'Spot UV')]);
  }
  if (!seen(Q.customer)) return done(Q.customer);
  if (!seen(Q.project)) return done(Q.project);
  return done(L('C’est bon, j’ai tout ce qu’il faut. Clique sur « Créer la soumission », ou ajoute des précisions et je les prendrai en compte.', 'All set. Click “Create the quote”, or add details and I will take them into account.'));
}
