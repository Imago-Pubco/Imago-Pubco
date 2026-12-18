import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { cleanRich, isRichHtml, textToHtml } from '@/components/richtext/sanitize';
import { parseSections, serializeSections, type AgendaSection } from './agenda';

export const fmtTotal = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`);

/**
 * The agenda, entered section by section: each section has a main line and its allotted minutes, then detail lines,
 * one per line (Enter adds the next line). Saved as the same HTML as before (Titre 1 + bullets), so the display,
 * the numbering and the timer read it unchanged.
 */
export function AgendaEditor({ value, onChange, disabled, people }: { value: string; onChange: (html: string) => void; disabled?: boolean; people: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const [sections, setSections] = useState<AgendaSection[]>(() => {
    const html = isRichHtml(value) ? cleanRich(value) : cleanRich(textToHtml(value));
    const parsed = parseSections(html);
    return parsed.length ? parsed : [{ title: '', minutes: 10, details: [{ text: '', owner: null }] }];
  });
  // Where to put the cursor after a change: [section, detail] (detail -1 = the section's main line).
  const focusRef = useRef<[number, number] | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onChange(serializeSections(sections));
    const f = focusRef.current;
    if (f) {
      focusRef.current = null;
      boxRef.current?.querySelector<HTMLInputElement>(`[data-focus="${f[0]}:${f[1]}"]`)?.focus();
    }
    // onChange is the parent's state setter: only the sections matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections]);

  const total = sections.reduce((s, x) => s + (x.minutes || 0), 0);
  const set = (fn: (list: AgendaSection[]) => AgendaSection[]) => setSections((cur) => fn(cur.map((s) => ({ ...s, details: s.details.map((d) => ({ ...d })) }))));

  const setTitle = (i: number, v: string) => set((l) => ((l[i].title = v), l));
  const setMinutes = (i: number, v: string) => set((l) => ((l[i].minutes = Math.max(0, Math.min(999, Number(v.replace(/\D/g, '')) || 0))), l));
  const setDetail = (i: number, j: number, v: string) => set((l) => ((l[i].details[j].text = v), l));
  const setOwner = (i: number, j: number, v: string) => set((l) => ((l[i].details[j].owner = v || null), l));
  const addDetail = (i: number, at: number) => {
    focusRef.current = [i, at];
    set((l) => (l[i].details.splice(at, 0, { text: '', owner: null }), l));
  };
  const removeDetail = (i: number, j: number) => {
    focusRef.current = j > 0 ? [i, j - 1] : [i, -1];
    set((l) => (l[i].details.splice(j, 1), l));
  };
  const addSection = () => {
    focusRef.current = [sections.length, -1];
    set((l) => [...l, { title: '', minutes: 10, details: [{ text: '', owner: null }] }]);
  };
  const removeSection = (i: number) => {
    const s = sections[i];
    if ((s.title.trim() || s.details.some((d) => d.text.trim())) && !window.confirm(t('Supprimer cette section et ses détails ?', 'Delete this section and its details?'))) return;
    set((l) => (l.splice(i, 1), l));
  };
  const move = (i: number, by: number) => set((l) => {
    const j = i + by;
    if (j < 0 || j >= l.length) return l;
    [l[i], l[j]] = [l[j], l[i]];
    return l;
  });

  const onTitleKey = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // To the first detail line when it is still empty, else a new first line.
      if (sections[i].details[0]?.text === '') boxRef.current?.querySelector<HTMLInputElement>(`[data-focus="${i}:0"]`)?.focus();
      else addDetail(i, 0);
    }
  };
  const onDetailKey = (e: KeyboardEvent<HTMLInputElement>, i: number, j: number) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addDetail(i, j + 1);
    } else if (e.key === 'Backspace' && !e.currentTarget.value) {
      e.preventDefault();
      removeDetail(i, j);
    }
  };

  return (
    <div className="agenda-editor" ref={boxRef}>
      <div className="agenda-editor-total">
        {t('Total', 'Total')} <strong>{fmtTotal(total)}</strong>
        <span className="small muted">
          {' '}
          · {sections.length} {t('section(s)', 'section(s)')}
        </span>
      </div>
      {sections.map((s, i) => (
        <div key={i} className="agenda-editor-section">
          <div className="agenda-editor-head">
            <span className="agenda-editor-num">{i + 1}.</span>
            <input
              className="input agenda-editor-title"
              value={s.title}
              disabled={disabled}
              data-focus={`${i}:-1`}
              placeholder={t('Section principale (ex. Revue des ventes — Stéphane)', 'Main section (e.g. Sales review — Stéphane)')}
              onChange={(e) => setTitle(i, e.target.value)}
              onKeyDown={(e) => onTitleKey(e, i)}
              aria-label={t(`Section ${i + 1}`, `Section ${i + 1}`)}
            />
            <label className="agenda-editor-min">
              <input
                className="input"
                inputMode="numeric"
                value={s.minutes || ''}
                disabled={disabled}
                placeholder="0"
                onChange={(e) => setMinutes(i, e.target.value)}
                aria-label={t('Minutes allouées', 'Allotted minutes')}
              />
              <span>min</span>
            </label>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={disabled || i === 0} onClick={() => move(i, -1)} title={t('Monter', 'Move up')} aria-label={t('Monter', 'Move up')}>
              <ArrowUp size={14} />
            </button>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={disabled || i === sections.length - 1} onClick={() => move(i, 1)} title={t('Descendre', 'Move down')} aria-label={t('Descendre', 'Move down')}>
              <ArrowDown size={14} />
            </button>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={disabled} onClick={() => removeSection(i)} title={t('Supprimer la section', 'Delete section')} aria-label={t('Supprimer la section', 'Delete section')}>
              <Trash2 size={14} />
            </button>
          </div>
          <ul className="agenda-editor-details">
            {s.details.map((d, j) => (
              <li key={j}>
                <input
                  className="input"
                  value={d.text}
                  disabled={disabled}
                  data-focus={`${i}:${j}`}
                  placeholder={t('Détail…', 'Detail…')}
                  onChange={(e) => setDetail(i, j, e.target.value)}
                  onKeyDown={(e) => onDetailKey(e, i, j)}
                  aria-label={t(`Détail ${j + 1} de la section ${i + 1}`, `Detail ${j + 1} of section ${i + 1}`)}
                />
                <select
                  className="input agenda-editor-owner"
                  value={d.owner ?? ''}
                  disabled={disabled}
                  onChange={(e) => setOwner(i, j, e.target.value)}
                  aria-label={t('Responsable', 'Responsible')}
                  title={t('Responsable', 'Responsible')}
                >
                  <option value="">{t('— Responsable —', '— Responsible —')}</option>
                  {d.owner && !people.some((p) => p.id === d.owner) && <option value={d.owner}>{t('(personne retirée)', '(removed person)')}</option>}
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={disabled} onClick={() => removeDetail(i, j)} title={t('Retirer la ligne', 'Remove line')} aria-label={t('Retirer la ligne', 'Remove line')}>
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-ghost btn-sm agenda-editor-add-detail" disabled={disabled} onClick={() => addDetail(i, s.details.length)}>
            <Plus size={14} /> {t('Ajouter un détail', 'Add a detail')}
          </button>
        </div>
      ))}
      <button type="button" className="btn btn-sm" disabled={disabled} onClick={addSection}>
        <Plus size={14} /> {t('Ajouter une section', 'Add a section')}
      </button>
    </div>
  );
}
