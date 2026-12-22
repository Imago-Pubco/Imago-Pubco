/**
 * Left panel of the sign-in and password-reset pages: Pubco's white logo at the top, the brand video in the middle
 * (played once, then held on its last frame: the logo alone on black, its blue neons on), and the bilingual brand line at
 * the bottom. The panel turns black together with the end of the video (`fadeTo`), so that no edge shows around it. With "reduce motion" turned on in the system, the last frame is shown still. A custom logo or app name set in
 * Administration → Image de marque replaces the Pubco logo.
 *
 * Phones: iOS and Android only start a video by themselves when it is muted from the start, and React does not write the
 * "muted" attribute (only the property), so the video is muted and started by hand. When the phone still refuses (iPhone
 * Low Power Mode, data saver), the last frame is shown and the video starts at the first touch.
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/i18n';
import { BrandLogo } from '@/branding/BrandLogo';
import { useBranding } from '@/branding/BrandingContext';
import pubcoLogoWhite from '@/branding/pubco-logo-white.png';
import introVideo from '@/branding/pubco-intro.mp4';
import introEnd from '@/branding/pubco-intro-end.jpg';

/** The video fades to black from FADE_AT on, for FADE_FOR seconds; the panel (#0f181a) follows the same curve. */
const FADE_AT = 7.45;
const FADE_FOR = 1.25;
function fadeTo(panel: HTMLElement, time: number) {
  const t = Math.min(1, Math.max(0, (time - FADE_AT) / FADE_FOR));
  const k = 1 - t * t * (3 - 2 * t);
  panel.style.backgroundColor = `rgb(${15 * k}, ${24 * k}, ${26 * k})`;
}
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const still = reduced || blocked;

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (still) return fadeTo(panel, Infinity);
    let raf = 0;
    const follow = () => {
      const v = videoRef.current;
      if (v) fadeTo(panel, v.currentTime);
      if (!v?.ended) raf = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(raf);
  }, [still]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || reduced) return;
    v.muted = true;
    v.defaultMuted = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    let done = false;
    const start = () => v.play().then(() => { done = true; setBlocked(false); }, () => setBlocked(true));
    // Retry at the first touch or key press anywhere on the page (allowed even in Low Power Mode).
    const retry = () => { if (!done) start(); };
    start();
    window.addEventListener('pointerdown', retry, { once: true });
    window.addEventListener('keydown', retry, { once: true });
    return () => { window.removeEventListener('pointerdown', retry); window.removeEventListener('keydown', retry); };
  }, [reduced]);
  const pubco = !branding.logo && branding.appName.trim().toUpperCase() === 'PUBCO';
  const [main, alt] = lang === 'fr' ? [LINE.fr, LINE.en] : [LINE.en, LINE.fr];

  return (
    <section className="login-brand" ref={panelRef}>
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
        {reduced ? (
          <img src={introEnd} alt="" />
        ) : (
          <video
            ref={videoRef}
            src={introVideo}
            autoPlay
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            poster={blocked ? introEnd : undefined}
          />
        )}
      </div>

      <div className="login-tag">
        <p className="login-tag-main">{main}</p>
        <p className="login-tag-alt">{alt}</p>
      </div>
    </section>
  );
}
