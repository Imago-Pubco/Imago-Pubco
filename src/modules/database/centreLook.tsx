import { Boxes, Brush, Check, Cog, Cpu, Droplets, Factory, Flame, Gem, Hammer, Layers, Package, Palette, Printer, Ruler, Scissors, ShieldCheck, Sparkles, Syringe, Truck, Warehouse, Wrench } from 'lucide-react';
import type { ComponentType } from 'react';
import { useI18n } from '@/i18n';
import type { WorkCentre } from '../estimating/types';

type IconCmp = ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean | 'true' }>;

/** The logos a work centre can wear (key = what is stored on the centre). */
export const CENTRE_ICONS: Record<string, { Icon: IconCmp; fr: string; en: string }> = {
  printer: { Icon: Printer, fr: 'Impression', en: 'Printing' },
  syringe: { Icon: Syringe, fr: 'Injection', en: 'Injection' },
  warehouse: { Icon: Warehouse, fr: 'Entrepôt', en: 'Warehouse' },
  palette: { Icon: Palette, fr: 'Studio', en: 'Studio' },
  shield: { Icon: ShieldCheck, fr: 'Qualité', en: 'Quality' },
  scissors: { Icon: Scissors, fr: 'Découpe', en: 'Cutting' },
  layers: { Icon: Layers, fr: 'Lamination', en: 'Lamination' },
  boxes: { Icon: Boxes, fr: 'Salle', en: 'Room' },
  package: { Icon: Package, fr: 'Emballage', en: 'Packaging' },
  truck: { Icon: Truck, fr: 'Expédition', en: 'Shipping' },
  factory: { Icon: Factory, fr: 'Usine', en: 'Factory' },
  cog: { Icon: Cog, fr: 'Machine', en: 'Machine' },
  wrench: { Icon: Wrench, fr: 'Mécanique', en: 'Mechanics' },
  hammer: { Icon: Hammer, fr: 'Atelier', en: 'Workshop' },
  brush: { Icon: Brush, fr: 'Finition', en: 'Finishing' },
  ruler: { Icon: Ruler, fr: 'Mesure', en: 'Measure' },
  flame: { Icon: Flame, fr: 'Chaleur', en: 'Heat' },
  droplets: { Icon: Droplets, fr: 'Vernis', en: 'Coating' },
  cpu: { Icon: Cpu, fr: 'Numérique', en: 'Digital' },
  sparkles: { Icon: Sparkles, fr: 'Spécial', en: 'Special' },
  gem: { Icon: Gem, fr: 'Numismatique', en: 'Numismatics' },
};

/** Colors dark enough for a white logo on top; each is told apart from the others by hue. */
export const CENTRE_COLORS = ['#d92b2b', '#2563eb', '#15803d', '#b45309', '#7c3aed', '#0f766e', '#be185d', '#475569'];

/** Logo and color of the shop's starting stations (see STARTER_CENTRES in WorkCentres.tsx). */
const BY_NAME: [RegExp, string, string][] = [
  [/imprim|print/i, 'printer', CENTRE_COLORS[0]],
  [/inject/i, 'syringe', CENTRE_COLORS[1]],
  [/entrep|ship|exp[ée]d/i, 'warehouse', CENTRE_COLORS[3]],
  [/studio/i, 'palette', CENTRE_COLORS[4]],
  [/qualit|quality/i, 'shield', CENTRE_COLORS[2]],
  [/d[ée]coup|lamin|cut/i, 'scissors', CENTRE_COLORS[5]],
  [/numism/i, 'gem', CENTRE_COLORS[6]],
  [/religi/i, 'sparkles', CENTRE_COLORS[7]],
  [/bo[iî]te|box/i, 'package', CENTRE_COLORS[1]],
];

const hash = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** What a centre wears: its own choice, else one picked from its name, else a stable color of the palette. */
export function lookOf(c: Pick<WorkCentre, 'id' | 'name' | 'icon' | 'color'>): { icon: string; color: string } {
  const byName = BY_NAME.find(([re]) => re.test(c.name));
  return {
    icon: c.icon && CENTRE_ICONS[c.icon] ? c.icon : (byName?.[1] ?? 'cog'),
    color: c.color && CENTRE_COLORS.includes(c.color) ? c.color : (byName?.[2] ?? CENTRE_COLORS[hash(c.id) % CENTRE_COLORS.length]),
  };
}

/** The round logo of a centre: its icon in white on its color. */
export function CentreLogo({ centre, size = 22 }: { centre: Pick<WorkCentre, 'id' | 'name' | 'icon' | 'color'>; size?: number }) {
  const { icon, color } = lookOf(centre);
  const { Icon } = CENTRE_ICONS[icon];
  return (
    <span className="wc-logo" style={{ background: color, width: size * 1.8, height: size * 1.8 }}>
      <Icon size={size} aria-hidden="true" />
    </span>
  );
}

/** Choice of logo and color; calls back with only what changed. */
export function LookPicker({ centre, onChange }: { centre: WorkCentre; onChange: (patch: { icon?: string; color?: string }) => void }) {
  const { t, lang } = useI18n();
  const cur = lookOf(centre);
  return (
    <div className="wc-look">
      <div className="wc-look-block" role="radiogroup" aria-label={t('Logo', 'Logo')}>
        {Object.entries(CENTRE_ICONS).map(([key, { Icon, fr, en }]) => (
          <button key={key} type="button" role="radio" aria-checked={cur.icon === key} className={`wc-look-icon ${cur.icon === key ? 'on' : ''}`} style={cur.icon === key ? { background: cur.color, borderColor: cur.color } : undefined} title={lang === 'fr' ? fr : en} aria-label={lang === 'fr' ? fr : en} onClick={() => onChange({ icon: key })}>
            <Icon size={18} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="wc-look-block" role="radiogroup" aria-label={t('Couleur', 'Color')}>
        {CENTRE_COLORS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={cur.color === c} className={`wc-look-color ${cur.color === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => onChange({ color: c })}>
            {cur.color === c && <Check size={14} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
