/** General (non-module) widgets available on everyone's dashboard. */
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ArrowUpRight, History } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE, useCollection } from '@/data/db';
import { audit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { menuModules, pinnedBottomModules, resolveSections, useMenuLayout } from '@/layout/menuLayout';
import type { WidgetDef } from '@/modules/types';
import { canAccessModule } from '@/modules/registry';
import { MyDayWidget } from '@/modules/tasks/MyDay';
import { MY_DAY } from './myDay';
import { HeroAtmosphere, HeroButterfly } from './HeroButterfly';
import { BannerScene } from './banner/BannerScene';
import { BannerParticles } from './banner/BannerParticles';
import { bannerMonth, photoOf, themeOfMonth, themeVars } from './banner/themes';
import './banner/banner.css';

/** Set once the dashboard hero's intro has played in this browser session. */
const HERO_INTRO_KEY = 'imago:hero:intro';

function Welcome() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tm = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(tm);
  }, []);
  // The month's edition of the banner (banner/themes.ts), or the one this person picked under Personnaliser.
  const theme = themeOfMonth(bannerMonth(user?.prefs?.bannerMonth, now));
  const still = useReducedMotion();
  const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: still ? 0 : 1.4 } };
  const h = now.getHours();
  const greet = h < 12 ? t('Bonjour', 'Good morning') : h < 18 ? t('Bon après-midi', 'Good afternoon') : t('Bonsoir', 'Good evening');
  const locale = lang === 'fr' ? 'fr-CA' : 'en-CA';
  // The butterfly's intro plays on the first dashboard visit of a browser session; afterwards it is already there.
  const [intro] = useState(() => {
    try {
      return !sessionStorage.getItem(HERO_INTRO_KEY);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(HERO_INTRO_KEY, '1');
    } catch {
      /* storage unavailable: the intro may play again */
    }
  }, []);
  return (
    <div className={`hero ${intro ? 'intro' : ''} ${photoOf(theme.month) ? 'photo' : ''} ${theme.shade ? 'shade' : ''}`} style={themeVars(theme)}>
      <AnimatePresence initial={false}>
        <motion.div key={theme.month} className="b-stage" aria-hidden="true" {...fade}>
          <BannerScene theme={theme} />
        </motion.div>
      </AnimatePresence>
      <HeroAtmosphere />
      <div className="hero-wings">
        <HeroButterfly intro={intro} />
      </div>
      <AnimatePresence initial={false}>
        <motion.div key={theme.month} className="b-stage" aria-hidden="true" {...fade}>
          <BannerParticles theme={theme} />
        </motion.div>
      </AnimatePresence>
      <div className="b-veil" />
      <div className="hero-text">
        <div className="eyebrow hero-date">
          {now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </div>
        <h1>
          {greet}, {user?.displayName.split(' ')[0]}.
        </h1>
        <p>{t('Tous vos modules, réunis en un seul portail.', 'All your modules, gathered in one portal.')}</p>
        <div className="hero-clock">{now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</div>
      </div>
    </div>
  );
}

function ModuleShortcuts() {
  const { t } = useI18n();
  const { can } = useAuth();
  // Same order and names as the sidebar (Administration → Menu).
  const { layout } = useMenuLayout();
  const mine = [...resolveSections(layout, menuModules().filter((m) => canAccessModule(m, can))).flatMap((s) => s.modules), ...pinnedBottomModules(can)];
  if (!mine.length)
    return <div className="muted small">{t('Aucun module ne vous est attribué.', 'No modules assigned to you.')}</div>;
  return (
    <div className="launcher">
      {mine.map((m) => {
        const Icon = m.icon;
        return (
          <Link key={m.id} to={m.path} className="launch-card" style={{ ['--accent' as string]: m.accent }}>
            <span className="launch-icon">
              <Icon size={22} />
            </span>
            <div>
              <strong>{t(m.name)}</strong>
              <span>{t(m.tagline)}</span>
            </div>
            <ArrowUpRight size={18} className="launch-arrow" />
          </Link>
        );
      })}
    </div>
  );
}

function MyActivity() {
  const { t, fmtDate } = useI18n();
  const { user } = useAuth();
  const { rows } = useCollection(audit);
  const mine = rows
    .filter((r) => r.userId === user?.id && !r.action.startsWith('auth.'))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6);
  if (!mine.length)
    return (
      <div className="widget-empty">
        <History size={22} />
        {t('Aucune activité récente.', 'No recent activity.')}
      </div>
    );
  return (
    <ul className="widget-list">
      {mine.map((r) => (
        <li key={r.id}>
          <span className="badge mono">{r.action}</span>
          <span className="widget-list-main">{r.detail}</span>
          <span className="faint small">{fmtDate(r.at, true)}</span>
        </li>
      ))}
    </ul>
  );
}

function Notes() {
  const { t } = useI18n();
  const { user, updatePrefs } = useAuth();
  const [text, setText] = useState(user?.prefs?.notes ?? '');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onChange = (v: string) => {
    setText(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => updatePrefs({ notes: v }), 600);
  };
  return (
    <textarea
      className="textarea notes"
      value={text}
      onChange={(e) => onChange(e.target.value)}
      placeholder={t('Vos notes personnelles… (enregistrées automatiquement)', 'Your personal notes… (saved automatically)')}
    />
  );
}

export const coreWidgets: WidgetDef[] = [
  { id: 'core.welcome', title: { fr: 'Bienvenue', en: 'Welcome' }, permission: '', size: 2, component: Welcome },
  ...(API_MODE ? [{ id: MY_DAY, title: { fr: 'Ma journée', en: 'My day' }, permission: '', size: 2 as const, component: MyDayWidget }] : []),
  { id: 'core.modules', title: { fr: 'Mes modules', en: 'My modules' }, permission: '', size: 2, component: ModuleShortcuts },
  { id: 'core.activity', title: { fr: 'Mon activité', en: 'My activity' }, permission: '', size: 1, component: MyActivity },
  { id: 'core.notes', title: { fr: 'Notes', en: 'Notes' }, permission: '', size: 1, component: Notes },
];
