import { useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { ArrowDown, ArrowUp, Copy, GripVertical, Trash2 } from 'lucide-react';
import { useI18n } from '@/i18n';
import { BLOCK_LABELS } from './defaults';
import { sectionsOf, slotBlocks } from './layout';
import { renderSignature, toProfile } from './render';
import { cleanPreview, cleanRich } from './sanitizeClient';
import type { SigDesign, SigProfile, SigSlot } from './types';

/** An e-mail-like frame showing finished signature HTML. The HTML is also cleaned: it is shown inside the portal. */
export function SignatureHtml({ html, empty }: { html: string | null; empty?: string }) {
  const clean = useMemo(() => (html ? cleanPreview(html) : ''), [html]);
  return (
    <div className="sig-mail">
      <div className="sig-mail-line" />
      <div className="sig-mail-line short" />
      <div className="sig-mail-sign">{html ? <div dangerouslySetInnerHTML={{ __html: clean }} /> : <span className="faint">{empty}</span>}</div>
    </div>
  );
}

/** Live preview of a design for one person's profile. */
export function SignaturePreview({ design, profile }: { design: SigDesign; profile: Partial<SigProfile> }) {
  const html = useMemo(() => renderSignature(design, toProfile(profile), { baseUrl: location.origin, sanitize: cleanRich }), [design, profile]);
  return <SignatureHtml html={html} />;
}

export type CanvasActions = { move: (dir: -1 | 1) => void; duplicate: () => void; remove: () => void };
export type SectionActions = {
  move: (id: string, dir: -1 | 1) => void;
  duplicate: (id: string) => void;
  remove: (id: string) => void;
  setColumns: (id: string, n: 1 | 2 | 3) => void;
  /** Column `col` gets a new width in pixels; `first` is true on the first call of one drag (undo checkpoint). */
  resize: (id: string, col: number, width: number, first: boolean) => void;
  add: (columns: 1 | 2 | 3) => void;
};

type Box = { left: number; top: number; width: number; height: number };
type Line = { slot: string; index: number; left: number; top: number; width: number };
type SecBox = Box & { id: string; cols: { left: number; right: number }[] };

/**
 * The editor's artboard: the signature as it will look.
 *  - A click selects a block (or, on empty space, the section); blocks drag to any column of any section.
 *  - Every section has a handle on the left (drag to reorder), dashed borders show the structure and, between
 *    columns, a grip resizes the column.
 *  - The selected block or section carries a small toolbar.
 */
export function SignatureCanvas({
  design,
  profile,
  selectedId,
  selected,
  onSelect,
  sectionId,
  onSelectSection,
  dragKind,
  onDropAt,
  onDropSection,
  onDragBlock,
  onDragSection,
  actions,
  sectionActions,
}: {
  design: SigDesign;
  profile: Partial<SigProfile>;
  selectedId: string | null;
  selected: { index: number; count: number } | null;
  onSelect: (id: string | null) => void;
  sectionId: string | null;
  onSelectSection: (id: string | null) => void;
  /** What is being dragged now: a block (from the strip or the artboard), a section (new or from the artboard), a field. */
  dragKind: () => 'block' | 'section' | 'field' | null;
  onDropAt: (slot: SigSlot, index: number) => void;
  /** A section (new or moved) is dropped before or after the section `targetId`. */
  onDropSection: (targetId: string, after: boolean) => void;
  onDragBlock: (id: string | null) => void;
  onDragSection: (id: string | null) => void;
  actions: CanvasActions;
  sectionActions: SectionActions;
}) {
  const { lang, t } = useI18n();
  const outer = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [secs, setSecs] = useState<SecBox[]>([]);
  const [line, setLine] = useState<Line | null>(null);
  const sections = sectionsOf(design);

  const html = useMemo(() => {
    const labels: Record<string, string> = Object.fromEntries(Object.entries(BLOCK_LABELS).map(([k, v]) => [k, `(${lang === 'fr' ? v.fr : v.en})`]));
    labels.drop = t('Déposez ici', 'Drop here');
    return cleanPreview(renderSignature(design, toProfile(profile), { baseUrl: location.origin, sanitize: cleanRich, editor: true, labels }));
  }, [design, profile, lang, t]);

  const safe = selectedId && /^[\w-]{1,40}$/.test(selectedId) ? selectedId : '';
  const measure = () => {
    const o = outer.current;
    if (!o) return;
    const b = o.getBoundingClientRect();
    const el = safe ? o.querySelector<HTMLElement>(`[data-sig-block="${safe}"]`) : null;
    if (el) {
      const r = el.getBoundingClientRect();
      setBox({ left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height });
    } else setBox(null);
    setSecs(
      Array.from(o.querySelectorAll<HTMLElement>('[data-sig-section]')).map((s) => {
        const r = s.getBoundingClientRect();
        return {
          id: s.getAttribute('data-sig-section') ?? '',
          left: r.left - b.left,
          top: r.top - b.top,
          width: r.width,
          height: r.height,
          cols: Array.from(s.querySelectorAll<HTMLElement>('[data-sig-slot]')).map((c) => {
            const cr = c.getBoundingClientRect();
            return { left: cr.left - b.left, right: cr.right - b.left };
          }),
        };
      }),
    );
  };
  useLayoutEffect(measure, [html, safe]);

  const hitAt = (e: DragEvent): Line | null => {
    const o = outer.current;
    const target = e.target as HTMLElement;
    const slotEl = target.closest?.('[data-sig-slot]') as HTMLElement | null;
    if (!o || !slotEl) return null;
    const slot = slotEl.getAttribute('data-sig-slot') as SigSlot;
    const base = o.getBoundingClientRect();
    const list = slotBlocks(design, slot);
    const blockEl = target.closest('[data-sig-block]') as HTMLElement | null;
    if (blockEl && slotEl.contains(blockEl)) {
      const i = list.findIndex((b) => b.id === blockEl.getAttribute('data-sig-block'));
      const r = blockEl.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      return { slot, index: i < 0 ? list.length : before ? i : i + 1, left: r.left - base.left, top: (before ? r.top : r.bottom) - base.top, width: r.width };
    }
    const r = slotEl.getBoundingClientRect();
    return { slot, index: list.length, left: r.left - base.left, top: r.bottom - base.top, width: r.width };
  };

  /** Where a dragged section would land: before or after the section nearest to the pointer. */
  const hitSection = (e: DragEvent): Line | null => {
    const o = outer.current;
    if (!o || !secs.length) return null;
    const y = e.clientY - o.getBoundingClientRect().top;
    let pick = secs[secs.length - 1];
    let after = true;
    for (const s of secs) {
      if (y < s.top + s.height / 2) {
        pick = s;
        after = false;
        break;
      }
    }
    return { slot: pick.id, index: after ? 1 : 0, left: pick.left, top: after ? pick.top + pick.height : pick.top, width: pick.width };
  };

  const startResize = (e: React.MouseEvent, s: SecBox, col: number) => {
    e.preventDefault();
    e.stopPropagation();
    const sec = sections.find((x) => x.id === s.id);
    const start = e.clientX;
    const from = sec?.widths?.[col] ?? 140;
    let first = true;
    const move = (ev: MouseEvent) => {
      sectionActions.resize(s.id, col, Math.round(from + ev.clientX - start), first);
      first = false;
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const selSec = sectionId ? secs.find((s) => s.id === sectionId) : undefined;
  const selIndex = sectionId ? sections.findIndex((s) => s.id === sectionId) : -1;
  const selSection = selIndex >= 0 ? sections[selIndex] : undefined;

  return (
    <div className="sg-outer" ref={outer}>
      <div
        className="sig-mail sig-canvas sg-art"
        onClick={(e) => {
          const el = e.target as HTMLElement;
          e.preventDefault(); // links on the artboard select, they do not open
          const blockId = el.closest('[data-sig-block]')?.getAttribute('data-sig-block');
          if (blockId) return onSelect(blockId);
          const sec = el.closest('[data-sig-section]')?.getAttribute('data-sig-section');
          if (sec) return onSelectSection(sec);
          onSelect(null);
        }}
        onDragStart={(e) => {
          const id = (e.target as HTMLElement).closest?.('[data-sig-block]')?.getAttribute('data-sig-block');
          if (!id) return e.preventDefault();
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
          onSelect(id);
          onDragBlock(id);
        }}
        onDragOver={(e) => {
          const k = dragKind();
          if (!k) return;
          e.preventDefault();
          setLine(k === 'section' ? hitSection(e) : hitAt(e));
        }}
        onDragLeave={(e) => {
          if (!outer.current?.contains(e.relatedTarget as Node)) setLine(null);
        }}
        onDrop={(e) => {
          const k = dragKind();
          if (!k) return;
          e.preventDefault();
          const hit = (k === 'section' ? hitSection(e) : hitAt(e)) ?? line;
          setLine(null);
          if (!hit) return;
          if (k === 'section') onDropSection(hit.slot, hit.index === 1);
          else onDropAt(hit.slot, hit.index);
        }}
        onDragEnd={() => {
          setLine(null);
          onDragBlock(null);
        }}
      >
        {safe && <style>{`.sg-art [data-sig-block="${safe}"]{background-color:rgba(15,108,189,.07)}`}</style>}
        <div className="sig-mail-line" />
        <div className="sig-mail-line short" />
        <div className="sig-mail-sign" dangerouslySetInnerHTML={{ __html: html }} />
      </div>

      {/* structure: one outline and one handle per section, a grip between columns */}
      {secs.map((s, i) => (
        <div key={s.id}>
          <div className={`sg-secbox ${s.id === sectionId ? 'on' : ''}`} style={{ left: s.left - 4, top: s.top - 4, width: s.width + 8, height: s.height + 8 }} />
          <div
            className={`sg-sechandle ${s.id === sectionId ? 'on' : ''}`}
            style={{ top: s.top - 2 }}
            draggable
            title={t('Section — glisser pour déplacer, cliquer pour modifier', 'Section — drag to move, click to edit')}
            onClick={() => onSelectSection(s.id)}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', s.id);
              onSelectSection(s.id);
              onDragSection(s.id);
            }}
            onDragEnd={() => {
              setLine(null);
              onDragSection(null);
            }}
          >
            <GripVertical size={13} />
            <span>{i + 1}</span>
          </div>
          {s.cols.slice(0, -1).map((c, k) => (
            <div key={k} className="sg-resize" title={t('Glisser pour changer la largeur', 'Drag to resize')} style={{ left: c.right + 4, top: s.top, height: s.height }} onMouseDown={(e) => startResize(e, s, k)} />
          ))}
        </div>
      ))}

      {box && selected && (
        <div className="sg-sel" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
          <div className="sg-sel-bar" style={box.top < 40 ? { top: 'auto', bottom: -34 } : undefined}>
            <button title={t('Monter', 'Move up')} disabled={selected.index === 0} onClick={() => actions.move(-1)}>
              <ArrowUp size={14} />
            </button>
            <button title={t('Descendre', 'Move down')} disabled={selected.index >= selected.count - 1} onClick={() => actions.move(1)}>
              <ArrowDown size={14} />
            </button>
            <button title={t('Dupliquer', 'Duplicate')} onClick={actions.duplicate}>
              <Copy size={14} />
            </button>
            <button title={t('Supprimer', 'Delete')} onClick={actions.remove}>
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}

      {!box && selSec && selSection && (
        <div className="sg-sel sg-sel-sec" style={{ left: selSec.left - 4, top: selSec.top - 4, width: selSec.width + 8, height: selSec.height + 8 }}>
          <div className="sg-sel-bar" style={selSec.top < 40 ? { top: 'auto', bottom: -34 } : undefined}>
            {([1, 2, 3] as const).map((n) => (
              <button key={n} className={selSection.columns === n ? 'on' : ''} title={t(`${n} colonne${n > 1 ? 's' : ''}`, `${n} column${n > 1 ? 's' : ''}`)} onClick={() => sectionActions.setColumns(sectionId!, n)}>
                {n}
              </button>
            ))}
            <span className="sg-sel-sep" />
            <button title={t('Monter', 'Move up')} disabled={selIndex === 0} onClick={() => sectionActions.move(sectionId!, -1)}>
              <ArrowUp size={14} />
            </button>
            <button title={t('Descendre', 'Move down')} disabled={selIndex >= sections.length - 1} onClick={() => sectionActions.move(sectionId!, 1)}>
              <ArrowDown size={14} />
            </button>
            <button title={t('Dupliquer', 'Duplicate')} onClick={() => sectionActions.duplicate(sectionId!)}>
              <Copy size={14} />
            </button>
            <button title={t('Supprimer', 'Delete')} disabled={sections.length === 1} onClick={() => sectionActions.remove(sectionId!)}>
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}

      {line && <div className="sg-dropline" style={{ left: line.left, top: line.top - 1, width: line.width }} />}

      <div className="sg-addsec">
        <span>{t('Ajouter une section :', 'Add a section:')}</span>
        {([1, 2, 3] as const).map((n) => (
          <button key={n} type="button" className="btn btn-sm" onClick={() => sectionActions.add(n)}>
            <span className={`sg-glyph g${n}`}>
              {Array.from({ length: n }, (_, i) => (
                <i key={i} />
              ))}
            </span>
            {t(`${n} colonne${n > 1 ? 's' : ''}`, `${n} column${n > 1 ? 's' : ''}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
