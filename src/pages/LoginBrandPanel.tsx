/**
 * Left panel of the sign-in and password-reset pages: Pubco's white logo at the top, the brand video in the middle
 * (played once, then held on its last frame: the logo with the blue neons on), and the bilingual brand line at the
 * bottom. With "reduce motion" turned on in the system, the last frame is shown still. A custom logo or app name set in
 * Administration → Image de marque replaces the Pubco logo.
 */
import { useEffect, useState } from 'react';
import { useI18n } from '@/i18n';
import { BrandLogo } from '@/branding/BrandLogo';
import { useBranding } from '@/branding/BrandingContext';
import pubcoLogoWhite from '@/branding/pubco-logo-white.png';
import introVideo from '@/branding/pubco-intro.mp4';
import introEnd from '@/branding/pubco-intro-end.jpg';

const LINE = { fr: 'Créons de la valeur pour votre marque', en: 'Creating Value for your Brand' };

function usePrefersReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

export function LoginBrandPanel() {
  const { branding } = useBranding();
  const { lang } = useI18n();
  const reduced = usePrefersReducedMotion();
  const pubco = !branding.logo && branding.appName.trim().toUpperCase() === 'PUBCO';
  const [main, alt] = lang === 'fr' ? [LINE.fr, LINE.en] : [LINE.en, LINE.fr];

  return (
    <section className="login-brand">
      <div className="login-brand-top">
        {pubco ? (
          <img src={pubcoLogoWhite} alt={branding.appName} className="login-logo" />
        ) : (
          <>
            <BrandLogo size={48} />
            <div className="login-word">{branding.appName}</div>
          </>
        )}
      </div>

      <div className="login-film" aria-hidden="true">
        {reduced ? <img src={introEnd} alt="" /> : <video src={introVideo} autoPlay muted playsInline preload="auto" />}
      </div>

      <div className="login-tag">
        <p className="login-tag-main">{main}</p>
        <p className="login-tag-alt">{alt}</p>
      </div>
    </section>
  );
}
