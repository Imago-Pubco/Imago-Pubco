/** The organisation's logo (Administration → Image de marque), or the Pubco butterfly when none is set. */
import { Butterfly } from '@/components/Butterfly';
import { useBranding } from './BrandingContext';
import { LOGO_FILTER } from './brandingSchema';
import pubcoLogoWhite from './pubco-logo-white.png';
import pubcoLogoBlack from './pubco-logo-black.png';
import pubcoIconWhite from './pubco-icon-white.png';
import { useI18n } from '@/i18n';

export function BrandLogo({ size = 32, flutter }: { size?: number; flutter?: boolean }) {
  const { branding } = useBranding();
  if (branding.logo) {
    return <img src={branding.logo} alt={branding.appName} className="brand-logo" style={{ height: size, maxWidth: size * 3.2, objectFit: 'contain', filter: LOGO_FILTER[branding.logoStyle ?? 'normal'] }} />;
  }
  return <Butterfly size={size} flutter={flutter} />;
}

/** The sidebar's brand line, fixed in both languages. */
const BRAND_LINE = { fr: 'Créons de la valeur pour votre marque', en: 'Creating Value for Your Brand' };

/**
 * The sidebar's top: Pubco's white logo and brand line. Locked: it does not follow Administration → Image de marque
 * (uploaded logo, app name or tagline), so it always shows the real Pubco logo. Collapsed, the white butterfly alone.
 */
export function BrandWordmark({ compact }: { compact?: boolean }) {
  const { lang } = useI18n();
  if (compact) {
    return (
      <div className="wordmark wordmark-pubco wordmark-compact">
        <img src={pubcoIconWhite} alt="PUBCO" className="wordmark-icon" />
      </div>
    );
  }
  return (
    <div className="wordmark wordmark-pubco">
      <img src={pubcoLogoWhite} alt="PUBCO" className="wordmark-logo" />
      <span className="wordmark-tagline">{BRAND_LINE[lang]}</span>
    </div>
  );
}

/**
 * Pubco's real horizontal logo (butterfly + PUBCO) for light surfaces: black in the light theme, white in the dark
 * theme. Falls back to the organisation's own logo when an administrator uploaded one or renamed the app.
 */
export function PubcoLogo({ height = 18 }: { height?: number }) {
  const { branding } = useBranding();
  if (branding.logo || branding.appName.trim().toUpperCase() !== 'PUBCO') return <BrandLogo size={height + 4} />;
  return (
    <span className="pubco-logo" style={{ height }} role="img" aria-label={branding.appName}>
      <img src={pubcoLogoBlack} alt="" className="pubco-logo-light" />
      <img src={pubcoLogoWhite} alt="" className="pubco-logo-dark" />
    </span>
  );
}
