import { useEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { NavLink, Route, Routes, useLocation, Navigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Home as HomeIcon, UserRound, PanelLeftClose, PanelLeftOpen, Moon, Sun, LogOut, Menu, ChevronDown, ZoomIn, ZoomOut } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { COMPLIANCE_SEGMENT } from '@/modules/compliance';
import { canAccessModule, flatNav, modules, moduleForPath, HOME_ACCENT } from '@/modules/registry';
import type { ModuleDef } from '@/modules/types';
import { BrandLogo, BrandWordmark } from '@/branding/BrandLogo';
import { RequirePermission } from '@/components/ui';
import { Avatar } from '@/modules/admin/pages/Users';
import { Home } from '@/pages/Home';
import { ProfilePage } from '@/pages/Profile';
import { WingTransition } from './WingTransition';
import { SideModules } from './SideModules';
import { HowItWorks } from '@/assistant/HowItWorks';
import { BusyIndicator } from '@/components/BusyIndicator';
import { FloatingHelper } from '@/assistant/FloatingHelper';
import { childModules, pinnedBottomModules, pinnedTopModules, resolveSections, saveMenuLayout, useMenuLayout } from './menuLayout';
import { applyTheme, useTheme } from './theme';
import { TaskProvider } from '@/modules/tasks/TaskProvider';
import { TaskTopBar } from '@/modules/tasks/TopBar';
import './shell.css';

/** Sidebar width (px): standard = the Pubco logo (156 px) and its margins; the range the drag handle allows. */
const SIDE_DEFAULT = 196;
const SIDE_MIN = 180;
const SIDE_MAX = 380;
const SIDE_KEY = 'imago:nav:w';
const clampSide = (w: number) => Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w)));
const subPath = (m: ModuleDef, path: string) => `${m.path}${path ? '/' + path : ''}`;

export function AppShell() {
  const { t, lang, setLang } = useI18n();
  const { user, can, updatePrefs } = useAuth();
  const location = useLocation();
  const current = moduleForPath(location.pathname);
  const moduleKey = current?.id ?? 'home';
  const accent = current?.accent ?? HOME_ACCENT;
  // Windows open in the page body (outside the shell): give them the module's colour too, not the default red.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-soft', `color-mix(in srgb, ${accent} 14%, transparent)`);
    return () => {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-soft');
    };
  }, [accent]);
  // Full-screen modules (e.g. IT support's embedded site): no top bar, and the sidebar becomes a thin bar on top.
  const topNav = current?.chrome === 'topnav';
  const ModuleActions = current?.topbarActions;
  const collapsed = !!user?.prefs?.sidebarCollapsed;
  // Width of the open sidebar, set by dragging its right edge (kept on this computer); double-click goes back to the standard width.
  const [sideW, setSideW] = useState(() => clampSide(Number(localStorage.getItem(SIDE_KEY)) || SIDE_DEFAULT));
  const [resizing, setResizing] = useState(false);
  const setWidth = (w: number) => {
    const v = clampSide(w);
    setSideW(v);
    localStorage.setItem(SIDE_KEY, String(v));
  };
  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    setResizing(true);
    const left = el.parentElement?.getBoundingClientRect().left ?? 0;
    const move = (ev: PointerEvent) => setWidth(ev.clientX - left);
    const up = () => { setResizing(false); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme, toggle: toggleTheme } = useTheme();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Sidebar: the organisation's menu (sections, order, names) set by an administrator in Administration → Menu.
  const { layout } = useMenuLayout();
  const sections = [
    { id: 'pinned-top', label: null, moduleIds: [] as string[], modules: pinnedTopModules(can) },
    ...resolveSections(layout, can),
    // Support TI: always last, never in the editable menu.
    { id: 'pinned-bottom', label: null, moduleIds: [] as string[], modules: pinnedBottomModules(can) },
  ].filter((s) => s.modules.length);
  const sidebarModules = sections.flatMap((s) => s.modules);
  // The menu entry of the open page: a module shown inside another's submenu lights up that one.
  const menuId = current?.parent && sidebarModules.some((m) => m.id === current.parent) ? current.parent : current?.id;
  const canEditMenu = can('admin.menu');
  const currentName = current ? (layout.names[current.id] ?? current.name) : null;
  // Sections start folded, except the one holding the current module; what a person opens or closes is
  // remembered in this browser.
  const [groupState, setGroupState] = useState<Record<string, boolean>>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('imago:nav:groups') ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const groupOpen = (id: string, hasCurrent: boolean) => groupState[id] ?? hasCurrent;
  const toggleGroup = (id: string, hasCurrent: boolean) =>
    setGroupState((prev) => {
      const next = { ...prev, [id]: !(prev[id] ?? hasCurrent) };
      try {
        localStorage.setItem('imago:nav:groups', JSON.stringify(next));
      } catch {
        /* storage unavailable: this session only */
      }
      return next;
    });

  /* ----- module menus: open on entering a module, close on leaving it (accordion) ----- */
  // `manual` holds explicit toggles made while inside the current module; it resets on every module change.
  const [manual, setManual] = useState<Record<string, boolean>>({});
  useEffect(() => setManual({}), [moduleKey]);
  const isOpen = (id: string) => manual[id] ?? menuId === id;
  const setOpen = (id: string, open: boolean) => setManual((m) => ({ ...m, [id]: open }));
  const onModuleClick = (e: MouseEvent, m: ModuleDef) => {
    if (current?.id === m.id) {
      // Already in this module: the header only opens/closes its menu.
      e.preventDefault();
      setOpen(m.id, !isOpen(m.id));
    }
    // Otherwise navigation happens; the new module opens and the previous one closes automatically.
  };

  useEffect(() => {
    if (user?.prefs?.theme) applyTheme(user.prefs.theme);
  }, [user?.prefs?.theme]);
  useEffect(() => {
    if (user?.prefs?.lang && user.prefs.lang !== lang) setLang(user.prefs.lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);
  // Each page opens at its left edge: a field focused on opening (search boxes) could scroll a narrow window sideways.
  useEffect(() => {
    const id = requestAnimationFrame(() => scrollRef.current?.scrollTo({ left: 0 }));
    return () => cancelAnimationFrame(id);
  }, [location.pathname]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [moduleKey]);
  // The application is one screen tall and only its own panes scroll. When a field takes the focus while something sticks
  // out for a moment (a menu, a transition), the browser could scroll the whole page and leave a dark band at the bottom:
  // put the page back at once.
  useEffect(() => {
    const back = () => { if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0); };
    window.addEventListener('scroll', back, { passive: true });
    back();
    return () => window.removeEventListener('scroll', back);
  }, []);

  const pageLabel = current && flatNav(current.nav)
    .reverse()
    .find((n) => (n.path ? location.pathname.startsWith(subPath(current, n.path)) : location.pathname === current.path));

  // During the sign-out fade the shell can re-render once without a user.
  if (!user) return null;

  const workspace = (
    <div className="workspace">
      <div className="scroll" ref={scrollRef}>
        <AnimatePresence mode="wait">
          <motion.div
            key={moduleKey}
            className="module-frame"
            initial={{ opacity: 0, scale: 0.985, filter: 'blur(6px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.45, delay: 0.12, ease: [0.2, 0.7, 0.2, 1] } }}
            exit={{ opacity: 0, scale: 0.985, filter: 'blur(6px)', transition: { duration: 0.3 } }}
          >
            <Routes location={location}>
              <Route path="/" element={<Home />} />
              <Route path="/profile" element={<ProfilePage />} />
              {modules.map((m) => {
                const C = m.component;
                return (
                  <Route
                    key={m.id}
                    path={`${m.path}/*`}
                    element={m.entryPermission === undefined ? <C /> : (
                      <RequirePermission permission={m.entryPermission}>
                        <C />
                      </RequirePermission>
                    )}
                  />
                );
              })}
              {/* Conformité moved into the RH module. */}
              <Route path="/compliance/*" element={<Navigate to={location.pathname.replace(/^\/compliance/, '/rh/' + COMPLIANCE_SEGMENT) + location.search} replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </motion.div>
        </AnimatePresence>
      </div>
      <WingTransition moduleKey={moduleKey} color={accent} />
    </div>
  );

  /* ---------- Full-screen layout: horizontal module bar on top ---------- */
  if (topNav) {
    return (
      <TaskProvider>
      <div className="shell shell-topnav" style={{ ['--accent' as string]: accent }}>
        <header className="topnav">
          <NavLink to="/" className="topnav-brand" aria-label="Imago">
            <BrandLogo size={30} />
          </NavLink>
          <nav className="topnav-links">
            <NavLink to="/" end className="topnav-link" style={{ ['--m' as string]: HOME_ACCENT }} title={t('Tableau de bord', 'Dashboard')}>
              <HomeIcon size={17} />
            </NavLink>
            <span className="topnav-sep" />
            {sidebarModules.map((m) => {
              const Icon = m.icon;
              return (
                <NavLink key={m.id} to={m.path} className="topnav-link" style={{ ['--m' as string]: m.accent }} title={t(m.name)}>
                  <Icon size={17} />
                  {current?.id === m.id && <span className="topnav-label">{t(m.name)}</span>}
                </NavLink>
              );
            })}
          </nav>
          <span className="spacer" />
          <BusyIndicator />
          {ModuleActions && <ModuleActions />}
          <TaskTopBar />
          <HowItWorks />
          <UserMenu compact />
        </header>
        {workspace}
        <FloatingHelper />
      </div>
      </TaskProvider>
    );
  }

  /* ---------- Standard layout: sidebar + top bar ---------- */
  return (
    <TaskProvider>
    <div className={`shell ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''} ${resizing ? 'resizing' : ''}`} style={{ ['--accent' as string]: accent, ['--sidebar-w' as string]: `${sideW}px` }}>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <NavLink to="/" aria-label="Imago">
            <BrandWordmark compact={collapsed} />
          </NavLink>
        </div>

        <nav className="sidebar-nav">
          <NavLink to="/" end className="side-link" style={{ ['--m' as string]: HOME_ACCENT }} title={t('Tableau de bord', 'Dashboard')}>
            <span className="side-icon">
              <HomeIcon size={18} />
            </span>
            <span className="side-text">{t('Tableau de bord', 'Dashboard')}</span>
          </NavLink>

          {sections.map((s) => {
            // A folded section still shows when the sidebar is reduced to icons.
            const hasCurrent = !!menuId && s.modules.some((m) => m.id === menuId);
            const folded = !collapsed && !!s.label && !groupOpen(s.id, hasCurrent);
            return (
              <div key={s.id} className={`side-group ${folded ? 'folded' : ''}`}>
                {s.label ? (
                  <button className="side-section side-section-toggle" onClick={() => toggleGroup(s.id, hasCurrent)} aria-expanded={!folded} title={folded ? t('Développer', 'Expand') : t('Réduire', 'Collapse')}>
                    <span>{t(s.label)}</span>
                    <ChevronDown size={13} className="side-section-chevron" />
                  </button>
                ) : (
                  <div className="side-group-gap" />
                )}
                {!folded && (
                  <SideModules
                    modules={s.modules}
                    currentId={menuId}
                    childrenOf={(id) => childModules(id, can)}
                    collapsed={collapsed}
                    isOpen={isOpen}
                    setOpen={setOpen}
                    onModuleClick={onModuleClick}
                    can={can}
                    // Only menu administrators reorder, for everyone; modules this person cannot see keep their place.
                    reorderable={canEditMenu && !s.id.startsWith('pinned-')}
                    onReorder={(shown) => {
                      // A submenu's module shown alone stands for the one holding it.
                      const ids = shown.map((id) => s.modules.find((m) => m.id === id)?.parent ?? id);
                      const next = layout.sections.map((sec) => {
                        if (sec.id !== s.id) return sec;
                        const order = [...sec.moduleIds];
                        const slots = order.map((id, i) => (ids.includes(id) ? i : -1)).filter((i) => i >= 0);
                        slots.forEach((slot, k) => (order[slot] = ids[k]));
                        return { ...sec, moduleIds: order };
                      });
                      saveMenuLayout({ ...layout, sections: next }).catch(() => undefined);
                    }}
                  />
                )}
              </div>
            );
          })}
        </nav>

        <button
          className="side-collapse"
          onClick={() => updatePrefs({ sidebarCollapsed: !collapsed })}
          title={collapsed ? t('Ouvrir le menu latéral', 'Open sidebar') : t('Réduire le menu latéral', 'Collapse sidebar')}
          aria-label={collapsed ? t('Ouvrir le menu latéral', 'Open sidebar') : t('Réduire le menu latéral', 'Collapse sidebar')}
        >
          {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
        </button>
        {!collapsed && (
          <div
            className="side-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label={t('Largeur du menu', 'Menu width')}
            aria-valuemin={SIDE_MIN}
            aria-valuemax={SIDE_MAX}
            aria-valuenow={sideW}
            tabIndex={0}
            title={t('Glisser pour ajuster la largeur · double-clic : largeur standard', 'Drag to adjust the width · double-click: standard width')}
            onPointerDown={startResize}
            onDoubleClick={() => setWidth(SIDE_DEFAULT)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setWidth(sideW + (e.key === 'ArrowRight' ? 16 : -16)); }
              if (e.key === 'Home') setWidth(SIDE_DEFAULT);
            }}
          />
        )}
      </aside>
      <div className="sidebar-scrim" onClick={() => setMobileOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon mobile-only" onClick={() => setMobileOpen(true)} aria-label="Menu">
            <Menu size={20} />
          </button>
          <div className="crumbs">
            <motion.span key={moduleKey} className="crumb-module" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <span className="crumb-dot" />
              {currentName ? t(currentName) : t('Tableau de bord', 'Dashboard')}
            </motion.span>
            {pageLabel && pageLabel.path && <span className="crumb-page">/ {t(pageLabel.label)}</span>}
          </div>
          <span className="spacer" />
          <BusyIndicator />
          {ModuleActions && <ModuleActions />}
          <TaskTopBar />
          <ZoomControl />
          <HowItWorks />
          <button
            className="btn btn-ghost btn-sm lang-toggle"
            onClick={() => {
              const next = lang === 'fr' ? 'en' : 'fr';
              setLang(next);
              updatePrefs({ lang: next });
            }}
            title="Langue / Language"
          >
            {lang === 'fr' ? 'EN' : 'FR'}
          </button>
          <button className="btn btn-ghost btn-icon" onClick={() => updatePrefs({ theme: toggleTheme() })} aria-label={t('Thème', 'Theme')}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <UserMenu />
        </header>
        {workspace}
      </div>
      <FloatingHelper />
    </div>
    </TaskProvider>
  );
}

const ZOOM_KEY = 'imago:ui:zoom';
const ZOOM_STEPS = [30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 150];
const readZoom = () => {
  const v = Number(localStorage.getItem(ZOOM_KEY));
  return ZOOM_STEPS.includes(v) ? v : 100;
};
/** Zoom of the page content (not the menu or the top bar): − / percentage (click = back to 100 %) / +. Kept for next time. */
function ZoomControl() {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(readZoom);
  useEffect(() => {
    document.documentElement.style.setProperty('--ui-zoom', String(zoom / 100));
    localStorage.setItem(ZOOM_KEY, String(zoom));
  }, [zoom]);
  const i = ZOOM_STEPS.indexOf(zoom);
  return (
    <div className="zoom-ctl" role="group" aria-label={t('Zoom', 'Zoom')}>
      <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={i <= 0} onClick={() => setZoom(ZOOM_STEPS[i - 1])} title={t('Dézoomer', 'Zoom out')} aria-label={t('Dézoomer', 'Zoom out')}>
        <ZoomOut size={16} />
      </button>
      <button type="button" className="zoom-val" onClick={() => setZoom(100)} title={t('Revenir à 100 %', 'Back to 100 %')}>
        {zoom} %
      </button>
      <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={i >= ZOOM_STEPS.length - 1} onClick={() => setZoom(ZOOM_STEPS[i + 1])} title={t('Zoomer', 'Zoom in')} aria-label={t('Zoomer', 'Zoom in')}>
        <ZoomIn size={16} />
      </button>
    </div>
  );
}

/** Avatar button + dropdown (admin settings, sign-out). */
function UserMenu({ compact }: { compact?: boolean }) {
  const { t } = useI18n();
  const { user, can, logout } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const userMenuModules = modules.filter((m) => m.placement === 'userMenu' && canAccessModule(m, can));

  useEffect(() => setOpen(false), [location.pathname]);
  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: globalThis.MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;
  return (
    <div className="user-menu" ref={ref}>
      <button className={`user-btn ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} title={user.displayName}>
        <Avatar name={user.displayName} size={compact ? 28 : 32} />
        {!compact && <span className="user-name">{user.displayName}</span>}
        <ChevronDown size={14} className="user-chevron" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="user-pop card" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
            <div className="user-pop-head">
              <Avatar name={user.displayName} size={40} />
              <div style={{ minWidth: 0 }}>
                <strong>{user.displayName}</strong>
                <div className="faint small">{user.email}</div>
              </div>
            </div>

            <NavLink to="/profile" className="user-pop-item">
              <UserRound size={16} /> {t('Mon profil', 'My profile')}
            </NavLink>
            {userMenuModules.map((m) => {
              const Icon = m.icon;
              return (
                <NavLink key={m.id} to={m.path} className="user-pop-item user-pop-admin" style={{ ['--m' as string]: m.accent }}>
                  <span className="user-pop-admin-icon">
                    <Icon size={16} />
                  </span>
                  {m.id === 'admin' ? t('Paramètres d’administration', 'Admin settings') : t(m.name)}
                </NavLink>
              );
            })}

            <hr className="divider" />
            <button className="user-pop-item" onClick={logout}>
              <LogOut size={16} /> {t('Se déconnecter', 'Sign out')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
