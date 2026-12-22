/** Under « Personnaliser »: the banner follows the month, or keeps the theme this person picked (saved in their preferences). */
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { BANNER_THEMES, torontoMonth } from './themes';

export function BannerPicker() {
  const { t, lang } = useI18n();
  const { user, updatePrefs } = useAuth();
  const chosen = user?.prefs?.bannerMonth;
  const monthName = (m: number) => {
    const s = new Date(2026, m - 1, 1).toLocaleDateString(lang === 'fr' ? 'fr-CA' : 'en-CA', { month: 'long' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const pick = (month: number | undefined) => void updatePrefs({ bannerMonth: month });
  return (
    <div className="b-preview" role="group" aria-label={t('Thème de la bannière', 'Banner theme')}>
      <span className="faint small b-preview-label">{t('Thème de la bannière :', 'Banner theme:')}</span>
      <button type="button" className="btn btn-sm b-swatch" aria-pressed={!chosen} title={monthName(torontoMonth(new Date()))} onClick={() => pick(undefined)}>
        {t('Automatique — thème du mois', 'Automatic — Monthly Theme')}
      </button>
      {BANNER_THEMES.map((th) => (
        <button key={th.month} type="button" className="btn btn-sm b-swatch" aria-pressed={chosen === th.month} title={t(th.name)} onClick={() => pick(th.month)}>
          <i style={{ background: `linear-gradient(135deg, ${th.metal.hi}, ${th.metal.mid} 45%, ${th.sky[0]} 46%)` }} />
          {monthName(th.month)}
        </button>
      ))}
    </div>
  );
}
