/** The organisation's logo (Administration → Image de marque), or the Pubco butterfly when none is set. */
import { Butterfly } from '@/components/Butterfly';
import { useBranding } from './BrandingContext';
import { DEFAULT_BRANDING, LOGO_FILTER } from './brandingSchema';
import pubcoLogoWhite from './pubco-logo-white.png';

export function BrandLogo({ size = 32, flutter }: { size?: number; flutter?: boolean }) {
  const { branding } = useBranding();
  if (branding.logo) {
    return <img src={branding.logo} alt={branding.appName} className="brand-logo" style={{ height: size, maxWidth: size * 3.2, objectFit: 'contain', filter: LOGO_FILTER[branding.logoStyle ?? 'normal'] }} />;
  }
  return <Butterfly size={size} flutter={flutter} />;
}

/** The former default tagline: a branding saved with it gets the current default instead. */
const LEGACY_TAGLINE = 'Imago · Hub 2.0';

/** Logo + name + tagline (the sidebar's top). */
export function BrandWordmark({ compact }: { compact?: boolean }) {
  const { branding } = useBranding();
  const tagline = branding.tagline === LEGACY_TAGLINE ? DEFAULT_BRANDING.tagline : branding.tagline;
  // Pubco's own white logo (butterfly + PUBCO), unless an administrator uploaded another logo or renamed the app.
  if (!compact && !branding.logo && branding.appName.trim().toUpperCase() === 'PUBCO') {
    return (
      <div className="wordmark wordmark-pubco">
        <img src={pubcoLogoWhite} alt={branding.appName} className="wordmark-logo" />
        {tagline && <span className="wordmark-tagline">{tagline}</span>}
      </div>
    );
  }
  return (
    <div className="wordmark">
      <BrandLogo size={compact ? 32 : 38} flutter />
      {!compact && (
        <div className="wordmark-text">
          <strong>{branding.appName}</strong>
          {tagline && <span>{tagline}</span>}
        </div>
      )}
    </div>
  );
}
