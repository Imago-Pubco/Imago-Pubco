import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowLeft, Braces, Image as ImageIcon, Minus, MoveVertical, Phone, Plus, Redo2, Save, Scale, Share2, Trash2, Type, Undo2, Upload,
} from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { logAudit } from '@/data/stores';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, useToast } from '@/components/ui';
import { o365 } from '../connector';
import { loadAllLocal } from './localProfile';
import { mergeProfile, toProfile } from './render';
import { WithTenant, errMsg, useTenantData } from '../ui';
import type { O365Tenant } from '../types';
import { BLOCK_LABELS, PALETTE, SAMPLE_PROFILE, blockOfType, newId } from './defaults';
import { allSlots, findBlock, mapBlocks, moveItem, newSection, parseSlot, sectionsOf, setColumns, setSlotBlocks, slotId, slotBlocks, withSections } from './layout';
import { SignatureCanvas, type SectionActions } from './Preview';
import { DataPanel, SectionPanel, StylePanel, fieldBlock } from './Panels';
import { SigRichEditor } from './SigRichEditor';
import { sigTemplates } from './stores';
import { SIG_NETWORKS, SIG_VARIABLES, type SigAlign, type SigBlock, type SigBlockType, type SigDesign, type SigIcon, type SigLinkKind, type SigProfile, type SigSlot } from './types';

export function SignatureEditor() {
  return <WithTenant>{(tenant) => <EditorFor tenant={tenant} />}</WithTenant>;
}

type Drag = { kind: 'new'; type: SigBlockType } | { kind: 'move'; slot: SigSlot; id: string } | { kind: 'section'; columns: 1 | 2 | 3 } | { kind: 'sectionMove'; id: string } | { kind: 'field'; key: keyof SigProfile };

function find(d: SigDesign, id: string | null): { slot: SigSlot; index: number; block: SigBlock } | undefined {
  return (id && findBlock(d, id)) || undefined;
}

function EditorFor({ tenant }: { tenant: O365Tenant }) {
  const { t, lang } = useI18n();
  const { id } = useParams();
  const nav = useNavigate();
  const { user: me } = useAuth();
  const toast = useToast();
  const { rows, loading } = useCollection(sigTemplates);
  const stored = rows.find((r) => r.id === id);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [design, setDesign] = useState<SigDesign | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [secSel, setSecSel] = useState<string | null>(null);
  const [tab, setTab] = useState<'sel' | 'style' | 'data'>('sel');
  const loaded = useRef('');
  const users = useTenantData(tenant.id, o365.listUsers);
  const [sampleId, setSampleId] = useState('');

  // Undo / redo: a snapshot is kept before a change, or at most once per second while typing.
  const past = useRef<SigDesign[]>([]);
  const future = useRef<SigDesign[]>([]);
  const lastPush = useRef(0);
  const [, bump] = useState(0);

  // Drag and drop.
  const drag = useRef<Drag | null>(null);

  useEffect(() => {
    if (stored && loaded.current !== stored.id) {
      loaded.current = stored.id;
      setName(stored.name);
      setDescription(stored.description);
      setDesign(withSections(stored.design, sectionsOf(stored.design)));
      setDirty(false);
      setSelected(null);
    }
  }, [stored]);

  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, [dirty]);

  const [localByMail, setLocalByMail] = useState<Record<string, Partial<SigProfile>>>({});
  useEffect(() => {
    loadAllLocal().then(setLocalByMail);
  }, []);

  // The person the preview is drawn for: Microsoft 365 values and the Imago profile merged the way this template says.
  const profile: Partial<SigProfile> = useMemo(() => {
    const u = users.data?.find((x) => x.id === sampleId);
    if (!u) return SAMPLE_PROFILE;
    const o = toProfile({ ...u, mail: u.mail || u.userPrincipalName });
    return design ? mergeProfile(o, localByMail[(u.mail || u.userPrincipalName).trim().toLowerCase()], design) : o;
  }, [users.data, sampleId, localByMail, design]);

  if (loading) return null;
  if (!stored || !design)
    return (
      <Page>
        <Empty icon={<Save size={36} />} title={t('Modèle introuvable', 'Template not found')}>
          <Link to="/o365/signatures" className="btn">
            {t('Retour aux signatures', 'Back to signatures')}
          </Link>
        </Empty>
      </Page>
    );

  const change = (fn: (d: SigDesign) => SigDesign, forcePush = false) => {
    const next = fn(design);
    if (forcePush || Date.now() - lastPush.current > 1000) {
      past.current = [...past.current.slice(-49), design];
      lastPush.current = Date.now();
    }
    future.current = [];
    setDesign(next);
    setDirty(true);
  };
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(design);
    setDesign(prev);
    setDirty(true);
    lastPush.current = 0;
    bump((x) => x + 1);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(design);
    setDesign(next);
    setDirty(true);
    lastPush.current = 0;
    bump((x) => x + 1);
  };

  const sel = find(design, selected);
  const selectBlock = (id: string | null) => {
    setSelected(id);
    setSecSel(null);
    if (id) setTab('sel');
  };
  const selectSection = (id: string | null) => {
    setSecSel(id);
    setSelected(null);
    if (id) setTab('sel');
  };
  const setSlot = setSlotBlocks;
  const updateBlock = (b: SigBlock) => change((d) => mapBlocks(d, (list) => list.map((x) => (x.id === b.id ? b : x))));
  const remove = (blockId: string) => {
    change((d) => {
      const f = find(d, blockId)!;
      return setSlot(d, f.slot, slotBlocks(d, f.slot).filter((x) => x.id !== blockId));
    }, true);
    setSelected(null);
  };
  const move = (blockId: string, dir: -1 | 1) =>
    change((d) => {
      const f = find(d, blockId)!;
      const list = [...slotBlocks(d, f.slot)];
      const j = f.index + dir;
      if (j < 0 || j >= list.length) return d;
      [list[f.index], list[j]] = [list[j], list[f.index]];
      return setSlot(d, f.slot, list);
    }, true);
  const duplicate = (blockId: string) => {
    const copy = { ...find(design, blockId)!.block, id: newId() } as SigBlock;
    change((d) => {
      const f = find(d, blockId)!;
      const list = [...slotBlocks(d, f.slot)];
      list.splice(f.index + 1, 0, copy);
      return setSlot(d, f.slot, list);
    }, true);
    setSelected(copy.id);
  };

  /** Adds a new block after the selected one (or at the end of the first column) and selects it. */
  const addBlock = (type: SigBlockType, at?: { slot: SigSlot; index: number }, made?: SigBlock) => {
    const b = made ?? blockOfType(type);
    const target = at ?? (sel ? { slot: sel.slot, index: sel.index + 1 } : (() => {
      const first = secSel ? slotId(secSel, 0) : allSlots(design)[0];
      return { slot: first, index: slotBlocks(design, first).length };
    })());
    change((d) => {
      const list = [...slotBlocks(d, target.slot)];
      list.splice(target.index, 0, b);
      return setSlot(d, target.slot, list);
    }, true);
    selectBlock(b.id);
  };

  /** Adds an empty section after the given one (or at the end). */
  const addSection = (columns: 1 | 2 | 3, after?: string) => {
    const s = newSection(columns);
    selectSection(s.id);
    change((d) => {
      const list = sectionsOf(d);
      const target = after ?? secSel;
      const i = target ? list.findIndex((x) => x.id === target) : -1;
      const next = [...list];
      next.splice(i < 0 ? next.length : i + 1, 0, s);
      return withSections(d, next);
    }, true);
  };

  const dropAt = (slot: SigSlot, index: number) => {
    const dr = drag.current;
    drag.current = null;
    if (!dr) return;
    if (dr.kind === 'new') return addBlock(dr.type, { slot, index });
    if (dr.kind === 'field') return addBlock('text', { slot, index }, fieldBlock(dr.key));
    if (dr.kind !== 'move') return;
    change((d) => {
      const from = find(d, dr.id);
      if (!from) return d;
      const without = slotBlocks(d, from.slot).filter((x) => x.id !== dr.id);
      const base = from.slot === slot ? without : [...slotBlocks(d, slot)];
      // Dropping below its own place in the same column shifts everything up by one.
      const at = from.slot === slot && from.index < index ? index - 1 : index;
      const list = [...base];
      list.splice(Math.min(at, list.length), 0, from.block);
      return setSlot(from.slot === slot ? d : setSlot(d, from.slot, without), slot, list);
    }, true);
  };

  const save = async () => {
    setBusy(true);
    try {
      await sigTemplates.update(stored.id, { name: name.trim() || stored.name, description, design, updatedAt: new Date().toISOString() });
      await logAudit(me!.id, 'o365.signature.update', `${tenant.name}: ${name}`);
      setDirty(false);
      toast(t('Modèle enregistré', 'Template saved'));
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  const sections = sectionsOf(design);
  const slotLabel = (s: SigSlot) => {
    const { section, col } = parseSlot(s);
    const i = sections.findIndex((x) => x.id === section);
    const multi = (sections[i]?.columns ?? 1) > 1;
    return `${t('Section', 'Section')} ${i + 1}${multi ? ` · ${t('Colonne', 'Column')} ${col + 1}` : ''}`;
  };
  const visibleSlots = allSlots(design);

  const dropSection = (targetId: string, after: boolean) => {
    const dr = drag.current;
    drag.current = null;
    if (!dr) return;
    if (dr.kind === 'section') {
      const created = newSection(dr.columns);
      change((d) => {
        const list = sectionsOf(d);
        const i = list.findIndex((x) => x.id === targetId);
        const n = [...list];
        n.splice(i < 0 ? n.length : i + (after ? 1 : 0), 0, created);
        return withSections(d, n);
      }, true);
      selectSection(created.id);
    } else if (dr.kind === 'sectionMove') {
      change((d) => {
        const list = sectionsOf(d);
        const moving = list.find((x) => x.id === dr.id);
        if (!moving || dr.id === targetId) return d;
        const rest = list.filter((x) => x.id !== dr.id);
        const j = rest.findIndex((x) => x.id === targetId);
        rest.splice(j < 0 ? rest.length : j + (after ? 1 : 0), 0, moving);
        return withSections(d, rest);
      }, true);
    }
  };

  const secOps: SectionActions = {
    move: (id, dir) =>
      change((d) => {
        const l = sectionsOf(d);
        const i = l.findIndex((x) => x.id === id);
        return i < 0 ? d : withSections(d, moveItem(l, i, i + dir));
      }, true),
    duplicate: (id) => {
      const src = sections.find((x) => x.id === id);
      if (!src) return;
      const copy = newSection(src.columns, src.cols.map((c) => c.map((b) => ({ ...b, id: newId() }) as SigBlock)));
      copy.widths = src.widths;
      change((d) => {
        const l = sectionsOf(d);
        const n = [...l];
        n.splice(l.findIndex((x) => x.id === id) + 1, 0, copy);
        return withSections(d, n);
      }, true);
      selectSection(copy.id);
    },
    remove: (id) => {
      change((d) => {
        const l = sectionsOf(d);
        return l.length < 2 ? d : withSections(d, l.filter((x) => x.id !== id));
      }, true);
      setSecSel(null);
    },
    setColumns: (id, n) => change((d) => withSections(d, sectionsOf(d).map((x) => (x.id === id ? setColumns(x, n) : x))), true),
    resize: (id, col, w, first) =>
      change(
        (d) =>
          withSections(
            d,
            sectionsOf(d).map((x) =>
              x.id === id ? { ...x, widths: Array.from({ length: x.columns - 1 }, (_, j) => (j === col ? Math.min(Math.max(w, 40), 600) : x.widths?.[j] ?? 140)) } : x,
            ),
          ),
        first,
      ),
    add: (n) => addSection(n),
  };
  const dragKind = () => {
    const k = drag.current?.kind;
    return !k ? null : k === 'section' || k === 'sectionMove' ? 'section' : k === 'field' ? 'field' : 'block';
  };
  const label = (ty: SigBlockType) => (lang === 'fr' ? BLOCK_LABELS[ty].fr : BLOCK_LABELS[ty].en);

  const tools: Record<SigBlockType, React.ReactNode> = {
    rich: <Type size={18} />,
    text: <Type size={18} />,
    image: <ImageIcon size={18} />,
    line: <Phone size={18} />,
    social: <Share2 size={18} />,
    divider: <Minus size={18} />,
    spacer: <MoveVertical size={18} />,
    legal: <Scale size={18} />,
  };

  return (
    <div className="sg-studio">
      <header className="sg-top">
        <button className="btn btn-ghost btn-icon" title={t('Retour', 'Back')} onClick={() => nav('/o365/signatures')}>
          <ArrowLeft size={17} />
        </button>
        <input className="sg-name" value={name} aria-label={t('Nom du modèle', 'Template name')} onChange={(e) => (setName(e.target.value), setDirty(true))} />
        <span className="spacer" />
        <select className="select input-sm" value={sampleId} title={t('Aperçu pour', 'Preview for')} onChange={(e) => setSampleId(e.target.value)}>
          <option value="">{t('Exemple (Marie Tremblay)', 'Example (Marie Tremblay)')}</option>
          {[...(users.data ?? [])]
            .filter((u) => u.accountEnabled)
            .sort((a, b) => a.displayName.localeCompare(b.displayName))
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
        </select>
        <button className="btn btn-icon" title={t('Annuler', 'Undo')} onClick={undo} disabled={!past.current.length}>
          <Undo2 size={16} />
        </button>
        <button className="btn btn-icon" title={t('Rétablir', 'Redo')} onClick={redo} disabled={!future.current.length}>
          <Redo2 size={16} />
        </button>
        <button className="btn btn-primary" onClick={save} disabled={busy || !dirty}>
          <Save size={16} /> {t('Enregistrer', 'Save')}
        </button>
      </header>

      <div className="sg-body">
        <nav className="sg-tools" aria-label={t('Éléments', 'Elements')}>
          <div className="sg-tools-h">{t('Contenu', 'Content')}</div>
          {PALETTE.map((ty) => (
            <button
              key={ty}
              type="button"
              className="sg-tool"
              draggable
              title={`${label(ty)} — ${t('cliquer ou glisser', 'click or drag')}`}
              aria-label={label(ty)}
              onDragStart={(e) => {
                drag.current = { kind: 'new', type: ty };
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData('text/plain', ty);
              }}
              onDragEnd={() => (drag.current = null)}
              onClick={() => addBlock(ty)}
            >
              {tools[ty]}
              <span>{label(ty).replace(/ \(.*\)/, '')}</span>
            </button>
          ))}
          <button type="button" className="sg-tool" title={t('Champs de l’annuaire : nom, courriel, téléphone…', 'Directory fields: name, e-mail, phone…')} onClick={() => setTab('data')}>
            <Braces size={18} />
            <span>{t('Champs (nom, courriel…)', 'Fields (name, e-mail…)')}</span>
          </button>
          <div className="sg-tools-h">{t('Sections', 'Sections')}</div>
          {([1, 2, 3] as const).map((n) => (
            <button
              key={n}
              type="button"
              className="sg-tool"
              draggable
              title={t(`Section à ${n} colonne${n > 1 ? 's' : ''} — cliquer ou glisser`, `${n}-column section — click or drag`)}
              onDragStart={(e) => {
                drag.current = { kind: 'section', columns: n };
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData('text/plain', 'section');
              }}
              onDragEnd={() => (drag.current = null)}
              onClick={() => addSection(n)}
            >
              <span className={`sg-glyph g${n}`}>
                {Array.from({ length: n }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
              <span>{t(`${n} colonne${n > 1 ? 's' : ''}`, `${n} column${n > 1 ? 's' : ''}`)}</span>
            </button>
          ))}
        </nav>

        <section className="sg-stage" onClick={(e) => e.target === e.currentTarget && selectBlock(null)}>
          <SignatureCanvas
            design={design}
            profile={profile}
            selectedId={selected}
            selected={sel ? { index: sel.index, count: slotBlocks(design, sel.slot).length } : null}
            onSelect={selectBlock}
            sectionId={secSel}
            onSelectSection={selectSection}
            dragKind={dragKind}
            onDropAt={dropAt}
            onDropSection={dropSection}
            onDragBlock={(bid) => (drag.current = bid && find(design, bid) ? { kind: 'move', slot: find(design, bid)!.slot, id: bid } : null)}
            onDragSection={(sid) => (drag.current = sid ? { kind: 'sectionMove', id: sid } : null)}
            actions={{ move: (dir) => sel && move(sel.block.id, dir), duplicate: () => sel && duplicate(sel.block.id), remove: () => sel && remove(sel.block.id) }}
            sectionActions={secOps}
          />
        </section>

        <aside className="sg-props">
          <div className="sg-tabs" role="tablist">
            {([['sel', t('Sélection', 'Selection')], ['style', t('Style', 'Style')], ['data', t('Données', 'Data')]] as const).map(([k, name]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {name}
              </button>
            ))}
          </div>
          <div className="sg-props-body">
            {tab === 'sel' &&
              (sel ? (
                <div className="stack">
              <div className="row">
                <strong className="sg-title">{label(sel.block.type)}</strong>
                {visibleSlots.length > 1 && (
                  <select
                    className="select input-sm"
                    title={t('Emplacement', 'Placement')}
                    value={sel.slot}
                    onChange={(e) => {
                      const to = e.target.value as SigSlot;
                      change((d) => {
                        const f = find(d, sel.block.id)!;
                        return setSlot(setSlot(d, f.slot, slotBlocks(d, f.slot).filter((x) => x.id !== sel.block.id)), to, [...slotBlocks(d, to), f.block]);
                      }, true);
                    }}
                  >
                    {visibleSlots.map((s) => (
                      <option key={s} value={s}>
                        {slotLabel(s)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <BlockFields block={sel.block} onChange={updateBlock} />
              {sel.block.type !== 'spacer' && sel.block.type !== 'divider' && <CommonOptions block={sel.block} onChange={updateBlock} />}
            </div>
              ) : secSel ? (
                <SectionPanel design={design} id={secSel} actions={secOps} />
              ) : (
                <div className="sg-empty">
                  <strong>{t('Rien de sélectionné', 'Nothing selected')}</strong>
                  <ul>
                    <li>{t('Cliquez sur un texte, une image ou une ligne de la signature pour le modifier.', 'Click a text, picture or line in the signature to edit it.')}</li>
                    <li>{t('Cliquez dans une zone vide ou sur le numéro à gauche pour modifier une section.', 'Click an empty area, or the number on the left, to edit a section.')}</li>
                    <li>{t('Glissez un élément depuis la colonne de gauche vers la signature.', 'Drag an element from the left column onto the signature.')}</li>
                    <li>{t('Onglet « Données » : choisir les champs et d’où ils viennent.', '“Data” tab: pick the fields and where they come from.')}</li>
                  </ul>
                </div>
              ))}
            {tab === 'style' && <StylePanel description={description} design={design} setDescription={(v) => (setDescription(v), setDirty(true))} change={change} />}
            {tab === 'data' && <DataPanel design={design} change={change} profile={profile} onPick={(key) => addBlock('text', undefined, fieldBlock(key))} onDragField={(key) => (drag.current = key ? { kind: 'field', key } : null)} />}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ---------- options every block has ---------- */

function CommonOptions({ block, onChange }: { block: SigBlock; onChange: (b: SigBlock) => void }) {
  const { t } = useI18n();
  const set = (patch: Record<string, unknown>) => onChange({ ...block, ...patch } as SigBlock);
  const align = block.align ?? 'left';
  const A = ({ v, children, title }: { v: SigAlign; children: React.ReactNode; title: string }) => (
    <button type="button" className={`btn btn-sm btn-icon ${align === v ? 'btn-primary' : ''}`} title={title} onClick={() => set({ align: v })}>
      {children}
    </button>
  );
  return (
    <div className="stack sig-common">
      <strong className="small">{t('Options de l’élément', 'Element options')}</strong>
      <div className="row row-wrap">
        <span className="small muted">{t('Alignement', 'Alignment')}</span>
        <A v="left" title={t('À gauche', 'Left')}><AlignLeft size={15} /></A>
        <A v="center" title={t('Centré', 'Centre')}><AlignCenter size={15} /></A>
        <A v="right" title={t('À droite', 'Right')}><AlignRight size={15} /></A>
      </div>
      <label className="row small">
        {t('Espace autour (px)', 'Space around (px)')}
        <input className="input input-sm" style={{ width: 70 }} type="number" min={0} max={60} value={block.space ?? 0} onChange={(e) => set({ space: Number(e.target.value) || 0 })} />
      </label>
      <div className="row small">
        {t('Fond', 'Background')}
        <input type="color" value={block.bg ?? '#ffffff'} onChange={(e) => set({ bg: e.target.value })} />
        {block.bg && (
          <button className="btn btn-sm" onClick={() => set({ bg: undefined })}>
            {t('Aucun', 'None')}
          </button>
        )}
      </div>
    </div>
  );
}

/** A text field with quick buttons to insert directory fields. */
const QUICK: (keyof SigProfile)[] = ['displayName', 'jobTitle', 'mail', 'businessPhone', 'mobilePhone', 'companyName'];
function VarField({ value, onChange, multiline, placeholder }: { value: string; onChange: (v: string) => void; multiline?: boolean; placeholder?: string }) {
  const { t, lang } = useI18n();
  const name = (k: keyof SigProfile) => {
    const v = SIG_VARIABLES.find((x) => x.key === k)!;
    return lang === 'fr' ? v.fr : v.en;
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      {multiline ? (
        <textarea className="textarea" rows={3} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className="input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
      <div className="sg-chips">
        <span className="small muted">{t('Insérer :', 'Insert:')}</span>
        {QUICK.map((k) => (
          <button key={k} type="button" className="sg-chip" onClick={() => onChange(`${value}{{${k}}}`)}>
            {name(k)}
          </button>
        ))}
        <select
          className="select input-sm sg-chip-more"
          value=""
          aria-label={t('Autres champs', 'More fields')}
          onChange={(e) => {
            if (e.target.value) onChange(`${value}{{${e.target.value}}}`);
          }}
        >
          <option value="">{t('Autres…', 'More…')}</option>
          {SIG_VARIABLES.filter((v) => !QUICK.includes(v.key)).map((v) => (
            <option key={v.key} value={v.key}>
              {name(v.key)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

function BlockFields({ block, onChange }: { block: SigBlock; onChange: (b: SigBlock) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const set = (patch: Record<string, unknown>) => onChange({ ...block, ...patch } as SigBlock);

  switch (block.type) {
    case 'rich':
      return <SigRichEditor key={block.id} value={block.html} onChange={(html) => set({ html })} />;
    case 'text':
      return (
        <div className="stack">
          <VarField value={block.text} multiline onChange={(v) => set({ text: v })} />
          <div className="row row-wrap small">
            <label className="row">
              <input type="checkbox" checked={!!block.bold} onChange={(e) => set({ bold: e.target.checked })} /> {t('Gras', 'Bold')}
            </label>
            <label className="row">
              <input type="checkbox" checked={!!block.italic} onChange={(e) => set({ italic: e.target.checked })} /> {t('Italique', 'Italic')}
            </label>
            <label className="row">
              <input type="checkbox" checked={!!block.uppercase} onChange={(e) => set({ uppercase: e.target.checked })} /> {t('Majuscules', 'Uppercase')}
            </label>
            <label className="row">
              {t('Taille', 'Size')}
              <input className="input input-sm" style={{ width: 64 }} type="number" min={8} max={40} value={block.size ?? ''} placeholder="auto" onChange={(e) => set({ size: e.target.value ? Number(e.target.value) : undefined })} />
            </label>
            <label className="row">
              {t('Couleur', 'Colour')}
              <input type="color" value={block.color ?? '#222222'} onChange={(e) => set({ color: e.target.value })} />
            </label>
          </div>
        </div>
      );
    case 'line':
      return (
        <div className="stack">
          <VarField value={block.text} onChange={(v) => set({ text: v })} placeholder="{{mobilePhone}}" />
          <div className="row row-wrap small">
            <label className="row">
              {t('Icône', 'Icon')}
              <select className="select input-sm" value={block.icon} onChange={(e) => set({ icon: e.target.value as SigIcon })}>
                <option value="none">{t('Aucune', 'None')}</option>
                <option value="phone">{t('Téléphone (T)', 'Phone (T)')}</option>
                <option value="mobile">{t('Cellulaire (C)', 'Mobile (C)')}</option>
                <option value="mail">{t('Courriel (E)', 'E-mail (E)')}</option>
                <option value="web">{t('Web (W)', 'Web (W)')}</option>
                <option value="pin">{t('Adresse (A)', 'Address (A)')}</option>
              </select>
            </label>
            <label className="row">
              {t('Lien', 'Link')}
              <select className="select input-sm" value={block.link} onChange={(e) => set({ link: e.target.value as SigLinkKind })}>
                <option value="none">{t('Aucun', 'None')}</option>
                <option value="tel">{t('Appeler', 'Call')}</option>
                <option value="mailto">{t('Écrire', 'E-mail')}</option>
                <option value="url">{t('Page web', 'Web page')}</option>
              </select>
            </label>
            <label className="row">
              <input type="checkbox" checked={!!block.bold} onChange={(e) => set({ bold: e.target.checked })} /> {t('Gras', 'Bold')}
            </label>
          </div>
          <div className="faint small">{t('La ligne disparaît si les champs de l’annuaire sont vides.', 'The line disappears when the directory fields are empty.')}</div>
        </div>
      );
    case 'image':
      return (
        <div className="stack">
          <div className="row row-wrap">
            {block.src ? <img className="sig-thumb" src={block.src} alt="" /> : <span className="faint small">{t('Aucune image', 'No image')}</span>}
            <label className="btn btn-sm">
              <Upload size={14} /> {block.src ? t('Remplacer', 'Replace') : t('Téléverser', 'Upload')}
              <input
                type="file"
                accept="image/png,image/jpeg,image/gif"
                hidden
                disabled={uploading}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  if (f.size > 1.5 * 1024 * 1024) return toast(t('Image trop lourde (1,5 Mo maximum).', 'Image too large (1.5 MB maximum).'), 'err');
                  setUploading(true);
                  try {
                    const { url } = await o365.sigUploadImage(f.name, await readBase64(f));
                    set({ src: url });
                  } catch (err) {
                    toast(errMsg(err), 'err');
                  } finally {
                    setUploading(false);
                  }
                }}
              />
            </label>
            <span className="faint small">PNG, JPEG, GIF · 1,5 Mo</span>
          </div>
          <label className="field">
            <span>{t('Largeur', 'Width')} : {block.width}px</span>
            <input type="range" min={24} max={600} value={block.width} onChange={(e) => set({ width: Number(e.target.value) })} />
          </label>
          <div className="form-grid">
            <label className="field">
              <span>{t('Coins arrondis (px)', 'Rounded corners (px)')}</span>
              <input className="input" type="number" min={0} max={200} value={block.radius ?? 0} onChange={(e) => set({ radius: Number(e.target.value) || 0 })} />
            </label>
            <label className="field">
              <span>{t('Lien au clic (optionnel)', 'Click-through link (optional)')}</span>
              <input className="input" value={block.href ?? ''} placeholder="https://" onChange={(e) => set({ href: e.target.value })} />
            </label>
            <label className="field">
              <span>{t('Texte alternatif', 'Alt text')}</span>
              <input className="input" value={block.alt ?? ''} onChange={(e) => set({ alt: e.target.value })} />
            </label>
            <label className="field">
              <span>{t('Afficher du', 'Show from')}</span>
              <input className="input" type="date" value={block.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} />
            </label>
            <label className="field">
              <span>{t('Jusqu’au', 'Until')}</span>
              <input className="input" type="date" value={block.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} />
            </label>
          </div>
        </div>
      );
    case 'social':
      return (
        <div className="stack">
          {block.items.map((it, i) => (
            <div key={i} className="row">
              <select className="select input-sm" value={it.network} onChange={(e) => set({ items: block.items.map((x, j) => (j === i ? { ...x, network: e.target.value } : x)) })}>
                {SIG_NETWORKS.map((n) => (
                  <option key={n.key} value={n.key}>
                    {n.label}
                  </option>
                ))}
              </select>
              <input className="input" style={{ flex: 1 }} placeholder="https://" value={it.url} onChange={(e) => set({ items: block.items.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => set({ items: block.items.filter((_, j) => j !== i) })}>
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          <div>
            <button className="btn btn-sm" onClick={() => set({ items: [...block.items, { network: 'linkedin', url: '' }] })}>
              <Plus size={14} /> {t('Ajouter un réseau', 'Add a network')}
            </button>
          </div>
        </div>
      );
    case 'divider':
      return (
        <label className="row small">
          {t('Couleur (vide = couleur d’accent)', 'Colour (empty = accent colour)')}
          <input type="color" value={block.color ?? '#0f6cbd'} onChange={(e) => set({ color: e.target.value })} />
        </label>
      );
    case 'spacer':
      return (
        <label className="row small">
          {t('Hauteur (px)', 'Height (px)')}
          <input className="input input-sm" style={{ width: 80 }} type="number" min={2} max={80} value={block.height} onChange={(e) => set({ height: Number(e.target.value) || 8 })} />
        </label>
      );
    case 'legal':
      return <VarField value={block.text} multiline onChange={(v) => set({ text: v })} placeholder={t('Mention de confidentialité…', 'Confidentiality notice…')} />;
  }
}
