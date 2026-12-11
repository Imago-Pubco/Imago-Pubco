/**
 * Proposes how to make a configured item: which press, which shop operations, what goes to a subcontractor.
 * Pure: no React. The proposal reads the shop's catalogs (presses, operations); the estimator reviews it before it counts.
 *
 * The base price model already contains print, tooling, die-cutting, finishes and hand assembly. Those steps are shown
 * in the routing (`covered`) but are not added again as operations, so the budget is not counted twice.
 */
import { uid } from '@/data/db';
import { chosenQty } from './extras';
import type { EstimateItem, ItemComponent, ItemOperation, OperationDef, OpKind, Press } from './types';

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
  /** Already in the base budget (print, die, die-cut, finishes, assembly): shown, not added again. */
  covered: boolean;
}

export interface ProductionProposal {
  press?: Press;
  pressReason?: Bi;
  steps: ProposedStep[];
}

/** Marks the operations added by a proposal, so that they can be found and withdrawn. */
export const PROPOSED_NOTE = 'Gabarit proposé';

const hours = (x: number) => Math.max(0.5, Math.round(x * 4) / 4);
const find = (defs: OperationDef[], kind: OpKind, family: string) => defs.find((d) => d.kind === kind && d.family === family);

export function proposeProduction(item: EstimateItem, presses: Press[], defs: OperationDef[]): ProductionProposal {
  const sp = item.spec;
  const qty = chosenQty(item);
  const fin = new Set(sp.finishes);
  const code = sp.style;
  const steps: ProposedStep[] = [];
  const add = (key: string, label: Bi, kind: OpKind, family: string, reason: Bi, covered: boolean, amount = 1) => {
    const def = find(defs, kind, family);
    steps.push({ key, label, kind, family, def, covered, reason, amount: def?.unit === 'hour' ? hours(amount) : 1 });
  };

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
    add('print', { fr: `Impression${press ? ` (${press.name})` : ''}`, en: `Printing${press ? ` (${press.name})` : ''}` }, 'internal', 'Impression',
      { fr: 'Comprise dans le prix de base (modèle d’impression).', en: 'Included in the base price (print model).' }, true);
  }
  if (sp.newDie && sp.type !== 'copacking') {
    add('die', { fr: 'Matrice de découpe', en: 'Cutting die' }, 'external', 'Matrice',
      { fr: 'Nouvelle forme prévue : outillage compris dans le prix de base.', en: 'New die planned: tooling included in the base price.' }, true);
  }

  /* ---- converting by product type ---- */
  const isRsc = sp.type === 'corrugated' && /^FEFCO 02\d\d/.test(code);
  if (sp.type === 'rigid') {
    add('rigid', { fr: 'Fabrication de la boîte rigide', en: 'Rigid box making' }, 'external', 'SUB Fabrication de boite',
      { fr: 'Boîte rigide : gainage et montage faits par un sous-traitant, la feuille imprimée lui est livrée.', en: 'Rigid box: wrapping and forming done by a subcontractor, who receives the printed sheet.' }, false);
  } else if (isRsc) {
    add('rsc', { fr: 'Boîte RSC (sous-traitance)', en: 'RSC box (subcontract)' }, 'external', 'SUB Fabrication de boite',
      { fr: 'Caisse américaine standard : fabriquée par le fournisseur de carton ondulé, plutôt que découpée en usine.', en: 'Standard RSC: made by the corrugated supplier rather than die-cut in house.' }, false);
  } else if (sp.type === 'copacking' && code === 'CPK-BLS') {
    add('thermo', { fr: 'Thermoformage de la coque', en: 'Thermoforming the shell' }, 'external', 'SUB Thermoformage',
      { fr: 'Blister : la coque transparente est formée par un sous-traitant.', en: 'Blister: the clear shell is formed by a subcontractor.' }, false);
    add('seal', { fr: 'Mise sous blister', en: 'Carding and sealing' }, 'internal', 'Packaging',
      { fr: 'Insertion du produit et scellage de la carte.', en: 'Placing the product and sealing the card.' }, false, qty / 1200);
  } else if (sp.type === 'copacking') {
    add('labour', { fr: 'Main-d’œuvre d’assemblage', en: 'Assembly labour' }, 'internal', 'Main d’oeuvre',
      { fr: 'Comprise dans le prix de base (assemblage).', en: 'Included in the base price (assembly).' }, true);
  } else {
    add('cut', { fr: 'Découpage (platine)', en: 'Die-cutting (flatbed)' }, 'internal', 'Découpage',
      { fr: 'Découpe et rainage des feuilles imprimées : compris dans le prix de base.', en: 'Die-cutting and creasing the printed sheets: included in the base price.' }, true);
    if (sp.type === 'folding' || code.startsWith('GSF') || code === 'FEFCO 0711') {
      add('glue', { fr: 'Collage', en: 'Gluing' }, 'internal', 'Collage',
        { fr: sp.type === 'folding' ? 'Boîte pliante : collage du rabat à la plieuse-colleuse.' : 'Collage des rabats ou du fond.', en: sp.type === 'folding' ? 'Folding box: gluing the flap on the folder-gluer.' : 'Gluing the flaps or the bottom.' }, false, qty / 2500);
    }
    if (sp.type === 'display') {
      add('assemble', { fr: 'Assemblage du présentoir', en: 'Display assembly' }, 'internal', 'Main d’oeuvre',
        { fr: 'Compris dans le prix de base (assemblage manuel).', en: 'Included in the base price (hand assembly).' }, true);
    }
  }

  /* ---- finishes (priced by the finishing rates of the base model) ---- */
  if (fin.has('foil')) add('foil', { fr: 'Estampage à chaud', en: 'Hot foil stamping' }, 'external', 'SUB FOIL', { fr: 'Fait par un sous-traitant, au tarif de finition du budget.', en: 'Done by a subcontractor, at the budget’s finish rate.' }, true);
  if (fin.has('emboss')) add('emboss', { fr: 'Embossage', en: 'Embossing' }, 'external', 'SUB Embossage', { fr: 'Fait par un sous-traitant, au tarif de finition du budget.', en: 'Done by a subcontractor, at the budget’s finish rate.' }, true);
  if (fin.has('matte') || fin.has('gloss')) add('lam', { fr: `Lamination ${fin.has('gloss') ? 'brillante' : 'mate'}`, en: `${fin.has('gloss') ? 'Gloss' : 'Matte'} lamination` }, 'internal', 'LAMINATION', { fr: 'Faite en usine, au tarif de finition du budget.', en: 'Done in house, at the budget’s finish rate.' }, true);
  if (fin.has('spotuv') || fin.has('raiseduv') || fin.has('uv')) {
    add('uv', { fr: fin.has('raiseduv') ? 'Raised UV' : fin.has('spotuv') ? 'Spot UV' : 'Vernis UV', en: fin.has('raiseduv') ? 'Raised UV' : fin.has('spotuv') ? 'Spot UV' : 'UV varnish' }, 'external', 'SUB Finition',
      { fr: 'Fait par un sous-traitant, au tarif de finition du budget.', en: 'Done by a subcontractor, at the budget’s finish rate.' }, true);
  }
  if (fin.has('aqueous')) add('aq', { fr: 'Vernis aqueux', en: 'Aqueous varnish' }, 'internal', 'water base', { fr: 'Fait en usine, au tarif de finition du budget.', en: 'Done in house, at the budget’s finish rate.' }, true);

  /* ---- packing ---- */
  add('pack', { fr: 'Emballage et palettisation', en: 'Packing and palletizing' }, 'internal', 'Emballage',
    { fr: 'Mise en boîtes d’expédition et palettisation.', en: 'Packing into shipping cartons and palletizing.' }, false, qty / 1500);

  return { press, pressReason, steps };
}

/** The item operation a step becomes (copied from the catalog, like the manual picker does). */
export function toItemOperation(s: ProposedStep, amount = s.amount): ItemOperation | null {
  const d = s.def;
  if (!d) return null;
  return { id: uid('io_'), defId: d.id, name: d.name, family: d.family, kind: d.kind, unit: d.unit, rate: d.rate, setup: d.setup, supplier: d.supplier, amount, notes: PROPOSED_NOTE };
}

/** Puts the chosen steps on the item: the press (on a component) and the operations. A previous proposal is replaced. */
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
  const opIds: string[] = [];
  for (const s of proposal.steps) {
    if (s.covered || !(s.key in chosen)) continue;
    const op = toItemOperation(s, chosen[s.key]);
    if (op) {
      ops.push(op);
      opIds.push(op.id);
    }
  }
  let components = withdrawn.components ?? [];
  let compId: string | undefined;
  const sp = item.spec;
  if (proposal.press) {
    if (components.length === 0) {
      const inch = (mm: number) => Math.round((mm / 25.4) * 8) / 8;
      const c: ItemComponent = {
        ...blank(item.name || 'Corps'),
        printProcess: sp.printProcess,
        pressId: proposal.press.id,
        inksFront: sp.colorsOutside,
        inksBack: sp.colorsInside,
        materialId: sp.materialId,
        finished: { h: inch(sp.heightMm), w: inch(sp.widthMm), d: inch(sp.lengthMm) },
      };
      components = [c];
      compId = c.id;
    } else if (!components[0].pressId) {
      components = components.map((c, i) => (i === 0 ? { ...c, pressId: proposal.press!.id } : c));
    }
  }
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
    components: p.compId ? (item.components ?? []).filter((c) => c.id !== p.compId) : item.components,
  };
}
