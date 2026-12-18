import { useEffect, useRef, useState } from 'react';
import { Eye, Pencil, Printer, Undo2 } from 'lucide-react';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { useI18n } from '@/i18n';
import pubcoLogo from '@/branding/pubco-logo-black.png';
import { DEFAULT_TERMS, proposalHtml } from '../proposalDoc';
import { estClients } from '../stores';
import { PROPOSAL_FIELDS, proposalAuto, proposalText, type ProposalField } from '../proposal';
import type { Estimate, EstimateItem, ItemProposal, Material, OperationDef } from '../types';
import type { ItemPrice } from '../extras';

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
  const build = () =>
      proposalHtml({
        editable: true,
        logoUrl: new URL(pubcoLogo, window.location.origin).href,
        clientName: est.customer,
        clientCode: saved?.dynamicsNo || saved?.businessNo || '',
        contact: est.contact,
        proposalNo: item.no ?? est.no,
        date: p.date ?? new Date().toLocaleDateString('fr-CA'),
        intro: text.intro,
        fields: PROPOSAL_FIELDS.map((k) => ({ k, label: t(...LABEL[k]), text: text[k] })),
        quantities: prices.map((x) => ({ qty: fmtNum(x.quantity), unit: money(x.unitPrice), total: `${fmtMoney(x.price)} CAD` })),
        unitLabel: mode === 'thousand' ? t('Prix / 1 000', 'Price / 1,000') : t('Prix / un.', 'Price / unit'),
        terms,
        signedBy,
        labels: { title: t('Proposition', 'Proposal'), client: t('Client', 'Client'), proposal: t('Proposition', 'Proposal'), date: 'Date', pages: t('Page(s)', 'Page(s)'), page: 'page', quantity: t('Quantité', 'Quantity'), total: 'Total', by: t('Par', 'By'), contactPrefix: 'a/s' },
      });
  /** The page is rebuilt when something outside it changes; what you type in the page never rebuilds it (that would drop the cursor). */
  const [html, setHtml] = useState(build);
  const typing = useRef(false);
  const latest = useRef({ p, onChange });
  latest.current = { p, onChange };
  useEffect(() => {
    if (typing.current) {
      typing.current = false;
      return;
    }
    setHtml(build());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [est, item, prices, mode, saved, owner]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const d = e.data as { imagoProposal?: boolean; k?: string; v?: string } | null;
      if (!d?.imagoProposal || !d.k || e.source !== frame.current?.contentWindow) return;
      typing.current = true;
      latest.current.onChange({ proposal: { ...latest.current.p, [d.k]: d.v } });
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);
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
          <p className="faint small" style={{ margin: '0 0 8px' }}>{t('Cliquez sur un texte de la page pour le modifier directement. Les prix, le client et le numéro viennent de la soumission.', 'Click a text on the page to edit it. Prices, client and number come from the quote.')}</p>
          <div ref={box} className="pr-stage" style={{ height: 1110 * scale }}>
            <iframe ref={frame} className="pr-frame" style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }} title={t('Proposition client', 'Customer proposal')} srcDoc={html} />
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
