import { stampedComponents } from './ups';
/** The customer proposal of an item: the texts the customer reads, generated from the item and overridable one by one. Pure: no React. */
import { compQty } from './extras';
import type { EstimateItem, ItemComponent, ItemOperation, ItemProposal, Material, OperationDef } from './types';

export type ProposalField = Exclude<keyof ItemProposal, 'priceMode' | 'intro' | 'terms' | 'signedBy' | 'date' | 'table' | 'template'>;
export const PROPOSAL_FIELDS: ProposalField[] = ['project', 'formats', 'paper', 'print', 'supplied', 'proof', 'operations', 'packaging', 'delivery', 'notes'];

export const DEFAULT_INTRO = 'Merci de nous offrir l’opportunité de vous soumettre une proposition pour vos besoins';

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
const dec = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',');
const thousands = (n: number) => Math.round(n).toLocaleString('fr-CA');
const PROCESS: Record<string, string> = { digital: 'Numérique', offset: 'Offset', flexo: 'Flexo' };
const BLEED: Record<string, string> = { '0.125': '1/8', '0.25': '1/4', '0.0625': '1/16', '0.1875': '3/16' };

function printLine(process: string, front: number, back: number, bleed: boolean): string {
  const name = PROCESS[process] ?? process;
  const colors = front === back ? `${front} couleur${front > 1 ? 's' : ''} ${front > 0 ? 'recto-verso' : ''}` : back === 0 ? `${front} couleur${front > 1 ? 's' : ''} recto` : `${front}/${back} couleurs`;
  return `${name} ${colors.trim()}${bleed ? ' (marges perdues)' : ''}`;
}

/** The text of every field when nothing is typed over it. */
export function proposalAuto(item: EstimateItem, qty: number, mats: Material[], defs: OperationDef[]): Record<ProposalField | 'intro', string> {
  const comps: ItemComponent[] = stampedComponents(item.components);
  const spec = item.spec;
  const opName = (o: ItemOperation) => defs.find((d) => d.id === o.defId)?.nameFr?.trim() || o.name;
  // A supplier's operation is named on the customer proposal only when its catalog sheet says so.
  const shown = (o: ItemOperation) => o.kind !== 'external' || !o.defId || !!defs.find((d) => d.id === o.defId)?.showOnProposal;
  const allOps = [...(item.operations ?? []), ...comps.flatMap((c) => c.operations)].filter(shown);
  const matName = (id?: string) => {
    const m = mats.find((x) => x.id === id);
    return m ? [m.name, m.caliper].filter(Boolean).join(' ') : '';
  };

  const formats = comps.length
    ? comps.map((c) => {
        const f = c.finished;
        const size = f.h || f.w ? [f.h, f.w, f.d].filter((n, i) => n > 0 || i < 2).map(dec).join(' x ') + ' po' : '';
        return `${thousands(compQty(c, qty))}x ${c.name || 'Composante'}${size ? ` : Fermé : ${size}` : ''}`;
      })
    : [`${thousands(qty)}x ${item.name || 'Item'} : ${spec.lengthMm} x ${spec.widthMm} x ${spec.heightMm} mm`];

  const paper = uniq(comps.length ? comps.map((c) => matName(c.materialId)) : []);
  if (!paper.length) paper.push(matName(spec.materialId));

  const printed = comps.filter((c) => c.printProcess !== 'none');
  const print = printed.length
    ? uniq(printed.map((c) => printLine(c.printProcess, c.inksFront, c.inksBack, c.bleed)))
    : spec.printProcess !== 'none' ? [printLine(spec.printProcess, spec.colorsOutside, spec.colorsInside, false)] : [];

  const bleedComp = comps.find((c) => c.bleed && c.bleedIn > 0);
  const supplied = comps.length || spec.printProcess !== 'none' ? `Fichiers PDF${bleedComp ? ` (${BLEED[String(bleedComp.bleedIn)] ?? `${dec(bleedComp.bleedIn)} po`} de bleed)` : ''}` : '';

  const proofs = uniq(comps.flatMap((c) => (c.prepress.proofs ?? []).map((p) => p.type)));
  const packs = uniq([...(item.packaging ?? []), ...comps.flatMap((c) => c.packaging)].map((p) => p.description));
  const ship = item.shipping;
  const delivery = ship?.pickup ? ['Le client vient chercher la commande'] : ship?.shipments?.length ? ship.shipments.map((s) => [s.name, s.method].filter(Boolean).join(' — ')) : ['Transport en sus'];

  const tooling = allOps.some((o) => /matrice|outil|die|emboss|estamp|foil/i.test(`${o.name} ${o.family ?? ''}`));
  const prepress = comps.some((c) => (c.prepress.graphicsHours ?? 0) > 0 || c.prepress.hours > 0 || (c.prepress.proofs ?? []).length > 0);
  const prototype = comps.some((c) => (c.prepress.proofs ?? []).some((p) => /physi|prototyp|maquette/i.test(p.type)));
  const notes = [
    '• Délais de production : À valider lors de la confirmation de la commande',
    `• Outillage / Matrices : ${tooling ? 'Inclus' : 'Non inclus'}`,
    `• Prépresse : ${prepress ? 'Inclus' : 'Non inclus'}`,
    `• Prototype / Maquette : ${prototype ? 'Inclus' : 'Non inclus'}`,
    '• Fulfillment / Mise en kit / Distribution : Non inclus',
  ];

  return {
    intro: DEFAULT_INTRO,
    project: item.name,
    formats: formats.join('\n'),
    paper: paper.filter(Boolean).join('\n'),
    print: print.join('\n'),
    supplied,
    proof: proofs.join('\n'),
    operations: uniq(allOps.map(opName)).join('\n'),
    packaging: packs.join('\n'),
    delivery: delivery.join('\n'),
    notes: notes.join('\n'),
  };
}

/** What the customer reads: what was typed, else the generated text. */
export function proposalText(item: EstimateItem, qty: number, mats: Material[], defs: OperationDef[]): Record<ProposalField | 'intro', string> {
  const auto = proposalAuto(item, qty, mats, defs);
  const p = item.proposal ?? {};
  const out = { ...auto };
  for (const k of ['intro', ...PROPOSAL_FIELDS] as (ProposalField | 'intro')[]) if (p[k] !== undefined) out[k] = p[k] as string;
  return out;
}
