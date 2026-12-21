import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Copy, Printer, ListChecks } from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import { SETTING_GROUPS } from './defaults';
import { priceBreaks, type CostKey, type QuantityPrice } from './pricing';
import { itemPriceBreaks, type Extras } from './extras';
import { provisionalGroups } from './setup/validation';
import type { Estimate, EstimateItem, EstimatingSettings, Material, TraceInput, TraceStep } from './types';

const LINE_NAME: Record<CostKey, { fr: string; en: string }> = {
  material: { fr: 'Matériaux', en: 'Material' },
  print: { fr: 'Impression', en: 'Printing' },
  tooling: { fr: 'Outillage', en: 'Tooling' },
  finishing: { fr: 'Finition', en: 'Finishing' },
  labor: { fr: 'Transformation', en: 'Converting' },
  assembly: { fr: 'Assemblage', en: 'Assembly' },
  overhead: { fr: 'Frais généraux', en: 'Overhead' },
  freight: { fr: 'Transport', en: 'Freight' },
};

const SOURCE: Record<TraceInput['source'], { fr: string; en: string }> = {
  spec: { fr: 'Fiche', en: 'Spec' },
  setting: { fr: 'Réglage', en: 'Setting' },
  material: { fr: 'Matériau', en: 'Material' },
  derived: { fr: 'Calculé', en: 'Derived' },
  default: { fr: 'Défaut', en: 'Default' },
};

interface Props {
  estimate: Estimate;
  /** The item itself: when given, the summary and the chart carry its operations, packaging, prepress and shipping (the real price). */
  item?: EstimateItem;
  material?: Material;
  settings: EstimatingSettings;
  canSeeCosts: boolean;
}

/** The complete "how we got this price" report: summary, step-by-step walkthrough, cost-vs-margin chart, assumptions. */
export function PriceReport({ estimate, item, material, settings, canSeeCosts }: Props) {
  const { t, lang, fmtNum } = useI18n();
  const toast = useToast();
  const en = lang === 'en';
  const locale = en ? 'en-CA' : 'fr-CA';
  const currency = settings.currency || 'CAD';
  const [sel, setSel] = useState(0);

  const prices: (QuantityPrice & { extras?: Extras })[] = useMemo(
    () => (item ? itemPriceBreaks(item, material, settings, estimate.quantities) : priceBreaks(estimate.spec, estimate.quantities, estimate.marginPct, material, settings)),
    [estimate, item, material, settings],
  );

  if (!prices.length) {
    return (
      <div className="card card-pad muted">
        {t('Ajoutez au moins une quantité pour voir le prix.', 'Add at least one quantity to see the price.')}
      </div>
    );
  }

  const current: QuantityPrice & { extras?: Extras } = prices[Math.min(sel, prices.length - 1)];
  const money = (n: number, digits = 2) =>
    n.toLocaleString(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits });
  const num = (n: number) => (Number.isInteger(n) ? fmtNum(n, 0) : n.toLocaleString(locale, { maximumFractionDigits: 4 }));
  const pick = (fr: string, enText?: string) => (en && enText ? enText : fr);
  const stepTitle = (s: TraceStep) => pick(s.title, s.en?.title);
  const stepFormula = (s: TraceStep) => pick(s.formula, s.en?.formula);
  const stepNote = (s: TraceStep) => (s.note ? pick(s.note, s.en?.note) : undefined);
  const inputValue = (i: TraceInput) => (typeof i.value === 'number' ? num(i.value) : i.value);
  const unitLabel = (u?: string) => (u === '$' || u === '$/h' || u === '$/m²' || u === '$/unité' ? u : u ?? '');
  const groups = provisionalGroups(settings);
  const groupName = (id: string) => {
    const g = SETTING_GROUPS.find((x) => x.id === id);
    return g ? pick(g.fr, g.en) : id;
  };
  const provisionalSteps = canSeeCosts ? current.trace.filter((s) => s.provisional) : [];
  const uniqueProvisional = provisionalSteps.filter((s, i, a) => a.findIndex((x) => x.title === s.title) === i);

  /* Cost to price: one column per cost line, then the total cost, the margin and the selling price. Every column stands on the same baseline. */
  type Bar = { label: string; value: number; kind: 'cost' | 'total' | 'margin' | 'price' };
  const bars: Bar[] = [];
  for (const l of current.lines) {
    if (l.amount <= 0) continue;
    const lbl = LINE_NAME[l.key];
    bars.push({ label: l.key === 'labor' ? pick('Main-d’œuvre', 'Labour') : pick(lbl.fr, lbl.en), value: l.amount, kind: 'cost' });
  }
  const ex = current.extras;
  if (ex) {
    const more: [number, string, string][] = [
      [ex.prepress, 'Prépresse', 'Prepress'],
      [ex.operations, 'Opérations', 'Operations'],
      [ex.packaging, 'Emballages', 'Packaging'],
      [ex.shipping, 'Transport et livraison', 'Transport & delivery'],
    ];
    for (const [v, fr, e] of more) if (v > 0) bars.push({ label: pick(fr, e), value: v, kind: 'cost' });
  }
  bars.push({ label: pick('Coût total', 'Total cost'), value: current.cost, kind: 'total' });
  bars.push({ label: pick('Marge', 'Margin'), value: current.margin, kind: 'margin' });
  bars.push({ label: pick('Prix de vente', 'Selling price'), value: current.price, kind: 'price' });

  const W = 780;
  const H = 330;
  const L = 58;
  const R = 12;
  const TOP = 40;
  const BASE = 270;
  const slot = (W - L - R) / bars.length;
  const bw = Math.min(58, slot * 0.64);
  const nice = (max: number) => {
    const p = 10 ** Math.floor(Math.log10(Math.max(max, 1)));
    const f = max / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  };
  const top = nice(current.price);
  const scale = top > 0 ? (BASE - TOP) / top : 0;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => k * top);
  const whole = (n: number) => n.toLocaleString(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const colorOf = (k: Bar['kind']) => (k === 'cost' ? 'var(--info)' : k === 'total' ? 'var(--text-2)' : k === 'margin' ? 'var(--ok)' : 'var(--accent)');
  /** Label on two lines at the best break (after a space or a hyphen). */
  const wrap = (label: string): string[] => {
    if (label.length <= 10) return [label];
    const parts = label.match(/[^ -]+[ -]?/g) ?? [label];
    let best = [label];
    let gap = Infinity;
    for (let i = 1; i < parts.length; i++) {
      const x = parts.slice(0, i).join('').trimEnd();
      const y = parts.slice(i).join('').trim();
      if (Math.abs(x.length - y.length) < gap) {
        gap = Math.abs(x.length - y.length);
        best = [x, y];
      }
    }
    return best;
  };
  const firstSummary = bars.findIndex((b) => b.kind === 'total');
  const barPath = (x: number, y: number, w: number, h: number) => {
    const r = Math.min(5, w / 2, h);
    return `M${x},${BASE} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${BASE} Z`;
  };

  const toText = () => {
    const out: string[] = [];
    out.push(`${estimate.no} — ${estimate.customer} — ${estimate.project}`);
    out.push('');
    out.push(en ? 'Price summary' : 'Sommaire des prix');
    for (const p of prices) {
      let line = `${num(p.quantity)} : ${money(p.unitPrice, 4)} / ${en ? 'unit' : 'unité'} — ${en ? 'total' : 'total'} ${money(p.price)}`;
      if (canSeeCosts) line += ` — ${en ? 'cost' : 'coût'} ${money(p.cost)} — ${en ? 'margin' : 'marge'} ${money(p.margin)} (${p.marginPct} %)`;
      out.push(line);
    }
    if (canSeeCosts) {
      out.push('');
      out.push(`${en ? 'Walkthrough for' : 'Détail pour'} ${num(current.quantity)} ${en ? 'units' : 'unités'}`);
      current.trace.forEach((s, i) => {
        out.push(`${i + 1}. ${stepTitle(s)}${s.provisional ? (en ? ' [to validate]' : ' [à valider]') : ''}`);
        out.push(`   ${stepFormula(s)}`);
        for (const inp of s.inputs) {
          const label = pick(inp.label, inp.labelEn);
          out.push(`   - ${label}: ${inputValue(inp)}${inp.unit ? ' ' + inp.unit : ''} (${pick(SOURCE[inp.source].fr, SOURCE[inp.source].en)})`);
        }
        out.push(`   = ${num(s.result)}${s.unit ? ' ' + unitLabel(s.unit) : ''}`);
        const note = stepNote(s);
        if (note) out.push(`   ${note}`);
      });
      if (groups.length) {
        out.push('');
        out.push(en ? 'Assumptions to validate:' : 'Hypothèses à valider :');
        for (const g of groups) out.push(`- ${groupName(g)}`);
      }
    }
    return out.join('\n');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toText());
      toast(t('Rapport copié', 'Report copied'));
    } catch {
      toast(t('Copie impossible dans ce navigateur', 'Copy is not available in this browser'), 'err');
    }
  };

  return (
    <div className="price-report">
      <div className="row row-wrap price-report-head" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>{t('Comment ce prix a été obtenu', 'How this price was reached')}</h2>
          <div className="muted small">{estimate.no} · {estimate.customer}</div>
        </div>
        <div className="row no-print" style={{ gap: 8 }}>
          <button className="btn" onClick={() => window.print()}>
            <Printer size={16} /> {t('Imprimer / PDF', 'Print / PDF')}
          </button>
          <button className="btn" onClick={copy}>
            <Copy size={16} /> {t('Copier en texte', 'Copy as text')}
          </button>
        </div>
      </div>

      {/* 1. Summary */}
      <div className="card card-pad" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>{t('Sommaire par quantité', 'Summary by quantity')}</h3>
        <div className="table-wrap">
          <table className="table price-table">
            <thead>
              <tr>
                <th className="num">{t('Quantité', 'Quantity')}</th>
                <th className="num">{t('Prix unitaire', 'Unit price')}</th>
                <th className="num">{t('Total', 'Total')}</th>
                {canSeeCosts && <th className="num">{t('Coût', 'Cost')}</th>}
                {canSeeCosts && <th className="num">{t('Marge', 'Margin')}</th>}
              </tr>
            </thead>
            <tbody>
              {prices.map((p, i) => (
                <tr key={p.quantity} onClick={() => setSel(i)} className={`clickable ${i === sel ? 'on' : ''}`}>
                  <td className="num">{num(p.quantity)}</td>
                  <td className="num"><strong>{money(p.unitPrice, 4)}</strong></td>
                  <td className="num">{money(p.price)}</td>
                  {canSeeCosts && <td className="num">{money(p.cost)}</td>}
                  {canSeeCosts && <td className="num">{money(p.margin)} <span className="faint small">({p.marginPct} %)</span></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row row-wrap no-print" style={{ gap: 6, marginTop: 10 }}>
          <span className="small muted">{t('Quantité détaillée :', 'Detailed quantity:')}</span>
          {prices.map((p, i) => (
            <button key={p.quantity} className={`qty-chip ${i === sel ? 'on' : ''}`} onClick={() => setSel(i)}>
              <span>{num(p.quantity)}</span>
            </button>
          ))}
        </div>
      </div>

      {!canSeeCosts && (
        <div className="card card-pad muted small">
          {t(
            `Dimensions : ${num(estimate.spec.lengthMm)} × ${num(estimate.spec.widthMm)} × ${num(estimate.spec.heightMm)} mm. Les prix sont indiqués hors taxes.`,
            `Dimensions: ${num(estimate.spec.lengthMm)} × ${num(estimate.spec.widthMm)} × ${num(estimate.spec.heightMm)} mm. Prices exclude taxes.`,
          )}
        </div>
      )}

      {canSeeCosts && (
        <>
          {/* 2. Waterfall */}
          <div className="card card-pad" style={{ marginBottom: 16 }}>
            <h3 style={{ marginTop: 0 }}>
              {t(`Du coût au prix — ${num(current.quantity)} unités`, `From cost to price — ${num(current.quantity)} units`)}
            </h3>
            <svg viewBox={`0 0 ${W} ${H}`} className="waterfall" role="img" aria-label={t('Du coût au prix de vente, ligne par ligne', 'From cost to selling price, line by line')}>
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={L} x2={W - R} y1={BASE - v * scale} y2={BASE - v * scale} className={v === 0 ? 'wf-axis' : 'wf-grid'} />
                  <text x={L - 8} y={BASE - v * scale + 4} textAnchor="end" className="wf-tick">{v === 0 ? '0' : whole(v)}</text>
                </g>
              ))}
              {firstSummary > 0 && <line x1={L + firstSummary * slot} x2={L + firstSummary * slot} y1={TOP - 14} y2={BASE + 46} className="wf-sep" />}
              {bars.map((b, i) => {
                const cx = L + i * slot + slot / 2;
                const x = cx - bw / 2;
                const h = Math.max(2, b.value * scale);
                const y = BASE - h;
                const pct = current.price > 0 ? Math.round((b.value / current.price) * 1000) / 10 : 0;
                const lines = wrap(b.label);
                return (
                  <g key={`${b.label}-${i}`} className={`wf-bar wf-${b.kind}`}>
                    <title>{`${b.label} : ${money(b.value)} (${pct} %)`}</title>
                    <path d={barPath(x, y, bw, h)} style={{ fill: colorOf(b.kind) }} />
                    <text x={cx} y={y - 18} textAnchor="middle" className={b.kind === 'cost' ? 'wf-value' : 'wf-value wf-strong'}>{whole(b.value)}</text>
                    <text x={cx} y={y - 5} textAnchor="middle" className="wf-pct">{pct} %</text>
                    {lines.map((ln, k) => (
                      <text key={k} x={cx} y={BASE + 18 + k * 13} textAnchor="middle" className={b.kind === 'cost' ? 'wf-label' : 'wf-label wf-strong'}>{ln}</text>
                    ))}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* 3. Walkthrough */}
          <h3 style={{ margin: '8px 0 10px' }}>
            {t('Pas à pas', 'Step by step')} <span className="faint small">({num(current.quantity)} {t('unités', 'units')})</span>
          </h3>
          <div className="trace-list">
            {current.trace.map((s, i) => (
              <article key={`${s.key}-${i}`} className={`trace-step ${s.provisional ? 'is-provisional' : ''}`}>
                <header className="trace-head">
                  <span className="trace-num">{i + 1}</span>
                  <h4>{stepTitle(s)}</h4>
                  {s.provisional && (
                    <span className="prov-flag" title={t('Valeur non validée', 'Value not validated')}>
                      <AlertTriangle size={14} /> {t('À valider', 'To validate')}
                    </span>
                  )}
                </header>
                <p className="trace-formula">{stepFormula(s)}</p>
                {s.inputs.length > 0 && (
                  <table className="trace-inputs">
                    <tbody>
                      {s.inputs.map((inp, j) => (
                        <tr key={j}>
                          <td>{pick(inp.label, inp.labelEn)}</td>
                          <td className="num">
                            {inputValue(inp)}
                            {inp.unit ? <span className="faint"> {inp.unit}</span> : null}
                          </td>
                          <td>
                            <span className={`src-tag src-${inp.source}`}>{pick(SOURCE[inp.source].fr, SOURCE[inp.source].en)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <div className="trace-result">
                  = <strong>{s.unit === '$' || s.unit === '$/unité' ? money(s.result, Math.abs(s.result) < 1 ? 4 : 2) : num(s.result)}</strong>
                  {s.unit && s.unit !== '$' && s.unit !== '$/unité' ? <span className="faint"> {s.unit}</span> : null}
                  {s.unit === '$/unité' ? <span className="faint"> / {en ? 'unit' : 'unité'}</span> : null}
                </div>
                {stepNote(s) && <p className="trace-note">{stepNote(s)}</p>}
              </article>
            ))}
          </div>

          {/* 4. Assumptions */}
          <div className="card card-pad" style={{ marginTop: 16 }}>
            <h3 style={{ marginTop: 0 }}>
              <ListChecks size={18} style={{ verticalAlign: '-3px' }} /> {t('Hypothèses et valeurs à valider', 'Assumptions and values to validate')}
            </h3>
            {groups.length === 0 && uniqueProvisional.length === 0 ? (
              <p className="muted small">{t('Toutes les valeurs de chiffrage ont été confirmées.', 'All costing values have been confirmed.')}</p>
            ) : (
              <>
                {groups.length > 0 && (
                  <>
                    <p className="small muted" style={{ margin: '0 0 6px' }}>{t('Groupes encore provisoires :', 'Groups still provisional:')}</p>
                    <ul className="assumption-list">
                      {groups.map((g) => (
                        <li key={g}>
                          {groupName(g)} <Link to="/estimating/settings">{t('Ouvrir les paramètres', 'Open settings')}</Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {uniqueProvisional.length > 0 && (
                  <>
                    <p className="small muted" style={{ margin: '12px 0 6px' }}>{t('Étapes de ce calcul qui en dépendent :', 'Steps of this calculation that depend on them:')}</p>
                    <ul className="assumption-list">
                      {uniqueProvisional.map((s) => (
                        <li key={s.key}>
                          {stepTitle(s)} <Link to="/estimating/settings">{t('Paramètres', 'Settings')}</Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
