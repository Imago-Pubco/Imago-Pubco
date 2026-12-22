/**
 * What floats in the banner's air (snow, petals, leaves, dust, fog…), on one canvas.
 *
 * Kept light: each shape is painted once into a small sprite and then only stamped; 30 frames a second at most;
 * stopped when the banner is off screen or the tab hidden; a single still frame with `prefers-reduced-motion`.
 * A few items are close to the lens: larger, dimmer and out of focus.
 */
import { useEffect, useRef } from 'react';
import { cutoutsOf, type BannerTheme, type ParticleKind, type ParticleSpec } from './themes';
import { rand } from './random';

const FRAME_MS = 1000 / 30;
const BOX = 64;
/** An out-of-focus sprite is painted this small, then enlarged: a blur for free. */
const SOFT_BOX = 9;

/* Half of a maple leaf's outline, mirrored to make the whole. */
const MAPLE: readonly (readonly [number, number])[] = [
  [0, -30], [4.5, -20], [10.5, -23], [8.5, -9], [16.5, -17], [18.5, -12], [28, -13.5], [25, -5], [29, -2], [15.5, 8.5], [17.5, 13.5], [2.4, 11.5],
];

/** Paints one shape centred in a BOX × BOX square whose origin is its centre. */
function paint(g: CanvasRenderingContext2D, kind: ParticleKind, color: string) {
  const radial = (stops: [number, string][], r = 31, x = 0, y = 0) => {
    const f = g.createRadialGradient(x, y, 0, 0, 0, r);
    stops.forEach(([at, c]) => f.addColorStop(at, c));
    g.fillStyle = f;
  };
  const disc = (r = 31) => {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
  };
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  if (kind === 'dust') {
    /* A bright core in a halo: the item's size is the core's. */
    radial([[0, '#ffffff'], [0.16, color], [0.24, `${color}66`], [1, `${color}00`]]);
    disc();
  } else if (kind === 'snow') {
    radial([[0, color], [0.55, `${color}e0`], [1, `${color}00`]]);
    disc();
  } else if (kind === 'fog') {
    radial([[0, color], [0.45, `${color}88`], [1, `${color}00`]]);
    disc();
  } else if (kind === 'crystal') {
    g.lineWidth = 1.9;
    for (let a = 0; a < 6; a++) {
      g.save();
      g.rotate((a * Math.PI) / 3);
      g.beginPath();
      for (const [y, w] of [[-10, 5], [-17, 7], [-24, 5]] as const) {
        g.moveTo(-w, y - w * 0.8);
        g.lineTo(0, y);
        g.lineTo(w, y - w * 0.8);
      }
      g.moveTo(0, 0);
      g.lineTo(0, -30);
      g.stroke();
      g.restore();
    }
  } else if (kind === 'bubble' || kind === 'drop') {
    if (kind === 'drop') {
      g.beginPath();
      g.moveTo(0, -30);
      g.bezierCurveTo(4, -14, 15, -4, 15, 11);
      g.arc(0, 11, 15, 0, Math.PI);
      g.bezierCurveTo(-15, -4, -4, -14, 0, -30);
      radial([[0, `${color}18`], [0.6, `${color}40`], [1, `${color}d0`]], 30, 3, 4);
      g.fill();
    } else {
      radial([[0, `${color}00`], [0.72, `${color}1c`], [0.93, `${color}b8`], [1, `${color}00`]]);
      disc();
    }
    g.fillStyle = '#ffffffdd';
    g.beginPath();
    g.ellipse(kind === 'drop' ? -6 : -12, kind === 'drop' ? 7 : -14, 3, 6, 0.6, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'petal') {
    g.beginPath();
    g.moveTo(0, 29);
    g.bezierCurveTo(-24, 14, -24, -20, -5, -28);
    g.quadraticCurveTo(-1, -25, 1, -21);
    g.quadraticCurveTo(4, -26, 8, -28);
    g.bezierCurveTo(25, -17, 22, 15, 0, 29);
    const f = g.createLinearGradient(-14, -28, 10, 29);
    f.addColorStop(0, '#fffafb');
    f.addColorStop(0.5, color);
    f.addColorStop(1, shade(color, 0.62));
    g.fillStyle = f;
    g.fill();
  } else {
    g.beginPath();
    if (kind === 'maple') {
      MAPLE.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      [...MAPLE].reverse().forEach(([x, y]) => g.lineTo(-x, y));
    } else {
      g.moveTo(0, -30);
      g.bezierCurveTo(17, -17, 17, 8, 0, 22);
      g.bezierCurveTo(-17, 8, -17, -17, 0, -30);
    }
    g.closePath();
    const f = g.createLinearGradient(-20, -26, 20, 24);
    f.addColorStop(0, shade(color, 1.35));
    f.addColorStop(0.5, color);
    f.addColorStop(1, shade(color, 0.5));
    g.fillStyle = f;
    g.fill();
    g.strokeStyle = shade(color, 0.45);
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(0, -24);
    g.lineTo(0, 30);
    const veins = kind === 'maple' ? [[0, 10, 22, -8], [0, 10, 13, -14], [0, 11, 13, 9]] : [[0, -12, 8, -19], [0, -2, 10, -9], [0, 8, 9, 1]];
    for (const [x, y, x2, y2] of veins as [number, number, number, number][]) {
      g.moveTo(x, y);
      g.lineTo(x2, y2);
      g.moveTo(x, y);
      g.lineTo(-x2, y2);
    }
    g.stroke();
  }
}

/** A hex colour made lighter (k > 1) or darker (k < 1). */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${[16, 8, 0].map((b) => Math.min(255, Math.round(((n >> b) & 255) * k))).join(',')})`;
}

function sprite(kind: ParticleKind, color: string, box: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = box;
  const g = c.getContext('2d')!;
  g.translate(box / 2, box / 2);
  g.scale((box / BOX) * 0.94, (box / BOX) * 0.94);
  paint(g, kind, color);
  return c;
}

/** A cut-out picture as a sprite: empty until it has loaded, then `ready` is called. */
function photoSprite(src: string, box: number, ready: () => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = box;
  const img = new Image();
  img.onload = () => {
    c.getContext('2d')!.drawImage(img, 0, 0, box, box);
    ready();
  };
  img.src = src;
  return c;
}

interface Item {
  kind: ParticleKind;
  img: HTMLCanvasElement;
  /** Start position, as a share of the banner. */
  x: number;
  y: number;
  size: number;
  speed: number;
  alpha: number;
  /** Sideways swing (px) and its pace. */
  sway: number;
  pace: number;
  phase: number;
  spin: number;
}

function itemsOf(theme: BannerTheme, width: number, ready: () => void): Item[] {
  const specs: readonly ParticleSpec[] = theme.particles;
  const density = Math.min(1.25, Math.max(0.4, width / 1200));
  return specs.flatMap((s, k) => {
    const cut = cutoutsOf(theme.month, s.kind);
    const make = (box: number) => (cut.length ? cut.map((src) => photoSprite(src, box, ready)) : s.colors.map((c) => sprite(s.kind, c, box)));
    const crisp = make(BOX * 2);
    const soft = make(SOFT_BOX);
    const n = Math.max(1, Math.round(s.count * density));
    return Array.from({ length: n }, (_, i): Item => {
      const r = (j: number) => rand(i + k * 97 + s.kind.length * 13, j);
      const between = ([a, b]: readonly [number, number], j: number) => a + r(j) * (b - a);
      const near = s.kind !== 'fog' && s.kind !== 'crystal' && i % 8 === 3;
      const floats = s.kind === 'petal' || s.kind === 'leaf' || s.kind === 'maple';
      const c = Math.floor(r(1) * crisp.length);
      return {
        kind: s.kind,
        img: (near ? soft : crisp)[c]!,
        x: (i + r(2)) / n,
        y: r(3),
        size: between(s.size, 4) * (near ? 2.1 : 1) * (s.kind === 'dust' ? 5 : 1),
        speed: between(s.speed, 5) * (near ? 1.35 : 1),
        alpha: between(s.alpha, 6) * (near ? 0.4 : 1),
        sway: s.kind === 'drop' ? 0 : floats ? 16 + r(7) * 22 : 5 + r(7) * 10,
        pace: 0.25 + r(8) * 0.45,
        phase: r(9) * Math.PI * 2,
        spin: (r(10) - 0.5) * (floats ? 0.9 : 0.3),
      };
    });
  });
}

/** Draws the whole scene as it is `t` seconds in: positions are a function of time, nothing accumulates. */
function draw(g: CanvasRenderingContext2D, items: Item[], w: number, h: number, dpr: number, t: number) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w * dpr, h * dpr);
  for (const p of items) {
    const wave = Math.sin(t * p.pace + p.phase);
    const m = p.size;
    const spanY = h + m * 2;
    const spanX = w + m * 2;
    let x = p.x * w + wave * p.sway;
    let y: number;
    let alpha = p.alpha;
    if (p.kind === 'fog') {
      x = ((p.x * spanX + t * p.speed) % spanX) - m;
      y = h * (0.45 + p.y * 0.6) + wave * 8;
    } else if (p.kind === 'dust' || p.kind === 'bubble') {
      y = spanY - ((p.y * spanY + t * p.speed) % spanY) - m;
      if (p.kind === 'dust') alpha *= 0.55 + 0.45 * Math.sin(t * p.pace * 2.6 + p.phase * 3);
    } else {
      y = ((p.y * spanY + t * p.speed) % spanY) - m;
      x += (y / h) * p.sway * 0.8;
    }
    /* Quieter behind the greeting, so the text stays easy to read. */
    const quiet = p.kind === 'snow' ? 0.75 : p.kind === 'petal' ? 0.6 : 0.4;
    alpha *= quiet + (1 - quiet) * Math.min(1, Math.max(0, (x / w - 0.32) / 0.25));
    if (alpha < 0.01) continue;

    const turning = p.kind !== 'drop' && p.kind !== 'fog' && p.kind !== 'bubble';
    const a = turning ? p.phase + t * p.spin : 0;
    /* Petals and leaves tumble: seen from the side now and then. */
    const flip = p.kind === 'petal' || p.kind === 'leaf' || p.kind === 'maple' ? 0.35 + 0.65 * Math.abs(Math.cos(t * p.pace * 1.3 + p.phase)) : 1;
    const cos = Math.cos(a) * dpr;
    const sin = Math.sin(a) * dpr;
    g.globalAlpha = Math.min(1, alpha);
    g.setTransform(cos * flip, sin * flip, -sin, cos, x * dpr, y * dpr);
    g.drawImage(p.img, -m / 2, -m / 2, m, m);
  }
}

export function BannerParticles({ theme }: { theme: BannerTheme }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    let w = 0;
    let h = 0;
    let items: Item[] = [];
    let visible = true;
    let raf = 0;
    let last = 0;
    /* Starts well into the movement, so nothing appears to begin. */
    let t = 40;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const elapsed = now - last;
      if (elapsed < FRAME_MS - 2) return;
      last = now;
      t += Math.min(elapsed, 100) / 1000;
      draw(g, items, w, h, dpr, t);
    };
    const update = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (!w || !h) return;
      draw(g, items, w, h, dpr, t);
      if (visible && !document.hidden && !still.matches) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    const sized = new ResizeObserver(() => {
      const nw = canvas.clientWidth;
      const nh = canvas.clientHeight;
      if (nw === w && nh === h) return;
      w = nw;
      h = nh;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      items = itemsOf(theme, w, () => raf || update());
      update();
    });
    const seen = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      update();
    });
    sized.observe(canvas);
    seen.observe(canvas);
    document.addEventListener('visibilitychange', update);
    still.addEventListener('change', update);
    return () => {
      cancelAnimationFrame(raf);
      sized.disconnect();
      seen.disconnect();
      document.removeEventListener('visibilitychange', update);
      still.removeEventListener('change', update);
    };
  }, [theme]);

  return <canvas ref={ref} className="b-canvas" />;
}
