import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, Reorder, useDragControls } from 'framer-motion';
import { ChevronDown, GripVertical } from 'lucide-react';
import { useI18n } from '@/i18n';
import type { ModuleDef, NavItem } from '@/modules/types';

interface Props {
  modules: ModuleDef[];
  currentId?: string;
  collapsed: boolean;
  isOpen: (id: string) => boolean;
  setOpen: (id: string, open: boolean) => void;
  onModuleClick: (e: MouseEvent, m: ModuleDef) => void;
  can: (p: string) => boolean;
  /** Modules shown at the end of this one's submenu. */
  childrenOf: (id: string) => ModuleDef[];
  /** Called once a drag ends with the new module order. */
  onReorder: (ids: string[]) => void;
  /** Show the drag handles (menu administrators only). */
  reorderable?: boolean;
}

const subPath = (m: ModuleDef, path: string) => `${m.path}${path ? '/' + path : ''}`;

/** Sidebar module list — each user can drag modules (by the grip) into their preferred order. */
export function SideModules({ modules, currentId, collapsed, isOpen, setOpen, onModuleClick, can, childrenOf, onReorder, reorderable = false }: Props) {
  const incoming = modules.map((m) => m.id).join();
  const [order, setOrder] = useState(() => modules.map((m) => m.id));
  useEffect(() => setOrder(modules.map((m) => m.id)), [incoming]); // eslint-disable-line react-hooks/exhaustive-deps

  // Latest order for the drag-end callback (state updates during the drag).
  const orderRef = useRef(order);
  orderRef.current = order;

  const byId = new Map(modules.map((m) => [m.id, m]));
  return (
    <Reorder.Group axis="y" values={order} onReorder={setOrder} className="side-modules" as="div">
      {order.map((id) => {
        const m = byId.get(id);
        return m ? (
          <SideModule
            key={id}
            m={m}
            active={currentId === id}
            open={isOpen(id) && !collapsed}
            collapsed={collapsed}
            onToggle={() => setOpen(id, !isOpen(id))}
            onModuleClick={onModuleClick}
            can={can}
            subModules={childrenOf(id)}
            onDragEnd={() => onReorder(orderRef.current)}
            reorderable={reorderable}
          />
        ) : null;
      })}
    </Reorder.Group>
  );
}

/** A module's submenu; items with children render as an indented section. */
function SubLinks({ m, items, can, parent, depth = 0 }: { m: ModuleDef; items: NavItem[]; can: (p: string) => boolean; parent?: string; depth?: number }) {
  const { t } = useI18n();
  return (
    <>
      {items
        .filter((n) => !n.permission || can(n.permission))
        .map((n) => {
          const SubIcon = n.icon;
          // A section header stays highlighted anywhere in the section; its landing item (same path) matches exactly.
          // A sibling under the same path (kpi → kpi/indicators) means this link is a landing page: match it exactly.
          const end =
            !n.children && (!n.path || n.path === 'new' || n.path === parent || items.some((o) => o !== n && o.path.startsWith(n.path + '/')));
          const link = (
            <NavLink
              to={subPath(m, n.path)}
              end={end}
              className={`side-sublink ${n.children ? 'side-section' : ''}`}
              style={depth ? { paddingLeft: 10 + depth * 18 } : undefined}
              draggable={false}
            >
              <SubIcon size={15} />
              {t(n.label)}
            </NavLink>
          );
          return n.children ? (
            <SubSection key={n.path + '/'} id={`${m.id}:${n.path}`} path={subPath(m, n.path)} header={link}>
              <SubLinks m={m} items={n.children} can={can} parent={n.path} depth={depth + 1} />
            </SubSection>
          ) : (
            <div key={n.path}>{link}</div>
          );
        })}
    </>
  );
}

const SECTIONS_KEY = 'imago:nav:subsections';

function readState(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/** Collapsible nested section: folded at first, unless the current page is inside it; the choice is remembered. */
function SubSection({ id, path, header, children }: { id: string; path: string; header: ReactNode; children: ReactNode }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const inside = pathname === path || pathname.startsWith(path + '/');
  const [open, setOpen] = useState(() => readState()[id] ?? inside);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(SECTIONS_KEY, JSON.stringify({ ...readState(), [id]: next }));
    } catch {
      /* storage unavailable: keep the state for this session only */
    }
  };
  return (
    <div className={`side-subsection ${open ? 'open' : ''}`} data-nav={id}>
      <div className="side-subsection-row">
        {header}
        <button className="side-toggle side-subsection-toggle" onClick={toggle} aria-expanded={open} aria-label={open ? t('Réduire la section', 'Collapse section') : t('Développer la section', 'Expand section')}>
          <ChevronDown size={14} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            style={{ overflow: 'hidden' }}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SideModule({
  m, active, open, collapsed, onToggle, onModuleClick, can, subModules, onDragEnd, reorderable,
}: {
  m: ModuleDef;
  active: boolean;
  open: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onModuleClick: (e: MouseEvent, m: ModuleDef) => void;
  can: (p: string) => boolean;
  subModules: ModuleDef[];
  onDragEnd: () => void;
  reorderable: boolean;
}) {
  const { t } = useI18n();
  const controls = useDragControls();
  const Icon = m.icon;
  const flat = !!m.flat;
  const label = flat ? (m.nav[0]?.label ?? m.name) : m.name;
  return (
    <Reorder.Item
      value={m.id}
      data-module={m.id}
      as="div"
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      className={`side-module ${open ? 'open' : ''}`}
      style={{ ['--m' as string]: m.accent }}
      whileDrag={{ scale: 1.03, zIndex: 5, boxShadow: '0 10px 30px rgba(0,0,0,.45)' }}
    >
      <div className="side-row">
        {!collapsed && reorderable && (
          <span
            className="side-grip"
            onPointerDown={(e) => {
              e.preventDefault();
              controls.start(e);
            }}
            title={t('Glisser pour réordonner', 'Drag to reorder')}
            aria-hidden="true"
          >
            <GripVertical size={14} />
          </span>
        )}
        <NavLink to={m.path} end={flat} className={`side-link ${active ? 'active' : ''}`} title={t(label)} onClick={flat ? undefined : (e) => onModuleClick(e, m)} draggable={false}>
          <span className="side-icon">
            <Icon size={18} />
          </span>
          <span className="side-text">{t(label)}</span>
        </NavLink>
        {!collapsed && !flat && (
          <button className="side-toggle" onClick={onToggle} aria-expanded={open} aria-label={open ? t('Fermer le menu', 'Close menu') : t('Ouvrir le menu', 'Open menu')}>
            <ChevronDown size={15} />
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && !flat && (
          <motion.div
            className="side-sub"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
          >
            <SubLinks m={m} items={m.nav} can={can} />
            {subModules.map((c) => (
              <NavLink key={c.id} to={c.path} className="side-sublink" data-module={c.id} draggable={false}>
                <c.icon size={15} />
                {t(c.name)}
              </NavLink>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </Reorder.Item>
  );
}
