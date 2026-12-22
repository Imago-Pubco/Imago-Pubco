/**
 * Proposes the quote of a configured item from the shop's catalogs: which press, and which operations of the catalog
 * (printing, die, die-cutting, gluing, finishes, packing, subcontracting) do the work, with rates, set-ups and hours.
 * Pure: no React. The estimator reviews the proposal, ticks or unticks every line, and applies it.
 *
 * Every step that the base price model already counts (print, die, die-cut, gluing, packing, hand assembly, each finish)
 * carries `replaces`: when the step is on, the operation of the catalog takes its place and the base cost of that step is
 * removed (see itemPriceBreaks), so nothing is counted twice and the quote follows the shop's own rates.
 */
import { uid } from '@/data/db';
import { chosenQty, opQtyFromDef, opRatesFromDef } from './extras';
import { priceBreaks } from './pricing';
import { resolveSettings } from './defaults';
import type { EstimateItem, EstimatingSettings, ItemComponent, ItemOperation, Material, OperationDef, OpKind, Press } from './types';

export interface Bi {
  fr: string;
  en: string;
}

export interface ProposedStep {
  key: string;
  label: Bi;
  family: string;
  kind: OpKind;
  /** Operation of the catalog this step uses; undefined = not in the catalog (the step is shown but cannot be added). */
  def?: OperationDef;
  /** Hours for an hourly operation, otherwise how many times (usually 1). */
  amount: number;
  reason: Bi;
  /** Step of the base price model this operation replaces (print, die, cut, glue, pack, assemble, fin:<finish>). */
  replaces?: string;
  /** What the base model charges for that step at the chosen quantity: removed from the budget when the step is on. */
  baseCost: number;
  /** Ticked by default: the catalog operation has a rate, so it can stand in for the base cost. */
  suggested: boolean;
  /** Units the operation works on when they are not the item's quantity (press sheets). */
  units?: number;
  /** Where the hours come from, shown to the estimator. */
  basis?: Bi;
}

export interface ProductionProposal {
  press?: Press;
  pressReason?: Bi;
  steps: ProposedStep[];
}

/** Marks the operations added by a proposal, so that they can be found and withdrawn. */
export const PROPOSED_NOTE = 'Gabarit proposé';

const round4 = (x: number) => Math.round(x * 4) / 4;
/** Families of hand labour: the original catalog's name and the one used by the shop's equipment file. */
const LABOUR = ['Main d’oeuvre', 'Main d\'Œuvre'];

const hms = (s?: string): number => {
  if (!s) return 0;
  const [h, m, sec] = s.split(':').map((x) => +x || 0);
  return (h ?? 0) + (m ?? 0) / 60 + (sec ?? 0) / 3600;
};

/** Pieces of the flat blank that fit on a sheet (best of both orientations); approximate, from the box size. */
function upsOnSheet(item: EstimateItem, sheet: { w: number; h: number }): number {
  const sp = item.spec;
  const inch = (mm: number) => mm / 25.4;
  const fw = 2 * (inch(sp.lengthMm) + inch(sp.widthMm)) + 0.75;
  const fh = inch(sp.heightMm) + inch(sp.widthMm) + 1;
  if (!(fw > 0 && fh > 0)) return 1;
  const a = Math.floor(sheet.w / fw) * Math.floor(sheet.h / fh);
  const b = Math.floor(sheet.w / fh) * Math.floor(sheet.h / fw);
  return Math.max(1, a, b);
}

export function proposeProduction(
  item: EstimateItem,
  presses: Press[],
  defs: OperationDef[],
  settings?: EstimatingSettings,
  material?: Material,
): ProductionProposal {
  const sp = item.spec;
  const qty = chosenQty(item);
  const fin = new Set(sp.finishes);
  const code = sp.style;
  const rs = resolveSettings(settings) as Required<EstimatingSettings>;
  const parts = priceBreaks(sp, [qty], item.marginPct, material, rs)[0]?.parts ?? {};
  const steps: ProposedStep[] = [];
  const active = defs.filter((d) => d.active !== false);

  /* ---- press ---- */
  let press: Press | undefined;
  let pressReason: Bi | undefined;
  if (sp.printProcess !== 'none') {
    const pool = presses.filter((p) => p.process === sp.printProcess);
    press = (sp.printProcess === 'digital' ? pool.find((p) => /indigo/i.test(p.name)) : undefined) ?? pool[0];
    if (press) {
      const sheet = press.maxWidthIn && press.maxHeightIn ? ` (${press.maxWidthIn} × ${press.maxHeightIn} po max.)` : '';
      let hint: Bi = { fr: '', en: '' };
      if (sp.printProcess === 'offset' && qty <= 1000 && sp.type === 'folding') hint = { fr: ' Tirage court : le numérique pourrait coûter moins cher.', en: ' Short run: digital may cost less.' };
      if (sp.printProcess === 'digital' && qty > 5000) hint = { fr: ' Gros tirage : l’offset pourrait coûter moins cher.', en: ' Long run: offset may cost less.' };
      pressReason = {
        fr: `${press.name}${sheet} : impression ${sp.printProcess === 'digital' ? 'numérique' : sp.printProcess}, ${sp.colorsOutside}/${sp.colorsInside} couleurs, ${qty.toLocaleString('fr-CA')} ex.${hint.fr}`,
        en: `${press.name}${sheet}: ${sp.printProcess} printing, ${sp.colorsOutside}/${sp.colorsInside} colours, ${qty.toLocaleString('en-CA')} pcs.${hint.en}`,
      };
    } else {
      pressReason = { fr: 'Aucune presse de ce procédé au catalogue : à choisir à la main.', en: 'No press of this process in the catalog: pick one by hand.' };
    }
  }
  const sheetIn = press?.maxWidthIn && press.maxHeightIn ? { w: press.maxWidthIn, h: press.maxHeightIn } : { w: 20, h: 28 };
  const ups = item.components?.[0]?.ups && item.components[0].ups > 1 ? item.components[0].ups : upsOnSheet(item, sheetIn);
  const sheets = Math.max(1, Math.ceil(qty / Math.max(1, ups)));

  /** The best catalog operation: first family that has one, a name match first, then the ones that are priced. */
  const pick = (kind: OpKind, families: string[], words: RegExp[] = [], skip?: RegExp): OperationDef | undefined => {
    for (const f of families) {
      const pool = active.filter((d) => d.kind === kind && d.family === f && !(skip && skip.test(d.name)));
      if (!pool.length) continue;
      for (const w of words) {
        const m = pool.find((d) => w.test(d.name));
        if (m) return m;
      }
      return pool.find((d) => d.rate > 0 || d.setup > 0) ?? pool[0];
    }
    return undefined;
  };

  /**
   * Hours of an hourly operation: the machine's make-ready plus the run at its speed (catalog sheet); without a speed,
   * the hours the base model uses for the same step at the shop's rate (`fallback`), or a default.
   */
  const hoursOf = (d: OperationDef, fallback: number): { amount: number; basis: Bi } => {
    const mr = hms(d.makeReady);
    const sp0 = d.speed ?? 0;
    const run = sp0 > 0 ? (d.speedUnit === 'sheet' ? sheets : d.speedUnit === 'unit' || !d.speedUnit ? qty : 0) / sp0 : 0;
    if (run > 0) {
      const h = Math.max(hms(d.minTime), mr + run);
      return {
        amount: Math.max(0.25, round4(h)),
        basis: { fr: `Fiche de l’opération : mise en route ${mr ? `${Math.round(mr * 60)} min` : '—'} + ${(d.speedUnit === 'sheet' ? sheets : qty).toLocaleString('fr-CA')} ${d.speedUnit === 'sheet' ? 'feuilles' : 'unités'} à ${sp0.toLocaleString('fr-CA')}/h`, en: `Operation sheet: make-ready ${mr ? `${Math.round(mr * 60)} min` : '—'} + ${(d.speedUnit === 'sheet' ? sheets : qty).toLocaleString('en-CA')} ${d.speedUnit === 'sheet' ? 'sheets' : 'units'} at ${sp0.toLocaleString('en-CA')}/h` },
      };
    }
    const h = fallback > 0 ? fallback : 1;
    return {
      amount: Math.max(0.25, round4(h + mr)),
      basis: fallback > 0
        ? { fr: 'Mêmes heures que le budget de base (la fiche de l’opération n’a pas de vitesse)', en: 'Same hours as the base budget (the operation sheet has no speed)' }
        : { fr: 'Heures de départ à ajuster (la fiche de l’opération n’a pas de vitesse)', en: 'Starting hours to adjust (the operation sheet has no speed)' },
    };
  };

  const add = (key: string, label: Bi, kind: OpKind, families: string[], reason: Bi, o: { replaces?: string; fallbackHours?: number; words?: RegExp[]; skip?: RegExp } = {}) => {
    const def = pick(kind, families, o.words, o.skip);
    const baseCost = o.replaces ? parts[o.replaces] ?? 0 : 0;
    let amount = 1;
    let basis: Bi | undefined;
    if (def?.unit === 'hour') ({ amount, basis } = hoursOf(def, o.fallbackHours ?? 0));
    const priced = !!def && (def.rate > 0 || def.setup > 0);
    steps.push({
      key,
      label,
      kind,
      family: def?.family ?? families[0],
      def,
      amount,
      reason,
      replaces: o.replaces,
      baseCost,
      suggested: priced,
      basis,
      units: def?.speedUnit === 'sheet' && (def.speed ?? 0) > 0 ? sheets : undefined,
    });
  };
  const hoursAt = (cost: number, rate: number) => (rate > 0 ? cost / rate : 0);

  /* ---- printing and tooling (counted by the base model: replaced by the catalog operation) ---- */
  const digitalPress = !!press && /indigo|num|digital|toner/i.test(press.name);
  if (sp.printProcess !== 'none') {
    add('print', { fr: `Impression${press ? ` (${press.name})` : ''}`, en: `Printing${press ? ` (${press.name})` : ''}` }, 'internal', digitalPress ? ['Presse', 'Impression'] : ['Impression'],
      { fr: 'Remplace le coût d’impression du budget de base (presse, plaques, encres).', en: 'Replaces the base budget’s printing cost (press, plates, ink).' },
      {
        replaces: 'print',
        fallbackHours: hoursAt(parts.print ?? 0, 150),
        words: press && /indigo/i.test(press.name) ? [/indigo 4c$/i, /indigo/i] : press && /num/i.test(press.name) ? [/canon c710/i] : [],
        // An offset or flexo job must not pick a digital or UV printer of the catalog.
        skip: digitalPress ? undefined : /mimaki|canon|epson|domino|indigo/i,
      });
  }
  if (sp.newDie && sp.type !== 'copacking') {
    add('die', { fr: 'Matrice de découpe', en: 'Cutting die' }, 'external', ['Matrice'],
      { fr: 'Nouvelle forme prévue : remplace l’outillage du budget de base.', en: 'New die planned: replaces the base budget’s tooling.' }, { replaces: 'die' });
  }

  /* ---- converting by product type ---- */
  const isRsc = sp.type === 'corrugated' && /^FEFCO 02\d\d/.test(code);
  if (sp.type === 'rigid') {
    add('rigid', { fr: 'Fabrication de la boîte rigide', en: 'Rigid box making' }, 'external', ['SUB Fabrication de boite'],
      { fr: 'Boîte rigide : gainage et montage faits par un sous-traitant, la feuille imprimée lui est livrée.', en: 'Rigid box: wrapping and forming done by a subcontractor, who receives the printed sheet.' });
  } else if (isRsc) {
    add('rsc', { fr: 'Boîte RSC (sous-traitance)', en: 'RSC box (subcontract)' }, 'external', ['SUB Fabrication de boite'],
      { fr: 'Caisse américaine standard : fabriquée par le fournisseur de carton ondulé, plutôt que découpée en usine.', en: 'Standard RSC: made by the corrugated supplier rather than die-cut in house.' });
  } else if (sp.type === 'copacking' && code === 'CPK-BLS') {
    add('thermo', { fr: 'Thermoformage de la coque', en: 'Thermoforming the shell' }, 'external', ['SUB Thermoformage'],
      { fr: 'Blister : la coque transparente est formée par un sous-traitant.', en: 'Blister: the clear shell is formed by a subcontractor.' });
    add('seal', { fr: 'Mise sous blister', en: 'Carding and sealing' }, 'internal', ['Packaging'],
      { fr: 'Insertion du produit et scellage de la carte.', en: 'Placing the product and sealing the card.' }, { fallbackHours: qty / 1200, words: [/blister/i] });
  } else if (sp.type === 'copacking') {
    add('labour', { fr: 'Main-d’œuvre d’assemblage', en: 'Assembly labour' }, 'internal', LABOUR,
      { fr: 'Remplace l’assemblage du budget de base.', en: 'Replaces the base budget’s assembly.' }, { replaces: 'assemble', fallbackHours: hoursAt(parts.assemble ?? 0, rs.assemblyRatePerHour), words: [/directe$/i] });
  } else {
    add('cut', { fr: 'Découpage (platine)', en: 'Die-cutting (flatbed)' }, 'internal', ['Découpage', 'Découpe'],
      { fr: 'Découpe et rainage des feuilles imprimées : remplace la découpe du budget de base.', en: 'Die-cutting and creasing the printed sheets: replaces the base budget’s die-cut.' },
      { replaces: 'cut', fallbackHours: hoursAt(parts.cut ?? 0, rs.dieCutHourlyRate), words: sp.type === 'corrugated' ? [/zhuoxing \(corrug/i] : [/WITY/i, /press 28 x 40$/i] });
    if (sp.type === 'folding' || code.startsWith('GSF') || code === 'FEFCO 0711') {
      add('glue', { fr: 'Collage', en: 'Gluing' }, 'internal', ['Collage'],
        { fr: sp.type === 'folding' ? 'Boîte pliante : collage du rabat à la plieuse-colleuse (remplace le collage du budget).' : 'Collage des rabats ou du fond (remplace le collage du budget).', en: sp.type === 'folding' ? 'Folding box: gluing the flap on the folder-gluer (replaces the budget’s gluing).' : 'Gluing the flaps or the bottom (replaces the budget’s gluing).' },
        { replaces: 'glue', fallbackHours: hoursAt(parts.glue ?? 0, rs.machineHourlyRate) });
    }
    if (sp.type === 'display') {
      add('assemble', { fr: 'Assemblage du présentoir', en: 'Display assembly' }, 'internal', LABOUR,
        { fr: 'Assemblage manuel : remplace celui du budget de base.', en: 'Hand assembly: replaces the base budget’s.' }, { replaces: 'assemble', fallbackHours: hoursAt(parts.assemble ?? 0, rs.assemblyRatePerHour), words: [/assemblage présentoir/i] });
    }
  }

  /* ---- finishes ---- */
  const fo = (k: string) => `fin:${k}`;
  if (fin.has('foil')) add('foil', { fr: 'Estampage à chaud', en: 'Hot foil stamping' }, 'external', ['SUB FOIL'], { fr: 'Fait par un sous-traitant : remplace la finition du budget.', en: 'Done by a subcontractor: replaces the budget’s finish.' }, { replaces: fo('foil') });
  if (fin.has('emboss')) add('emboss', { fr: 'Embossage', en: 'Embossing' }, 'external', ['SUB Embossage'], { fr: 'Fait par un sous-traitant : remplace la finition du budget.', en: 'Done by a subcontractor: replaces the budget’s finish.' }, { replaces: fo('emboss') });
  if (fin.has('matte') || fin.has('gloss')) {
    const k = fin.has('gloss') ? 'gloss' : 'matte';
    add('lam', { fr: `Lamination ${k === 'gloss' ? 'brillante' : 'mate'}`, en: `${k === 'gloss' ? 'Gloss' : 'Matte'} lamination` }, 'internal', ['LAMINATION', 'Lamination à froid', 'Lamination'],
      { fr: 'Faite en usine : remplace la finition du budget.', en: 'Done in house: replaces the budget’s finish.' }, { replaces: fo(k), words: [k === 'gloss' ? /brill|gloss/i : /mat/i, /AMIGA 1/i], fallbackHours: hoursAt(parts[fo(k)] ?? 0, 100) });
  }
  if (fin.has('spotuv') || fin.has('raiseduv') || fin.has('uv')) {
    const k = fin.has('raiseduv') ? 'raiseduv' : fin.has('spotuv') ? 'spotuv' : 'uv';
    add('uv', { fr: k === 'raiseduv' ? 'Raised UV' : k === 'spotuv' ? 'Spot UV' : 'Vernis UV', en: k === 'raiseduv' ? 'Raised UV' : k === 'spotuv' ? 'Spot UV' : 'UV varnish' }, 'external', ['SUB Finition', 'SUB Super Lustre'],
      { fr: 'Fait par un sous-traitant : remplace la finition du budget.', en: 'Done by a subcontractor: replaces the budget’s finish.' }, { replaces: fo(k), words: [/uv/i] });
  }
  if (fin.has('aqueous') || fin.has('varnish')) {
    const k = fin.has('aqueous') ? 'aqueous' : 'varnish';
    add('aq', { fr: 'Vernis aqueux', en: 'Aqueous varnish' }, 'internal', ['water base', 'Waterbase'], { fr: 'Fait en usine : remplace la finition du budget.', en: 'Done in house: replaces the budget’s finish.' }, { replaces: fo(k), fallbackHours: hoursAt(parts[fo(k)] ?? 0, 100), words: [/Waterbase 1 côté/i] });
  }

  /* ---- packing ---- */
  add('pack', { fr: 'Emballage et palettisation', en: 'Packing and palletizing' }, 'internal', ['Emballage'],
    { fr: 'Mise en boîtes d’expédition et palettisation : remplace l’emballage et le comptage du budget.', en: 'Packing into shipping cartons and palletizing: replaces the budget’s packing and counting.' }, { replaces: 'pack', fallbackHours: hoursAt(parts.pack ?? 0, rs.assemblyRatePerHour) || qty / 1500, words: [/fulfillment +- +facile/i, /palletisation/i] });

  return { press, pressReason, steps };
}

/** The item operation a step becomes (copied from the catalog, like the manual picker does). */
export function toItemOperation(s: ProposedStep, amount = s.amount): ItemOperation | null {
  const d = s.def;
  if (!d) return null;
  return { id: uid('io_'), defId: d.id, name: d.name, family: d.family, kind: d.kind, unit: d.unit, ...opRatesFromDef(d), setup: d.setup, supplier: d.supplier, minCost: d.minCost, amount, notes: PROPOSED_NOTE, replaces: s.replaces, ...opQtyFromDef(d), units: s.units };
}

/** Puts the chosen steps on the item: the press and the shop's own operations on the component, the subcontracting on the item. A previous proposal is replaced. */
export function applyProposal(
  item: EstimateItem,
  proposal: ProductionProposal,
  chosen: Record<string, number>,
  blank: (name: string) => ItemComponent,
  before: { qty: number; unit: number; total: number },
  now: string,
): EstimateItem {
  const withdrawn = withdrawProposal(item);
  const ops = [...(withdrawn.operations ?? [])];
  const shopOps: ItemOperation[] = [];
  const opIds: string[] = [];
  for (const s of proposal.steps) {
    if (!(s.key in chosen)) continue;
    const op = toItemOperation(s, chosen[s.key]);
    if (op) {
      (op.kind === 'external' ? ops : shopOps).push(op);
      opIds.push(op.id);
    }
  }
  let components = withdrawn.components ?? [];
  let compId: string | undefined;
  const sp = item.spec;
  if (proposal.press || shopOps.length) {
    if (components.length === 0) {
      const inch = (mm: number) => Math.round((mm / 25.4) * 8) / 8;
      const c: ItemComponent = {
        ...blank(item.name || 'Corps'),
        printProcess: sp.printProcess,
        pressId: proposal.press?.id,
        inksFront: sp.colorsOutside,
        inksBack: sp.colorsInside,
        materialId: sp.materialId,
        finished: { h: inch(sp.heightMm), w: inch(sp.widthMm), d: inch(sp.lengthMm) },
      };
      components = [c];
      compId = c.id;
    } else if (proposal.press && !components[0].pressId) {
      components = components.map((c, i) => (i === 0 ? { ...c, pressId: proposal.press!.id } : c));
    }
  }
  if (shopOps.length) components = components.map((c, i) => (i === 0 ? { ...c, operations: [...c.operations, ...shopOps] } : c));
  return {
    ...withdrawn,
    operations: ops,
    components,
    production: { status: 'proposed', at: now, qty: before.qty, beforeUnit: before.unit, beforeTotal: before.total, pressId: proposal.press?.id, opIds, compId },
  };
}

/** Takes a proposal off the item again: its operations, and the component it created. */
export function withdrawProposal(item: EstimateItem): EstimateItem {
  const p = item.production;
  if (!p) return item;
  const { production: _gone, ...rest } = item;
  void _gone;
  return {
    ...rest,
    operations: (item.operations ?? []).filter((o) => !p.opIds.includes(o.id)),
    components: (p.compId ? (item.components ?? []).filter((c) => c.id !== p.compId) : item.components)?.map((c) => ({ ...c, operations: c.operations.filter((o) => !p.opIds.includes(o.id)) })),
  };
}
