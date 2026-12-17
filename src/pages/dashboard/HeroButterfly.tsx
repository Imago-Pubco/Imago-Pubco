/**
 * The dashboard hero's Pubco butterfly, traced from the brand video: each wing is three separate pieces (a large
 * upper panel, a strip and a small triangle) in dark metal with silver edges. On the first visit of a session a blue
 * light ribbon circles it, the edges draw in blue and settle to silver, the metal fades in, then the two blue neons
 * switch on (with a short flicker) and keep a gentle glow. Afterwards it floats, with sparks drifting up.
 * `prefers-reduced-motion` shows the finished, still image.
 */
import { useId } from 'react';
import './heroButterfly.css';

/* Left wing, traced on a grid where the butterfly's axis is x = 571; the right wing is its mirror image. */
const PANEL = '108,50 360,105 535,258 550,490 240,320';
const STRIP = '255,452 340,400 530,505 430,560';
const TRIANGLE = '260,483 410,578 355,650';
const PIECES = [PANEL, STRIP, TRIANGLE];
const MIRROR = 'translate(1142 0) scale(-1 1)';
/* The blue neon sits on the panel's lower edge (240,320 → 550,490), about a third of the way in. */
const NEON = { x: 355, y: 383, angle: 28.7 };

/* Fixed pseudo-random sparks, so the layout is the same on every render. */
const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const r = (n: number) => {
    const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return {
    x: 8 + r(1) * 84,
    y: 2 + r(2) * 36,
    size: 1.3 + r(3) * 1.7,
    dur: 8 + r(4) * 6,
    delay: -r(5) * 14,
    drift: (r(6) - 0.5) * 44,
    peak: 0.25 + r(7) * 0.45,
  };
});

export function HeroButterfly({ intro }: { intro: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = (n: string) => `url(#${uid}-${n})`;

  const wing = (side: 'l' | 'r') => (
    <g className="hm-wing">
      <polygon points={PANEL} fill={ref(`${side}-panel`)} />
      <polygon points={STRIP} fill={ref(`${side}-strip`)} />
      <polygon points={TRIANGLE} fill={ref(`${side}-tri`)} />
    </g>
  );

  const neon = (
    <g className="hm-neon">
      {/* The lit stretch of the edge, the flare along it, and the bright core. */}
      <line x1="240" y1="320" x2="550" y2="490" stroke={ref('neon-edge')} strokeWidth="3" strokeLinecap="round" />
      <ellipse cx={NEON.x} cy={NEON.y} rx="95" ry="4" fill={ref('neon-flare')} transform={`rotate(${NEON.angle} ${NEON.x} ${NEON.y})`} />
      <circle cx={NEON.x} cy={NEON.y} r="22" fill={ref('neon-core')} />
    </g>
  );

  return (
    <div className={`hero-mark-wrap ${intro ? 'intro' : ''}`} aria-hidden="true">
      <div className="hero-mark-glow" />
      <svg viewBox="80 20 983 660" className="hero-mark">
        <defs>
          {/* Dark metal: the outer tips catch a little light; the left wing a touch more than the right. */}
          {(
            [
              ['l', '#434a51', '#1c2024', '#0b0d0f'],
              ['r', '#383e45', '#181b1f', '#090b0c'],
            ] as const
          ).map(([side, hi, mid, lo]) => [
            <linearGradient key={`${side}-panel`} id={`${uid}-${side}-panel`} gradientUnits="userSpaceOnUse" x1="120" y1="60" x2="520" y2="460">
              <stop offset="0" stopColor={hi} />
              <stop offset="0.5" stopColor={mid} />
              <stop offset="1" stopColor={lo} />
            </linearGradient>,
            <linearGradient key={`${side}-strip`} id={`${uid}-${side}-strip`} gradientUnits="userSpaceOnUse" x1="300" y1="410" x2="470" y2="560">
              <stop offset="0" stopColor={hi} />
              <stop offset="1" stopColor={lo} />
            </linearGradient>,
            <linearGradient key={`${side}-tri`} id={`${uid}-${side}-tri`} gradientUnits="userSpaceOnUse" x1="270" y1="490" x2="380" y2="640">
              <stop offset="0" stopColor={mid} />
              <stop offset="1" stopColor={lo} />
            </linearGradient>,
          ])}
          <linearGradient id={`${uid}-sweep`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.3" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          {/* Blue neon: bright core, a long thin flare, and the edge lit around it. */}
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
          <linearGradient id={`${uid}-neon-edge`} gradientUnits="userSpaceOnUse" x1="240" y1="320" x2="550" y2="490">
            <stop offset="0" stopColor="#5fbaff" stopOpacity="0" />
            <stop offset="0.37" stopColor="#8fd0ff" stopOpacity="1" />
            <stop offset="0.75" stopColor="#5fbaff" stopOpacity="0" />
          </linearGradient>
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

        <g className="hm-float">
          <g className="hm-fill">
            {wing('l')}
            <g transform={MIRROR}>{wing('r')}</g>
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
        </g>
      </svg>
      <div className="hero-floor" />
      <div className="hero-sparks">
        {SPARKS.map((s, i) => (
          <span
            key={i}
            className="hero-spark"
            style={{
              ['--x' as string]: `${s.x}%`,
              ['--y' as string]: `${s.y}%`,
              ['--s' as string]: `${s.size}px`,
              ['--d' as string]: `${s.dur}s`,
              ['--delay' as string]: `${s.delay}s`,
              ['--drift' as string]: `${s.drift}px`,
              ['--peak' as string]: s.peak,
            }}
          />
        ))}
      </div>
    </div>
  );
}
