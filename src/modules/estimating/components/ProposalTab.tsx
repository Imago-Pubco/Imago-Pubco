import { useEffect, useRef, useState } from 'react';
import { Check, Columns3, Eye, Pencil, Printer, Rows3, Undo2 } from 'lucide-react';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { useI18n } from '@/i18n';
import pubcoLogo from '@/branding/pubco-logo-black.png';
import pubcoLogoWhite from '@/branding/pubco-logo-white.png';
import pubcoIcon from '@/branding/pubco-icon-white.png';
import certGmp from '@/branding/cert-gmp.png';
import certEco from '@/branding/cert-ecosmart.png';
import certHaccp from '@/branding/cert-haccp.png';
import { DEFAULT_TERMS, proposalHtml, type ProposalTemplate } from '../proposalDoc';
import { estClients } from '../stores';
import { PROPOSAL_FIELDS, proposalAuto, proposalText, type ProposalField } from '../proposal';
import type { Estimate, EstimateItem, ItemProposal, Material, OperationDef, ProposalTable } from '../types';
import type { ItemPrice } from '../extras';

const TEMPLATES: { id: ProposalTemplate; name: [string, string]; hint: [string, string] }[] = [
  { id: 'v1', name: ['V1 · Classique', 'V1 · Classic'], hint: ['La proposition de l’atelier', 'The shop’s proposal'] },
  { id: 'v2', name: ['V2 · Imago', 'V2 · Imago'], hint: ['Épurée, cartes vertes, tableau moderne', 'Clean, green cards, modern table'] },
  { id: 'v3', name: ['V3 · Innovation', 'V3 · Innovation'], hint: ['Dégradé indigo et cyan, volet client, tableau net', 'Indigo and cyan gradient, client sidebar, crisp table'] },
  { id: 'v4', name: ['V4 · Futur', 'V4 · Future'], hint: ['Héros nuit et or, papillon lumineux, tableau sombre', 'Night and gold hero, glowing butterfly, dark table'] },
];

const LABEL: Record<ProposalField, [string, string]> = {
  project: ['Nom du projet', 'Project name'],
  formats: ['Formats', 'Formats'],
  paper: ['Papier / Support', 'Paper / Stock'],
  print: ['Impression', 'Printing'],
  supplied: ['Fichier fourni', 'Artwork supplied'],
  proof: ['Épreuve', 'Proof'],
  operations: ['Opérations', 'Operations'],
  packaging: ['Emballage', 'Packaging'],
  delivery: ['Livraison', 'Delivery'],
  notes: ['Notes', 'Notes'],
};
/** Height in rows of each field (the long ones get room). */
const ROWS: Record<ProposalField, number> = { project: 1, formats: 4, paper: 2, print: 2, supplied: 1, proof: 1, operations: 4, packaging: 2, delivery: 2, notes: 6 };

interface Props {
  est: Estimate;
  item: EstimateItem;
  qty: number;
  mats: Material[];
  defs: OperationDef[];
  prices: ItemPrice[];
  editable: boolean;
  onChange: (p: Partial<EstimateItem>) => void;
  onCosts: () => void;
}

/** The proposal the customer reads for one item: generated texts you can type over, and the price per quantity. */
export function ProposalTab({ est, item, qty, mats, defs, prices, editable, onChange, onCosts }: Props) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const auto = proposalAuto(item, qty, mats, defs);
  const text = proposalText(item, qty, mats, defs);
  const p: ItemProposal = item.proposal ?? {};
  const mode = p.priceMode ?? 'unit';
  const patch = (x: Partial<ItemProposal>) => onChange({ proposal: { ...p, ...x } });
  const clear = (k: ProposalField | 'intro') => {
    const next = { ...p };
    delete next[k];
    onChange({ proposal: next });
  };
  const money = (n: number) => fmtMoney(mode === 'thousand' ? n * 1000 : n);
  /** The price table built from the quantities, and the one in use (typed by hand once you change it). */
  const autoTable: ProposalTable = {
    labels: [t('Quantité', 'Quantity'), mode === 'thousand' ? t('Prix / 1 000', 'Price / 1,000') : t('Prix / un.', 'Price / unit'), 'Total'],
    cols: prices.map((x) => [fmtNum(x.quantity), money(x.unitPrice), `${fmtMoney(x.price)} CAD`]),
  };
  const table = p.table ?? autoTable;

  const field = (k: ProposalField | 'intro', label: string, rows: number) => {
    const typed = p[k] !== undefined && p[k] !== auto[k];
    return (
      <div className="pr-row" key={k}>
        <span className="pr-label">{label}{k === 'intro' ? '' : ' :'}</span>
        <div className="pr-box">
          <textarea
            className={`textarea pr-text ${typed ? 'pr-typed' : 'pr-auto'}`}
            rows={rows}
            disabled={!editable}
            aria-label={label}
            value={text[k]}
            onChange={(e) => patch({ [k]: e.target.value })}
          />
          {typed && editable && (
            <button type="button" className="pr-reset" title={t('Remettre le texte généré', 'Back to the generated text')} aria-label={t('Remettre le texte généré', 'Back to the generated text')} onClick={() => clear(k)}>
              <Undo2 size={14} />
            </button>
          )}
        </div>
      </div>
    );
  };

  const { rows: clients } = useCollection(estClients);
  const { rows: people } = useCollection(users);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const frame = useRef<HTMLIFrameElement>(null);
  const saved = est.clientId ? clients.find((c) => c.id === est.clientId) : undefined;
  const owner = people.find((u) => u.id === est.ownerId)?.displayName ?? '';
  const terms = p.terms ?? DEFAULT_TERMS;
  const signedBy = p.signedBy ?? owner;
  const tpl: ProposalTemplate = p.template ?? 'v1';
  const build = (template: ProposalTemplate = tpl, asEditable: boolean = editable) =>
      proposalHtml({
        template,
        editable: asEditable,
        logoUrl: new URL(pubcoLogo, window.location.origin).href,
        logoWhiteUrl: new URL(pubcoLogoWhite, window.location.origin).href,
        iconUrl: new URL(pubcoIcon, window.location.origin).href,
        certLogos: [certGmp, certEco, certHaccp].map((u) => new URL(u, window.location.origin).href),
        clientName: est.customer,
        clientCode: saved?.dynamicsNo || saved?.businessNo || '',
        contact: est.contact,
        proposalNo: item.no ?? est.no,
        date: p.date ?? new Date().toLocaleDateString('fr-CA'),
        intro: text.intro,
        fields: PROPOSAL_FIELDS.map((k) => ({ k, label: t(...LABEL[k]), text: text[k] })),
        table,
        terms,
        signedBy,
        labels: { title: t('Proposition', 'Proposal'), client: t('Client', 'Client'), proposal: t('Proposition', 'Proposal'), date: 'Date', pages: t('Page(s)', 'Page(s)'), page: 'page', quantity: t('Quantité', 'Quantity'), total: 'Total', by: t('Par', 'By'), contactPrefix: 'a/s' },
      });
  /** The page is rebuilt when something outside it changes; what you type in the page never rebuilds it (that would drop the cursor). */
  const [html, setHtml] = useState(build);
  const typing = useRef(false);
  const latest = useRef({ p, onChange, table });
  latest.current = { p, onChange, table };
  const [frameH, setFrameH] = useState(1110);
  /** Change the price table: edit a cell or a label, add or remove a column or a row. The first change turns the automatic table into a typed one. */
  const tableOp = (op: string, r = 0, c = 0, v = '') => {
    const cur = latest.current;
    const next: ProposalTable = { labels: [...cur.table.labels], cols: cur.table.cols.map((x) => [...x]) };
    const last = next.labels.length - 1;
    if (op === 'cell') {
      if (!next.cols[c]) return;
      next.cols[c][r] = v;
      typing.current = true;
    } else if (op === 'label') {
      next.labels[r] = v;
      typing.current = true;
    } else if (op === 'addCol') next.cols.push(next.labels.map(() => ''));
    else if (op === 'delCol') {
      if (next.cols.length <= 1) return;
      next.cols.splice(c, 1);
    } else if (op === 'addRow') {
      next.labels.splice(last, 0, '');
      next.cols.forEach((x) => x.splice(last, 0, ''));
    } else if (op === 'delRow') {
      if (r <= 0 || r >= last) return;
      next.labels.splice(r, 1);
      next.cols.forEach((x) => x.splice(r, 1));
    } else return;
    cur.onChange({ proposal: { ...cur.p, table: next } });
  };
  const resetTable = () => {
    const n = { ...p };
    delete n.table;
    onChange({ proposal: n });
  };
  useEffect(() => {
    if (typing.current) {
      typing.current = false;
      return;
    }
    setHtml(build());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [est, item, prices, mode, saved, owner, tpl]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const d = e.data as { imagoProposal?: boolean; k?: string; op?: string; r?: number; c?: number; v?: string | number } | null;
      if (!d?.imagoProposal || e.source !== frame.current?.contentWindow) return;
      if (d.op === 'size') {
        if (typeof d.v === 'number' && d.v > 400) setFrameH(Math.ceil(d.v));
        return;
      }
      if (d.op) {
        tableOp(d.op, Number.isFinite(d.r) ? d.r : 0, Number.isFinite(d.c) ? d.c : 0, String(d.v ?? ''));
        return;
      }
      if (!d.k) return;
      typing.current = true;
      latest.current.onChange({ proposal: { ...latest.current.p, [d.k]: d.v } });
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);
  /** Thumbnails of the three looks, scaled to their card. */
  const tplBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tplBox.current;
    if (!el) return;
    const fit = () => {
      const th = el.querySelector('.pr-tpl-thumb');
      if (th) el.style.setProperty('--s', String(th.clientWidth / 816));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);
  /** Page scaled to the width of the window. */
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / 816));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);
  const print = () => {
    if (view !== 'preview') setView('preview');
    setTimeout(() => frame.current?.contentWindow?.print(), view === 'preview' ? 0 : 400);
  };

  return (
    <div className="pr">
      <div className="pr-views" role="tablist">
        <button type="button" role="tab" aria-selected={view === 'edit'} className={view === 'edit' ? 'on' : ''} onClick={() => setView('edit')}><Pencil size={14} /> {t('Modifier', 'Edit')}</button>
        <button type="button" role="tab" aria-selected={view === 'preview'} className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')}><Eye size={14} /> {t('Aperçu du document', 'Document preview')}</button>
      </div>
      {view === 'preview' ? (
        <>
          <div ref={tplBox} className="pr-tpls" role="radiogroup" aria-label={t('Modèle du document', 'Document look')}>
            {TEMPLATES.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={tpl === m.id} disabled={!editable} className={`pr-tpl ${tpl === m.id ? 'on' : ''}`} onClick={() => patch({ template: m.id })}>
                <span className="pr-tpl-thumb"><iframe tabIndex={-1} aria-hidden="true" title={t(...m.name)} srcDoc={build(m.id, false)} /></span>
                <span className="pr-tpl-name">{tpl === m.id && <Check size={14} />} {t(...m.name)}</span>
                <span className="pr-tpl-hint">{t(...m.hint)}</span>
              </button>
            ))}
          </div>
          <p className="faint small" style={{ margin: '0 0 8px' }}>{t('Cliquez sur un texte de la page pour le modifier directement. Le tableau des prix aussi : tapez dans une case, ajoutez une colonne ou une ligne. Le client et le numéro viennent de la soumission.', 'Click a text on the page to edit it. The price table too: type in a cell, add a column or a row. Client and number come from the quote.')}</p>
          {editable && (
            <div className="pr-tools">
              <button type="button" className="btn sm" onClick={() => tableOp('addCol')}><Columns3 size={14} /> {t('Colonne', 'Column')} +</button>
              <button type="button" className="btn sm" onClick={() => tableOp('addRow')}><Rows3 size={14} /> {t('Ligne', 'Row')} +</button>
              {p.table ? (
                <button type="button" className="btn sm" onClick={resetTable}><Undo2 size={14} /> {t('Tableau automatique', 'Automatic table')}</button>
              ) : (
                <span className="faint small">{t('Tableau : quantités et prix de la soumission', 'Table: quantities and prices of the quote')}</span>
              )}
              {p.table && <span className="pr-manual">{t('Tableau modifié à la main : les prix ne suivent plus la soumission', 'Table typed by hand: prices no longer follow the quote')}</span>}
            </div>
          )}
          <div ref={box} className="pr-stage" style={{ height: frameH * scale }}>
            <iframe ref={frame} className="pr-frame" style={{ height: frameH, transform: `scale(${scale})`, transformOrigin: 'top left' }} title={t('Proposition client', 'Customer proposal')} srcDoc={html} />
          </div>
        </>
      ) : (
      <>
      <p className="faint small" style={{ margin: '0 0 10px' }}>
        {t('Ce que le client lit pour cet item. Le texte bleu est généré à partir de l’item ; tapez dessus pour le remplacer (il devient noir, ↺ remet le texte généré). Aucun coût ni marge.', 'What the customer reads for this item. Blue text is generated from the item; type over it to replace it (it turns black, ↺ brings the generated text back). No costs or margins.')}
      </p>
      {field('intro', t('Introduction', 'Introduction'), 2)}
      {PROPOSAL_FIELDS.map((k) => field(k, t(...LABEL[k]), ROWS[k]))}

      <div className="pr-row pr-prices">
        <span className="pr-label">{t('Afficher', 'Show')} :</span>
        <div className="pr-box">
          <div className="pr-modes">
            <label><input type="checkbox" disabled={!editable} checked={mode === 'unit'} onChange={() => patch({ priceMode: 'unit' })} /> {t('prix unitaire', 'unit price')}</label>
            <label><input type="checkbox" disabled={!editable} checked={mode === 'thousand'} onChange={() => patch({ priceMode: 'thousand' })} /> {t('prix au 1000', 'price per 1,000')}</label>
          </div>
          <table className="table pr-table">
            <thead>
              <tr>
                <th>{t('Quantité', 'Quantity')}</th>
                <th className="num">{mode === 'thousand' ? t('Prix / 1 000', 'Price / 1,000') : t('Prix / un.', 'Price / unit')}</th>
                <th className="num">{t('Total', 'Total')}</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((x) => (
                <tr key={x.quantity} className={x.quantity === qty ? 'pr-chosen' : undefined}>
                  <td>{fmtNum(x.quantity)}</td>
                  <td className="num">{money(x.unitPrice)}</td>
                  <td className="num"><strong>{fmtMoney(x.price)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="pr-row">
        <span className="pr-label">{t('Conditions', 'Terms')} :</span>
        <div className="pr-box">
          <textarea className={`textarea pr-text ${p.terms !== undefined ? 'pr-typed' : 'pr-auto'}`} rows={5} disabled={!editable} aria-label={t('Conditions', 'Terms')} value={terms} onChange={(e) => patch({ terms: e.target.value })} />
          {p.terms !== undefined && editable && <button type="button" className="pr-reset" aria-label={t('Remettre le texte par défaut', 'Back to the default text')} onClick={() => { const n = { ...p }; delete n.terms; onChange({ proposal: n }); }}><Undo2 size={14} /></button>}
        </div>
      </div>
      <div className="pr-row">
        <span className="pr-label">{t('Signé par', 'Signed by')} :</span>
        <div className="pr-box"><input className="input" disabled={!editable} aria-label={t('Signé par', 'Signed by')} value={signedBy} onChange={(e) => patch({ signedBy: e.target.value })} /></div>
      </div>
      </>
      )}

      <div className="pr-actions">
        <button type="button" className="btn" onClick={onCosts}>‹ {t('Sommaire des coûts', 'Cost summary')}</button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={print}><Printer size={15} /> {t('Imprimer / PDF', 'Print / PDF')}</button>
      </div>
    </div>
  );
}
