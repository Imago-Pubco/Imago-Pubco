/** Work areas of the shop, and the area a line of an estimate belongs to. Pure. */
export const AREAS = ['Prépresse', 'Impression', 'Impression grand format', 'Lamination', 'Montage', 'Guillotine', 'Découpe', 'Collage', 'Injection', 'Fabrication de boîtes', 'Assemblage', 'Emballage', 'Sous-traitance', 'Autre'];

export function isMounting(description: string): boolean {
  const d = description.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/mounter|mounting|black\s?line|pot.de.vin|contre-?coll|^mario\b/.test(d)) return true;
  return /\bmontage\b/.test(d) && !/ligne de montage|etui|boite|coffret|presentoir|display|\bkit|arche|assembl/.test(d);
}

/** Water-based coating and primer: done on the TEC Lighting unless the line names another machine. */
export const isCoating = (description: string) => /water\s?-?\s?base|\bprimer\b|\bappret\b|vernis aqueux|aqueous|tec\s?h?\s?light/.test(description.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());

export function guessCenter(description: string): string {
  const d = description.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (isMounting(description)) return 'Montage';
  if (isCoating(description) && !/lamin|decoup/.test(d)) return 'Impression';
  const rules: [RegExp, string][] = [
    [/decoup|platine|elitron|kombo|zhuoxing|emporte|matrice|duplot|duplo|trotec|laser|decortic|die.?cut/, 'Découpe'],
    [/pre-?presse/, 'Prépresse'],
    [/impression|imprim|canon|indigo|mimaki|epson|espon|arizona|domino|jet d.?encre|tec\s?h?\s?lighting|presse|4\/4/, 'Impression'],
    [/\bgluer|colleuse/, 'Collage'], // before lamination: the Lamina gluer glues
    [/lamin|plastif|ledco/, 'Lamination'],
    [/guillotine|^coupe\b|\bcoupe\b/, 'Guillotine'],
    [/d[yi]na-?\s?te[ck]|collage|colle|glue plotter/, 'Collage'],
    [/capsule|arburg|battenfeld|nissei|inject/, 'Injection'],
    [/fabrication|case making|box making|groover|tapeuse|corner cutter/, 'Fabrication de boîtes'],
    [/assembl|montage|kit/, 'Assemblage'],
    [/emball|palett|sollas|shrink|blister|starview|etiquet|lebeling|labeling|repack|zonnic/, 'Emballage'],
    [/sous-trait|externe/, 'Sous-traitance'],
  ];
  return rules.find(([re]) => re.test(d))?.[1] ?? 'Autre';
}

/** Work area of an operation: its name says it best, then its machine and its family. */
export function areaOf(op: { label: string; detail?: { family?: string } }, machine = ''): string {
  const byName = guessCenter(op.label);
  return byName === 'Autre' ? guessCenter(`${machine} ${op.detail?.family ?? ''}`) : byName;
}
