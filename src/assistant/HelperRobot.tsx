/**
 * The assistant's mascot: a small, glossy white robot (rounded helmet head with ear pods, dark visor with smiling
 * blue eyes, bell-shaped body, floating arms) hovering over a soft blue glow. The Pubco butterfly is embossed on its
 * chest, white on white. It floats gently, blinks, and every few seconds turns to look around and waves, to show
 * it is there. Purely decorative: the button around it carries the label.
 */
import { useId } from 'react';

/* The Pubco butterfly (same geometry as the dashboard hero), left wing; the right wing is its mirror image. */
const WING = ['108,50 360,105 535,258 550,490 240,320', '255,452 340,400 530,505 430,560', '260,483 410,578 355,650'];
const MIRROR = 'translate(1142 0) scale(-1 1)';
/* Fits the butterfly (about 926 × 600 units) to a 20-unit-wide badge centred on the chest. */
const S = 0.022;
const BADGE = `translate(${(50 - 571 * S).toFixed(2)} ${(73.5 - 50 * S).toFixed(2)}) scale(${S})`;

export function HelperRobot() {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = (n: string) => `url(#${uid}-${n})`;

  const butterfly = (fill: string) => (
    <g transform={BADGE} fill={fill}>
      {WING.map((p, i) => (
        <polygon key={`l${i}`} points={p} />
      ))}
      <g transform={MIRROR}>
        {WING.map((p, i) => (
          <polygon key={`r${i}`} points={p} />
        ))}
      </g>
    </g>
  );

  return (
    <span className="robot" aria-hidden="true">
      <svg viewBox="0 0 100 120" className="robot-svg">
        <defs>
          {/* Glossy white shell: lit from the top left, cool grey in the shade. */}
          <radialGradient id={`${uid}-shell`} cx="0.34" cy="0.28" r="0.85">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.55" stopColor="#eef2f6" />
            <stop offset="0.85" stopColor="#c9d2dc" />
            <stop offset="1" stopColor="#a9b5c2" />
          </radialGradient>
          <linearGradient id={`${uid}-visor`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1d2f4d" />
            <stop offset="1" stopColor="#070d18" />
          </linearGradient>
          <linearGradient id={`${uid}-pod`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e6ebf0" />
            <stop offset="1" stopColor="#7f8c99" />
          </linearGradient>
          <radialGradient id={`${uid}-glow`}>
            <stop offset="0" stopColor="#3fa9ff" stopOpacity="0.75" />
            <stop offset="1" stopColor="#3fa9ff" stopOpacity="0" />
          </radialGradient>
          <filter id={`${uid}-eye-glow`} x="-50%" y="-80%" width="200%" height="260%">
            <feGaussianBlur stdDeviation="1.2" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Blue glow on the ground, shrinking a little as the robot rises. */}
        <ellipse className="robot-glow" cx="50" cy="114" rx="24" ry="4.5" fill={ref('glow')} />

        <g className="robot-float">
          {/* Arms, floating beside the body. */}
          <g className="robot-arm robot-arm-l">
            <ellipse cx="19" cy="76" rx="5.5" ry="12.5" transform="rotate(14 19 76)" fill={ref('shell')} />
          </g>
          <g className="robot-arm robot-arm-r">
            <ellipse cx="81" cy="76" rx="5.5" ry="12.5" transform="rotate(-14 81 76)" fill={ref('shell')} />
          </g>

          {/* Body, with the butterfly embossed on the chest: a shadow below-right, a highlight above-left. */}
          <path d="M31,58 C31,51 69,51 69,58 L74,92 C75.5,104 62,109 50,109 C38,109 24.5,104 26,92 Z" fill={ref('shell')} />
          <g className="robot-emboss">
            <g transform="translate(0.55 0.65)">{butterfly('rgba(40, 56, 74, 0.32)')}</g>
            <g transform="translate(-0.45 -0.5)">{butterfly('#ffffff')}</g>
            {butterfly('#e9eef3')}
          </g>

          {/* Neck ring. */}
          <ellipse cx="50" cy="53.5" rx="11" ry="2.6" fill="#55626f" />

          {/* Head: helmet, ear pods, visor and eyes. */}
          <g className="robot-head">
            <ellipse cx="22.5" cy="33" rx="4.5" ry="8.5" fill={ref('pod')} />
            <ellipse cx="77.5" cy="33" rx="4.5" ry="8.5" fill={ref('pod')} />
            <rect x="24" y="13" width="52" height="40" rx="19" fill={ref('shell')} />
            <rect x="29.5" y="21.5" width="41" height="21" rx="10.5" fill={ref('visor')} />
            <path d="M33,25 Q50,21.5 67,25" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1.6" fill="none" strokeLinecap="round" />
            <g className="robot-eyes" filter={ref('eye-glow')}>
              <path d="M37.5,35 Q42,28.5 46.5,35" />
              <path d="M53.5,35 Q58,28.5 62.5,35" />
            </g>
          </g>
        </g>
      </svg>
    </span>
  );
}
