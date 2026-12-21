import { Fragment, useMemo, useState, type KeyboardEvent } from 'react';
import { ShieldCheck, Undo2 } from 'lucide-react';
import { Modal, useToast } from '@/components/ui';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { applyEdits, cellValue, editKey, quoteDetail, type DetailRow, type EditCol } from '../quoteDetail';
import { fmtHours, parseHours } from '../prepress';
import { itemPriceBreaks, type ItemPrice } from '../extras';
import type { EstimateItem, EstimatingSettings, ItemEditLog, Material } from '../types';

const LINE: Record<string, [string, string]> = {
  material: ['Matériaux', 'Material'],
  print: ['Impression', 'Printing'],
  tooling: ['Outillage (forme de découpe)', 'Tooling (cutting die)'],
  finishing: ['Finition', 'Finishing'],
  labor: ['Main-d’œuvre / transformation', 'Labour / converting'],
  assembly: ['Assemblage / emballage', 'Assembly / packing'],
  overhead: ['Frais généraux', 'Overhead'],
  freight: ['Transport', 'Freight'],
};
const SPEED_UNIT: Record<string, [string, string]> = { unit: ['un.', 'pcs'], sheet: ['feuilles', 'sheets'], sqft: ['pi²', 'sq ft'], m: ['m', 'm'] };
const PROCESS: Record<string, [string, string]> = { offset: ['Offset', 'Offset'], flexo: ['Flexo', 'Flexo'], digital: ['Numérique', 'Digital'], none: ['Sans impression', 'No printing'] };
const COL_LABEL: Record<EditCol, [string, string]> = {
  qty: ['Qté', 'Qty'],
  waste: ['Perte', 'Waste'],
  totalQty: ['Qté totale', 'Total qty'],
  speed: ['Vitesse', 'Speed'],
  hours: ['Heures', 'Hours'],
  crew: ['Employés', 'Crew'],
  cost: ['Coûtant', 'Cost'],
};
const EDIT_COLS: EditCol[] = ['qty', 'waste', 'totalQty', 'speed', 'hours', 'crew', 'cost'];
const same = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.005);

/** One cell you can type in, like a spreadsheet: click, type, Enter or the arrows to move, Esc to go back to the original. */
function EditCell({ value, col, modified, original, disabled, onCommit, format, parse }: { value: number | null; col: EditCol; modified: boolean; original: string; disabled: boolean; onCommit: (n: number | null) => void; format: (n: number | null) => string; parse: (s: string) => number | null }) {
  const [text, setText] = useState<string | null>(null);
  const move = (el: HTMLInputElement, dir: 1 | -1) => {
    const all = [...(el.closest('table')?.querySelectorAll<HTMLInputElement>(`input.qd-cell[data-col="${col}"]:not(:disabled)`) ?? [])];
    const next = all[all.indexOf(el) + dir];
    next?.focus();
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(el, 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(el, -1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onCommit(null);
      setText(null);
      el.blur();
    }
  };
  return (
    <input
      className={`qd-cell ${modified ? 'qd-mod' : ''}`}
      data-col={col}
      inputMode="decimal"
      disabled={disabled}
      title={modified ? `Modifié — original : ${original}` : undefined}
      value={text ?? format(value)}
      onFocus={(e) => {
        setText(format(value));
        const el = e.currentTarget;
        requestAnimationFrame(() => el.select());
      }}
      onChange={(e) => {
        setText(e.target.value);
        onCommit(e.target.value.trim() === '' ? null : parse(e.target.value));
      }}
      onBlur={() => setText(null)}
      onKeyDown={key}
    />
  );
}

/**
 * The whole quote, line by line, for one quantity — and a spreadsheet: type in a cell, everything is recalculated at once.
 * What you type stays a proposal (shown in another colour) until someone with the right approves it; only then does it reach the operations.
 */
export function QuoteDetail({ item, prices, mats, chosen, material, settings, editable, onApply }: { item: EstimateItem; prices: ItemPrice[]; mats: Material[]; chosen: number; material: Material | undefined; settings: EstimatingSettings; editable: boolean; onApply: (patch: Pick<EstimateItem, 'components' | 'operations' | 'edits'>) => void }) {
  const { t, lang, fmtMoney, fmtNum } = useI18n();
  const toast = useToast();
  const { user, can } = useAuth();
  const [pick, setPick] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<string, number>>({});
  const [asking, setAsking] = useState(false);
  const q = pick !== null && prices.some((p) => p.quantity === pick) ? pick : chosen;
  const loc = lang === 'en' ? 'en-CA' : 'fr-CA';
  const num = (n: number | null, d = 2) => (n === null ? '' : n.toLocaleString(loc, { maximumFractionDigits: d }));
  const parseNum = (s: string): number | null => {
    const v = Number(s.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
    return s.trim() !== '' && Number.isFinite(v) && v >= 0 ? v : null;
  };
  const hrs = (h: number | null | undefined) => (h && h > 0 ? fmtHours(h) : '');
  const pct = (n: number) => `${Math.round(n * 10) / 10} %`;

  const virtual = useMemo(() => applyEdits(item, edits), [item, edits]);
  const vPrices = useMemo(() => itemPriceBreaks(virtual, material, settings, item.quantities), [virtual, material, settings, item.quantities]);
  const basePrice = prices.find((p) => p.quantity === q) ?? prices[0];
  const curPrice = vPrices.find((p) => p.quantity === q) ?? vPrices[0];
  const base = useMemo(() => (basePrice ? quoteDetail(item, basePrice) : null), [item, basePrice]);
  const d = useMemo(() => (curPrice ? quoteDetail(virtual, curPrice) : null), [virtual, curPrice]);
  if (!base || !d) return null;

  const baseRows = new Map(base.groups.flatMap((g) => g.rows.map((r) => [r.key, r] as const)));
  const count = Object.keys(edits).length;
  const setEdit = (r: DetailRow, col: EditCol, n: number | null) => {
    const key = editKey(r, col);
    const orig = baseRows.get(r.key);
    setEdits((cur) => {
      const next = { ...cur };
      if (n === null || (orig && same(n, cellValue(orig, col)))) delete next[key];
      else next[key] = n;
      return next;
    });
  };
  const isMod = (r: DetailRow, col: EditCol) => editKey(r, col) in edits;

  /** Every typed change, with the line it belongs to and the value before. */
  const changes = d.groups.flatMap((g) =>
    g.rows.flatMap((r) =>
      EDIT_COLS.filter((c) => r.can?.[c] && isMod(r, c)).map((c) => {
        const before = baseRows.get(r.key);
        return { key: editKey(r, c), group: g.key === 'global' ? t('Opérations globales', 'Global operations') : g.title, label: r.label, col: c, before: before ? cellValue(before, c) : null, after: edits[editKey(r, c)], fixed: c === 'qty' || c === 'totalQty' };
      }),
    ),
  );
  const showVal = (c: EditCol, n: number | null) => (n === null ? '—' : c === 'hours' ? fmtHours(n) : c === 'cost' ? fmtMoney(n) : num(n));
  const canApprove = can('estimating.approve');

  const approve = () => {
    const lines = changes.map((c) => `${c.group} · ${c.label} — ${t(...COL_LABEL[c.col])} : ${showVal(c.col, c.before)} → ${showVal(c.col, c.after)}`);
    const log: ItemEditLog = { id: `ed_${Date.now().toString(36)}`, at: new Date().toISOString(), by: user?.displayName ?? '', lines, qty: q, before: basePrice.price, after: curPrice.price };
    onApply({ components: virtual.components, operations: virtual.operations, edits: [...(item.edits ?? []), log] });
    setEdits({});
    setAsking(false);
    toast(t('Modifications approuvées et appliquées aux opérations. Enregistrez l’item pour les conserver.', 'Changes approved and applied to the operations. Save the item to keep them.'), 'ok');
  };

  const cell = (r: DetailRow, col: EditCol, format: (n: number | null) => string, parse: (s: string) => number | null) => {
    const v = cellValue(r, col);
    const orig = baseRows.get(r.key);
    if (!editable || !r.can?.[col]) return format(v);
    return <EditCell value={v} col={col} modified={isMod(r, col)} original={orig ? format(cellValue(orig, col)) : ''} disabled={!editable} onCommit={(n) => setEdit(r, col, n)} format={format} parse={parse} />;
  };
  const fNum = (n: number | null) => num(n);
  const fHours = (n: number | null) => (n === null || n <= 0 ? '' : fmtHours(n));
  const fMoney = (n: number | null) => (n === null ? '' : n.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const pHours = (s: string) => (s.trim() === '' ? null : parseHours(s));

  const cells = (r: DetailRow) => (
    <>
      <td className="num">{r.qty !== undefined ? cell(r, 'qty', fNum, parseNum) : ''}</td>
      <td className="num">{r.kind === 'op' ? cell(r, 'waste', fNum, parseNum) : ''}</td>
      <td className="num">{r.totalQty !== undefined ? cell(r, 'totalQty', (n) => num(n === null ? null : Math.round(n)), parseNum) : ''}</td>
      <td className="num">
        {r.speed ? (
          <>
            {cell(r, 'speed', fNum, parseNum)}
            <small className="qd-sub">/h {t(...(SPEED_UNIT[r.speed.unit ?? 'unit'] ?? SPEED_UNIT.unit))}{r.speed.efficiency ? ` · ${r.speed.efficiency} %` : ''}</small>
          </>
        ) : r.can?.speed ? cell(r, 'speed', fNum, parseNum) : ''}
      </td>
      <td className="num">{r.hours !== undefined && r.hours !== null ? cell(r, 'hours', fHours, pHours) : ''}</td>
      <td className="num">{r.kind === 'op' ? cell(r, 'crew', fNum, parseNum) : ''}</td>
      <td className="num">{r.can?.cost ? cell(r, 'cost', fMoney, parseNum) : fmtMoney(r.cost)}</td>
      <td className="num qd-margin">{fmtMoney(r.sell - r.cost)}</td>
      <td className="num"><strong>{fmtMoney(r.sell)}</strong></td>
    </>
  );

  const delta = curPrice.price - basePrice.price;
  return (
    <div className="qd">
      <div className="row row-wrap" style={{ marginBottom: 10 }}>
        <span className="label">{t('Détail pour la quantité', 'Breakdown for quantity')}</span>
        {prices.map((p) => (
          <button key={p.quantity} type="button" className={`qd-q ${p.quantity === q ? 'on' : ''}`} onClick={() => setPick(p.quantity)}>
            {fmtNum(p.quantity)}
            {p.quantity === chosen && <span className="qd-star" title={t('Quantité choisie', 'Chosen quantity')}>★</span>}
          </button>
        ))}
        <span className="spacer" />
        <span className="small faint">{t('Marge de la soumission', 'Quote margin')} : <strong>{pct(d.marginPct)}</strong></span>
      </div>
      {editable && <p className="small faint" style={{ margin: '0 0 8px' }}>{t('Cliquez une case pour la modifier, comme dans un chiffrier (Entrée ou ↑ ↓ pour descendre ou monter, Échap pour revenir à l’original). Les cases modifiées changent de couleur et tout se recalcule ; rien n’est changé dans les opérations avant l’approbation.', 'Click a cell to change it, like a spreadsheet (Enter or ↑ ↓ to move, Esc to go back to the original). Changed cells change colour and everything is recalculated; nothing changes in the operations until it is approved.')}</p>}

      {count > 0 && (
        <div className="qd-pending" role="status">
          <div>
            <strong>{count} {count > 1 ? t('modifications en attente', 'changes waiting') : t('modification en attente', 'change waiting')}</strong>
            <span className="small"> · {t('Prix de vente', 'Selling price')} {fmtNum(q)} : {fmtMoney(basePrice.price)} → <strong>{fmtMoney(curPrice.price)}</strong> <span className={delta > 0 ? 'qd-up' : 'qd-down'}>({delta > 0 ? '+' : ''}{fmtMoney(delta)})</span></span>
          </div>
          <span className="spacer" />
          <button type="button" className="btn btn-sm" onClick={() => setEdits({})}><Undo2 size={14} /> {t('Tout annuler', 'Cancel all')}</button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setAsking(true)}><ShieldCheck size={14} /> {t('Demander l’approbation…', 'Ask for approval…')}</button>
        </div>
      )}

      <div className="table-wrap">
        <table className="table qd-table">
          <thead>
            <tr>
              <th>{t('Composante / opération', 'Component / operation')}</th>
              <th className="num">{t('Qté', 'Qty')}</th>
              <th className="num">{t('Perte', 'Waste')}</th>
              <th className="num">{t('Qté totale', 'Total qty')}</th>
              <th className="num">{t('Vitesse', 'Speed')}</th>
              <th className="num">{t('Heures', 'Hours')}</th>
              <th className="num">{t('Empl.', 'Crew')}</th>
              <th className="num">{t('Coûtant', 'Cost')}</th>
              <th className="num">{t('Marge', 'Margin')}</th>
              <th className="num">{t('Vendant', 'Selling')}</th>
            </tr>
          </thead>
          <tbody>
            {d.groups.map((g) => {
              const mat = g.facts?.materialId ? mats.find((x) => x.id === g.facts?.materialId) : undefined;
              const facts = g.facts
                ? [
                    g.facts.qty !== undefined ? `${t('Qté', 'Qty')} ${fmtNum(g.facts.qty)}${g.facts.share && g.facts.share !== 1 ? ` (${Math.round(g.facts.share * 100)} %)` : ''}` : '',
                    g.facts.ups ? `${g.facts.ups} ups` : '',
                    g.facts.sets && g.facts.sets > 1 ? `${g.facts.sets} ${t('jeux', 'sets')}` : '',
                    g.facts.process ? `${t(...PROCESS[g.facts.process])}${g.facts.inks ? ` ${g.facts.inks}` : ''}` : '',
                    mat ? mat.name : '',
                  ].filter(Boolean).join(' · ')
                : '';
              return (
                <Fragment key={g.key}>
                  <tr className="qd-group">
                    <td colSpan={5}>
                      <strong>{g.key === 'base' ? t('Modèle de base', 'Base model') : g.key === 'global' ? t('Opérations globales', 'Global operations') : g.key === 'ship' ? t('Transport et livraison', 'Transport & delivery') : g.title}</strong>
                      {facts && <span className="qd-facts">{facts}</span>}
                    </td>
                    <td className="num">{hrs(g.hours)}</td>
                    <td></td>
                    <td className="num">{fmtMoney(g.cost)}</td>
                    <td className="num qd-margin">{fmtMoney(g.sell - g.cost)}</td>
                    <td className="num"><strong>{fmtMoney(g.sell)}</strong></td>
                  </tr>
                  {g.rows.map((r) => (
                    <tr key={r.key} className={`qd-row qd-${r.kind}`}>
                      <td>
                        <span className="qd-name">{r.kind === 'line' ? t(...(LINE[r.label] ?? [r.label, r.label])) : r.label}</span>
                        {r.note && <span className="qd-note">{r.note}</span>}
                      </td>
                      {cells(r)}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="qd-total">
              <td colSpan={5}>{t('Total', 'Total')} · {fmtNum(d.quantity)} {t('unités', 'units')}</td>
              <td className="num">{hrs(d.hours)}</td>
              <td></td>
              <td className="num">{fmtMoney(d.cost)}</td>
              <td className="num qd-margin">{fmtMoney(d.margin)}<small className="qd-sub">{pct(d.sell > 0 ? (d.margin / d.sell) * 100 : 0)}</small></td>
              <td className="num"><strong>{fmtMoney(d.sell)}</strong></td>
            </tr>
            <tr className="qd-unit">
              <td colSpan={9}>{t('Prix unitaire', 'Unit price')}</td>
              <td className="num"><strong>{fmtMoney(d.unit)}</strong></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="small faint" style={{ margin: '8px 0 0' }}>
        {t('La marge de la soumission s’applique à chaque ligne : le vendant de chaque ligne s’additionne au prix de vente de la soumission. La marge propre d’une opération (sa fiche) est indicative. Le modèle de base (matériaux, impression…) vient de la configuration : il ne se modifie pas ici.', 'The quote margin applies to every line: the selling price of each line adds up to the quote price. An operation’s own margin (its sheet) is indicative. The base model (material, printing…) comes from the configuration: it is not edited here.')}
      </p>

      {(item.edits ?? []).length > 0 && (
        <details className="qd-log">
          <summary>{t('Modifications approuvées', 'Approved changes')} ({(item.edits ?? []).length})</summary>
          {[...(item.edits ?? [])].reverse().slice(0, 8).map((e) => (
            <div key={e.id} className="qd-log-row">
              <div className="small"><strong>{new Date(e.at).toLocaleString(loc)}</strong> · {e.by || '—'} · {fmtNum(e.qty)} {t('unités', 'units')} : {fmtMoney(e.before)} → <strong>{fmtMoney(e.after)}</strong></div>
              <ul>{e.lines.map((l, i) => <li key={i} className="small faint">{l}</li>)}</ul>
            </div>
          ))}
        </details>
      )}

      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title={t('Approuver les modifications', 'Approve the changes')}
        large
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setAsking(false)}>{t('Retour', 'Back')}</button>
            <button type="button" className="btn btn-primary" disabled={!canApprove || !count} onClick={approve}><ShieldCheck size={15} /> {t('Approuver et appliquer aux opérations', 'Approve and apply to the operations')}</button>
          </>
        }
      >
        <p className="small muted" style={{ marginTop: 0 }}>
          {t('Ces valeurs vont remplacer celles des opérations de la soumission. Vérifiez l’effet sur le prix avant d’approuver.', 'These values will replace the ones in the quote operations. Check the effect on the price before approving.')}
        </p>
        {!canApprove && (
          <p className="small" style={{ color: 'var(--danger, #da291c)' }}>
            {t('Seule une personne avec le droit « Soumettre et conclure » peut approuver. Demandez-lui d’ouvrir cette soumission.', 'Only someone with the “Send and close” right can approve. Ask them to open this quote.')}
          </p>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Opération', 'Operation')}</th>
                <th>{t('Champ', 'Field')}</th>
                <th className="num">{t('Avant', 'Before')}</th>
                <th className="num">{t('Après', 'After')}</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((c) => (
                <tr key={c.key}>
                  <td>{c.label}<span className="qd-note">{c.group}</span></td>
                  <td>{t(...COL_LABEL[c.col])}{c.fixed && <span className="qd-note">{t('valeur fixe pour toutes les quantités', 'fixed value for every quantity')}</span>}</td>
                  <td className="num">{showVal(c.col, c.before)}</td>
                  <td className="num"><strong className="qd-mod-text">{showVal(c.col, c.after)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h4 style={{ margin: '16px 0 6px' }}>{t('Effet sur le prix de vente', 'Effect on the selling price')}</h4>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Quantité', 'Quantity')}</th>
                <th className="num">{t('Avant', 'Before')}</th>
                <th className="num">{t('Après', 'After')}</th>
                <th className="num">{t('Écart', 'Difference')}</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((p) => {
                const after = vPrices.find((x) => x.quantity === p.quantity)?.price ?? p.price;
                const dd = after - p.price;
                return (
                  <tr key={p.quantity}>
                    <td>{fmtNum(p.quantity)}</td>
                    <td className="num">{fmtMoney(p.price)}</td>
                    <td className="num"><strong>{fmtMoney(after)}</strong></td>
                    <td className={`num ${dd > 0 ? 'qd-up' : dd < 0 ? 'qd-down' : ''}`}>{dd > 0 ? '+' : ''}{fmtMoney(dd)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Modal>
    </div>
  );
}
