import { newSection, sectionsOf, withSections } from './layout.ts';
import type { SigBlock, SigDesign } from './types.ts';

let n = 0;
export const newId = () => `b${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

type Line = Extract<SigBlock, { type: 'line' }>;
type Text = Extract<SigBlock, { type: 'text' }>;

export const newBlock = {
  rich: (html = '<p>{{displayName}}</p>', extra: Partial<SigBlock> = {}): SigBlock => ({ id: newId(), type: 'rich', html, ...extra }) as SigBlock,
  text: (text = '{{displayName}}', extra: Partial<Text> = {}): SigBlock => ({ id: newId(), type: 'text', text, ...extra }),
  line: (text: string, icon: Line['icon'], link: Line['link']): SigBlock => ({ id: newId(), type: 'line', text, icon, link }),
  image: (): SigBlock => ({ id: newId(), type: 'image', src: '', width: 120, href: '', alt: '' }),
  social: (): SigBlock => ({ id: newId(), type: 'social', items: [{ network: 'linkedin', url: '' }] }),
  divider: (): SigBlock => ({ id: newId(), type: 'divider' }),
  spacer: (): SigBlock => ({ id: newId(), type: 'spacer', height: 8 }),
  legal: (text = ''): SigBlock => ({ id: newId(), type: 'legal', text }),
};

export function blockOfType(type: SigBlock['type']): SigBlock {
  switch (type) {
    case 'rich':
      return newBlock.rich('<p></p>');
    case 'text':
      return newBlock.text('');
    case 'line':
      return newBlock.line('', 'none', 'none');
    case 'image':
      return newBlock.image();
    case 'social':
      return newBlock.social();
    case 'divider':
      return newBlock.divider();
    case 'spacer':
      return newBlock.spacer();
    case 'legal':
      return newBlock.legal();
  }
}

const style = { font: 'Arial', size: 13, color: '#222222', accent: '#0f6cbd' };

export interface Preset {
  key: string;
  fr: string;
  en: string;
  /** 'layout' = a structure; 'theme' = a seasonal look with a greeting banner. */
  group: 'layout' | 'theme';
  emoji?: string;
  design: (lang?: 'fr' | 'en') => SigDesign;
}

const LAYOUTS: Preset[] = [
  {
    key: 'classic',
    group: 'layout',
    fr: 'Classique (une colonne)',
    en: 'Classic (one column)',
    design: () => ({
      style: { ...style },
      columns: 1,
      leftWidth: 140,
      left: [
        newBlock.rich('<p><strong style="font-size: 16px">{{displayName}}</strong></p><p style="color: #555555">{{jobTitle}}</p><p><strong>{{companyName}}</strong></p>'),
        newBlock.spacer(),
        newBlock.line('{{businessPhone}}', 'phone', 'tel'),
        newBlock.line('{{mobilePhone}}', 'mobile', 'tel'),
        newBlock.line('{{mail}}', 'mail', 'mailto'),
      ],
      right: [],
      footer: [],
    }),
  },
  {
    key: 'modern',
    group: 'layout',
    fr: 'Moderne (logo à gauche, infos à droite)',
    en: 'Modern (logo left, details right)',
    design: () => ({
      style: { ...style },
      columns: 2,
      leftWidth: 130,
      left: [newBlock.image()],
      right: [
        newBlock.rich('<p><strong style="font-size: 16px">{{displayName}}</strong></p><p style="color: #555555">{{jobTitle}}</p>'),
        newBlock.divider(),
        newBlock.line('{{businessPhone}}', 'phone', 'tel'),
        newBlock.line('{{mobilePhone}}', 'mobile', 'tel'),
        newBlock.line('{{mail}}', 'mail', 'mailto'),
        newBlock.line('{{street}}, {{city}} {{postalCode}}', 'pin', 'none'),
        newBlock.social(),
      ],
      footer: [newBlock.legal('Ce message et ses pièces jointes sont confidentiels. Si vous l’avez reçu par erreur, merci de nous en aviser et de le supprimer.')],
    }),
  },
  {
    key: 'short',
    group: 'layout',
    fr: 'Réponse courte',
    en: 'Short reply',
    design: () => ({
      style: { ...style, size: 12 },
      columns: 1,
      leftWidth: 140,
      left: [
        newBlock.rich('<p><strong>{{displayName}}</strong></p><p style="color: #555555">{{jobTitle}} — {{companyName}}</p>'),
        newBlock.line('{{mobilePhone}}', 'none', 'tel'),
      ],
      right: [],
      footer: [],
    }),
  },
  {
    key: 'blank',
    group: 'layout',
    fr: 'Page blanche (vide)',
    en: 'Blank (empty)',
    design: () => ({ style: { ...style }, columns: 1, leftWidth: 140, left: [], right: [], footer: [] }),
  },
];

/* ---------- seasonal themes ---------- */

export interface SigTheme {
  key: string;
  emoji: string;
  fr: string;
  en: string;
  accent: string;
  /** Banner background and text colour. */
  bg: string;
  fg: string;
  title: { fr: string; en: string };
  msg: { fr: string; en: string };
}

export const THEMES: SigTheme[] = [
  { key: 'christmas', emoji: '🎄', fr: 'Noël', en: 'Christmas', accent: '#c62828', bg: '#165b33', fg: '#ffffff', title: { fr: 'Joyeuses Fêtes !', en: 'Happy Holidays!' }, msg: { fr: 'Que cette période vous apporte joie et sérénité.', en: 'Wishing you joy and peace this season.' } },
  { key: 'newyear', emoji: '🎆', fr: 'Nouvel An', en: 'New Year', accent: '#b8860b', bg: '#1a1a2e', fg: '#ffd966', title: { fr: 'Bonne année !', en: 'Happy New Year!' }, msg: { fr: 'Tous nos vœux de succès et de santé.', en: 'Our best wishes for a great year ahead.' } },
  { key: 'valentine', emoji: '💝', fr: 'Saint-Valentin', en: 'Valentine’s Day', accent: '#d81b60', bg: '#d81b60', fg: '#ffffff', title: { fr: 'Joyeuse Saint-Valentin', en: 'Happy Valentine’s Day' }, msg: { fr: 'Merci de faire partie de notre histoire.', en: 'Thank you for being part of our story.' } },
  { key: 'spring', emoji: '🌷', fr: 'Printemps / Pâques', en: 'Spring / Easter', accent: '#2e7d32', bg: '#558b2f', fg: '#ffffff', title: { fr: 'Joyeux printemps !', en: 'Happy Spring!' }, msg: { fr: 'Beau temps, belles occasions à venir.', en: 'Sunny days and new opportunities ahead.' } },
  { key: 'summer', emoji: '☀️', fr: 'Été', en: 'Summer', accent: '#ef6c00', bg: '#f9a825', fg: '#222222', title: { fr: 'Bel été !', en: 'Enjoy the summer!' }, msg: { fr: 'Nos heures d’été peuvent varier.', en: 'Our summer hours may vary.' } },
  { key: 'halloween', emoji: '🎃', fr: 'Halloween', en: 'Halloween', accent: '#e65100', bg: '#212121', fg: '#ff9800', title: { fr: 'Joyeuse Halloween !', en: 'Happy Halloween!' }, msg: { fr: 'Pas de tour, que des bonnes surprises.', en: 'No tricks, just treats.' } },
  { key: 'sale', emoji: '🏷️', fr: 'Promotion', en: 'Sale', accent: '#d32f2f', bg: '#d32f2f', fg: '#ffffff', title: { fr: 'Promotion en cours', en: 'Sale on now' }, msg: { fr: 'Demandez-nous les détails de l’offre.', en: 'Ask us for the offer details.' } },
];

export const THEME_BANNER_ID = 'theme_banner';

/** Applies a theme to a design: accent colour and a greeting banner at the top of the footer (replacing a previous one). */
export function applyTheme(d: SigDesign, th: SigTheme, lang: 'fr' | 'en'): SigDesign {
  const banner = {
    id: THEME_BANNER_ID,
    type: 'rich',
    html: `<p style="text-align: center"><strong style="font-size: 15px; color: ${th.fg}">${th.emoji} ${th.title[lang]}</strong></p><p style="text-align: center"><span style="color: ${th.fg}">${th.msg[lang]}</span></p>`,
    bg: th.bg,
    align: 'center',
    space: 2,
  } as SigBlock;
  const out = sectionsOf(d).map((s) => ({ ...s, cols: s.cols.map((c) => c.filter((b) => b.id !== THEME_BANNER_ID)) }));
  const i = out.findIndex((s) => s.id === 'footer');
  if (i >= 0) out[i] = { ...out[i], cols: out[i].cols.map((c, k) => (k === 0 ? [banner, ...c] : c)) };
  else out.push(newSection(1, [[banner]]));
  return withSections({ ...d, style: { ...d.style, accent: th.accent } }, out);
}

export const hasTheme = (d: SigDesign): boolean => sectionsOf(d).some((s) => s.cols.some((c) => c.some((b) => b.id === THEME_BANNER_ID)));

export const removeTheme = (d: SigDesign): SigDesign =>
  withSections(d, sectionsOf(d).map((s) => ({ ...s, cols: s.cols.map((c) => c.filter((b) => b.id !== THEME_BANNER_ID)) })));

/** Layouts first, then one preset per theme (the modern layout dressed in that theme). */
export const PRESETS: Preset[] = [
  ...LAYOUTS,
  ...THEMES.map<Preset>((th) => ({
    key: `theme-${th.key}`,
    group: 'theme',
    emoji: th.emoji,
    fr: th.fr,
    en: th.en,
    design: (lang = 'fr') => applyTheme(LAYOUTS[1].design(), th, lang),
  })),
];

export const BLOCK_LABELS: Record<SigBlock['type'], { fr: string; en: string }> = {
  rich: { fr: 'Texte enrichi', en: 'Rich text' },
  text: { fr: 'Texte simple', en: 'Plain text' },
  line: { fr: 'Ligne de contact', en: 'Contact line' },
  image: { fr: 'Image (logo, photo, bannière)', en: 'Image (logo, photo, banner)' },
  social: { fr: 'Réseaux sociaux', en: 'Social links' },
  divider: { fr: 'Séparateur', en: 'Divider' },
  spacer: { fr: 'Espace', en: 'Spacer' },
  legal: { fr: 'Mention légale', en: 'Legal text' },
};

/** Blocks offered in the palette (plain text stays editable in older templates but is no longer offered). */
export const PALETTE: SigBlock['type'][] = ['rich', 'image', 'line', 'social', 'divider', 'spacer', 'legal'];

export const SAMPLE_PROFILE = {
  displayName: 'Marie Tremblay',
  givenName: 'Marie',
  surname: 'Tremblay',
  jobTitle: 'Directrice des ventes',
  department: 'Ventes',
  officeLocation: 'Québec',
  mail: 'marie.tremblay@exemple.ca',
  mobilePhone: '418 555-0142',
  businessPhone: '418 555-0100',
  companyName: 'Exemple inc.',
  street: '100, rue Principale',
  city: 'Québec',
  state: 'QC',
  postalCode: 'G1A 1A1',
  country: 'Canada',
};

/** A short label for a block in the structure list. */
export function blockSummary(b: SigBlock): string {
  const plain = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  switch (b.type) {
    case 'rich':
      return plain(b.html).slice(0, 38) || '…';
    case 'text':
    case 'legal':
      return b.text.slice(0, 38) || '…';
    case 'line':
      return b.text.slice(0, 38) || '…';
    case 'image':
      return b.src ? b.alt || b.src.split('/').pop() || '' : '…';
    case 'social':
      return b.items.map((i) => i.network).join(', ') || '…';
    case 'divider':
      return '———';
    case 'spacer':
      return `${b.height}px`;
  }
}
