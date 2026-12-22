/**
 * The 12 monthly editions of the dashboard banner: one entry per month, everything a theme changes is here.
 * The banner's layout, type and butterfly geometry never change; a theme only sets the light, the metal, the
 * backdrop (`scene`, drawn in BannerScene.tsx) and what floats in the air (`particles`, drawn in BannerParticles.tsx).
 */
import type { CSSProperties } from 'react';

export type SceneId = 'frost' | 'silk' | 'sugar' | 'eggs' | 'bloom' | 'solstice' | 'sunset' | 'water' | 'forest' | 'moon' | 'graphite' | 'christmas';
export type ParticleKind = 'dust' | 'snow' | 'crystal' | 'drop' | 'bubble' | 'petal' | 'leaf' | 'maple' | 'fog';
type Range = readonly [number, number];

export interface ParticleSpec {
  kind: ParticleKind;
  /** How many on a 1200 px wide banner (fewer on narrow ones). */
  count: number;
  /** Diameter, px. */
  size: Range;
  /** Pixels per second (falling, rising or drifting, by kind). */
  speed: Range;
  alpha: Range;
  colors: readonly string[];
}

export interface BannerTheme {
  /** 1 (January) to 12. */
  month: number;
  scene: SceneId;
  name: { fr: string; en: string };
  /** Backdrop gradient: top, middle, bottom. Always deep, so the light text stays readable. */
  sky: readonly [string, string, string];
  /** Light behind the butterfly, then the light rising from the lower left. */
  glow: readonly [string, string];
  /** Butterfly metal: lit, middle and shaded tones, and the colour of the light on its edges. */
  metal: { hi: string; mid: string; lo: string; light: string };
  /** The light that travels along the wings. */
  neon: string;
  /** The date line. */
  accent: string;
  particles: readonly ParticleSpec[];
}

export const BANNER_THEMES: readonly BannerTheme[] = [
  {
    month: 1,
    scene: 'frost',
    name: { fr: 'Hiver', en: 'Winter' },
    sky: ['#0b1a33', '#071021', '#02050c'],
    glow: ['#3f74b8', '#16325c'],
    metal: { hi: '#e4eef8', mid: '#8fa3b8', lo: '#34434f', light: '#eef6ff' },
    neon: '#5db8ff',
    accent: '#a9d6ff',
    particles: [
      { kind: 'snow', count: 60, size: [1.5, 4], speed: [10, 24], alpha: [0.35, 0.9], colors: ['#ffffff', '#dcebff'] },
      { kind: 'crystal', count: 9, size: [11, 20], speed: [7, 13], alpha: [0.3, 0.65], colors: ['#eaf4ff'] },
    ],
  },
  {
    month: 2,
    scene: 'silk',
    name: { fr: 'Saint-Valentin', en: 'Valentine’s Day' },
    sky: ['#33060f', '#1c0309', '#080103'],
    glow: ['#a02a3e', '#4a0b18'],
    metal: { hi: '#ffd3c2', mid: '#b8745f', lo: '#472019', light: '#ffe3d6' },
    neon: '#ff5a72',
    accent: '#f5b8a8',
    particles: [
      { kind: 'dust', count: 34, size: [1.5, 3.6], speed: [4, 10], alpha: [0.35, 0.85], colors: ['#ff5b6e', '#ff8f8a', '#f7bda6'] },
    ],
  },
  {
    month: 3,
    scene: 'sugar',
    name: { fr: 'Temps des sucres', en: 'Maple Syrup Season' },
    sky: ['#232833', '#15110f', '#070403'],
    glow: ['#c8701a', '#3b4a5f'],
    metal: { hi: '#ffc878', mid: '#ad5a17', lo: '#421b07', light: '#ffe6b8' },
    neon: '#ffa62e',
    accent: '#f7bf72',
    particles: [
      { kind: 'drop', count: 13, size: [6, 11], speed: [16, 34], alpha: [0.55, 0.95], colors: ['#f0901f', '#ffb84d'] },
      { kind: 'snow', count: 16, size: [1.3, 2.8], speed: [7, 14], alpha: [0.3, 0.65], colors: ['#ffffff'] },
      { kind: 'fog', count: 3, size: [220, 340], speed: [4, 8], alpha: [0.05, 0.09], colors: ['#ffdcae'] },
    ],
  },
  {
    month: 4,
    scene: 'eggs',
    name: { fr: 'Pâques', en: 'Easter' },
    sky: ['#2c2431', '#191420', '#09070c'],
    glow: ['#b08a72', '#54435f'],
    metal: { hi: '#fff0cf', mid: '#bd9d68', lo: '#4a381d', light: '#fff4dc' },
    neon: '#ffd9a0',
    accent: '#f2d8ae',
    particles: [
      { kind: 'petal', count: 12, size: [8, 14], speed: [9, 17], alpha: [0.45, 0.85], colors: ['#fbe4ea', '#f6d3c9', '#e6dcf3'] },
      { kind: 'dust', count: 14, size: [1.3, 2.6], speed: [3, 7], alpha: [0.3, 0.7], colors: ['#ffe7bd'] },
    ],
  },
  {
    month: 5,
    scene: 'bloom',
    name: { fr: 'Floraison', en: 'Spring Bloom' },
    sky: ['#371a2b', '#1e0e1a', '#0a0409'],
    glow: ['#c0668a', '#4d2a44'],
    metal: { hi: '#ffe3ea', mid: '#a98791', lo: '#3c2830', light: '#ffeaf1' },
    neon: '#ff9cc0',
    accent: '#f9bdd0',
    particles: [
      { kind: 'petal', count: 26, size: [11, 22], speed: [10, 20], alpha: [0.55, 1], colors: ['#f7b7cb', '#fbd9e2', '#e58fae'] },
    ],
  },
  {
    month: 6,
    scene: 'solstice',
    name: { fr: 'Solstice d’été', en: 'Summer Solstice' },
    sky: ['#12508c', '#0d3a69', '#071c36'],
    glow: ['#f0b64e', '#1d6cab'],
    metal: { hi: '#fff3d4', mid: '#b7a27c', lo: '#4a3f2a', light: '#fff2c8' },
    neon: '#ffd35e',
    accent: '#ffdf95',
    particles: [
      { kind: 'dust', count: 32, size: [1.4, 3.4], speed: [4, 10], alpha: [0.35, 0.85], colors: ['#ffe7a8', '#fff6dc'] },
    ],
  },
  {
    month: 7,
    scene: 'sunset',
    name: { fr: 'Chaleur d’été', en: 'Summer Heat' },
    sky: ['#3a1626', '#4a1c16', '#180806'],
    glow: ['#ee7a2c', '#6d2415'],
    metal: { hi: '#ffd9a6', mid: '#a86f3d', lo: '#41220f', light: '#ffe0b0' },
    neon: '#ffa23d',
    accent: '#ffc987',
    particles: [
      { kind: 'dust', count: 28, size: [1.4, 3.2], speed: [8, 18], alpha: [0.35, 0.85], colors: ['#ffb45e', '#ffd9a0', '#ff8350'] },
    ],
  },
  {
    month: 8,
    scene: 'water',
    name: { fr: 'Évasion d’été', en: 'Summer Escape' },
    sky: ['#075062', '#04323f', '#01141b'],
    glow: ['#25b9b4', '#0c5a7a'],
    metal: { hi: '#dcf8f6', mid: '#7aa5a8', lo: '#21474f', light: '#d9fffb' },
    neon: '#4df0e4',
    accent: '#98efe8',
    particles: [
      { kind: 'bubble', count: 20, size: [3, 9], speed: [8, 20], alpha: [0.25, 0.65], colors: ['#d5fffb'] },
      { kind: 'dust', count: 14, size: [1.2, 2.4], speed: [3, 8], alpha: [0.3, 0.7], colors: ['#a8fff5'] },
    ],
  },
  {
    month: 9,
    scene: 'forest',
    name: { fr: 'Transition d’automne', en: 'Autumn Transition' },
    sky: ['#14261b', '#0c1811', '#040806'],
    glow: ['#8c5a2c', '#1f4a30'],
    metal: { hi: '#ffc79c', mid: '#aa643a', lo: '#3f1f10', light: '#ffdcc0' },
    neon: '#ff9a55',
    accent: '#ecb488',
    particles: [
      { kind: 'leaf', count: 15, size: [12, 22], speed: [11, 20], alpha: [0.55, 0.95], colors: ['#c98a3a', '#8f9a45', '#b5602c', '#5f7d43'] },
    ],
  },
  {
    month: 10,
    scene: 'moon',
    name: { fr: 'Halloween', en: 'Halloween' },
    sky: ['#231336', '#150b22', '#07030c'],
    glow: ['#7a3fae', '#3c1d5c'],
    metal: { hi: '#c9bfd4', mid: '#5f5470', lo: '#1f1828', light: '#ffd2a6' },
    neon: '#ff8a2b',
    accent: '#ffae6b',
    particles: [
      { kind: 'fog', count: 6, size: [260, 420], speed: [5, 11], alpha: [0.1, 0.19], colors: ['#8a55c4', '#5f3a96'] },
      { kind: 'maple', count: 13, size: [17, 32], speed: [11, 21], alpha: [0.6, 1], colors: ['#c8561b', '#9c3a14', '#dd7a26'] },
    ],
  },
  {
    month: 11,
    scene: 'graphite',
    name: { fr: 'Fin d’automne', en: 'Late Autumn' },
    sky: ['#23272d', '#14171b', '#07080a'],
    glow: ['#6c7885', '#2b323a'],
    metal: { hi: '#bdc3c9', mid: '#737a82', lo: '#282c31', light: '#f1f5f9' },
    neon: '#cfe0f2',
    accent: '#c3ced9',
    particles: [
      { kind: 'fog', count: 8, size: [280, 480], speed: [6, 13], alpha: [0.09, 0.17], colors: ['#aab4c0', '#7d8894'] },
      { kind: 'snow', count: 20, size: [1.3, 3], speed: [9, 18], alpha: [0.3, 0.7], colors: ['#ffffff'] },
    ],
  },
  {
    month: 12,
    scene: 'christmas',
    name: { fr: 'Noël', en: 'Christmas' },
    sky: ['#07101e', '#040a13', '#02060c'],
    glow: ['#1c2b45', '#14233a'],
    metal: { hi: '#8f7f6a', mid: '#6b5e4e', lo: '#5f4726', light: '#ffce85' },
    neon: '#ffd98c',
    accent: '#f3d497',
    particles: [
      { kind: 'snow', count: 90, size: [2, 5.6], speed: [10, 24], alpha: [0.45, 0.95], colors: ['#ffffff', '#eaf1fb'] },
      { kind: 'crystal', count: 6, size: [10, 17], speed: [7, 13], alpha: [0.3, 0.6], colors: ['#fff6e2'] },
    ],
  },
];

export const themeOfMonth = (month: number): BannerTheme => BANNER_THEMES[month - 1] ?? BANNER_THEMES[0]!;

const TORONTO_MONTH = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'numeric' });
/** The month (1–12) in Toronto, wherever the browser is: the theme changes on the 1st at midnight there. */
export const torontoMonth = (now: Date): number => Number(TORONTO_MONTH.format(now));

/** A theme's colours as CSS variables, set on the banner (registered in banner.css, so they fade from one to the next). */
export const themeVars = (th: BannerTheme) =>
  ({
    '--b-sky1': th.sky[0],
    '--b-sky2': th.sky[1],
    '--b-sky3': th.sky[2],
    '--b-glow1': th.glow[0],
    '--b-glow2': th.glow[1],
    '--b-hi': th.metal.hi,
    '--b-mid': th.metal.mid,
    '--b-lo': th.metal.lo,
    '--b-light': th.metal.light,
    '--b-neon': th.neon,
    '--b-accent': th.accent,
  }) as CSSProperties;

/**
 * Photographic backgrounds: `backgrounds/01.webp` … `12.webp`, 2000 × 667 (3:1, like the banner then becomes), shown
 * whole. The butterfly is not in the picture: the live one is laid on the spot reserved for it (banner.css). A month without a file shows its drawn scene instead.
 * `12-light-1.webp`…: the same picture's lights on a transparent ground, which slowly dim in and out over it.
 * Only addresses are listed here; the browser downloads just the picture being shown.
 */
const PHOTOS = import.meta.glob<string>('./backgrounds/*.webp', { query: '?url', import: 'default', eager: true });
export const photoOf = (month: number): string | undefined => PHOTOS[`./backgrounds/${String(month).padStart(2, '0')}.webp`];
export const lightsOf = (month: number): string[] =>
  Object.keys(PHOTOS)
    .filter((k) => k.startsWith(`./backgrounds/${String(month).padStart(2, '0')}-light-`))
    .sort()
    .map((k) => PHOTOS[k]!);

/** The month to show: the person's own choice if there is one, otherwise the current month. */
export const bannerMonth = (chosen: number | undefined, now: Date): number =>
  chosen && Number.isInteger(chosen) && chosen <= 12 && chosen >= 1 ? chosen : torontoMonth(now);
