import { useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';
import { useI18n } from '@/i18n';
import { BLOCK_LABELS } from './defaults';
import { renderSignature, toProfile } from './render';
import { slotBlocks } from './layout';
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

type Box = { left: number; top: number; width: number; height: number };
type Line = { slot: SigSlot; index: number; left: number; top: number; width: number };

/**
 * The editor's artboard: the signature as it will look. A click selects a block, blocks drag straight to another
 * place (a blue line shows where they land) and the selected block carries a small toolbar.
 * Blocks with nothing to show appear as dashed placeholders so they stay reachable.
 */
export function SignatureCanvas({
  design,
  profile,
  selectedId,
  selected,
  onSelect,
  canDrop,
  onDropAt,
  onDragBlock,
  actions,
}: {
  design: SigDesign;
  profile: Partial<SigProfile>;
  selectedId: string | null;
  selected: { index: number; count: number } | null;
  onSelect: (id: string | null) => void;
  /** True while something from the tool strip or from the artboard is being dragged. */
  canDrop: () => boolean;
  onDropAt: (slot: SigSlot, index: number) => void;
  /** A block of the artboard starts (id) or stops (null) being dragged. */
  onDragBlock: (id: string | null) => void;
  actions: CanvasActions;
}) {
  const { lang, t } = useI18n();
  const outer = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [line, setLine] = useState<Line | null>(null);

  const html = useMemo(() => {
    const labels: Record<string, string> = Object.fromEntries(Object.entries(BLOCK_LABELS).map(([k, v]) => [k, `(${lang === 'fr' ? v.fr : v.en})`]));
    labels.drop = t('Déposez ici', 'Drop here');
    return cleanPreview(renderSignature(design, toProfile(profile), { baseUrl: location.origin, sanitize: cleanRich, editor: true, labels }));
  }, [design, profile, lang, t]);

  const safe = selectedId && /^[\w-]{1,40}$/.test(selectedId) ? selectedId : '';
  const measure = () => {
    const o = outer.current;
    const el = safe ? o?.querySelector<HTMLElement>(`[data-sig-block="${safe}"]`) : null;
    if (!o || !el) return setBox(null);
    const r = el.getBoundingClientRect();
    const b = o.getBoundingClientRect();
    setBox({ left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height });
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

  return (
    <div className="sg-outer" ref={outer}>
      <div
        className="sig-mail sig-canvas sg-art"
        onClick={(e) => {
          const el = (e.target as HTMLElement).closest('[data-sig-block]');
          e.preventDefault(); // links on the artboard select, they do not open
          onSelect(el?.getAttribute('data-sig-block') ?? null);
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
          if (!canDrop()) return;
          e.preventDefault();
          setLine(hitAt(e));
        }}
        onDragLeave={(e) => {
          if (!outer.current?.contains(e.relatedTarget as Node)) setLine(null);
        }}
        onDrop={(e) => {
          if (!canDrop()) return;
          e.preventDefault();
          const hit = hitAt(e) ?? line;
          setLine(null);
          if (hit) onDropAt(hit.slot, hit.index);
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
      {line && <div className="sg-dropline" style={{ left: line.left, top: line.top - 1, width: line.width }} />}
    </div>
  );
}
