import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, BookmarkPlus, Factory, Calculator, Camera, Check, FileText, Info, Layers, Lock, Package, Palette, Plus, Receipt, Ruler, Sparkles, UploadCloud, X, type LucideIcon,
} from 'lucide-react';
import { API_MODE, uid, useCollection } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { estItems, materials, projectTypes } from '../stores';
import { FAMILY_LABEL, FINISHES, OPTIONS, PACKAGING_TYPES, PRINT_PROCESSES, STYLES, styleFamily } from '../catalog';
import { ValidationBanner } from '../setup/SetupWizard';
import { BoxPreview, EstStatusBadge, useEstSettings } from '../ui';
import { compQty, itemPriceBreaks } from '../extras';
import { ProductionPanels } from './ProductionPanels';
import { MaterialPicker } from './MaterialPicker';
import { DielinePanel } from './DielinePanel';
import { Dieline, BoxViews } from '../Dieline';
import { PriceReport } from '../PriceReport';
import { analyzeEstimateImage, uploadEstimateFile, type ImageSuggestion } from '../ai';
import { chosenQty, itemView } from '../items';
import { EField, Section, SourceFiles } from './bits';
import { ProjectTypeForm, blankProjectType } from './ProjectTypeForm';
import type { Estimate, EstimateItem, Material, PackagingSpec, PackagingType, ProjectType } from '../types';

const MATERIAL_FOR: Record<PackagingType, Material['category'][]> = {
  folding: ['carton'],
  corrugated: ['corrugated'],
  rigid: ['rigid'],
  display: ['corrugated', 'carton'],
  copacking: ['carton', 'corrugated', 'plastic'],
};

type TabId = 'base' | 'config' | 'plan' | 'blueprint' | 'production' | 'proposal' | 'price' | 'report';
const TABS: { id: TabId; label: L; icon: LucideIcon }[] = [
  { id: 'base', label: { fr: 'Informations de base', en: 'Basic information' }, icon: Package },
  { id: 'config', label: { fr: 'Configuration', en: 'Configuration' }, icon: Layers },
  { id: 'plan', label: { fr: 'Dieline', en: 'Dieline' }, icon: Ruler },
  { id: 'blueprint', label: { fr: 'Blueprint 3D', en: '3D blueprint' }, icon: Palette },
  { id: 'production', label: { fr: 'Composantes & opérations', en: 'Components & operations' }, icon: Factory },
  { id: 'proposal', label: { fr: 'Proposition client', en: 'Customer proposal' }, icon: Receipt },
  { id: 'price', label: { fr: 'Quantités et prix', en: 'Quantities & price' }, icon: Calculator },
  { id: 'report', label: { fr: 'Rapport', en: 'Report' }, icon: FileText },
];

type DiffKey = 'type' | 'style' | 'lengthMm' | 'widthMm' | 'heightMm' | 'materialId' | 'printProcess' | 'colorsOutside' | 'colorsInside' | 'finishes' | 'options' | 'newDie';
const DIFF_KEYS: DiffKey[] = ['type', 'style', 'lengthMm', 'widthMm', 'heightMm', 'materialId', 'printProcess', 'colorsOutside', 'colorsInside', 'finishes', 'options', 'newDie'];
const DIFF_LABEL: Record<DiffKey, L> = {
  type: { fr: 'Type', en: 'Type' },
  style: { fr: 'Style', en: 'Style' },
  lengthMm: { fr: 'Longueur (mm)', en: 'Length (mm)' },
  widthMm: { fr: 'Largeur (mm)', en: 'Width (mm)' },
  heightMm: { fr: 'Hauteur (mm)', en: 'Height (mm)' },
  materialId: { fr: 'Matériau', en: 'Material' },
  printProcess: { fr: 'Procédé', en: 'Print process' },
  colorsOutside: { fr: 'Couleurs — extérieur', en: 'Colours — outside' },
  colorsInside: { fr: 'Couleurs — intérieur', en: 'Colours — inside' },
  finishes: { fr: 'Finitions', en: 'Finishes' },
  options: { fr: 'Options', en: 'Options' },
  newDie: { fr: 'Nouvelle forme', en: 'New die' },
};
type Analysis = ImageSuggestion & { fileId: string };

const COST_LABEL: Record<string, L> = {
  material: { fr: 'Matériaux', en: 'Material' },
  print: { fr: 'Impression', en: 'Printing' },
  tooling: { fr: 'Outillage (forme de découpe)', en: 'Tooling (cutting die)' },
  finishing: { fr: 'Finition', en: 'Finishing' },
  labor: { fr: 'Main-d’œuvre / transformation', en: 'Labour / converting' },
  assembly: { fr: 'Assemblage / emballage', en: 'Assembly / packing' },
  overhead: { fr: 'Frais généraux', en: 'Overhead' },
  freight: { fr: 'Transport', en: 'Freight' },
};

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function diffKeys(current: PackagingSpec, suggested: Partial<PackagingSpec>): DiffKey[] {
  return DIFF_KEYS.filter((k) => suggested[k] !== undefined && JSON.stringify(suggested[k]) !== JSON.stringify(current[k]));
}

interface Props {
  /** The estimate this item belongs to (read-only here: used for the report, the studio files and the request link). */
  est: Estimate;
  item: EstimateItem;
  isNew: boolean;
  editable: boolean;
  seeCosts: boolean;
  onSave: (item: EstimateItem) => void;
  onClose: () => void;
  /** Saves the estimate first (the photo analysis needs a stored estimate). */
  ensureSaved: () => Promise<Estimate>;
  onSourceFile: (fileId: string) => void;
  /** Creates the production file of this item (saves the estimate with the item as it is now). Absent = no right to create files. */
  onCreateFile?: (item: EstimateItem) => Promise<void>;
  /** Duplicates this item and closes the window. */
  onDuplicate?: (item: EstimateItem) => void;
  /** Removes this item (after a confirmation) and closes the window. */
  onRemove?: (item: EstimateItem) => void;
  /** Moves a sent or lost quote back to revision so it can be edited. Absent when it is already editable or the user may not. */
  onRevise?: () => Promise<void>;
  /** Moves a locked quote back to revision in place (the banner button). */
  onUnlock?: () => Promise<void>;
}

/** A quantity typed in place: it is applied when the field is left or Enter is pressed, so the list does not reorder while typing. */
function QtyInput({ value, onCommit, label }: { value: number; onCommit: (n: number) => void; label: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    if (n > 0 && n !== value) onCommit(n);
    else setText(String(value));
  };
  return <input className="pq-input" type="number" min={1} value={text} aria-label={label} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />;
}

/** One item of an estimate in a large window of its own: basic information, configuration, plan, 3D blueprint, price and report. */
export function ItemModal({ est, item, isNew, editable, seeCosts, onSave, onClose, ensureSaved, onSourceFile, onCreateFile, onDuplicate, onRemove, onRevise, onUnlock }: Props) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const toast = useToast();
  const settings = useEstSettings();
  const { rows: mats } = useCollection(materials);
  const { rows: types } = useCollection(projectTypes);
  const [draft, setDraft] = useState<EstimateItem>(item);
  const [tab, setTab] = useState<TabId>('base');
  const [newQty, setNewQty] = useState('');
  const [newType, setNewType] = useState<ProjectType | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [accepted, setAccepted] = useState<Partial<Record<DiffKey, boolean>>>({});
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(false);
  const [pendingQty, setPendingQty] = useState(false);
  const [creating, setCreating] = useState(false);
  const revise = async () => {
    setMenu(false);
    if (!onRevise) return;
    if (!window.confirm(t('Créer une révision de cette soumission (R1, R2…) ? La soumission actuelle reste telle quelle.', 'Create a revision of this quote (R1, R2…)? The current quote stays as it is.'))) return;
    await onRevise();
    onClose();
  };
  const unlock = async () => {
    if (!onUnlock) return;
    if (!window.confirm(t('Passer la soumission en révision pour la modifier ?', 'Move the quote back to revision so it can be edited?'))) return;
    await onUnlock();
    onClose();
  };
  const createFile = async () => {
    setMenu(false);
    if (!draft.name.trim()) {
      setTab('base');
      return toast(t('Donnez un nom à l’item.', 'Give the item a name.'), 'err');
    }
    setCreating(true);
    try {
      await onCreateFile?.({ ...draft, name: draft.name.trim() });
    } finally {
      setCreating(false);
    }
  };

  useEffect(
    () => () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    },
    [photoUrl],
  );

  const spec = draft.spec;
  const view = useMemo(() => itemView(est, draft), [est, draft]);
  const material = mats.find((m) => m.id === spec.materialId);
  const projectType = types.find((p) => p.id === draft.projectTypeId);
  const needs = projectType?.needs;
  const typeMats = mats.filter((m) => MATERIAL_FOR[spec.type].includes(m.category) && (!needs?.materials.length || needs.materials.includes(m.category) || m.id === spec.materialId));
  const finishList = FINISHES.filter((f) => !needs?.finishes.length || needs.finishes.includes(f.key) || spec.finishes.includes(f.key));
  const optionList = OPTIONS.filter((o) => !needs?.options.length || needs.options.includes(o.key) || spec.options.includes(o.key));
  const printList = PRINT_PROCESSES.filter((p) => !needs?.printProcesses.length || needs.printProcesses.includes(p.key) || spec.printProcess === p.key);
  const prices = useMemo(() => itemPriceBreaks(draft, material, settings), [draft, material, settings]);
  /** An item made of several lots: the components with a share of the quantity (800 + 200 = 1 000). */
  const isCopacking = spec.type === 'copacking';
  const chosen = chosenQty(draft);
  const lots = (draft.components ?? []).filter((c) => c.share !== undefined && c.share !== 1);
  const lotsTotal = lots.reduce((s, c) => s + compQty(c, chosen), 0);
  const chosenPrice = prices.find((p) => p.quantity === chosen);
  const diffs = analysis ? diffKeys(spec, analysis.suggested) : [];
  const activeTypes = types.filter((p) => p.active);

  /** Dropdown choices: the managed project types, or the five packaging families while none exist. */
  const typeChoices = activeTypes.length ? activeTypes.map((p) => ({ id: p.id, name: p.name, family: p.family })) : PACKAGING_TYPES.map((p) => ({ id: 'fam:' + p.key, name: t(p.label), family: p.key }));
  const currentTypeId =
    typeChoices.find((c) => c.id === draft.projectTypeId)?.id ?? typeChoices.find((c) => c.family === spec.type)?.id ?? typeChoices[0]?.id ?? '';
  const onPickType = (id: string) => {
    if (id === '__new') return setNewType(blankProjectType(uid('pt_'), spec.type));
    const c = typeChoices.find((x) => x.id === id);
    if (c) pickFamily(c.family, id.startsWith('fam:') ? undefined : id);
  };
  const saveNewType = async () => {
    if (!newType || !newType.name.trim()) return;
    const created = { ...newType, name: newType.name.trim() };
    await projectTypes.insert(created);
    setNewType(null);
    pickFamily(created.family, created.id);
    toast(t('Type de projet créé', 'Project type created'));
  };
  const set = (patch: Partial<EstimateItem>) => setDraft((d) => ({ ...d, ...patch }));
  const setSpec = (patch: Partial<PackagingSpec>) => setDraft((d) => ({ ...d, spec: { ...d.spec, ...patch } }));
  const toggle = (list: string[], key: string) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key]);
  /** Picks the quantity that counts; it always stays in the comparison list. */
  const setChosen = (n: number) => {
    if (!(n > 0)) return;
    setDraft((d) => ({ ...d, quantity: n, quantities: d.quantities.includes(n) ? d.quantities : [...d.quantities, n].sort((a, b) => a - b) }));
  };
  const SUGGESTED = [100, 250, 500, 1000, 2500, 5000, 10000, 25000];
  const inches = (mm: number) => (mm / 25.4).toFixed(2);
  const pickFamily = (family: PackagingType, projectTypeId?: string) => {
    const mat = mats.find((m) => MATERIAL_FOR[family].includes(m.category));
    setDraft((d) => ({ ...d, projectTypeId, spec: { ...d.spec, type: family, style: STYLES[family][0].code, materialId: mat?.id ?? d.spec.materialId } }));
  };

  const save = () => {
    if (!draft.name.trim()) {
      setTab('base');
      return toast(t('Donnez un nom à l’item.', 'Give the item a name.'), 'err');
    }
    onSave({ ...draft, name: draft.name.trim() });
  };

  const saveToLibrary = async () => {
    if (!draft.name.trim()) return toast(t('Donnez un nom à l’item.', 'Give the item a name.'), 'err');
    const copy: EstimateItem = { ...structuredClone(draft), name: draft.name.trim(), no: undefined, id: `lib_${draft.id}` };
    if (await estItems.get(copy.id)) await estItems.update(copy.id, copy);
    else await estItems.insert(copy);
    toast(t('Item enregistré dans la bibliothèque', 'Item saved to the library'));
  };

  const onPhoto = (f: File | undefined) => {
    if (!f || !f.type.startsWith('image/')) return;
    setPhotoUrl(URL.createObjectURL(f));
    setPendingFile(f);
    setAnalysis(null);
    setAnalysisError(null);
    set({ photo: { fileName: f.name, status: 'pending' } });
  };

  const runAnalysis = async () => {
    if (!pendingFile || !API_MODE) return;
    setAnalyzing(true);
    setAnalysisError(null);
    setAnalysis(null);
    try {
      const saved = await ensureSaved();
      const fileId = await uploadEstimateFile(pendingFile);
      const res = await analyzeEstimateImage(saved.id, fileId);
      setAnalysis({ ...res, fileId });
      setAccepted(diffKeys(spec, res.suggested).reduce<Partial<Record<DiffKey, boolean>>>((acc, k) => ({ ...acc, [k]: true }), {}));
      set({ photo: { fileName: pendingFile.name, status: 'done', suggested: res.suggested } });
      onSourceFile(fileId);
      toast(t('Analyse terminée — vérifiez les valeurs suggérées', 'Analysis done — check the suggested values'));
    } catch (e) {
      setAnalysisError(errText(e));
      toast(t('Analyse impossible — la saisie manuelle reste possible', 'Analysis failed — manual entry is still possible'), 'err');
    } finally {
      setAnalyzing(false);
    }
  };

  const applySuggestions = () => {
    if (!analysis) return;
    const patch: Partial<PackagingSpec> = {};
    for (const k of diffKeys(spec, analysis.suggested)) if (accepted[k]) Object.assign(patch, { [k]: analysis.suggested[k] });
    if (!Object.keys(patch).length) return;
    setSpec(patch);
    setAnalysis(null);
    toast(t('Valeurs appliquées', 'Values applied'));
  };

  const showVal = (k: DiffKey, v: unknown): string => {
    if (v === undefined || v === null || v === '') return '—';
    switch (k) {
      case 'type':
        return t(PACKAGING_TYPES.find((p) => p.key === v)?.label ?? { fr: String(v), en: String(v) });
      case 'materialId': {
        const m = mats.find((x) => x.id === v);
        return m ? `${m.name} ${m.caliper}` : String(v);
      }
      case 'printProcess':
        return t(PRINT_PROCESSES.find((p) => p.key === v)?.label ?? { fr: String(v), en: String(v) });
      case 'finishes':
        return (v as string[]).map((f) => t(FINISHES.find((x) => x.key === f)?.label ?? { fr: f, en: f })).join(', ') || '—';
      case 'options':
        return (v as string[]).map((o) => t(OPTIONS.find((x) => x.key === o)?.label ?? { fr: o, en: o })).join(', ') || '—';
      case 'newDie':
        return v ? t('Oui', 'Yes') : t('Non', 'No');
      default:
        return String(v);
    }
  };

  /* ---------------- Tabs ---------------- */

  const baseTab = (
    <fieldset disabled={!editable} className="stack est-fieldset">
      <Section id="i-what" title={t('Que construit-on ?', 'What are we building?')} icon={<Package size={16} />}>
        <div className="form-grid">
          <EField label={t('Type de projet', 'Project type')} span2>
            <select className="select" value={currentTypeId} onChange={(e) => onPickType(e.target.value)}>
              {typeChoices.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
              <option value="__new">{t('+ Créer un nouveau type…', '+ Create a new type…')}</option>
            </select>
          </EField>
        </div>
        {(projectType?.description || needs?.components.length) && (
          <p className="small muted" style={{ marginBottom: 0 }}>
            {projectType?.description}
            {needs?.components.length ? ` — ${t('Composantes', 'Components')} : ${needs.components.join(', ')}` : ''}
          </p>
        )}
      </Section>
      <Section id="i-base" title={t('Informations de base', 'Basic information')} icon={<Ruler size={16} />}>
        <div className="form-grid">
          <EField label={t('Nom de l’item', 'Item name')} span2>
            <input className="input" autoFocus value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={t('Ex. : Boîtier pour livre', 'E.g. Book case')} />
          </EField>
          <EField label={t('Style', 'Style')} span2>
            <select className="select" value={spec.style} onChange={(e) => setSpec({ style: e.target.value })}>
              {STYLES[spec.type].map((s) => (
                <option key={s.code} value={s.code}>{t(s.label)} — {s.code}</option>
              ))}
            </select>
          </EField>
          {(['lengthMm', 'widthMm', 'heightMm'] as const).map((k, i) => (
            <EField key={k} label={[t('Longueur', 'Length'), t('Largeur', 'Width'), t('Hauteur', 'Height')][i] + ' (mm)'}>
              <input className="input num" type="number" min={1} value={spec[k]} onChange={(e) => setSpec({ [k]: +e.target.value })} />
              <span className="faint small">{inches(spec[k])} po</span>
            </EField>
          ))}
          <EField label={t('Matériau', 'Material')} span2>
            <MaterialPicker value={spec.materialId} options={typeMats} categories={MATERIAL_FOR[spec.type]} onChange={(id) => setSpec({ materialId: id })} />
          </EField>
          <label className="check" style={{ alignSelf: 'end', height: 38 }}>
            <input type="checkbox" checked={spec.newDie} onChange={(e) => setSpec({ newDie: e.target.checked })} />
            {t('Nouvelle forme de découpe', 'New cutting die')}
          </label>
        </div>
      </Section>
      <Section id="i-qty" title={t('Quantité', 'Quantity')} icon={<Calculator size={16} />}>
        <div className="form-grid">
          <EField label={t('Quantité choisie', 'Chosen quantity')}>
            <input className="input num" type="number" min={1} value={chosen || ''} onChange={(e) => setChosen(+e.target.value)} />
          </EField>
          <div className="field span-2">
            <span>{t('Voir le prix à d’autres quantités (pour donner une idée)', 'Show the price at other quantities (to give an idea)')}</span>
            <div className="chips">
              {SUGGESTED.map((q) => (
                <button key={q} type="button" className={`chip ${draft.quantities.includes(q) ? 'on' : ''}`} disabled={q === chosen} onClick={() => set({ quantities: draft.quantities.includes(q) ? draft.quantities.filter((x) => x !== q) : [...draft.quantities, q].sort((a, b) => a - b) })}>
                  {fmtNum(q)}
                </button>
              ))}
            </div>
          </div>
        </div>
        {chosenPrice && (
          <p className="small muted" style={{ marginBottom: 0 }}>
            {t('À', 'At')} {fmtNum(chosen)} : <strong>{fmtMoney(chosenPrice.unitPrice)}</strong> / {t('unité', 'unit')} · <strong>{fmtMoney(chosenPrice.price)}</strong> {t('au total', 'total')}
          </p>
        )}
      </Section>
    </fieldset>
  );

  /** Quantities as inputs, like the shop's item page: the ticked one is used for the costs, the others only give an idea of the price. */
  const replaceQty = (old: number, n: number) =>
    setDraft((d) => ({ ...d, quantities: [...new Set(d.quantities.map((x) => (x === old ? n : x)))].sort((x, y) => x - y), quantity: chosenQty(d) === old ? n : d.quantity }));
  const removeQty = (q: number) => setDraft((d) => ({ ...d, quantities: d.quantities.filter((x) => x !== q) }));

  const productionTab = (
    <fieldset disabled={!editable} className="stack est-fieldset">
      <div className="card pq-card">
        <div className="pq-left">
          <div className="qs2-title">{t('Quantités', 'Quantities')}</div>
          <div className="pq-qtys">
            {draft.quantities.map((q) => (
              <span key={q} className={`pq-qty ${q === chosen ? 'on' : ''}`}>
                <input type="radio" name="pq-chosen" className="pq-radio" checked={q === chosen} onChange={() => setChosen(q)} aria-label={t('Quantité utilisée pour les coûts', 'Quantity used for the costs')} title={t('Quantité utilisée pour les coûts', 'Quantity used for the costs')} />
                <QtyInput value={q} label={t('Quantité', 'Quantity')} onCommit={(n) => replaceQty(q, n)} />
                {editable && draft.quantities.length > 1 && q !== chosen && (
                  <button type="button" className="pq-x" aria-label={t('Retirer cette quantité', 'Remove this quantity')} onClick={() => removeQty(q)}><X size={13} /></button>
                )}
              </span>
            ))}
            {pendingQty && (
              <input
                autoFocus
                className="pq-input"
                type="number"
                min={1}
                placeholder={t('Qté', 'Qty')}
                aria-label={t('Nouvelle quantité', 'New quantity')}
                onBlur={(e) => {
                  const n = Math.round(Number(e.target.value));
                  if (n > 0 && !draft.quantities.includes(n)) set({ quantities: [...draft.quantities, n].sort((x, y) => x - y) });
                  setPendingQty(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') (e.stopPropagation(), (e.currentTarget.value = ''), e.currentTarget.blur());
                }}
              />
            )}
            {!pendingQty && draft.quantities.length < 5 && (
              <button type="button" className="pq-plus" disabled={!editable} aria-label={t('Ajouter une quantité', 'Add a quantity')} title={editable ? t('Ajouter une quantité', 'Add a quantity') : t('Soumission verrouillée : passez-la en révision pour modifier.', 'Quote locked: move it to revision to edit.')} onClick={() => setPendingQty(true)}>
                <Plus size={20} />
              </button>
            )}
          </div>
          <p className="faint small pq-hint">{t('Les coûts sont calculés pour la quantité cochée', 'Costs are for the ticked quantity')} ({fmtNum(chosen)}).</p>
          {lots.length > 0 && (
            <p className={`pq-lots ${lotsTotal === chosen ? 'ok' : 'off'}`} title={t('Quantité de chaque lot pour la quantité cochée', 'Quantity of each lot for the ticked quantity')}>
              <strong>{t('Lots', 'Lots')} :</strong> {lots.map((c, i) => (
                <span key={c.id}>{i > 0 && ' + '}{c.name || t('Composante', 'Component')} <b>{fmtNum(compQty(c, chosen))}</b></span>
              ))} = <b>{fmtNum(lotsTotal)}</b>{' '}
              {lotsTotal === chosen ? <Check size={14} aria-label={t('égale la quantité', 'matches the quantity')} /> : <span>{t(`— écart de ${fmtNum(Math.abs(lotsTotal - chosen))} avec ${fmtNum(chosen)}`, `— ${fmtNum(Math.abs(lotsTotal - chosen))} off ${fmtNum(chosen)}`)}</span>}
            </p>
          )}
        </div>
        <label className="pq-desc">
          <span className="qh-label">{t('Description additionnelle', 'Additional description')}</span>
          <input className="qh-input" value={draft.description ?? ''} onChange={(e) => set({ description: e.target.value })} placeholder={t('Ce qui accompagne l’item sur la soumission…', 'What goes with the item on the quote…')} />
        </label>
      </div>
      <ProductionPanels item={draft} onChange={set} qty={chosen} editable={editable} />
    </fieldset>
  );

  const configTab = (
    <fieldset disabled={!editable} className="stack est-fieldset">
      <Section id="i-print" title={t('Impression et finition', 'Print & finish')} icon={<Layers size={16} />}>
        <div className="form-grid">
          <EField label={t('Procédé d’impression', 'Print process')}>
            <select className="select" value={spec.printProcess} onChange={(e) => setSpec({ printProcess: e.target.value as PackagingSpec['printProcess'] })}>
              {printList.map((p) => (
                <option key={p.key} value={p.key}>{t(p.label)}</option>
              ))}
            </select>
          </EField>
          <EField label={t('Couleurs — extérieur', 'Colours — outside')}>
            <input className="input num" type="number" min={0} max={8} value={spec.colorsOutside} disabled={spec.printProcess === 'none'} onChange={(e) => setSpec({ colorsOutside: +e.target.value })} />
          </EField>
          <EField label={t('Couleurs — intérieur', 'Colours — inside')}>
            <input className="input num" type="number" min={0} max={8} value={spec.colorsInside} disabled={spec.printProcess === 'none'} onChange={(e) => setSpec({ colorsInside: +e.target.value })} />
          </EField>
        </div>
        <div className="label" style={{ margin: '16px 0 8px' }}>{t('Finitions', 'Finishes')}</div>
        <div className="chips">
          {finishList.map((f) => (
            <button key={f.key} type="button" className={`chip ${spec.finishes.includes(f.key) ? 'on' : ''}`} onClick={() => setSpec({ finishes: toggle(spec.finishes, f.key) })}>
              {t(f.label)}
            </button>
          ))}
        </div>
        <div className="label" style={{ margin: '16px 0 8px' }}>{t('Options de transformation', 'Converting options')}</div>
        <div className="chips">
          {optionList.map((o) => (
            <button key={o.key} type="button" className={`chip ${spec.options.includes(o.key) ? 'on' : ''}`} onClick={() => setSpec({ options: toggle(spec.options, o.key) })}>
              {t(o.label)}
            </button>
          ))}
        </div>
        <EField label={t('Notes techniques', 'Technical notes')} style={{ marginTop: 16 }}>
          <textarea className="textarea" value={spec.notes} onChange={(e) => setSpec({ notes: e.target.value })} placeholder={t('Tolérances, exigences du client, fichiers d’art…', 'Tolerances, customer requirements, artwork files…')} />
        </EField>
      </Section>

      <Section
        id="i-photo"
        title={t('Photo de la boîte', 'Box photo')}
        icon={<Camera size={16} />}
        badge={
          draft.photo?.status === 'done' ? (
            <span className="badge badge-ok"><Sparkles size={12} /> {t('Analysée', 'Analysed')}</span>
          ) : (
            <span className="badge badge-accent"><Sparkles size={12} /> {t('Analyse IA', 'AI analysis')}</span>
          )
        }
      >
        <div className="photo-grid">
          <div
            className={`dropzone ${photoUrl ? 'has-photo' : ''}`}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); onPhoto(e.dataTransfer.files[0]); }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
          >
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
            {photoUrl ? (
              <>
                <img src={photoUrl} alt="" />
                <button
                  className="btn btn-sm dropzone-clear"
                  type="button"
                  aria-label={t('Retirer la photo', 'Remove photo')}
                  onClick={(e) => { e.stopPropagation(); setPhotoUrl(null); setPendingFile(null); setAnalysis(null); set({ photo: undefined }); }}
                >
                  <X size={14} />
                </button>
              </>
            ) : draft.photo ? (
              <div className="dropzone-empty">
                <Camera size={28} />
                <strong>{draft.photo.fileName}</strong>
                <span className="faint small">{t('Photo jointe — cliquez pour la remplacer', 'Photo attached — click to replace')}</span>
              </div>
            ) : (
              <div className="dropzone-empty">
                <UploadCloud size={32} />
                <strong>{t('Déposez une photo de la boîte', 'Drop a photo of the box')}</strong>
                <span className="faint small">{t('ou cliquez pour choisir — JPG, PNG', 'or click to browse — JPG, PNG')}</span>
              </div>
            )}
          </div>
          <div className="ai-panel">
            <div className="row small" style={{ color: 'var(--accent)', fontWeight: 600 }}>
              <Sparkles size={15} /> {t('Ce que l’analyse peut remplir', 'What the analysis can fill in')}
            </div>
            <ul>
              <li>{t('Type et style de boîte (ECMA / FEFCO)', 'Box type and style (ECMA / FEFCO)')}</li>
              <li>{t('Dimensions estimées', 'Estimated dimensions')}</li>
              <li>{t('Matériau et épaisseur probables', 'Likely material and caliper')}</li>
              <li>{t('Nombre de couleurs et procédé', 'Colour count and process')}</li>
              <li>{t('Finitions détectées (dorure, UV, laminage…)', 'Detected finishes (foil, UV, lamination…)')}</li>
            </ul>
            <button
              className="btn btn-sm"
              type="button"
              disabled={!pendingFile || !API_MODE || analyzing || !editable}
              title={API_MODE ? undefined : t('Disponible avec le serveur Imago — saisie manuelle en mode démo', 'Available with the Imago server — manual entry in demo mode')}
              onClick={runAnalysis}
            >
              <Sparkles size={14} /> {analyzing ? t('Analyse en cours…', 'Analysing…') : t('Analyser la photo', 'Analyse photo')}
            </button>
            {!API_MODE && <div className="faint small">{t('Mode démo : saisie manuelle uniquement.', 'Demo mode: manual entry only.')}</div>}
            {analysisError && (
              <div className="photo-error small" role="alert">
                <AlertTriangle size={14} /> {t('L’analyse a échoué. Vous pouvez saisir les valeurs manuellement.', 'The analysis failed. You can enter the values manually.')}
                <div className="faint mono">{analysisError}</div>
              </div>
            )}
          </div>
        </div>
        {analysis && (
          <div className="photo-result">
            {analysis.summary && <p className="small" style={{ marginTop: 16 }}>{analysis.summary}</p>}
            {analysis.assumptions.length > 0 && (
              <ul className="small">
                {analysis.assumptions.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            )}
            {diffs.length > 0 ? (
              <>
                <div className="table-wrap">
                  <table className="table photo-diff">
                    <thead>
                      <tr>
                        <th aria-label={t('Accepter', 'Accept')}></th>
                        <th>{t('Champ', 'Field')}</th>
                        <th>{t('Actuel', 'Current')}</th>
                        <th>{t('Suggéré', 'Suggested')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diffs.map((k) => (
                        <tr key={k}>
                          <td><input type="checkbox" checked={!!accepted[k]} aria-label={t(DIFF_LABEL[k])} onChange={(e) => setAccepted({ ...accepted, [k]: e.target.checked })} /></td>
                          <td>{t(DIFF_LABEL[k])}</td>
                          <td className="muted">{showVal(k, spec[k])}</td>
                          <td>{showVal(k, analysis.suggested[k])}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="row row-wrap" style={{ marginTop: 12, gap: 8 }}>
                  <button className="btn btn-primary btn-sm" type="button" disabled={!diffs.some((k) => accepted[k])} onClick={applySuggestions}>
                    <Check size={14} /> {t('Appliquer les valeurs suggérées', 'Apply suggested values')}
                  </button>
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAnalysis(null)}>{t('Ignorer', 'Dismiss')}</button>
                </div>
              </>
            ) : (
              <p className="small faint">{t('Aucune différence avec les valeurs actuelles.', 'No difference from the current values.')}</p>
            )}
          </div>
        )}
      </Section>
    </fieldset>
  );

  const planTab = (
    <div className="dl-layout">
      <Section id="i-plan" title={t('Plan de découpe', 'Cutting plan')} icon={<Ruler size={16} />} badge={<span className="badge">{t(FAMILY_LABEL[styleFamily(spec.style)])}</span>}>
        <Dieline spec={spec} showDims />
      </Section>
      <DielinePanel
        draft={draft}
        inheritedFileIds={(view.dielineFileIds ?? []).filter((id) => !(draft.dielineFileIds ?? []).includes(id))}
        material={material}
        settings={settings}
        qty={chosen}
        editable={editable}
        setSpec={setSpec}
        onFiles={(ids) => set({ dielineFileIds: ids })}
      />
    </div>
  );

  const blueprintTab = (
    <div className="stack">
      <Section id="i-views" title={t('Aperçu 3D et vues', '3D preview and views')} icon={<Package size={16} />}>
        {isCopacking ? (
          <div className="faint small">{t('Service de co-packing : pas de boîte à représenter.', 'Co-packing service: no box to draw.')}</div>
        ) : (
          <div className="bp-grid">
            <div className="est-box bp-iso">
              <BoxPreview l={spec.lengthMm} w={spec.widthMm} h={spec.heightMm} size={280} />
            </div>
            <BoxViews spec={spec} />
          </div>
        )}
      </Section>
      <Section id="i-studio" title={t('Gabarits et croquis du studio', 'Studio dielines and sketches')} icon={<Palette size={16} />}>
        {(view.dielineFileIds?.length ?? 0) > 0 ? (
          <SourceFiles ids={view.dielineFileIds ?? []} title={t('Fichiers du studio', 'Studio files')} />
        ) : (
          <p className="small faint">{t('Aucun gabarit du studio pour le moment.', 'No studio dieline yet.')}</p>
        )}
        <fieldset disabled={!editable} className="stack est-fieldset" style={{ marginTop: 16 }}>
          <EField label={t('Notes du studio', 'Studio notes')}>
            <textarea className="textarea" value={draft.studioNotes ?? ''} onChange={(e) => set({ studioNotes: e.target.value })} placeholder={t('Consignes, retours du studio, choix de fibre…', 'Instructions, studio feedback, board choice…')} />
          </EField>
        </fieldset>
      </Section>
    </div>
  );

  const priceTab = (
    <fieldset disabled={!editable} className="stack est-fieldset">
      <Section
        id="i-price"
        title={t('Quantités et prix', 'Quantities & price')}
        icon={<Calculator size={16} />}
        badge={<span className="badge badge-warn"><Info size={12} /> {t('Modèle de prix provisoire', 'Provisional pricing model')}</span>}
      >
        <div className="row row-wrap" style={{ marginBottom: 16 }}>
          <span className="label">{t('Quantités (cliquez pour choisir)', 'Quantities (click to choose)')}</span>
          {draft.quantities.map((q, i) => (
            <span key={i} className="qty-chip" style={q === chosen ? { outline: '2px solid var(--accent)' } : undefined}>
              <button type="button" style={{ all: 'unset', cursor: 'pointer' }} onClick={() => setChosen(q)} title={t('Choisir cette quantité', 'Choose this quantity')}>{fmtNum(q)}</button>
              {editable && draft.quantities.length > 1 && q !== chosen && (
                <button type="button" onClick={() => set({ quantities: draft.quantities.filter((_, j) => j !== i) })} aria-label={t('Retirer', 'Remove')}>
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
          {editable && draft.quantities.length < 5 && (
            <form
              className="row"
              style={{ gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                const n = parseInt(newQty, 10);
                if (n > 0 && !draft.quantities.includes(n)) set({ quantities: [...draft.quantities, n].sort((a, b) => a - b) });
                setNewQty('');
              }}
            >
              <input className="input input-sm num" style={{ width: 100 }} type="number" min={1} placeholder={t('Qté', 'Qty')} value={newQty} onChange={(e) => setNewQty(e.target.value)} />
              <button className="btn btn-sm" type="submit" aria-label={t('Ajouter', 'Add')}><Plus size={14} /></button>
            </form>
          )}
          <span className="spacer" />
          {seeCosts && (
            <label className="row small" style={{ gap: 8 }}>
              {t('Marge', 'Margin')}
              <input className="input input-sm num" style={{ width: 70 }} type="number" min={0} max={90} value={draft.marginPct} onChange={(e) => set({ marginPct: +e.target.value })} />%
            </label>
          )}
        </div>
        <div className="table-wrap">
          <table className="table price-table">
            <thead>
              <tr>
                <th></th>
                {prices.map((p) => <th key={p.quantity} className="num">{fmtNum(p.quantity)} {t('unités', 'units')}{p.quantity === chosen && <span className="badge badge-ok" style={{ marginLeft: 6 }}>{t('choisie', 'chosen')}</span>}</th>)}
              </tr>
            </thead>
            <tbody>
              {seeCosts &&
                Object.keys(COST_LABEL).map((k) => (
                  <tr key={k}>
                    <td className="muted">{t(COST_LABEL[k])}</td>
                    {prices.map((p) => <td key={p.quantity} className="num">{fmtMoney(p.lines.find((l) => l.key === k)!.amount)}</td>)}
                  </tr>
                ))}
              {seeCosts &&
                (['operations', 'packaging', 'shipping'] as const).map((k) => (
                  <tr key={k}>
                    <td className="muted">{k === 'operations' ? t('Opérations', 'Operations') : k === 'packaging' ? t('Emballages', 'Packaging') : t('Transport & livraison', 'Transport & delivery')}</td>
                    {prices.map((p) => <td key={p.quantity} className="num">{fmtMoney(p.extras[k])}</td>)}
                  </tr>
                ))}
              {seeCosts && (
                <>
                  <tr className="subtotal">
                    <td>{t('Coût total', 'Total cost')}</td>
                    {prices.map((p) => <td key={p.quantity} className="num">{fmtMoney(p.cost)}</td>)}
                  </tr>
                  <tr>
                    <td className="muted">{t('Marge', 'Margin')} ({draft.marginPct} %)</td>
                    {prices.map((p) => <td key={p.quantity} className="num">{fmtMoney(p.margin)}</td>)}
                  </tr>
                </>
              )}
              <tr className="grand">
                <td>{t('Prix de vente', 'Selling price')}</td>
                {prices.map((p) => <td key={p.quantity} className="num">{fmtMoney(p.price)}</td>)}
              </tr>
              <tr className="unit">
                <td>{t('Prix unitaire', 'Unit price')}</td>
                {prices.map((p) => <td key={p.quantity} className="num">{fmtMoney(p.unitPrice)}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      </Section>
    </fieldset>
  );

  /** What the customer will read for this item: its name and text, the specifications, the components and the price per quantity (never costs or margins). */
  const proposalTab = (
    <fieldset disabled={!editable} className="stack est-fieldset">
      <Section id="i-proposal" title={t('Proposition client', 'Customer proposal')} icon={<Receipt size={16} />}>
        <div className="stack" style={{ gap: 14 }}>
          <p className="faint small" style={{ margin: 0 }}>{t('Aperçu de ce que le client verra pour cet item sur la soumission : aucun coût ni marge.', 'Preview of what the customer will see for this item on the quote: no costs or margins.')}</p>
          <label className="stack" style={{ gap: 4 }}>
            <span className="label">{t('Nom de l’item', 'Item name')}</span>
            <input className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label className="stack" style={{ gap: 4 }}>
            <span className="label">{t('Description additionnelle', 'Additional description')}</span>
            <textarea className="textarea" rows={3} value={draft.description ?? ''} placeholder={t('Ce qui accompagne l’item sur la soumission…', 'What goes with the item on the quote…')} onChange={(e) => set({ description: e.target.value })} />
          </label>
          <dl className="est-facts prop-facts">
            <dt>{t('Type', 'Type')}</dt>
            <dd>{t(PACKAGING_TYPES.find((p) => p.key === spec.type)!.label)}</dd>
            <dt>{t('Dimensions', 'Dimensions')}</dt>
            <dd className="mono">{spec.lengthMm} × {spec.widthMm} × {spec.heightMm} mm</dd>
            <dt>{t('Matériau', 'Material')}</dt>
            <dd>{material ? `${material.name} ${material.caliper}` : '—'}</dd>
            <dt>{t('Impression', 'Print')}</dt>
            <dd>{spec.printProcess === 'none' ? t('Aucune', 'None') : `${t(PRINT_PROCESSES.find((p) => p.key === spec.printProcess)!.label)} ${spec.colorsOutside}/${spec.colorsInside}`}</dd>
            {(draft.components ?? []).length > 0 && (
              <>
                <dt>{t('Composantes', 'Components')}</dt>
                <dd>{(draft.components ?? []).map((c) => `${c.name || t('Composante', 'Component')}${(c.sets || 1) > 1 ? ` ×${c.sets}` : ''}${c.share !== undefined && c.share !== 1 ? ` (${fmtNum(compQty(c, chosen))})` : ''}`).join(' · ')}</dd>
              </>
            )}
          </dl>
          <table className="table prop-table">
            <thead>
              <tr>
                <th className="num">{t('Quantité', 'Quantity')}</th>
                <th className="num">{t('Prix unitaire', 'Unit price')}</th>
                <th className="num">{t('Prix total', 'Total price')}</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((p) => (
                <tr key={p.quantity} style={p.quantity === chosen ? { fontWeight: 700 } : undefined}>
                  <td className="num">{fmtNum(p.quantity)}</td>
                  <td className="num">{fmtMoney(p.unitPrice)}</td>
                  <td className="num">{fmtMoney(p.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </fieldset>
  );

  const reportTab = (
    <>
      {seeCosts && <ValidationBanner />}
      <PriceReport estimate={view} material={material} settings={settings} canSeeCosts={seeCosts} />
    </>
  );

  return (
    <>
    <Modal
      open
      full
      backLabel={t('Retour à la soumission', 'Back to the quote')}
      onClose={onClose}
      headerActions={
        <div className="item-actions" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setMenu(false)}>
          <button type="button" className="btn item-actions-btn" aria-haspopup="menu" aria-expanded={menu} disabled={creating} onClick={() => setMenu((v) => !v)} onKeyDown={(e) => e.key === 'Escape' && menu && (e.stopPropagation(), setMenu(false))}>
            {creating ? t('Création…', 'Creating…') : t('Actions', 'Actions')} <span className="item-actions-caret" aria-hidden="true" />
          </button>
          {menu && (
            <div className="item-actions-menu" role="menu" onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setMenu(false))}>
              <button type="button" role="menuitem" autoFocus disabled={!editable || isNew || !onDuplicate} title={!editable ? t('Passez d’abord la soumission en révision.', 'Move the quote to revision first.') : undefined} onClick={() => { setMenu(false); onDuplicate?.({ ...draft, name: draft.name.trim() || draft.name }); }}>
                {t('Dupliquer', 'Duplicate')}
              </button>
              <button type="button" role="menuitem" disabled={isNew || !onRevise} title={isNew ? t('Enregistrez d’abord la soumission.', 'Save the quote first.') : onRevise ? t('Crée une copie de la soumission numérotée R1, R2…', 'Creates a copy of the quote numbered R1, R2…') : t('Vous ne pouvez pas réviser cette soumission.', 'You cannot revise this quote.')} onClick={revise}>
                {t('Réviser', 'Revise')}
              </button>
              <button type="button" role="menuitem" disabled={!editable || isNew || !onRemove} title={!editable ? t('Passez d’abord la soumission en révision.', 'Move the quote to revision first.') : undefined} onClick={() => { setMenu(false); onRemove?.(item); }}>
                {t('Supprimer', 'Delete')}
              </button>
              <button type="button" role="menuitem" disabled={!onCreateFile} title={onCreateFile ? undefined : t('Vous ne pouvez pas créer de dossier.', 'You cannot create files.')} onClick={createFile}>
                {t('Créer dossier', 'Create file')}
              </button>
            </div>
          )}
        </div>
      }
      title={`${draft.no || est.no ? `${draft.no ?? est.no} · ` : ''}${draft.name || t('Nouvel item', 'New item')}`}
      footer={
        <>
          {editable && (
            <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={saveToLibrary}>
              <BookmarkPlus size={16} /> {t('Enregistrer dans la bibliothèque', 'Save to library')}
            </button>
          )}
          <button className="btn btn-ghost" onClick={onClose}>{editable ? t('Annuler', 'Cancel') : t('Fermer', 'Close')}</button>
          {editable && (
            <button className="btn btn-primary" onClick={save}>
              <Check size={16} /> {isNew ? t('Ajouter à l’estimation', 'Add to estimate') : t('Enregistrer l’item', 'Save item')}
            </button>
          )}
        </>
      }
    >
      {!editable && (
        <div className="item-locked" role="status">
          <Lock size={16} />
          <span>
            {t('Cette soumission est verrouillée', 'This quote is locked')} (<EstStatusBadge status={est.status} />) {t(': les boutons Ajouter sont désactivés.', ': the Add buttons are disabled.')}
          </span>
          {onUnlock && <button type="button" className="btn btn-sm btn-primary" onClick={unlock}>{t('Réviser pour modifier', 'Revise to edit')}</button>}
        </div>
      )}
      <div role="tablist" className="tabs est-tabs item-tabs">
        {TABS.map((tb) => {
          const Icon = tb.icon;
          return (
            <button key={tb.id} type="button" role="tab" aria-selected={tab === tb.id} className={`tab ${tab === tb.id ? 'active' : ''}`} onClick={() => setTab(tb.id)}>
              <Icon size={15} /> {t(tb.label)}
            </button>
          );
        })}
      </div>
      <div className="item-layout">
        <div className="stack item-main" role="tabpanel">
          {tab === 'base' && baseTab}
          {tab === 'production' && productionTab}
          {tab === 'config' && configTab}
          {tab === 'plan' && planTab}
          {tab === 'blueprint' && blueprintTab}
          {tab === 'price' && priceTab}
          {tab === 'proposal' && proposalTab}
          {tab === 'report' && reportTab}
        </div>
        <aside className="item-summary">
          <div className="card">
            <div className="est-box">
              {isCopacking ? (
                <div className="faint small" style={{ padding: 30 }}>{t('Service de co-packing', 'Co-packing service')}</div>
              ) : (
                <BoxPreview l={spec.lengthMm} w={spec.widthMm} h={spec.heightMm} size={200} />
              )}
            </div>
            <dl className="est-facts">
              <dt>{t('Type', 'Type')}</dt>
              <dd>{t(PACKAGING_TYPES.find((p) => p.key === spec.type)!.label)}</dd>
              <dt>{t('Dimensions', 'Dimensions')}</dt>
              <dd className="mono">{spec.lengthMm} × {spec.widthMm} × {spec.heightMm} mm</dd>
              <dt>{t('Matériau', 'Material')}</dt>
              <dd>{material ? `${material.name} ${material.caliper}` : '—'}</dd>
              <dt>{t('Impression', 'Print')}</dt>
              <dd>{spec.printProcess === 'none' ? t('Aucune', 'None') : `${t(PRINT_PROCESSES.find((p) => p.key === spec.printProcess)!.label)} ${spec.colorsOutside}/${spec.colorsInside}`}</dd>
            </dl>
            <div className="est-prices">
              {prices.map((p) => (
                <div key={p.quantity} style={p.quantity === chosen ? { fontWeight: 700 } : { opacity: 0.7 }}>
                  <span>{fmtNum(p.quantity)}</span>
                  <strong>{fmtMoney(p.unitPrice)}</strong>
                  <span className="faint small">{fmtMoney(p.price)}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </Modal>
    <Modal
      open={!!newType}
      wide
      onClose={() => setNewType(null)}
      title={t('Nouveau type de projet', 'New project type')}
      footer={
        <>
          <button className="btn btn-ghost" onClick={() => setNewType(null)}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={!newType?.name.trim()} onClick={saveNewType}>{t('Créer le type', 'Create type')}</button>
        </>
      }
    >
      {newType && <ProjectTypeForm value={newType} onChange={setNewType} />}
    </Modal>
    </>
  );
}
