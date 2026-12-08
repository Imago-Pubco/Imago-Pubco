import { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';
import { useI18n } from '@/i18n';
import { THEMES, applyTheme, hasTheme, newBlock, removeTheme } from './defaults';
import { sectionsOf } from './layout';
import type { SectionActions } from './Preview';
import { SIG_FONTS, SIG_SOURCES, SIG_VARIABLES, type SigBlock, type SigDesign, type SigProfile, type SigSource } from './types';

export type Change = (fn: (d: SigDesign) => SigDesign, forcePush?: boolean) => void;

/** The block a directory field becomes when it is dropped on the signature. */
export function fieldBlock(key: keyof SigProfile): SigBlock {
  const text = `{{${key}}}`;
  switch (key) {
    case 'businessPhone':
      return newBlock.line(text, 'phone', 'tel');
    case 'mobilePhone':
      return newBlock.line(text, 'mobile', 'tel');
    case 'mail':
      return newBlock.line(text, 'mail', 'mailto');
    case 'street':
      return newBlock.line(text, 'pin', 'none');
    case 'displayName':
      return newBlock.text(text, { bold: true, size: 16 });
    default:
      return newBlock.text(text);
  }
}

/** Every field in the directory, as chips that can be clicked (added to the signature) or dragged onto it. */
export function FieldChips({ onPick, onDragField }: { onPick: (key: keyof SigProfile) => void; onDragField: (key: keyof SigProfile | null) => void }) {
  const { lang, t } = useI18n();
  return (
    <div className="sg-chips" aria-label={t('Champs', 'Fields')}>
      {SIG_VARIABLES.map((v) => (
        <button
          key={v.key}
          type="button"
          className="sg-chip"
          draggable
          title={t('Cliquer pour ajouter, ou glisser dans la signature', 'Click to add, or drag into the signature')}
          onClick={() => onPick(v.key)}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'copy';
            e.dataTransfer.setData('text/plain', v.key);
            onDragField(v.key);
          }}
          onDragEnd={() => onDragField(null)}
        >
          {lang === 'fr' ? v.fr : v.en}
        </button>
      ))}
    </div>
  );
}

/* ---------- Style tab ---------- */

export function StylePanel({ description, setDescription, design, change }: { description: string; setDescription: (v: string) => void; design: SigDesign; change: Change }) {
  const { t, lang } = useI18n();
  const style = (patch: Partial<SigDesign['style']>) => change((d) => ({ ...d, style: { ...d.style, ...patch } }));
  return (
    <div className="stack">
      <div className="sg-hint">{t('Ces réglages s’appliquent à toute la signature.', 'These settings apply to the whole signature.')}</div>
      <label className="field">
        <span>{t('Description (interne)', 'Description (internal)')}</span>
        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <div className="field">
        <span>{t('Thème de saison (ajoute une bannière)', 'Seasonal theme (adds a banner)')}</span>
        <div className="sg-themes">
          {THEMES.map((th) => (
            <button key={th.key} type="button" className="sg-theme" title={lang === 'fr' ? th.fr : th.en} onClick={() => change((d) => applyTheme(d, th, lang === 'fr' ? 'fr' : 'en'), true)}>
              <span style={{ background: th.bg }}>{th.emoji}</span>
            </button>
          ))}
          {hasTheme(design) && (
            <button type="button" className="btn btn-sm" onClick={() => change((d) => removeTheme(d), true)}>
              {t('Retirer', 'Remove')}
            </button>
          )}
        </div>
      </div>
      <div className="form-grid2">
        <label className="field">
          <span>{t('Police', 'Font')}</span>
          <select className="select" value={design.style.font} onChange={(e) => style({ font: e.target.value })}>
            {SIG_FONTS.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('Taille (px)', 'Size (px)')}</span>
          <input className="input" type="number" min={10} max={20} value={design.style.size} onChange={(e) => style({ size: Number(e.target.value) || 13 })} />
        </label>
        <label className="field">
          <span>{t('Couleur du texte', 'Text colour')}</span>
          <input className="input sig-color" type="color" value={design.style.color} onChange={(e) => style({ color: e.target.value })} />
        </label>
        <label className="field">
          <span>{t('Couleur d’accent (liens, icônes)', 'Accent colour (links, icons)')}</span>
          <input className="input sig-color" type="color" value={design.style.accent} onChange={(e) => style({ accent: e.target.value })} />
        </label>
      </div>
    </div>
  );
}

/* ---------- Section settings ---------- */

const PRESET_WIDTHS = [
  { fr: 'Étroite', en: 'Narrow', w: 90 },
  { fr: 'Moyenne', en: 'Medium', w: 140 },
  { fr: 'Large', en: 'Wide', w: 220 },
  { fr: 'Très large', en: 'Extra wide', w: 320 },
];

export function SectionPanel({ design, id, actions }: { design: SigDesign; id: string; actions: SectionActions }) {
  const { t, lang } = useI18n();
  const sections = sectionsOf(design);
  const i = sections.findIndex((s) => s.id === id);
  const s = sections[i];
  if (!s) return null;
  return (
    <div className="stack">
      <div className="row">
        <strong className="sg-title" style={{ flex: 1 }}>
          {t('Section', 'Section')} {i + 1}
        </strong>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" title={t('Monter', 'Move up')} disabled={i === 0} onClick={() => actions.move(id, -1)}>
          <ArrowUp size={15} />
        </button>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" title={t('Descendre', 'Move down')} disabled={i === sections.length - 1} onClick={() => actions.move(id, 1)}>
          <ArrowDown size={15} />
        </button>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" title={t('Dupliquer', 'Duplicate')} onClick={() => actions.duplicate(id)}>
          <Copy size={15} />
        </button>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" title={t('Supprimer', 'Delete')} disabled={sections.length === 1} onClick={() => actions.remove(id)}>
          <Trash2 size={15} />
        </button>
      </div>

      <div className="field">
        <span>{t('Nombre de colonnes', 'Number of columns')}</span>
        <div className="sg-seg" role="group">
          {([1, 2, 3] as const).map((n) => (
            <button key={n} type="button" className={s.columns === n ? 'on' : ''} onClick={() => s.columns !== n && actions.setColumns(id, n)}>
              <span className={`sg-glyph g${n}`}>
                {Array.from({ length: n }, (_, k) => (
                  <i key={k} />
                ))}
              </span>
              {n}
            </button>
          ))}
        </div>
      </div>

      {s.columns > 1 && (
        <div className="field">
          <span>{t('Largeur des colonnes', 'Column widths')}</span>
          <div className="stack" style={{ gap: 14 }}>
            {Array.from({ length: s.columns - 1 }, (_, k) => {
              const w = s.widths?.[k] ?? 140;
              return (
                <div key={k} className="sg-width">
                  <div className="row">
                    <span className="small spacer">
                      {t('Colonne', 'Column')} {k + 1}
                    </span>
                    <input className="input input-sm" style={{ width: 80 }} type="number" min={40} max={600} value={w} onChange={(e) => actions.resize(id, k, Number(e.target.value) || 140, true)} />
                    <span className="small muted">px</span>
                  </div>
                  <input type="range" min={40} max={400} value={Math.min(w, 400)} onChange={(e) => actions.resize(id, k, Number(e.target.value), false)} onMouseDown={() => actions.resize(id, k, w, true)} />
                  <div className="row row-wrap" style={{ gap: 6 }}>
                    {PRESET_WIDTHS.map((p) => (
                      <button key={p.w} type="button" className={`btn btn-sm ${w === p.w ? 'btn-primary' : ''}`} onClick={() => actions.resize(id, k, p.w, true)}>
                        {lang === 'fr' ? p.fr : p.en}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            <div className="faint small">{t('La dernière colonne prend tout l’espace restant. Vous pouvez aussi tirer la poignée entre deux colonnes sur la signature.', 'The last column takes the remaining space. You can also drag the handle between two columns on the signature.')}</div>
          </div>
        </div>
      )}
      <div className="faint small">{t('Glissez la poignée numérotée à gauche de la section pour la déplacer.', 'Drag the numbered handle on the left of the section to move it.')}</div>
    </div>
  );
}

/* ---------- Data tab ---------- */

const SOURCE_HELP: Record<SigSource, { fr: string; en: string }> = {
  o365: { fr: 'L’annuaire Microsoft 365 (géré par les administrateurs).', en: 'The Microsoft 365 directory (managed by administrators).' },
  local: { fr: 'Ce que chaque personne a saisi dans « Mon profil ».', en: 'What each person typed in “My profile”.' },
  'o365-local': { fr: 'Microsoft 365; si c’est vide, le profil Imago.', en: 'Microsoft 365; if empty, the Imago profile.' },
  'local-o365': { fr: 'Le profil Imago; si c’est vide, Microsoft 365.', en: 'The Imago profile; if empty, Microsoft 365.' },
};

/** The directory fields a design uses. */
export function usedFields(design: SigDesign): (keyof SigProfile)[] {
  const text = JSON.stringify(sectionsOf(design));
  return SIG_VARIABLES.filter((v) => text.includes(`{{${v.key}}}`)).map((v) => v.key);
}

export function DataPanel({
  design,
  change,
  profile,
  onPick,
  onDragField,
}: {
  design: SigDesign;
  change: Change;
  profile: Partial<SigProfile>;
  onPick: (key: keyof SigProfile) => void;
  onDragField: (key: keyof SigProfile | null) => void;
}) {
  const { t, lang } = useI18n();
  const base: SigSource = design.source ?? 'o365';
  const used = usedFields(design);
  const [all, setAll] = useState(false);
  const name = (s: SigSource) => {
    const o = SIG_SOURCES.find((x) => x.key === s)!;
    return lang === 'fr' ? o.fr : o.en;
  };
  const setField = (key: keyof SigProfile, v: string) =>
    change((d) => {
      const next = { ...(d.fieldSource ?? {}) };
      if (v) next[key] = v as SigSource;
      else delete next[key];
      return { ...d, fieldSource: Object.keys(next).length ? next : undefined };
    }, true);
  const rows = SIG_VARIABLES.filter((v) => all || used.includes(v.key) || design.fieldSource?.[v.key]);

  return (
    <div className="stack">
      <div className="field">
        <span>{t('1. D’où viennent les informations ?', '1. Where does the information come from?')}</span>
        <div className="sg-sources" role="radiogroup">
          {SIG_SOURCES.map((s) => (
            <button key={s.key} type="button" role="radio" aria-checked={base === s.key} className={`sg-source ${base === s.key ? 'on' : ''}`} onClick={() => change((d) => ({ ...d, source: s.key }), true)}>
              <strong>{name(s.key)}</strong>
              <span>{lang === 'fr' ? SOURCE_HELP[s.key].fr : SOURCE_HELP[s.key].en}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span>{t('2. Champs de cette signature', '2. Fields in this signature')}</span>
        {rows.length === 0 && <div className="faint small">{t('Aucun champ utilisé pour l’instant. Ajoutez-en ci-dessous.', 'No field used yet. Add some below.')}</div>}
        <div className="sg-fieldrows">
          {rows.map((v) => {
            const value = String(profile[v.key] ?? '').trim();
            const own = design.fieldSource?.[v.key];
            return (
              <div key={v.key} className="sg-fieldrow">
                <div className="sg-fieldname">
                  <strong>{lang === 'fr' ? v.fr : v.en}</strong>
                  <span className={value ? '' : 'faint'}>{value || t('(vide)', '(empty)')}</span>
                </div>
                <select className="select input-sm" value={own ?? ''} onChange={(e) => setField(v.key, e.target.value)} aria-label={t('Source', 'Source')}>
                  <option value="">{t('Comme ci-dessus', 'As above')}</option>
                  {SIG_SOURCES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {name(s.key)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
        <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAll(!all)}>
          {all ? t('Seulement les champs utilisés', 'Used fields only') : t('Afficher tous les champs', 'Show all fields')}
        </button>
      </div>

      <div className="field">
        <span>{t('3. Ajouter un champ à la signature', '3. Add a field to the signature')}</span>
        <FieldChips onPick={onPick} onDragField={onDragField} />
        <div className="faint small">{t('Cliquez sur un champ, ou glissez-le à l’endroit voulu.', 'Click a field, or drag it where you want it.')}</div>
      </div>
    </div>
  );
}
