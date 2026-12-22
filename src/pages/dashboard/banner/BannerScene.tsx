/**
 * The backdrop of each monthly edition (themes.ts), behind the butterfly. All are drawn on the same 1200 × 260 grid,
 * anchored to the bottom right: the butterfly stands around x 790–1120, the greeting ends around x 700.
 * Colours come from the theme's CSS variables where possible. Each moving part is its own layer, moved as a whole
 * with transform or opacity, so nothing is repainted.
 */
import { useId, type CSSProperties, type ReactNode } from 'react';
import { lightsOf, photoOf, type BannerTheme, type SceneId } from './themes';
import { rand } from './random';

const f1 = (n: number) => n.toFixed(1);
const rad = (deg: number) => (deg * Math.PI) / 180;

/** One full-banner drawing. `move`: its animation (banner.css); `blur`: out of focus, px. */
function Layer({ move, blur, opacity, origin, time, children }: { move?: string; blur?: number; opacity?: number; origin?: string; time?: number; children: ReactNode }) {
  const style = { opacity, filter: blur ? `blur(${blur}px)` : undefined, transformOrigin: origin, animationDuration: time ? `${time}s` : undefined } as CSSProperties;
  return (
    <svg className={`b-layer ${move ?? ''}`} viewBox="0 0 1200 260" preserveAspectRatio="xMaxYMax slice" style={style}>
      {children}
    </svg>
  );
}
const useIds = () => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return { id: (n: string) => `${uid}-${n}`, url: (n: string) => `url(#${uid}-${n})` };
};

/* ---------- Shared shapes ---------- */

/** A band of silk, water or mist between two slow waves, wider than the banner so it can slide. */
function band(y: number, amp: number, thick: number, length: number, phase: number): string {
  const xs = Array.from({ length: 57 }, (_, i) => -120 + i * 26);
  const top = (x: number) => y + Math.sin((x / length) * Math.PI * 2 + phase) * amp + Math.sin((x / length) * Math.PI * 3.3 + phase * 2) * amp * 0.35;
  const deep = (x: number) => thick * (0.55 + 0.45 * Math.sin((x / length) * Math.PI * 1.7 + phase * 1.6));
  return `M${xs.map((x) => `${x} ${f1(top(x))}`).join('L')}L${[...xs].reverse().map((x) => `${x} ${f1(top(x) + deep(x))}`).join('L')}Z`;
}

/** A stem and its paired leaves, growing from (0, 0) upwards and bending. */
function frond(height: number, bend: number, pairs: number, leaf: number): { stem: string; leaves: string } {
  const at = (t: number) => ({ x: bend * t * t, y: -height * t });
  let leaves = '';
  for (let i = 1; i <= pairs; i++) {
    const t = 0.16 + (i / pairs) * 0.82;
    const { x, y } = at(t);
    const size = leaf * (1.1 - t * 0.7);
    const lean = (Math.atan2(-height, 2 * bend * t) * 180) / Math.PI;
    for (const side of [-1, 1]) {
      const a = rad(lean + side * 52);
      const n = a + Math.PI / 2;
      const tip = [x + Math.cos(a) * size, y + Math.sin(a) * size] as const;
      const c = (k: number, w: number) => `${f1(x + Math.cos(a) * size * k + Math.cos(n) * w)} ${f1(y + Math.sin(a) * size * k + Math.sin(n) * w)}`;
      leaves += `M${f1(x)} ${f1(y)}Q${c(0.45, size * 0.27)} ${f1(tip[0])} ${f1(tip[1])}Q${c(0.45, -size * 0.27)} ${f1(x)} ${f1(y)}Z`;
    }
  }
  return { stem: `M0 0Q0 ${f1(-height / 2)} ${bend} ${-height}`, leaves };
}

/** Bare branches: each one splits, thinner every time. One path per thickness. */
function branches(x: number, y: number, angle: number, length: number, levels: number, seed: number, split = 30, shrink = 0.72): string[] {
  const out = Array.from({ length: levels }, () => '');
  const grow = (x0: number, y0: number, a: number, len: number, level: number, n: number) => {
    if (level >= levels) return;
    const bow = (rand(n, seed) - 0.5) * 14;
    const x1 = x0 + Math.cos(rad(a)) * len;
    const y1 = y0 + Math.sin(rad(a)) * len;
    out[level] += `M${f1(x0)} ${f1(y0)}Q${f1((x0 + x1) / 2 - Math.sin(rad(a)) * bow)} ${f1((y0 + y1) / 2 + Math.cos(rad(a)) * bow)} ${f1(x1)} ${f1(y1)}`;
    const spread = split * (0.65 + rand(n, seed + 1) * 0.7);
    grow(x1, y1, a - spread, len * shrink * (0.8 + rand(n, seed + 2) * 0.35), level + 1, n * 3 + 1);
    grow(x1, y1, a + spread * 0.8, len * shrink * (0.8 + rand(n, seed + 3) * 0.35), level + 1, n * 3 + 2);
    if (level && rand(n, seed + 4) > 0.55) grow((x0 + x1) / 2, (y0 + y1) / 2, a + (rand(n, seed + 5) > 0.5 ? 48 : -48), len * 0.5, level + 1, n * 3 + 3);
  };
  grow(x, y, angle, length, 0, 1);
  return out;
}

/** A frost feather: a stem with barbs at 60°, themselves barbed. */
function feather(x: number, y: number, angle: number, length: number, level = 0): string {
  const cos = Math.cos(rad(angle));
  const sin = Math.sin(rad(angle));
  let d = `M${f1(x)} ${f1(y)}L${f1(x + cos * length)} ${f1(y + sin * length)}`;
  if (level < 2) {
    const n = level ? 4 : 11;
    for (let i = 1; i < n; i++) {
      const k = i / n;
      const sub = length * (level ? 0.3 : 0.4) * (1 - k * 0.85);
      if (sub < 2.5) continue;
      for (const s of [-60, 60]) d += feather(x + cos * length * k, y + sin * length * k, angle + s, sub, level + 1);
    }
  }
  return d;
}

/* ---------- 1 · January: frost growing on the glass, a cold floor of snow ---------- */
const FROST = [
  [1200, 262, -118, 120], [1140, 262, -96, 82], [1200, 170, -168, 84], [1062, 262, -80, 56], [1000, 262, -102, 44],
  [1200, 0, 148, 108], [1120, 0, 118, 58], [1200, 74, 172, 60], [930, 262, -84, 34], [860, 262, -98, 26],
].map(([x, y, a, l]) => feather(x!, y!, a!, l!)).join('');

function Frost() {
  const r = useIds();
  return (
    <>
      <Layer>
        <defs>
          <linearGradient id={r.id('floor')} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#a9c8ec" stopOpacity="0.4" />
            <stop offset="1" stopColor="#34567f" stopOpacity="0.12" />
          </linearGradient>
        </defs>
        <path d="M0 246C260 232 470 244 690 234C900 224 1050 232 1200 224V260H0Z" fill={r.url('floor')} />
      </Layer>
      <Layer move="b-breathe" time={11}>
        <path d={FROST} fill="none" stroke="#d5e8ff" strokeOpacity="0.26" strokeWidth="0.6" strokeLinecap="round" />
      </Layer>
    </>
  );
}

/* ---------- 2 · February: folds of burgundy silk with a rose-gold sheen ---------- */
const SILK = [
  { d: band(96, 34, 100, 760, 0.4), time: 26 },
  { d: band(150, 30, 86, 620, 2.1), time: 34 },
  { d: band(206, 24, 74, 700, 4), time: 30 },
];
function Silk() {
  const r = useIds();
  return (
    <>
      {SILK.map((s, i) => (
        <Layer key={i} move={i % 2 ? 'b-slide back' : 'b-slide'} time={s.time} blur={1.2}>
          <defs>
            <linearGradient id={r.id(`fold${i}`)} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#e38b84" stopOpacity="0.5" />
              <stop offset="0.12" stopColor="#a3263a" stopOpacity="0.42" />
              <stop offset="0.6" stopColor="#4d0a18" stopOpacity="0.35" />
              <stop offset="1" stopColor="#1c0309" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={r.id(`fade${i}`)} x1="0" x2="1">
              <stop offset="0.3" stopColor="#fff" stopOpacity="0.12" />
              <stop offset="0.72" stopColor="#fff" />
            </linearGradient>
            <mask id={r.id(`mask${i}`)} maskUnits="userSpaceOnUse" x="-120" y="0" width="1460" height="260">
              <rect x="-120" width="1460" height="260" fill={r.url(`fade${i}`)} />
            </mask>
          </defs>
          <path d={s.d} fill={r.url(`fold${i}`)} mask={r.url(`mask${i}`)} />
        </Layer>
      ))}
    </>
  );
}

/* ---------- 3 · March: the sugar bush at dusk, amber syrup running down the glass, late snow ---------- */
/** Syrup hanging from the top edge: [x, half-width, length] of each run. */
const RUNS = [[672, 3.6, 20], [702, 5.4, 46], [748, 3.8, 27], [1122, 5.6, 62], [1150, 3.4, 30], [1184, 4.6, 48]] as const;
const SYRUP =
  'M560 -6L560 3' +
  RUNS.map(([x, w, l], i) => {
    const from = i ? RUNS[i - 1]![0] + RUNS[i - 1]![1] : 560;
    const neck = w * 0.62;
    return `Q${f1((from + x - w) / 2)} ${i ? 5 : 4} ${f1(x - w)} 7C${f1(x - neck)} 10 ${f1(x - neck)} ${f1(l * 0.6)} ${f1(x - w * 0.86)} ${f1(l - w)}A${f1(w * 0.86)} ${f1(w * 0.95)} 0 0 0 ${f1(x + w * 0.86)} ${f1(l - w)}C${f1(x + neck)} ${f1(l * 0.6)} ${f1(x + neck)} 10 ${f1(x + w)} 7`;
  }).join('') +
  'Q1206 5 1240 5V-6Z';
const TRUNKS: { x: number; w: number; far?: boolean }[] = [
  { x: 652, w: 15, far: true }, { x: 838, w: 12, far: true }, { x: 1010, w: 13, far: true }, { x: 1092, w: 17, far: true },
  { x: 722, w: 30 }, { x: 1164, w: 38 },
];
const trunk = (x: number, w: number) => `M${x - w * 0.42} -8C${x - w * 0.46} 90 ${x - w * 0.5} 190 ${x - w * 0.86} 256H${x + w * 0.86}C${x + w * 0.5} 190 ${x + w * 0.46} 90 ${x + w * 0.42} -8Z`;
const BARK = TRUNKS.filter((k) => !k.far)
  .flatMap((k, n) => Array.from({ length: 16 }, (_, i) => `M${f1(k.x + (rand(i, 41 + n) - 0.5) * k.w * 0.72)} ${f1(rand(i, 51 + n) * 200)}q${f1((rand(i, 61) - 0.5) * 4)} 14 0 ${f1(20 + rand(i, 71 + n) * 30)}`))
  .join('');
function SugarBush() {
  const r = useIds();
  return (
    <>
      <Layer blur={3.2} opacity={0.75}>
        {TRUNKS.filter((k) => k.far).map((k) => (
          <path key={k.x} d={trunk(k.x, k.w)} fill="#2a1a12" />
        ))}
      </Layer>
      <Layer>
        <defs>
          {/* Lit from the side of the butterfly. */}
          <linearGradient id={r.id('left')}>
            <stop offset="0" stopColor="#0c0807" />
            <stop offset="0.62" stopColor="#2b1a10" />
            <stop offset="1" stopColor="#8a4e1d" />
          </linearGradient>
          <linearGradient id={r.id('right')}>
            <stop offset="0" stopColor="#8a4e1d" />
            <stop offset="0.38" stopColor="#2b1a10" />
            <stop offset="1" stopColor="#0c0807" />
          </linearGradient>
          <linearGradient id={r.id('steel')}>
            <stop offset="0" stopColor="#3b4048" />
            <stop offset="0.3" stopColor="#c9d0d8" />
            <stop offset="0.5" stopColor="#79818b" />
            <stop offset="0.82" stopColor="#e2b27a" />
            <stop offset="1" stopColor="#4a3524" />
          </linearGradient>
          <linearGradient id={r.id('snow')} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#f4f7fc" stopOpacity="0.9" />
            <stop offset="1" stopColor="#6f7f95" stopOpacity="0.4" />
          </linearGradient>
        </defs>
        {TRUNKS.filter((k) => !k.far).map((k) => (
          <path key={k.x} d={trunk(k.x, k.w)} fill={r.url(k.x < 950 ? 'left' : 'right')} />
        ))}
        <path d={BARK} fill="none" stroke="#050302" strokeOpacity="0.55" strokeWidth="1.1" strokeLinecap="round" />
        {/* The sap pail, hung from its spout. */}
        <g transform="translate(725 146)">
          <path d="M-3 -9L9 -5" stroke="#c9d0d8" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M-11 2Q0 -13 11 2" fill="none" stroke="#aab2bc" strokeWidth="0.9" />
          <path d="M-12 2H12L9.4 31Q0 34 -9.4 31Z" fill={r.url('steel')} />
          <path d="M-11.4 9Q0 12 11.4 9M-10 25Q0 28 10 25" fill="none" stroke="#1d2025" strokeOpacity="0.45" strokeWidth="0.9" />
          <ellipse cy="2" rx="12" ry="2.7" fill="#5a2a0b" stroke="#e6ebf1" strokeWidth="1" />
        </g>
        <path d="M0 253C130 242 240 249 350 244C470 237 560 244 640 235C690 229 742 227 800 235C880 244 960 234 1040 235C1100 235 1140 225 1200 221V260H0Z" fill={r.url('snow')} />
      </Layer>
      <Layer move="b-ooze" origin="50% 0" time={15}>
        <defs>
          <linearGradient id={r.id('syrup')} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="88">
            <stop offset="0" stopColor="#6e2c05" stopOpacity="0.95" />
            <stop offset="0.35" stopColor="#b9590c" stopOpacity="0.92" />
            <stop offset="1" stopColor="#ffb13d" stopOpacity="0.96" />
          </linearGradient>
        </defs>
        <path d={SYRUP} fill={r.url('syrup')} stroke="#ffcf83" strokeOpacity="0.4" strokeWidth="0.7" />
        {RUNS.map(([x, w, l]) => (
          <path key={x} d={`M${f1(x - w * 0.36)} ${f1(l * 0.35)}V${f1(l - w * 1.2)}`} stroke="#fff1d2" strokeOpacity="0.42" strokeWidth={f1(w * 0.16)} strokeLinecap="round" />
        ))}
      </Layer>
    </>
  );
}

/* ---------- 4 · April: three eggs in polished metal, a blossoming branch ---------- */
const EGGS = [
  { x: 706, y: 247, h: 62, tone: ['#fff2d4', '#cda766', '#5a401c'], rings: 3 },
  { x: 664, y: 250, h: 48, tone: ['#ffe9ec', '#c99aa4', '#573842'], rings: 2 },
  { x: 746, y: 251, h: 43, tone: ['#eeeafb', '#a59cc4', '#423c5a'], rings: 2 },
] as const;
const EGG = 'M0 -100C25 -100 38 -60 38 -37C38 -13 21 0 0 0C-21 0 -38 -13 -38 -37C-38 -60 -25 -100 0 -100Z';
const TWIG = branches(1210, 34, 172, 92, 4, 12, 24, 0.66);
const BLOSSOMS = [[1118, 48, 11], [1070, 30, 9], [1150, 74, 8], [1042, 58, 10], [1010, 28, 7], [1092, 78, 7], [1172, 22, 10], [986, 50, 6]] as const;
function Eggs() {
  const r = useIds();
  const egg = (i: number) => {
    const e = EGGS[i]!;
    return (
      <g transform={`scale(${e.h / 100})`}>
        <path d={EGG} fill={r.url(`metal${i}`)} />
        <g clipPath={r.url('egg')}>
          {Array.from({ length: e.rings }, (_, k) => (
            <path key={k} d={`M-44 ${-34 - k * 17}Q0 ${-22 - k * 17} 44 ${-34 - k * 17}`} fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="1.6" />
          ))}
          <path d={EGG} fill={r.url('shade')} />
          <ellipse cx="-14" cy="-68" rx="7" ry="17" transform="rotate(16 -14 -68)" fill="#fff" opacity="0.5" filter={r.url('soft')} />
        </g>
      </g>
    );
  };
  return (
    <>
      <Layer move="b-sway" origin="100% 12%" time={13}>
        <defs>
          <radialGradient id={r.id('petal')} cx="0.5" cy="1" r="1">
            <stop offset="0" stopColor="#e9a7b6" />
            <stop offset="0.6" stopColor="#fbe3e8" />
            <stop offset="1" stopColor="#fffafa" />
          </radialGradient>
        </defs>
        <g fill="none" stroke="#7b5f4c" strokeLinecap="round">
          {TWIG.map((d, i) => (
            <path key={i} d={d} strokeWidth={[3, 1.9, 1.2, 0.8][i]} />
          ))}
        </g>
        {BLOSSOMS.map(([x, y, s], i) => (
          <g key={i} transform={`translate(${x} ${y}) rotate(${i * 47}) scale(${s / 10})`}>
            {[0, 72, 144, 216, 288].map((a) => (
              <path key={a} d="M0 0C-7 -3 -6.5 -11 -1 -12.4L0 -11.2L1 -12.4C6.5 -11 7 -3 0 0Z" transform={`rotate(${a})`} fill={r.url('petal')} />
            ))}
            <circle r="1.9" fill="#d9a441" />
          </g>
        ))}
      </Layer>
      <Layer>
        <defs>
          <clipPath id={r.id('egg')}>
            <path d={EGG} />
          </clipPath>
          <filter id={r.id('soft')} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
          <radialGradient id={r.id('shade')} cx="0.34" cy="0.28" r="0.85">
            <stop offset="0.45" stopColor="#000" stopOpacity="0" />
            <stop offset="0.85" stopColor="#000" stopOpacity="0.42" />
            <stop offset="1" stopColor="#fff" stopOpacity="0.16" />
          </radialGradient>
          {EGGS.map((e, i) => (
            <linearGradient key={i} id={r.id(`metal${i}`)} x1="0" x2="1" y1="0.1" y2="0.9">
              <stop offset="0" stopColor={e.tone[1]} />
              <stop offset="0.28" stopColor={e.tone[0]} />
              <stop offset="0.55" stopColor={e.tone[1]} />
              <stop offset="0.85" stopColor={e.tone[2]} />
              <stop offset="1" stopColor={e.tone[1]} />
            </linearGradient>
          ))}
        </defs>
        {[1, 2, 0].map((i) => (
          <g key={i} transform={`translate(${EGGS[i]!.x} ${EGGS[i]!.y})`}>
            <ellipse cy="0" rx={EGGS[i]!.h * 0.46} ry="4" fill="#000" opacity="0.55" filter={r.url('soft')} />
            {egg(i)}
          </g>
        ))}
      </Layer>
    </>
  );
}

/* ---------- 5 · May and 9 · September: slender botanical stems, some out of focus ---------- */
interface Stem {
  x: number;
  h: number;
  bend: number;
  pairs: number;
  leaf: number;
  far?: boolean;
}
const MEADOW: Stem[] = [
  { x: 1186, h: 206, bend: -70, pairs: 11, leaf: 40 },
  { x: 1150, h: 128, bend: -34, pairs: 8, leaf: 32 },
  { x: 736, h: 104, bend: 26, pairs: 8, leaf: 27 },
  { x: 770, h: 66, bend: 24, pairs: 6, leaf: 21 },
  { x: 1090, h: 176, bend: 56, pairs: 7, leaf: 68, far: true },
  { x: 690, h: 122, bend: -30, pairs: 6, leaf: 52, far: true },
];
const UNDERWOOD: Stem[] = [
  { x: 1192, h: 220, bend: -96, pairs: 17, leaf: 44 },
  { x: 1156, h: 140, bend: -74, pairs: 14, leaf: 32 },
  { x: 726, h: 96, bend: 52, pairs: 13, leaf: 25 },
  { x: 1064, h: 190, bend: 90, pairs: 13, leaf: 62, far: true },
  { x: 700, h: 150, bend: -60, pairs: 12, leaf: 48, far: true },
  { x: 900, h: 150, bend: 60, pairs: 12, leaf: 48, far: true },
];
function Stems({ stems, tip, base }: { stems: Stem[]; tip: string; base: string }) {
  const r = useIds();
  const draw = (far: boolean) =>
    stems
      .filter((s) => !!s.far === far)
      .map((s, i) => {
        const p = frond(s.h, s.bend, s.pairs, s.leaf);
        return (
          <g key={i} transform={`translate(${s.x} 264)`}>
            <path d={p.leaves} fill={r.url(far ? 'far' : 'near')} />
            <path d={p.stem} fill="none" stroke={base} strokeWidth="1.3" />
          </g>
        );
      });
  const fill = (n: string) => (
    <defs>
      <linearGradient id={r.id(n)} x1="0.2" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor={tip} />
        <stop offset="1" stopColor={base} stopOpacity="0.55" />
      </linearGradient>
    </defs>
  );
  return (
    <>
      <Layer move="b-sway back" origin="82% 100%" time={17} blur={5} opacity={0.42}>
        {fill('far')}
        {draw(true)}
      </Layer>
      <Layer move="b-sway" origin="82% 100%" time={12} opacity={0.88}>
        {fill('near')}
        {draw(false)}
      </Layer>
    </>
  );
}

/* ---------- 6 · June: the sun behind the butterfly, turning rays, high thin clouds ---------- */
const CLOUDS = [[620, 196, 190, 13], [760, 214, 240, 16], [1080, 204, 200, 14], [900, 232, 330, 18], [560, 60, 130, 7], [1130, 44, 120, 7]] as const;
const Solstice = () => (
  <>
    <div className="b-sun">
      <div className="b-rays" />
    </div>
    <Layer move="b-slide" time={48} blur={9} opacity={0.6}>
      {CLOUDS.map(([x, y, w, h], i) => (
        <ellipse key={i} cx={x} cy={y} rx={w} ry={h} fill="#e9f4ff" opacity={i < 4 ? 0.34 : 0.24} />
      ))}
    </Layer>
  </>
);

/* ---------- 7 · July: the sun setting behind the butterfly, its reflection wavering in the heat ---------- */
const GLITTER = Array.from({ length: 9 }, (_, i) => ({ y: 208 + i * 5.6, w: 118 + i * 13 - (i % 2) * 34, o: 0.62 - i * 0.055 }));
function Sunset() {
  const r = useIds();
  return (
    <>
      <Layer>
        <defs>
          <linearGradient id={r.id('disc')} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#ffd98a" />
            <stop offset="0.55" stopColor="#ff8a3c" />
            <stop offset="1" stopColor="#d8404a" />
          </linearGradient>
          <linearGradient id={r.id('haze')} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#ff9a4d" stopOpacity="0" />
            <stop offset="1" stopColor="#ff9a4d" stopOpacity="0.3" />
          </linearGradient>
          <linearGradient id={r.id('sea')} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#5e2219" />
            <stop offset="1" stopColor="#150604" />
          </linearGradient>
          <clipPath id={r.id('sky')}>
            <rect width="1200" height="204" />
          </clipPath>
        </defs>
        <rect y="120" width="1200" height="84" fill={r.url('haze')} />
        <circle cx="955" cy="172" r="98" fill={r.url('disc')} opacity="0.9" clipPath={r.url('sky')} />
        <rect y="204" width="1200" height="56" fill={r.url('sea')} opacity="0.9" />
        <rect y="203.4" width="1200" height="0.9" fill="#ffcf94" opacity="0.45" />
      </Layer>
      {[0, 1].map((k) => (
        <Layer key={k} move={k ? 'b-waver back' : 'b-waver'} origin="79.6% 50%" time={k ? 5 : 6.5} blur={0.7}>
          {GLITTER.filter((_, i) => i % 2 === k).map((g, i) => (
            <ellipse key={i} cx="955" cy={g.y} rx={g.w / 2 + 14} ry="1.5" fill="#ffb469" opacity={g.o} />
          ))}
        </Layer>
      ))}
    </>
  );
}

/* ---------- 8 · August: turquoise water, light moving through it ---------- */
const WATER = [
  { d: band(120, 20, 150, 520, 1), time: 22, o: 0.34 },
  { d: band(168, 16, 110, 430, 3), time: 17, o: 0.42 },
  { d: band(212, 11, 70, 340, 5), time: 13, o: 0.55 },
];
const CAUSTICS = Array.from({ length: 9 }, (_, i) => band(126 + i * 15, 6 + i * 0.4, 2.6 + (i % 3) * 1.3, 190 + (i % 4) * 46, i * 1.9)).join('');
function Water() {
  const r = useIds();
  return (
    <>
      {WATER.map((w, i) => (
        <Layer key={i} move={i % 2 ? 'b-slide back' : 'b-slide'} time={w.time} opacity={w.o}>
          <defs>
            <linearGradient id={r.id(`w${i}`)} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#a4fff4" />
              <stop offset="0.06" stopColor="#2cc3bf" />
              <stop offset="1" stopColor="#064a5a" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={w.d} fill={r.url(`w${i}`)} />
        </Layer>
      ))}
      <Layer move="b-slide back" time={11} blur={0.8} opacity={0.4}>
        <defs>
          <linearGradient id={r.id('lit')} x1="0" x2="1">
            <stop offset="0.35" stopColor="#d8fffa" stopOpacity="0" />
            <stop offset="0.8" stopColor="#d8fffa" />
            <stop offset="1" stopColor="#d8fffa" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        <path d={CAUSTICS} fill={r.url('lit')} />
      </Layer>
    </>
  );
}

/* ---------- 10 · October: a veiled moon behind bare branches, violet mist ---------- */
const BOUGH = branches(1214, 206, -148, 104, 6, 31, 25, 0.74);
const BOUGH_FAR = branches(620, 272, -62, 62, 6, 47, 26, 0.76);
const MIST = band(196, 14, 80, 640, 1.2);
function Moon() {
  const r = useIds();
  return (
    <>
      <Layer>
        <defs>
          <radialGradient id={r.id('halo')}>
            <stop offset="0.2" stopColor="#ffd9ae" stopOpacity="0.42" />
            <stop offset="0.45" stopColor="#b47adf" stopOpacity="0.17" />
            <stop offset="1" stopColor="#7a3fae" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={r.id('moon')} cx="0.4" cy="0.35" r="0.75">
            <stop offset="0" stopColor="#fff1da" />
            <stop offset="0.7" stopColor="#edc696" />
            <stop offset="1" stopColor="#b98256" />
          </radialGradient>
          <filter id={r.id('soft')}>
            <feGaussianBlur stdDeviation="3.4" />
          </filter>
        </defs>
        <circle cx="812" cy="78" r="160" fill={r.url('halo')} />
        <circle cx="812" cy="78" r="42" fill={r.url('moon')} opacity="0.86" />
        <g filter={r.url('soft')} fill="#9a6c4c" opacity="0.34">
          <ellipse cx="797" cy="66" rx="12" ry="9" />
          <ellipse cx="818" cy="90" rx="13" ry="7" />
          <ellipse cx="800" cy="99" rx="7" ry="5" />
        </g>
      </Layer>
      <Layer move="b-sway" origin="100% 90%" time={16}>
        {[BOUGH, BOUGH_FAR].map((b, n) => (
          <g key={n} fill="none" stroke={n ? '#1a0c28' : '#0d0514'} strokeLinecap="round">
            {b.map((d, i) => (
              <path key={i} d={d} strokeWidth={[5.4, 3.4, 2.1, 1.3, 0.8, 0.5][i]! * (n ? 0.6 : 1)} />
            ))}
          </g>
        ))}
      </Layer>
      <Layer move="b-slide" time={30} blur={10} opacity={0.5}>
        <path d={MIST} fill="#7e4bb8" />
      </Layer>
    </>
  );
}

/* ---------- 11 · November: brushed graphite, banks of fog ---------- */
const BRUSHED = Array.from({ length: 110 }, (_, i) => {
  const x = rand(i, 3) * 1100 - 60;
  return `M${f1(x)} ${f1(rand(i, 4) * 260)}h${f1(120 + rand(i, 5) * 420)}`;
}).join('');
const Graphite = () => (
  <>
    <Layer>
      <path d={BRUSHED} stroke="#dfe6ee" strokeOpacity="0.05" strokeWidth="0.8" />
    </Layer>
    <Layer move="b-slide" time={38} blur={16} opacity={0.34}>
      <path d={band(186, 14, 90, 700, 0.6)} fill="#a7b1bc" />
    </Layer>
    <Layer move="b-slide back" time={29} blur={12} opacity={0.26}>
      <path d={band(218, 10, 60, 520, 3)} fill="#c6ced6" />
    </Layer>
  </>
);

/* ---------- 12 · December: a lit tree in the distance, fir boughs and glass ornaments up close, snow ---------- */
const TREE = { x: 742, top: 44, base: 244, half: 58 };
/** Half-width of the tree at height t (0 top, 1 bottom), in soft tiers. */
const treeHalf = (t: number) => 3 + TREE.half * t * (0.8 + 0.2 * ((t * 5) % 1));
const TREE_SHAPE = (() => {
  const steps = Array.from({ length: 51 }, (_, i) => i / 50);
  const y = (k: number) => f1(TREE.top + k * (TREE.base - TREE.top));
  return `M${steps.map((k) => `${f1(TREE.x + treeHalf(k))} ${y(k)}`).join('L')}L${[...steps].reverse().map((k) => `${f1(TREE.x - treeHalf(k))} ${y(k)}`).join('L')}Z`;
})();
const TREE_LIGHTS = Array.from({ length: 78 }, (_, i) => {
  const k = 0.05 + 0.92 * Math.sqrt((i + 0.5) / 78);
  const u = (rand(i, 81) * 2 - 1) * 0.9;
  return { x: TREE.x + u * treeHalf(k), y: TREE.top + k * (TREE.base - TREE.top) - 3, r: 1.3 + rand(i, 82) ** 2 * 3.4, ruby: rand(i, 83) < 0.2, o: 0.55 + rand(i, 84) * 0.45, group: i % 2 };
});

/** A fir bough: needles along a drooping stem, sorted by tone (shadow, green, lit, snow-dusted). */
function bough(x: number, y: number, angle: number, length: number, droop: number, seed: number): string[] {
  const out = ['', '', '', ''];
  const n = Math.round(length * 1.5);
  const dx = Math.cos(rad(angle)) * length;
  const dy = Math.sin(rad(angle)) * length;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const px = x + dx * k;
    const py = y + dy * k + droop * k * k;
    const along = (Math.atan2(dy + 2 * droop * k, dx) * 180) / Math.PI;
    const side = i % 2 ? 1 : -1;
    const a = rad(along + side * (22 + rand(i, seed) * 38));
    const len = (11 + rand(i, seed + 1) * 9) * (1 - k * 0.45);
    const tone = rand(i, seed + 2);
    out[tone < 0.34 ? 0 : tone < 0.72 ? 1 : tone < 0.93 ? 2 : 3] += `M${f1(px)} ${f1(py)}q${f1(Math.cos(a) * len * 0.5)} ${f1(Math.sin(a) * len * 0.5 - 0.8)} ${f1(Math.cos(a) * len)} ${f1(Math.sin(a) * len)}`;
  }
  return out;
}
const BOUGHS = [
  bough(1216, 8, 176, 196, 26, 91), bough(1214, -8, 168, 150, 40, 92), bough(1212, 26, 150, 112, 18, 93), bough(1214, 58, 128, 74, 16, 94),
  bough(1096, -12, 176, 176, 26, 95), bough(1060, -14, 158, 96, 14, 96), bough(1150, -10, 128, 78, 14, 97),
];
/** Glass ornaments: where the thread starts, where the ball hangs, its radius. */
const ORNAMENTS = [
  { x: 1144, from: 30, y: 78, r: 14, tone: 'ruby' }, { x: 1178, from: 44, y: 112, r: 11, tone: 'gold' },
  { x: 954, from: 6, y: 38, r: 10, tone: 'ruby' }, { x: 1112, from: 26, y: 52, r: 8, tone: 'gold' }, { x: 1190, from: 30, y: 62, r: 8, tone: 'ruby' },
] as const;
const FAR_LIGHTS = Array.from({ length: 20 }, (_, i) => {
  const x = 560 + rand(i, 1) * 640;
  return { x, y: 20 + rand(i, 2) * 180, r: 7 + rand(i, 3) ** 1.6 * 20, o: (0.1 + rand(i, 4) * 0.2) * Math.min(1, (x - 480) / 260), tone: i % 4 === 1 ? 'red' : 'warm' };
});
function Christmas() {
  const r = useIds();
  return (
    <>
      <Layer move="b-breathe" time={9} blur={1}>
        <defs>
          {[['warm', '#ffcf7a', '#fff0cb'], ['red', '#c22a35', '#ff8c86']].map(([n, inner, edge]) => (
            <radialGradient key={n} id={r.id(n!)}>
              <stop offset="0" stopColor={inner} stopOpacity="0.55" />
              <stop offset="0.86" stopColor={inner} stopOpacity="0.75" />
              <stop offset="0.95" stopColor={edge} />
              <stop offset="1" stopColor={edge} stopOpacity="0" />
            </radialGradient>
          ))}
        </defs>
        {FAR_LIGHTS.map((l, i) => (
          <circle key={i} cx={f1(l.x)} cy={f1(l.y)} r={f1(l.r)} fill={r.url(l.tone)} opacity={l.o.toFixed(2)} />
        ))}
      </Layer>

      {/* The tree, slightly out of focus, then its lights in two groups that breathe in turn. */}
      <Layer blur={2.2}>
        <defs>
          <radialGradient id={r.id('aura')}>
            <stop offset="0" stopColor="#ffc866" stopOpacity="0.5" />
            <stop offset="1" stopColor="#ffc866" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={r.id('fir')} x1="0" x2="1" y1="0" y2="0.4">
            <stop offset="0" stopColor="#0b2a1c" />
            <stop offset="0.6" stopColor="#1c5237" />
            <stop offset="1" stopColor="#123c28" />
          </linearGradient>
        </defs>
        <ellipse cx={TREE.x} cy="160" rx="120" ry="130" fill={r.url('aura')} opacity="0.7" />
        <path d={TREE_SHAPE} fill={r.url('fir')} />
      </Layer>
      {[0, 1].map((g) => (
        <Layer key={g} move={g ? 'b-breathe back' : 'b-breathe'} time={g ? 4.5 : 6} blur={0.5}>
          {TREE_LIGHTS.filter((l) => l.group === g).map((l, i) => (
            <circle key={i} cx={f1(l.x)} cy={f1(l.y)} r={f1(l.r)} fill={l.ruby ? '#ff4d55' : '#ffd88c'} opacity={l.o.toFixed(2)} />
          ))}
        </Layer>
      ))}
      <Layer>
        <defs>
          <radialGradient id={r.id('star')}>
            <stop offset="0" stopColor="#fff8e2" stopOpacity="0.9" />
            <stop offset="0.3" stopColor="#ffd98c" stopOpacity="0.4" />
            <stop offset="1" stopColor="#ffd98c" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={r.id('snow')} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.96" />
            <stop offset="1" stopColor="#a9b9c4" stopOpacity="0.72" />
          </linearGradient>
        </defs>
        <circle cx={TREE.x} cy={TREE.top - 5} r="26" fill={r.url('star')} />
        <path d="M0 -17Q0.9 -1.6 9 0Q0.9 1.6 0 17Q-0.9 1.6 -9 0Q-0.9 -1.6 0 -17Z" transform={`translate(${TREE.x} ${TREE.top - 5})`} fill="#fff3cf" />
        <path d="M0 254C160 243 330 250 480 245C590 241 660 233 760 236C880 240 990 246 1080 239C1130 235 1170 228 1200 226V260H0Z" fill={r.url('snow')} />
      </Layer>

      <Layer move="b-sway" origin="100% 0" time={12}>
        <defs>
          {[['ruby', '#ffb3b0', '#c4162b', '#4d0410'], ['gold', '#fff6d8', '#dba94c', '#5f3f0f']].map(([n, lit, body, dark]) => (
            <radialGradient key={n} id={r.id(n!)} cx="0.36" cy="0.3" r="0.78">
              <stop offset="0" stopColor={lit} />
              <stop offset="0.28" stopColor={body} />
              <stop offset="0.82" stopColor={dark} />
              <stop offset="1" stopColor={body} />
            </radialGradient>
          ))}
        </defs>
        {ORNAMENTS.map((o) => (
          <g key={o.x}>
            <path d={`M${o.x} ${o.from}V${o.y - o.r}`} stroke="#e8c987" strokeOpacity="0.8" strokeWidth="0.7" />
            <circle cx={o.x} cy={o.y} r={o.r} fill={r.url(o.tone)} />
            <rect x={o.x - o.r * 0.22} y={o.y - o.r * 1.18} width={o.r * 0.44} height={o.r * 0.28} rx="0.8" fill="#e8c987" />
            <ellipse cx={o.x - o.r * 0.36} cy={o.y - o.r * 0.42} rx={o.r * 0.2} ry={o.r * 0.12} transform={`rotate(-38 ${f1(o.x - o.r * 0.36)} ${f1(o.y - o.r * 0.42)})`} fill="#fff" opacity="0.85" />
          </g>
        ))}
        <g fill="none" strokeLinecap="round">
          {BOUGHS.flatMap((b, n) => b.map((p, i) => <path key={`${n}-${i}`} d={p} stroke={['#0a2517', '#1a4c31', '#3a7a52', '#e9f2ee'][i]} strokeWidth={i === 3 ? 1 : 1.3} strokeOpacity={i === 3 ? 0.7 : 1} />))}
        </g>
      </Layer>
    </>
  );
}

const SCENES: Record<SceneId, () => ReactNode> = {
  frost: Frost,
  silk: Silk,
  sugar: SugarBush,
  eggs: Eggs,
  bloom: () => <Stems stems={MEADOW} tip="#f0a9c0" base="#5c7a5a" />,
  solstice: Solstice,
  sunset: Sunset,
  water: Water,
  forest: () => <Stems stems={UNDERWOOD} tip="#7f9a4e" base="#1d4a30" />,
  moon: Moon,
  graphite: Graphite,
  christmas: Christmas,
};

export function BannerScene({ theme }: { theme: BannerTheme }) {
  const photo = photoOf(theme.month);
  if (photo)
    return (
      <>
        <img className="b-photo" src={photo} alt="" decoding="async" draggable={false} />
        {lightsOf(theme.month).map((src, i) => (
          <img key={src} className="b-photo b-light" src={src} alt="" decoding="async" draggable={false} style={{ animationDuration: `${[5.5, 7, 6.2][i % 3]}s`, animationDelay: `${-i * 2.3}s` }} />
        ))}
      </>
    );
  const S = SCENES[theme.scene];
  return <S />;
}
