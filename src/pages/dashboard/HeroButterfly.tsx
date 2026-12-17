/**
 * The dashboard hero, after the brand video: the Pubco butterfly in thick, bevelled, textured metal (each wing is an
 * upper panel, a strip and a small triangle) with two blue neons gliding along its edges, set in a dark midnight-blue
 * space with a beam of light slowly crossing and specks of light drifting across the whole banner.
 *
 * On the first visit of a session a blue light ribbon circles the butterfly, the edges draw in blue and settle, the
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
/* The blue neon sits on the panel's lower edge (240,320 → 550,490), about a third of the way in. */
const NEON = { x: 355, y: 383, angle: 28.7 };
/* Each wing has one blue light travelling round all its pieces in a single loop: from its resting place on the panel's
   lower edge, round the panel, across to the strip, round the small triangle, the rest of the strip, then back. The
   gaps between pieces are tiny, so it reads as one light tracing the wing. Both wings mirror each other. */
const NEON_ROUTE =
  `M${NEON.x},${NEON.y} L240,320 L108,50 L360,105 L535,258 L550,490 ` +
  'L530,505 L340,400 L255,452 L260,483 L355,650 L410,578 L260,483 L255,452 L430,560 L530,505 L550,490 Z';
const NEON_LAP = 18;
/* Thickness of the metal: the pieces are extruded down and to the right (away from the light, top-left). */
const DEPTH = [0.25, 0.5, 0.75, 1].map((k) => `translate(${(6 * k).toFixed(1)} ${(13 * k).toFixed(1)})`);

/** Fixed pseudo-random numbers in [0, 1), so layouts are the same on every render. */
const rand = (i: number, n: number) => {
  const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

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
              ['l', '#7a838c', '#41484f', '#16191c'],
              ['r', '#666e76', '#363c42', '#111316'],
            ] as const
          ).map(([side, hi, mid, lo]) => [
            <linearGradient key={`${side}-panel`} id={`${uid}-${side}-panel`} gradientUnits="userSpaceOnUse" x1="130" y1="60" x2="520" y2="470">
              <stop offset="0" stopColor={hi} />
              <stop offset="0.48" stopColor={mid} />
              <stop offset="1" stopColor={lo} />
            </linearGradient>,
            <linearGradient key={`${side}-strip`} id={`${uid}-${side}-strip`} gradientUnits="userSpaceOnUse" x1="290" y1="405" x2="480" y2="560">
              <stop offset="0" stopColor={hi} />
              <stop offset="1" stopColor={lo} />
            </linearGradient>,
            <linearGradient key={`${side}-tri`} id={`${uid}-${side}-tri`} gradientUnits="userSpaceOnUse" x1="270" y1="490" x2="385" y2="645">
              <stop offset="0" stopColor={mid} />
              <stop offset="1" stopColor={lo} />
            </linearGradient>,
          ])}

          {/* 3D metal: a cloudy texture, then bevelled edges lit from the top-left (a cool, moonlit light). */}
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
            <feSpecularLighting in="bump" surfaceScale="7" specularConstant="1.15" specularExponent="24" lightingColor="#dceaff" result="spec">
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
            <stop offset="0.18" stopColor="#bfe6ff" />
            <stop offset="0.45" stopColor="#3fa9ff" stopOpacity="0.55" />
            <stop offset="1" stopColor="#1f7fe0" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-neon-flare`}>
            <stop offset="0" stopColor="#e6f5ff" stopOpacity="0.95" />
            <stop offset="0.35" stopColor="#59b6ff" stopOpacity="0.6" />
            <stop offset="1" stopColor="#1f7fe0" stopOpacity="0" />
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

        {/* Intro: one blue light ribbon circling the butterfly. */}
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

/* Specks of light across the banner: mostly cool blue-white, some warm orange, a few soft out-of-focus ones. */
const SPECKS = Array.from({ length: 48 }, (_, i) => {
  const r = (n: number) => rand(i + 100, n);
  const bokeh = r(9) < 0.12;
  return {
    x: r(1) * 100,
    y: r(2) * 100,
    size: bokeh ? 4 + r(3) * 5 : 1.3 + r(3) * 2.4,
    warm: r(8) < 0.28,
    bokeh,
    twinkle: 3.5 + r(4) * 6,
    drift: 8 + r(5) * 9,
    sway: 5 + r(12) * 5,
    delay: -r(6) * 20,
    dx: (r(7) - 0.5) * 90,
    dy: -(30 + r(10) * 60),
    peak: bokeh ? 0.22 + r(11) * 0.22 : 0.6 + r(11) * 0.4,
  };
});

/** The banner's backdrop: midnight-blue depth, faint tech lines, a crossing beam of light and drifting specks. */
export function HeroAtmosphere({ intro }: { intro: boolean }) {
  return (
    <div className={`hero-atmos ${intro ? 'intro' : ''}`} aria-hidden="true">
      <div className="hero-beam" />
      <div className="hero-specks">
        {SPECKS.map((s, i) => (
          <span
            key={i}
            className={`hero-speck ${s.warm ? 'warm' : ''} ${s.bokeh ? 'bokeh' : ''}`}
            style={{
              ['--x' as string]: `${s.x}%`,
              ['--y' as string]: `${s.y}%`,
              ['--s' as string]: `${s.size}px`,
              ['--tw' as string]: `${s.twinkle}s`,
              ['--dr' as string]: `${s.drift}s`,
              ['--sw' as string]: `${s.sway}s`,
              ['--delay' as string]: `${s.delay}s`,
              ['--dx' as string]: `${s.dx}px`,
              ['--dy' as string]: `${s.dy}px`,
              ['--peak' as string]: s.peak,
            }}
          />
        ))}
      </div>
      <div className="hero-ground" />
    </div>
  );
}
