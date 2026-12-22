/**
 * The dashboard hero, after the brand video: the Pubco butterfly in thick, bevelled, textured metal (each wing is an
 * upper panel, a strip and a small triangle) with two neons gliding along its edges, and a beam of light slowly
 * crossing the banner. Its shape never changes; its metal, light and neon take the month's colours (banner/themes.ts,
 * the --b-* variables).
 *
 * On the first visit of a session a ribbon of light circles the butterfly, the edges draw in and settle, the
 * metal fades in and the neons switch on with a short flicker. `prefers-reduced-motion` shows the finished, still image.
 */
import { useId } from 'react';
import './heroButterfly.css';

/* Left wing, traced on a grid where the butterfly's axis is x = 571; the right wing is its mirror image. */
const PANEL = '108,50 360,105 535,258 550,490 240,320';
const STRIP = '255,452 340,400 530,505 430,560';
const TRIANGLE = '260,483 410,578 355,650';
const PIECES = [PANEL, STRIP, TRIANGLE] as const;
const MIRROR = 'translate(1142 0) scale(-1 1)';
/* The neon sits on the panel's lower edge (240,320 → 550,490), about a third of the way in. */
const NEON = { x: 355, y: 383, angle: 28.7 };
/* Each wing has one light travelling round all its pieces in a single loop: from its resting place on the panel's
   lower edge, round the panel, across to the strip, round the small triangle, the rest of the strip, then back. The
   gaps between pieces are tiny, so it reads as one light tracing the wing. Both wings mirror each other. */
const NEON_ROUTE =
  `M${NEON.x},${NEON.y} L240,320 L108,50 L360,105 L535,258 L550,490 ` +
  'L530,505 L340,400 L255,452 L260,483 L355,650 L410,578 L260,483 L255,452 L430,560 L530,505 L550,490 Z';
const NEON_LAP = 18;
/* Thickness of the metal: the pieces are extruded down and to the right (away from the light, top-left). */
const DEPTH = [0.25, 0.5, 0.75, 1].map((k) => `translate(${(6 * k).toFixed(1)} ${(13 * k).toFixed(1)})`);

export function HeroButterfly({ intro }: { intro: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = (n: string) => `url(#${uid}-${n})`;

  /* The metal faces of one wing (left or right, for the shading). */
  const faces = (side: 'l' | 'r') => (
    <g>
      <polygon points={PANEL} fill={ref(`${side}-panel`)} />
      <polygon points={STRIP} fill={ref(`${side}-strip`)} />
      <polygon points={TRIANGLE} fill={ref(`${side}-tri`)} />
    </g>
  );
  /* The sides of the pieces: copies stepped along the extrusion. */
  const sides = (
    <g className="hm-sides">
      {DEPTH.map((t, k) => (
        <g key={k} transform={t}>
          {PIECES.map((p, i) => (
            <polygon key={i} points={p} />
          ))}
        </g>
      ))}
    </g>
  );
  /* One neon light: a bright core with a flare stretched along the edge, drawn around (0, 0). */
  const light = (
    <>
      <ellipse rx="95" ry="4" fill={ref('neon-flare')} />
      <circle r="22" fill={ref('neon-core')} />
    </>
  );
  /* A wing's neon light: travelling its route, the flare turning with each edge. */
  const neon = (
    <g className="hm-neon">
      <g className="hm-neon-move">
        {light}
        <animateMotion dur={`${NEON_LAP}s`} repeatCount="indefinite" rotate="auto" path={NEON_ROUTE} />
      </g>
      {/* Still (reduced motion): resting on the panel's lower edge. */}
      <g className="hm-neon-still" transform={`translate(${NEON.x} ${NEON.y}) rotate(${NEON.angle})`}>
        {light}
      </g>
    </g>
  );

  return (
    <div className={`hero-mark-wrap ${intro ? 'intro' : ''}`} aria-hidden="true">
      <div className="hero-mark-glow" />
      <svg viewBox="80 20 983 660" className="hero-mark">
        <defs>
          {/* Brushed metal, lighter towards the outer tips; the left wing faces the light a little more. */}
          {(
            [
              ['l', 'var(--b-hi)', 'var(--b-mid)', 'var(--b-lo)'],
              ['r', 'color-mix(in srgb, var(--b-hi) 84%, #000)', 'color-mix(in srgb, var(--b-mid) 84%, #000)', 'color-mix(in srgb, var(--b-lo) 78%, #000)'],
            ] as const
          ).map(([side, hi, mid, lo]) => [
            <linearGradient key={`${side}-panel`} id={`${uid}-${side}-panel`} gradientUnits="userSpaceOnUse" x1="130" y1="60" x2="520" y2="470">
              <stop offset="0" style={{ stopColor: hi }} />
              <stop offset="0.48" style={{ stopColor: mid }} />
              <stop offset="1" style={{ stopColor: lo }} />
            </linearGradient>,
            <linearGradient key={`${side}-strip`} id={`${uid}-${side}-strip`} gradientUnits="userSpaceOnUse" x1="290" y1="405" x2="480" y2="560">
              <stop offset="0" style={{ stopColor: hi }} />
              <stop offset="1" style={{ stopColor: lo }} />
            </linearGradient>,
            <linearGradient key={`${side}-tri`} id={`${uid}-${side}-tri`} gradientUnits="userSpaceOnUse" x1="270" y1="490" x2="385" y2="645">
              <stop offset="0" style={{ stopColor: mid }} />
              <stop offset="1" style={{ stopColor: lo }} />
            </linearGradient>,
          ])}

          {/* 3D metal: a cloudy texture, then bevelled edges lit from the top-left (--b-light). */}
          <filter id={`${uid}-metal`} x="-8%" y="-8%" width="116%" height="116%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves="4" seed="5" result="noise" />
            <feColorMatrix in="noise" type="saturate" values="0" result="grey" />
            <feComponentTransfer in="grey" result="mottle">
              <feFuncR type="linear" slope="1.1" intercept="0.36" />
              <feFuncG type="linear" slope="1.1" intercept="0.36" />
              <feFuncB type="linear" slope="1.1" intercept="0.38" />
              <feFuncA type="linear" slope="0" intercept="1" />
            </feComponentTransfer>
            <feBlend in="SourceGraphic" in2="mottle" mode="multiply" result="textured" />
            <feComposite in="textured" in2="SourceAlpha" operator="in" result="face" />
            <feGaussianBlur in="SourceAlpha" stdDeviation="5" result="bump" />
            <feSpecularLighting in="bump" surfaceScale="7" specularConstant="1.15" specularExponent="24" style={{ lightingColor: 'var(--b-light)' }} result="spec">
              <feDistantLight azimuth="235" elevation="36" />
            </feSpecularLighting>
            <feComposite in="spec" in2="SourceAlpha" operator="in" result="rim" />
            <feComposite in="face" in2="rim" operator="arithmetic" k1="0" k2="1" k3="0.6" k4="0" />
          </filter>

          <linearGradient id={`${uid}-sweep`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#e8f2ff" stopOpacity="0.38" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${uid}-neon-core`}>
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.18" style={{ stopColor: 'color-mix(in srgb, var(--b-neon) 35%, #fff)' }} />
            <stop offset="0.45" style={{ stopColor: 'var(--b-neon)' }} stopOpacity="0.55" />
            <stop offset="1" style={{ stopColor: 'var(--b-neon)' }} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-neon-flare`}>
            <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--b-neon) 15%, #fff)' }} stopOpacity="0.95" />
            <stop offset="0.35" style={{ stopColor: 'var(--b-neon)' }} stopOpacity="0.6" />
            <stop offset="1" style={{ stopColor: 'var(--b-neon)' }} stopOpacity="0" />
          </radialGradient>
          <clipPath id={`${uid}-clip`}>
            {PIECES.map((p, i) => (
              <polygon key={`l${i}`} points={p} />
            ))}
            {PIECES.map((p, i) => (
              <polygon key={`r${i}`} points={p} transform={MIRROR} />
            ))}
          </clipPath>
        </defs>

        {/* Intro: one ribbon of light circling the butterfly. */}
        <ellipse className="hm-ribbon" cx="571" cy="380" rx="470" ry="118" pathLength={1} transform="rotate(-7 571 380)" />

        <g className="hm-fill">
          {sides}
          <g transform={MIRROR}>{sides}</g>
          <g filter={ref('metal')}>
            {faces('l')}
            <g transform={MIRROR}>{faces('r')}</g>
          </g>
        </g>
        <g clipPath={ref('clip')}>
          <rect className="hm-sweep" x="-260" y="0" width="260" height="700" fill={ref('sweep')} />
        </g>
        <g className="hm-outline">
          {PIECES.map((p, i) => (
            <polygon key={`l${i}`} points={p} pathLength={1} />
          ))}
          <g transform={MIRROR}>
            {PIECES.map((p, i) => (
              <polygon key={`r${i}`} points={p} pathLength={1} />
            ))}
          </g>
        </g>
        <g className="hm-neons">
          {neon}
          <g transform={MIRROR}>{neon}</g>
        </g>
      </svg>
    </div>
  );
}

/** A beam of light crossing in front of the month's backdrop, and a darker ground. */
export function HeroAtmosphere() {
  return (
    <div className="hero-atmos" aria-hidden="true">
      <div className="hero-beam" />
      <div className="hero-ground" />
    </div>
  );
}
