import { useState, type ReactNode } from 'react';
import { Plus, RotateCcw, X } from 'lucide-react';
import { useI18n, type L } from '@/i18n';
import {
  COMPONENT_SUGGESTIONS, DIMENSION_FIELDS, FILE_REQUESTS, FINISHES, OPERATIONS, OPTIONS, PACKAGING_TYPES, PRINT_PROCESSES, defaultNeeds,
} from '../catalog';
import type { Material, PackagingType, ProjectType, ProjectTypeSpec } from '../types';
import { Field } from './ClientForm';

const MATERIAL_CATEGORIES: { key: Material['category']; label: L }[] = [
  { key: 'carton', label: { fr: 'Carton plat', en: 'Paperboard' } },
  { key: 'corrugated', label: { fr: 'Carton ondulé', en: 'Corrugated' } },
  { key: 'rigid', label: { fr: 'Carton rigide', en: 'Rigid board' } },
  { key: 'plastic', label: { fr: 'Plastique', en: 'Plastic' } },
];

export function blankProjectType(uid: string, family: PackagingType = 'folding'): ProjectType {
  return { id: uid, name: '', family, active: true, needs: defaultNeeds(family) };
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="pt-group">
      <div className="label">{title}</div>
      {hint && <div className="faint small" style={{ marginBottom: 6 }}>{hint}</div>}
      {children}
    </div>
  );
}

function Chips<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button key={o.key} type="button" className={`chip ${value.includes(o.key) ? 'on' : ''}`} onClick={() => onChange(value.includes(o.key) ? value.filter((x) => x !== o.key) : [...value, o.key])}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Free-text list with suggestions (parts of the item, files to ask the client for). */
function TagList({ value, onChange, suggestions, placeholder }: { value: string[]; onChange: (v: string[]) => void; suggestions: string[]; placeholder: string }) {
  const [text, setText] = useState('');
  const add = (s: string) => {
    const v = s.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setText('');
  };
  return (
    <div>
      <div className="row row-wrap" style={{ gap: 6, marginBottom: 8 }}>
        {value.map((v) => (
          <span key={v} className="qty-chip">
            {v}
            <button type="button" aria-label="Remove" onClick={() => onChange(value.filter((x) => x !== v))}><X size={12} /></button>
          </span>
        ))}
        <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); add(text); }}>
          <input className="input input-sm" style={{ width: 200 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} />
          <button className="btn btn-sm" type="submit" aria-label="Add"><Plus size={14} /></button>
        </form>
      </div>
      <div className="chips">
        {suggestions.filter((s) => !value.includes(s)).map((s) => (
          <button key={s} type="button" className="chip" onClick={() => add(s)}>+ {s}</button>
        ))}
      </div>
    </div>
  );
}

/** Everything that defines a kind of project: name, pricing family and what an item of this type needs to be built. */
export function ProjectTypeForm({ value, onChange }: { value: ProjectType; onChange: (p: ProjectType) => void }) {
  const { t } = useI18n();
  const needs = value.needs ?? defaultNeeds(value.family);
  const setNeeds = (patch: Partial<ProjectTypeSpec>) => onChange({ ...value, needs: { ...needs, ...patch } });
  const opt = <K extends string>(list: { key: K; label: L }[]) => list.map((o) => ({ key: o.key, label: t(o.label) }));

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="form-grid">
        <Field label={t('Nom du type', 'Type name')} span={2}>
          <input className="input" autoFocus value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} placeholder={t('Ex. : Étui, boîte-cadeau, présentoir de comptoir…', 'E.g. Slipcase, gift box, counter display…')} />
        </Field>
        <Field label={t('Famille de prix', 'Pricing family')}>
          <select className="select" value={value.family} onChange={(e) => onChange({ ...value, family: e.target.value as PackagingType, needs: defaultNeeds(e.target.value as PackagingType) })}>
            {PACKAGING_TYPES.map((p) => (
              <option key={p.key} value={p.key}>{t(p.label)}</option>
            ))}
          </select>
        </Field>
        <Field label={t('Description', 'Description')} span={3}>
          <input className="input" value={value.description ?? ''} onChange={(e) => onChange({ ...value, description: e.target.value })} />
        </Field>
      </div>

      <div className="row row-wrap" style={{ justifyContent: 'space-between' }}>
        <div>
          <strong>{t('Ce qu’il faut pour construire cet item', 'What is needed to build this item')}</strong>
          <div className="faint small">{t('Première version : on affinera avec l’équipe. Les valeurs de départ viennent de la famille de prix.', 'First version: to be refined with the team. Starting values come from the pricing family.')}</div>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => onChange({ ...value, needs: defaultNeeds(value.family) })}>
          <RotateCcw size={14} /> {t('Valeurs typiques de la famille', 'Family defaults')}
        </button>
      </div>

      <div className="pt-grid">
        <Group title={t('Mesures demandées', 'Measurements asked for')}>
          <Chips options={opt(DIMENSION_FIELDS)} value={needs.dimensions} onChange={(dimensions) => setNeeds({ dimensions })} />
        </Group>
        <Group title={t('Composantes', 'Components')} hint={t('Les pièces dont l’item est fait.', 'The parts the item is made of.')}>
          <TagList value={needs.components} onChange={(components) => setNeeds({ components })} suggestions={COMPONENT_SUGGESTIONS.map((c) => t(c))} placeholder={t('Ajouter une composante', 'Add a component')} />
        </Group>
        <Group title={t('Matériaux permis', 'Allowed materials')}>
          <Chips options={opt(MATERIAL_CATEGORIES)} value={needs.materials} onChange={(materials) => setNeeds({ materials })} />
        </Group>
        <Group title={t('Procédés d’impression', 'Print processes')}>
          <Chips options={opt(PRINT_PROCESSES)} value={needs.printProcesses} onChange={(printProcesses) => setNeeds({ printProcesses })} />
        </Group>
        <Group title={t('Finitions offertes', 'Finishes offered')}>
          <Chips options={opt(FINISHES)} value={needs.finishes} onChange={(finishes) => setNeeds({ finishes })} />
        </Group>
        <Group title={t('Options de transformation', 'Converting options')}>
          <Chips options={opt(OPTIONS)} value={needs.options} onChange={(options) => setNeeds({ options })} />
        </Group>
        <Group title={t('Opérations en atelier', 'Shop operations')}>
          <Chips options={opt(OPERATIONS)} value={needs.operations} onChange={(operations) => setNeeds({ operations })} />
        </Group>
        <Group title={t('Fichiers à demander au client', 'Files to ask the client for')}>
          <TagList value={needs.files} onChange={(files) => setNeeds({ files })} suggestions={FILE_REQUESTS.map((c) => t(c))} placeholder={t('Ajouter un fichier', 'Add a file')} />
        </Group>
      </div>

      <label className="check">
        <input type="checkbox" checked={value.active} onChange={(e) => onChange({ ...value, active: e.target.checked })} /> {t('Actif (offert dans la liste des items)', 'Active (offered in the item list)')}
      </label>
    </div>
  );
}
