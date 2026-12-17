import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, GripVertical, Pencil, Plus, Trash2, X } from 'lucide-react';
import { FoldButton } from '../estimating/components/bits';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Empty, useToast } from '@/components/ui';
import { estOperations, estPresses, workCentres } from '../estimating/stores';
import { ensureCatalogs } from '../estimating/items';
import { machineOf } from '../estimating/machine';
import type { WorkCentre } from '../estimating/types';
import { CENTRE_COLORS, CentreLogo, LookPicker, lookOf } from './centreLook';
import { MachineSheet } from './MachineSheet';
import { SourceTag } from '../estimating/SourceTag';
import { CatalogTransfer } from './CatalogTransfer';

/** The stations the shop starts from (the names of its current system); created on request, never by itself. */
const STARTER_CENTRES = ['Imprimerie', 'Injection', 'Entrepôt / Shipping', 'Studio', 'Contrôle qualité', 'Salle 1 (numismatics)', 'Salle 1 (religieux)', 'Salle 1 (Boîte)', 'Découpe & Lamination'];

type Tab = 'info' | 'equipment' | 'operations';

interface Item {
  key: string;
  label: string;
  /** Second line (family of an operation, machine of an operation…). */
  sub?: string;
  /** Centre the item belongs to now, when it is another one than the one open. */
  elsewhere?: string;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/** Two lists like the shop's station screen: what can be assigned (left) and what the station has (right). */
function DualList({ leftTitle, rightTitle, left, right, onAdd, onRemove, onOpen, disabled, filters }: {
  leftTitle: string;
  rightTitle: string;
  left: Item[];
  right: Item[];
  onAdd: (keys: string[]) => void;
  onRemove: (key: string) => void;
  /** When given, the name of an item opens its sheet. */
  onOpen?: (key: string) => void;
  disabled: boolean;
  filters?: React.ReactNode;
}) {
  const { t } = useI18n();
  const [sel, setSel] = useState<Set<string>>(() => new Set());
  const visible = new Set(left.map((i) => i.key));
  const picked = [...sel].filter((k) => visible.has(k));
  const toggle = (k: string) =>
    setSel((prev) => {
      const next = new Set(prev);
      if (!next.delete(k)) next.add(k);
      return next;
    });
  const add = (keys: string[]) => {
    if (!keys.length || disabled) return;
    onAdd(keys);
    setSel(new Set());
  };

  return (
    <div className="wc-dual">
      <div className="wc-col">
        <div className="wc-col-head">
          <h4>{leftTitle}</h4>
          {!disabled && left.length > 0 && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSel(picked.length === left.length ? new Set() : new Set(left.map((i) => i.key)))}>
              {picked.length === left.length ? t('Désélectionner', 'Deselect') : t('Tout sélectionner', 'Select all')}
            </button>
          )}
        </div>
        {filters}
        <div className="wc-box" role="listbox" aria-multiselectable="true" aria-label={leftTitle}>
          {left.map((i) => (
            <div
              key={i.key}
              role="option"
              aria-selected={sel.has(i.key)}
              tabIndex={0}
              className={`wc-row ${sel.has(i.key) ? 'sel' : ''}`}
              onClick={() => toggle(i.key)}
              onDoubleClick={() => add([i.key])}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  toggle(i.key);
                }
              }}
            >
              <span className="wc-txt">
                {onOpen ? (
                  <button type="button" className="wc-link" onClick={(e) => { e.stopPropagation(); onOpen(i.key); }} onDoubleClick={(e) => e.stopPropagation()}>{i.label}</button>
                ) : (
                  i.label
                )}
                {i.sub && <small>{i.sub}</small>}
              </span>
              {i.elsewhere && <span className="badge" title={t('Elle change de centre si tu l’assignes ici', 'It moves here from that centre')}>{i.elsewhere}</span>}
            </div>
          ))}
          {left.length === 0 && <p className="faint small wc-none">{t('Rien à assigner.', 'Nothing to assign.')}</p>}
        </div>
      </div>
      <div className="wc-mid">
        <button type="button" className="btn btn-icon" disabled={disabled || picked.length === 0} onClick={() => add(picked)} aria-label={t('Assigner la sélection à ce centre', 'Assign the selection to this centre')} title={t('Assigner la sélection', 'Assign the selection')}>
          <ChevronRight size={20} />
        </button>
        {picked.length > 0 && <span className="faint small">{picked.length}</span>}
      </div>
      <div className="wc-col">
        <div className="wc-col-head">
          <h4>{rightTitle}</h4>
          <span className="faint small">{right.length}</span>
        </div>
        <div className="wc-box" role="list" aria-label={rightTitle}>
          {right.map((i) => (
            <div key={i.key} role="listitem" className="wc-row">
              <span className="wc-txt">
                {onOpen ? (
                  <button type="button" className="wc-link" onClick={(e) => { e.stopPropagation(); onOpen(i.key); }} onDoubleClick={(e) => e.stopPropagation()}>{i.label}</button>
                ) : (
                  i.label
                )}
                {i.sub && <small>{i.sub}</small>}
              </span>
              {!disabled && (
                <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => onRemove(i.key)} aria-label={`${t('Retirer', 'Remove')} — ${i.label}`}>
                  <X size={15} />
                </button>
              )}
            </div>
          ))}
          {right.length === 0 && <p className="faint small wc-none">{t('Rien d’assigné.', 'Nothing assigned.')}</p>}
        </div>
      </div>
    </div>
  );
}

/**
 * Work centres (stations): a list on the left, and for the centre open its information, its machines and its operations.
 * Moving a machine to a centre takes it out of its old centre, and its operations with it.
 */
export function WorkCentresTab() {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows: centres, loading } = useCollection(workCentres);
  const { rows: ops } = useCollection(estOperations);
  const { rows: presses } = useCollection(estPresses);
  const [openId, setOpenId] = useState('');
  const [tab, setTab] = useState<Tab>('info');
  const [q, setQ] = useState('');
  const [family, setFamily] = useState('');
  const [newMachine, setNewMachine] = useState('');
  /** Machine whose sheet (information and set-up) is open. */
  const [machineOpen, setMachineOpen] = useState<string | null>(null);
  const manage = can('estimating.catalog') || can('estimating.edit');

  useEffect(() => {
    ensureCatalogs().catch(() => {});
  }, []);

  const sorted = useMemo(() => [...centres].sort((a, b) => byName(a.name, b.name)), [centres]);
  const centre = sorted.find((c) => c.id === openId) ?? sorted[0];

  const opCentre = useMemo(() => {
    const m = new Map<string, WorkCentre>();
    for (const c of centres) for (const id of c.operationIds) m.set(id, c);
    return m;
  }, [centres]);
  const machineCentre = useMemo(() => {
    const m = new Map<string, WorkCentre>();
    for (const c of centres) for (const e of c.equipment) m.set(e, c);
    return m;
  }, [centres]);
  /** Every machine the shop knows: the ones the operations name, the presses, and the ones typed in a centre. */
  const machines = useMemo(() => {
    const set = new Set<string>();
    for (const o of ops) {
      const m = machineOf(o);
      if (m) set.add(m);
    }
    for (const p of presses) set.add(p.name);
    for (const c of centres) for (const e of c.equipment) set.add(e);
    return [...set].sort(byName);
  }, [ops, presses, centres]);
  const opsOfMachine = (name: string) => ops.filter((o) => machineOf(o) === name).map((o) => o.id);
  const families = useMemo(() => [...new Set(ops.map((o) => o.family))].sort(byName), [ops]);
  const unassigned = ops.filter((o) => !opCentre.has(o.id)).length;

  /** Writes only the centres whose lists change. */
  const apply = async (next: WorkCentre[]) => {
    const old = new Map(centres.map((c) => [c.id, c]));
    await Promise.all(
      next
        .filter((c) => {
          const o = old.get(c.id);
          return !o || JSON.stringify([o.equipment, o.operationIds]) !== JSON.stringify([c.equipment, c.operationIds]);
        })
        .map((c) => workCentres.update(c.id, { equipment: c.equipment, operationIds: c.operationIds })),
    );
  };
  const uniq = (xs: string[]) => [...new Set(xs)];

  const assignMachines = async (names: string[], targetId = centre?.id) => {
    const target = centres.find((c) => c.id === targetId);
    if (!target) return;
    const movedOps = names.flatMap(opsOfMachine);
    await apply(
      centres.map((c) =>
        c.id === target.id
          ? { ...c, equipment: uniq([...c.equipment, ...names]), operationIds: uniq([...c.operationIds, ...movedOps]) }
          : { ...c, equipment: c.equipment.filter((e) => !names.includes(e)), operationIds: c.operationIds.filter((id) => !movedOps.includes(id)) },
      ),
    );
    toast(t(`${names.length} machine(s) assignée(s) à « ${target.name} »${movedOps.length ? `, avec ${movedOps.length} opération(s)` : ''}.`, `${names.length} machine(s) assigned to "${target.name}"${movedOps.length ? `, with ${movedOps.length} operation(s)` : ''}.`));
  };
  /** Takes a machine (and its operations) out of whichever centre has it. */
  const unassignMachine = async (name: string) => {
    const gone = opsOfMachine(name);
    await apply(centres.map((c) => (c.equipment.includes(name) ? { ...c, equipment: c.equipment.filter((e) => e !== name), operationIds: c.operationIds.filter((id) => !gone.includes(id)) } : c)));
  };
  const removeMachine = async (name: string) => {
    if (!centre) return;
    const gone = opsOfMachine(name);
    await apply(centres.map((c) => (c.id === centre.id ? { ...c, equipment: c.equipment.filter((e) => e !== name), operationIds: c.operationIds.filter((id) => !gone.includes(id)) } : c)));
  };
  const assignOps = async (ids: string[]) => {
    if (!centre) return;
    await apply(centres.map((c) => (c.id === centre.id ? { ...c, operationIds: uniq([...c.operationIds, ...ids]) } : { ...c, operationIds: c.operationIds.filter((id) => !ids.includes(id)) })));
    toast(t(`${ids.length} opération(s) assignée(s) à « ${centre.name} ».`, `${ids.length} operation(s) assigned to "${centre.name}".`));
  };
  const removeOp = async (id: string) => {
    if (!centre) return;
    await apply(centres.map((c) => (c.id === centre.id ? { ...c, operationIds: c.operationIds.filter((x) => x !== id) } : c)));
  };

  const add = async () => {
    const id = uid('wc_');
    const used = new Set(centres.map((c) => lookOf(c).color));
    const color = CENTRE_COLORS.find((c) => !used.has(c)) ?? lookOf({ id, name: '' }).color;
    const row: WorkCentre = { id, name: t('Nouveau centre', 'New centre'), active: true, icon: 'cog', color, equipment: [], operationIds: [] };
    await workCentres.insert(row);
    setOpenId(row.id);
    setTab('info');
  };
  const createStarters = async () => {
    for (const name of STARTER_CENTRES) {
      const id = uid('wc_');
      const look = lookOf({ id, name });
      await workCentres.insert({ id, name, active: true, icon: look.icon, color: look.color, equipment: [], operationIds: [] });
    }
    toast(t('Centres de départ créés.', 'Starting centres created.'));
  };
  const rename = async (c: WorkCentre, patch: Partial<WorkCentre>) => {
    await workCentres.update(c.id, patch);
    toast(t('Enregistré', 'Saved'));
  };
  const remove = async (c: WorkCentre) => {
    if (!window.confirm(t(`Supprimer le centre « ${c.name} » ? Ses machines et opérations redeviennent sans centre.`, `Delete the centre "${c.name}"? Its machines and operations become unassigned.`))) return;
    await workCentres.remove(c.id);
    setOpenId('');
    toast(t('Supprimé', 'Deleted'));
  };

  if (!centres.length) {
    return (
      <div className="card">
        <div className="ct-bar"><SourceTag kind="portal" /> <CatalogTransfer /></div>
        <Empty icon={null} title={loading ? t('Chargement…', 'Loading…') : t('Aucun centre de travail', 'No work centre')} />
        {!loading && manage && (
          <div className="wc-start">
            <p className="faint small">{t(`Crée les ${STARTER_CENTRES.length} centres de départ (${STARTER_CENTRES.slice(0, 3).join(', ')}…), puis assigne-leur les machines et les opérations.`, `Create the ${STARTER_CENTRES.length} starting centres, then assign machines and operations to them.`)}</p>
            <button className="btn btn-primary" onClick={createStarters}>{t('Créer les centres de départ', 'Create the starting centres')}</button>
            <button className="btn" onClick={add}><Plus size={16} /> {t('Ajouter un centre', 'Add a centre')}</button>
          </div>
        )}
      </div>
    );
  }

  const s = q.trim().toLowerCase();
  const tabs: { id: Tab; label: string }[] = [
    { id: 'info', label: t('Informations', 'Information') },
    { id: 'equipment', label: t('Équipements', 'Equipment') },
    { id: 'operations', label: t('Opérations', 'Operations') },
  ];

  return (
    <>
    <div className="ct-bar"><CatalogTransfer /></div>
    <div className="card wc">
      <aside className="wc-side">
        <div className="wc-side-head">
          <strong>{t('Centres de travail', 'Work centres')}</strong>
          {manage && (
            <button className="btn btn-sm btn-primary" onClick={add}>
              <Plus size={14} /> {t('Ajouter', 'Add')}
            </button>
          )}
        </div>
        <ul className="wc-list">
          {sorted.map((c) => (
            <li key={c.id}>
              <button type="button" className={`wc-item ${c.id === centre?.id ? 'on' : ''} ${c.active === false ? 'off' : ''}`} aria-current={c.id === centre?.id} onClick={() => { setOpenId(c.id); setQ(''); setFamily(''); }}>
                <span className="wc-item-name"><CentreLogo centre={c} size={13} />{c.name}</span>
                <span className="faint small">{c.equipment.length} / {c.operationIds.length}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="faint small">
          {t('Machines / opérations', 'Machines / operations')}
          {unassigned > 0 && <> · {t(`${unassigned} opération(s) sans centre`, `${unassigned} operation(s) without a centre`)}</>}
        </p>
      </aside>

      {centre && (
        <section className="wc-main" key={centre.id}>
          <div role="tablist" className="tabs">
            {tabs.map((x) => (
              <button key={x.id} role="tab" aria-selected={tab === x.id} className={`tab ${tab === x.id ? 'active' : ''}`} onClick={() => setTab(x.id)}>
                {x.label}
                {x.id === 'equipment' && <span className="faint small" style={{ marginLeft: 6 }}>{centre.equipment.length}</span>}
                {x.id === 'operations' && <span className="faint small" style={{ marginLeft: 6 }}>{centre.operationIds.length}</span>}
              </button>
            ))}
          </div>

          {tab === 'info' && (
            <div className="wc-info">
              <label className="wc-f">
                <span>{t('Nom du centre', 'Centre name')}</span>
                <input className="input" defaultValue={centre.name} disabled={!manage} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== centre.name && void rename(centre, { name: e.target.value.trim() })} />
              </label>
              <div className="wc-f">
                <span>{t('Logo et couleur', 'Logo and color')}</span>
                {manage ? <LookPicker centre={centre} onChange={(p) => void rename(centre, p)} /> : <CentreLogo centre={centre} />}
              </div>
              <label className="wc-f">
                <span>{t('Description', 'Description')}</span>
                <textarea className="input" rows={3} defaultValue={centre.description ?? ''} disabled={!manage} onBlur={(e) => e.target.value !== (centre.description ?? '') && void rename(centre, { description: e.target.value })} />
              </label>
              <label className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={centre.active !== false} disabled={!manage} onChange={(e) => void rename(centre, { active: e.target.checked })} /> {t('Actif', 'Active')}
              </label>
              {manage && (
                <div>
                  <button className="btn" onClick={() => remove(centre)}>
                    <Trash2 size={15} /> {t('Supprimer ce centre', 'Delete this centre')}
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'equipment' && (
            <>
              {manage && (
                <form
                  className="row"
                  style={{ gap: 8 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = newMachine.trim();
                    if (!n) return;
                    setNewMachine('');
                    void assignMachines([n]);
                  }}
                >
                  <input className="input" style={{ maxWidth: 320 }} placeholder={t('Ajouter une machine qui n’est pas dans la liste…', 'Add a machine that is not in the list…')} value={newMachine} onChange={(e) => setNewMachine(e.target.value)} />
                  <button className="btn" type="submit" disabled={!newMachine.trim()}>{t('Ajouter à ce centre', 'Add to this centre')}</button>
                </form>
              )}
              <DualList
                leftTitle={t('Machines disponibles', 'Available machines')}
                rightTitle={t('Assignées à ce centre', 'Assigned to this centre')}
                disabled={!manage}
                left={machines.filter((m) => !centre.equipment.includes(m)).map((m) => ({ key: m, label: m, sub: opsOfMachine(m).length ? t(`${opsOfMachine(m).length} opération(s)`, `${opsOfMachine(m).length} operation(s)`) : undefined, elsewhere: machineCentre.get(m)?.name }))}
                right={centre.equipment.slice().sort(byName).map((m) => ({ key: m, label: m, sub: opsOfMachine(m).length ? t(`${opsOfMachine(m).length} opération(s)`, `${opsOfMachine(m).length} operation(s)`) : undefined }))}
                onAdd={(keys) => void assignMachines(keys)}
                onRemove={(k) => void removeMachine(k)}
                onOpen={setMachineOpen}
              />
              <p className="faint small">{t('Assigner une machine à ce centre la retire de son ancien centre, avec ses opérations.', 'Assigning a machine here takes it out of its old centre, with its operations.')}</p>
            </>
          )}

          {tab === 'operations' && (
            <DualList
              leftTitle={t('Disponibles', 'Available')}
              rightTitle={t('Attribuées à ce centre', 'Assigned to this centre')}
              disabled={!manage}
              filters={
                <div className="row" style={{ gap: 8 }}>
                  <input className="input" placeholder={t('Rechercher…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
                  <select className="input" style={{ maxWidth: 190 }} value={family} onChange={(e) => setFamily(e.target.value)} aria-label={t('Famille', 'Family')}>
                    <option value="">{t('Toutes les familles', 'All families')}</option>
                    {families.map((f) => <option key={f}>{f}</option>)}
                  </select>
                </div>
              }
              left={ops
                .filter((o) => !centre.operationIds.includes(o.id) && (!family || o.family === family) && (!s || `${o.name} ${o.family} ${machineOf(o)}`.toLowerCase().includes(s)))
                .sort((a, b) => byName(a.family, b.family) || byName(a.name, b.name))
                .map((o) => ({ key: o.id, label: o.name, sub: [o.family, machineOf(o)].filter(Boolean).join(' · '), elsewhere: opCentre.get(o.id)?.name }))}
              right={ops
                .filter((o) => centre.operationIds.includes(o.id))
                .sort((a, b) => byName(a.name, b.name))
                .map((o) => ({ key: o.id, label: o.name, sub: [o.family, machineOf(o)].filter(Boolean).join(' · ') }))}
              onAdd={(keys) => void assignOps(keys)}
              onRemove={(k) => void removeOp(k)}
            />
          )}
        </section>
      )}
    </div>
    <Bubbles
      centres={sorted}
      machines={machines}
      machineCentre={machineCentre}
      opCount={(m) => opsOfMachine(m).length}
      manage={manage}
      onRename={(c, patch) => void rename(c, patch)}
      onInspect={setMachineOpen}
      onMove={(name, targetId) => void (targetId ? assignMachines([name], targetId) : unassignMachine(name))}
      onOpen={(id) => { setOpenId(id); setTab('equipment'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
    />
    <MachineSheet machine={machineOpen} centre={machineOpen ? machineCentre.get(machineOpen) : undefined} ops={ops} press={machineOpen ? presses.find((p) => p.name === machineOpen) : undefined} manage={manage} onClose={() => setMachineOpen(null)} />
    </>
  );
}

/** The shop floor as cards, like the hand sketch: one colored card per work centre, machines are chips to drag from card to card. */
function Bubbles({ centres, machines, machineCentre, opCount, manage, onMove, onOpen, onRename, onInspect }: {
  centres: WorkCentre[];
  machines: string[];
  machineCentre: Map<string, WorkCentre>;
  opCount: (machine: string) => number;
  manage: boolean;
  onMove: (machine: string, targetId: string | null) => void;
  onOpen: (centreId: string) => void;
  onRename: (centre: WorkCentre, patch: Partial<WorkCentre>) => void;
  /** A click on a machine chip: open its sheet. */
  onInspect: (machine: string) => void;
}) {
  const { t } = useI18n();
  const [folded, setFolded] = useState(false);
  /** Card (centre id, or "tray" for the unassigned machines) the chip is held over. */
  const [over, setOver] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  /** Card whose name is being typed, and the card whose logo picker is open. */
  const [editing, setEditing] = useState<string | null>(null);
  const [styling, setStyling] = useState<string | null>(null);
  const free = machines.filter((m) => !machineCentre.has(m));

  const dropProps = (target: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!manage || !drag) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setOver(target ?? 'tray');
    },
    onDragLeave: () => setOver((o) => (o === (target ?? 'tray') ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const name = e.dataTransfer.getData('text/plain') || drag;
      setOver(null);
      setDrag(null);
      if (!name || !manage) return;
      // a chip dropped where it already is changes nothing
      if ((machineCentre.get(name)?.id ?? null) === target) return;
      onMove(name, target);
    },
  });
  const chip = (m: string) => (
    <span
      key={m}
      className={`wc-chip ${drag === m ? 'drag' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => onInspect(m)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onInspect(m);
        }
      }}
      draggable={manage}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', m);
        e.dataTransfer.effectAllowed = 'move';
        setDrag(m);
      }}
      onDragEnd={() => {
        setDrag(null);
        setOver(null);
      }}
      title={t('Clique pour voir l’information et le setup', 'Click to see the information and set-up') + (opCount(m) ? ` · ${t(`${opCount(m)} opération(s) suivent la machine`, `${opCount(m)} operation(s) follow the machine`)}` : '')}
    >
      {manage && <GripVertical size={13} aria-hidden="true" />}
      {m}
      {opCount(m) > 0 && <small>{opCount(m)}</small>}
    </span>
  );
  const saveName = (c: WorkCentre, value: string) => {
    setEditing(null);
    const v = value.trim();
    if (v && v !== c.name) onRename(c, { name: v });
  };

  return (
    <section className="card wc-bubbles" aria-label={t('Vue en cartes des centres de travail', 'Work centre cards')}>
      <div className="card-head">
        <FoldButton collapsed={folded} onClick={() => setFolded(!folded)} controls="wc-bubbles-body" label={t('Vue des centres', 'Centres view')} />
        <strong style={{ cursor: 'pointer' }} onClick={() => setFolded(!folded)}>{t('Glisse chaque équipement dans son centre de travail', 'Drag each machine into its work centre')}</strong>
        <span className="spacer" />
        <span className="faint small">{machines.length - free.length} / {machines.length} {t('machines placées', 'machines placed')}</span>
      </div>
      <div id="wc-bubbles-body" style={folded ? { display: 'none' } : undefined}>
        <div className={`wc-tray ${over === 'tray' ? 'is-over' : ''}`} {...dropProps(null)}>
          <span className="wc-tray-title">{t('Machines sans centre', 'Machines without a centre')} <b>{free.length}</b></span>
          <div className="wc-chips">{free.map(chip)}{free.length === 0 && <span className="faint small">{t('Toutes les machines sont placées.', 'Every machine is placed.')}</span>}</div>
        </div>
        <div className="wc-bubble-grid">
          {centres.map((c) => (
            <article key={c.id} className={`wc-bubble ${over === c.id ? 'is-over' : ''} ${c.active === false ? 'off' : ''}`} style={{ ['--wc' as string]: lookOf(c).color }} {...dropProps(c.id)}>
              <header className="wc-bubble-head">
                {manage ? (
                  <button type="button" className="wc-logo-btn" onClick={() => setStyling(styling === c.id ? null : c.id)} aria-expanded={styling === c.id} aria-label={t('Changer le logo et la couleur', 'Change the logo and color')} title={t('Changer le logo et la couleur', 'Change the logo and color')}>
                    <CentreLogo centre={c} />
                  </button>
                ) : (
                  <CentreLogo centre={c} />
                )}
                {editing === c.id ? (
                  <input
                    className="input wc-bubble-input"
                    autoFocus
                    defaultValue={c.name}
                    aria-label={t('Nom du centre', 'Centre name')}
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => saveName(c, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveName(c, e.currentTarget.value);
                      if (e.key === 'Escape') setEditing(null);
                    }}
                  />
                ) : (
                  <h4 className="wc-bubble-name" onDoubleClick={() => manage && setEditing(c.id)}>{c.name}</h4>
                )}
                {manage && editing !== c.id && (
                  <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setEditing(c.id)} aria-label={t('Renommer', 'Rename')} title={t('Renommer', 'Rename')}>
                    <Pencil size={14} />
                  </button>
                )}
                {editing === c.id && (
                  <button type="button" className="btn btn-ghost btn-icon btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={() => setEditing(null)} aria-label={t('Terminer', 'Done')}>
                    <Check size={15} />
                  </button>
                )}
                <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => onOpen(c.id)} aria-label={t('Ouvrir ce centre', 'Open this centre')} title={t('Ouvrir ce centre', 'Open this centre')}>
                  <ChevronRight size={16} />
                </button>
              </header>
              {styling === c.id && manage && <LookPicker centre={c} onChange={(p) => onRename(c, p)} />}
              <div className="wc-chips">{[...c.equipment].sort(byName).map(chip)}</div>
              {c.equipment.length === 0 && <span className="faint small wc-bubble-empty">{t('Dépose des machines ici', 'Drop machines here')}</span>}
              <footer className="wc-bubble-foot faint small">
                {c.equipment.length} {t('machine(s)', 'machine(s)')} · {c.operationIds.length} {t('opération(s)', 'operation(s)')}
              </footer>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
