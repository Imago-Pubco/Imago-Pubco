/**
 * The printable purchase order sent to the supplier. Two looks, same data:
 *  - v1 "Classique": the layout of the Business Central order PDF Pubco already sends (logo, bar code, vendor and ship-to blocks,
 *    plain table, tax breakdown at the foot);
 *  - v2 "Atelier": a modern full-bleed page with a dark band, key facts as tiles, a totals panel and the bar code at the foot.
 * Built as one HTML document: it is shown in an iframe and printed (or saved as PDF) from there.
 */
import { linesTotal, type PurLine, type PurchaseOrder, type SupplierProfile } from './store';

export type PoPdfTemplate = 'v1' | 'v2';

export const PUBCO = {
  name: 'Pubco inc.',
  street: '12705, rue du Parc',
  city: 'Mirabel (QC) J7J 0W5',
  country: 'Canada',
  tel: '450.433.4272 - 1.866.984.4888',
  fax: '450.433.4273',
  web: 'http://www.pubco.ca',
};
/** Where the goods are delivered when the order does not say otherwise. */
const SHIP_TO_DEFAULT = ['Pubco inc.', '12 705 rue du Parc', 'Mirabel, QC J7J0W5', 'Canada'];

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ------------------------------ Code 39 bar code ------------------------------ */
// N = narrow, W = wide: bar, space, bar, space… (9 elements per character).
const C39: Record<string, string> = {
  '0': 'NNNWWNWNN', '1': 'WNNWNNNNW', '2': 'NNWWNNNNW', '3': 'WNWWNNNNN', '4': 'NNNWWNNNW', '5': 'WNNWWNNNN', '6': 'NNWWWNNNN', '7': 'NNNWNNWNW', '8': 'WNNWNNWNN', '9': 'NNWWNNWNN',
  A: 'WNNNNWNNW', B: 'NNWNNWNNW', C: 'WNWNNWNNN', D: 'NNNNWWNNW', E: 'WNNNWWNNN', F: 'NNWNWWNNN', G: 'NNNNNWWNW', H: 'WNNNNWWNN', I: 'NNWNNWWNN', J: 'NNNNWWWNN',
  K: 'WNNNNNNWW', L: 'NNWNNNNWW', M: 'WNWNNNNWN', N: 'NNNNWNNWW', O: 'WNNNWNNWN', P: 'NNWNWNNWN', Q: 'NNNNNNWWW', R: 'WNNNNNWWN', S: 'NNWNNNWWN', T: 'NNNNWNWWN',
  U: 'WWNNNNNNW', V: 'NWWNNNNNW', W: 'WWWNNNNNN', X: 'NWNNWNNNW', Y: 'WWNNWNNNN', Z: 'NWWNWNNNN', '-': 'NWNNNNWNW', '.': 'WWNNNNWNN', ' ': 'NWWNNNWNN', '*': 'NWNNWNWNN',
};

/** An SVG bar code (Code 39) of the text: the order number, readable by any scanner. */
export function code39Svg(text: string, opts: { height?: number; color?: string } = {}): string {
  const h = opts.height ?? 46;
  const color = opts.color ?? '#000';
  const clean = text.toUpperCase().replace(/[^0-9A-Z\-. ]/g, '-');
  const chars = ['*', ...clean.split(''), '*'];
  let x = 0;
  const rects: string[] = [];
  for (const [ci, ch] of chars.entries()) {
    const pat = C39[ch] ?? C39['-'];
    for (let i = 0; i < 9; i++) {
      const w = pat[i] === 'W' ? 3 : 1;
      if (i % 2 === 0) rects.push(`<rect x="${x}" y="0" width="${w}" height="${h}"/>`);
      x += w;
    }
    if (ci < chars.length - 1) x += 1; // gap between characters
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x} ${h}" width="${x * 1.15}" height="${h}" preserveAspectRatio="none" fill="${color}" role="img" aria-label="${esc(text)}">${rects.join('')}</svg>`;
}

/* ------------------------------ Numbers and text ------------------------------ */
const money2 = (n: number) => n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const price3 = (n: number) => n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const qtyFmt = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: 3 });
const fr2 = (n: number) => n.toLocaleString('fr-CA', { style: 'currency', currency: 'CAD' });
const day = (iso?: string) => (iso ? iso.slice(0, 10) : '');

function totals(po: PurchaseOrder) {
  const sub = linesTotal(po.lines);
  const discount = Math.round(sub * ((po.discountPct ?? 0) / 100) * 100) / 100;
  const net = sub - discount;
  const rate = po.taxPct ?? 14.975;
  // Québec: 5 % GST + 9.975 % QST, shown apart as on the Business Central document.
  const split = Math.abs(rate - 14.975) < 0.0005;
  const taxes = split
    ? [{ label: 'TPS', amount: Math.round(net * 0.05 * 100) / 100 }, { label: 'TVQ', amount: Math.round(net * 0.09975 * 100) / 100 }]
    : rate > 0 ? [{ label: `Taxes (${rate} %)`, amount: Math.round(net * (rate / 100) * 100) / 100 }] : [];
  const tax = taxes.reduce((s, x) => s + x.amount, 0);
  return { sub, discount, net, taxes, tax, total: net + tax };
}

const vendorLines = (po: PurchaseOrder, prof?: SupplierProfile) =>
  [po.supplier, po.contact || prof?.contact, po.address, po.address2, [po.city, po.province, po.postal].filter(Boolean).join(' '), po.country].filter((x): x is string => !!x && x.trim() !== '');
const shipToLines = (po: PurchaseOrder) => (po.shipTo?.trim() ? po.shipTo.split(/\s*[,\n]\s*/).filter(Boolean) : SHIP_TO_DEFAULT);
const lineDelivery = (po: PurchaseOrder, l: PurLine) => day(l.promisedAt || l.requestedAt) || day(po.expectedAt);
const terms = (po: PurchaseOrder, prof?: SupplierProfile) => po.terms?.trim() || prof?.terms || '';

export interface PoPdfAssets { logoUrl: string; logoWhiteUrl: string; iconUrl: string }

/* ------------------------------ The document ------------------------------ */
export function poPdfHtml(po: PurchaseOrder, template: PoPdfTemplate, assets: PoPdfAssets, prof?: SupplierProfile): string {
  return template === 'v1' ? v1(po, assets, prof) : v2(po, assets, prof);
}

const BASE = `*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:Arial,Helvetica,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:Letter;margin:0}.page{width:8.5in;min-height:11in;margin:0 auto;position:relative;background:#fff;display:flex;flex-direction:column}
table{border-collapse:collapse;width:100%}tr{page-break-inside:avoid}`;

function v1(po: PurchaseOrder, a: PoPdfAssets, prof?: SupplierProfile): string {
  const t = totals(po);
  const rows = po.lines.map((l) => `<tr>
      <td class="nw">${esc(l.code ?? '')}</td><td class="nw">${esc(l.vendorRef ?? '')}</td><td>${esc(l.description)}</td>
      <td class="nw">${esc(l.projectCode ?? '')}</td><td class="nw">${esc(lineDelivery(po, l))}</td><td class="nw">${esc(l.unit)}</td>
      <td class="r nw">${qtyFmt(Number(l.qty) || 0)}</td><td class="r nw">${price3(Number(l.unitPrice) || 0)}</td><td class="r nw">${money2((Number(l.qty) || 0) * (Number(l.unitPrice) || 0))}</td></tr>`).join('');
  const vend = vendorLines(po, prof);
  const ship = shipToLines(po);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(po.no)}</title><style>${BASE}
.page{padding:.5in .45in .4in}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.co{font-size:9pt;line-height:1.35;margin-top:8px}.logo{height:38px}
.bar{padding-top:4px}
.hd{width:2.5in;font-size:9pt}.hd .ttl{display:flex;justify-content:space-between;align-items:baseline;font-size:14pt;font-weight:700}
.hd .ttl small{font-size:8pt}.hd .row{display:flex;justify-content:space-between;margin-top:3px}.hd .dt{font-weight:700;font-size:9pt;text-align:right}
.parties{display:flex;justify-content:space-between;margin:34px 0 36px;font-size:9.5pt;line-height:1.5}
.parties b{font-weight:700}.parties .ship{width:2.5in}
.lines{font-size:9pt;margin-top:4px}.lines th{text-align:left;font-weight:700;padding:5px 6px 5px 0;border-bottom:1.5px solid #111;vertical-align:bottom}
.lines td{padding:6px 6px 6px 0;vertical-align:top;line-height:1.35}.r{text-align:right}.nw{white-space:nowrap}
.grow{flex:1}
.foot{display:flex;justify-content:space-between;align-items:flex-end;font-size:9pt;margin-top:24px}
.tb{line-height:1.6}.tb .l{display:grid;grid-template-columns:90px 70px}.tb .l span:last-child{text-align:right}
.sum{width:2.4in}.sum .l{display:flex;justify-content:space-between;line-height:1.7}.sum .tot{border-top:1.5px solid #111;margin-top:6px;padding-top:4px;font-weight:700;display:flex;justify-content:space-between;font-size:10pt}
.sum .l b{font-weight:700}
.orig{text-align:center;font-weight:700;font-size:9pt;margin-top:22px}
.notes{font-size:8.5pt;margin-top:10px;color:#333}
</style></head><body><div class="page">
<div class="top"><div><img class="logo" src="${esc(a.logoUrl)}" alt="PUBCO"><div class="co">${esc(PUBCO.street)}, ${esc(PUBCO.city)} ${esc(PUBCO.country)}<br>Tel : ${esc(PUBCO.tel)} - Fax : ${esc(PUBCO.fax)}<br>${esc(PUBCO.web)}</div></div>
<div class="bar">${code39Svg(po.no, { height: 44 })}</div>
<div class="hd"><div class="ttl"><span>Purchase:</span><span>${esc(po.no)}</span></div>
<div class="row"><span>Date(yyyy-mm-dd):</span><span class="dt">${esc(day(po.documentDate || po.orderedAt))}</span></div>
<div class="row" style="margin-top:10px"><span>Transporteur</span><span>${esc(po.carrier ?? '')}</span></div>
<div class="row"><span>Termes</span><span>${esc(terms(po, prof))}</span></div>
<div class="row"><span>Your Reference:</span><span>${esc(po.yourReference ?? '')}</span></div></div></div>
<div class="parties"><div><b>Vendor</b> &nbsp;&nbsp;&nbsp;&nbsp;&nbsp; <b>${esc(po.vendorNo ?? '')}</b><br>${vend.map(esc).join('<br>')}</div>
<div class="ship"><b>Expédié à</b><br>${ship.map(esc).join('<br>')}</div></div>
<div class="grow"><table class="lines"><thead><tr><th>No.</th><th>Ref.</th><th style="width:34%">Description</th><th>Project<br>Code</th><th>Delivery</th><th>Unit</th><th class="r">Qty</th><th class="r">Prix</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody></table>
${po.notes ? `<div class="notes">${esc(po.notes)}</div>` : ''}</div>
<div class="foot"><div class="tb">${t.taxes.length ? '<div>Tax Breakdown:</div>' : ''}${t.taxes.map((x) => `<div class="l"><span>${esc(x.label)}</span><span>${money2(x.amount)}</span></div>`).join('')}</div>
<div class="sum"><div class="l"><span>Sous-total${t.discount ? ' (après rabais)' : ''}</span><b>${money2(t.net)}</b></div><div class="l"><span>Taxe totale</span><span>${money2(t.tax)}</span></div><div class="tot"><span>Total:</span><span>${money2(t.total)}</span></div></div></div>
<div class="orig">ORIGINAL</div></div></body></html>`;
}

function v2(po: PurchaseOrder, a: PoPdfAssets, prof?: SupplierProfile): string {
  const t = totals(po);
  const vend = vendorLines(po, prof);
  const ship = shipToLines(po);
  const cur = po.currency || 'CAD';
  const rows = po.lines.map((l, i) => `<tr class="${i % 2 ? 'z' : ''}">
      <td class="mono">${esc(l.code ?? '')}${l.vendorRef ? `<small>${esc(l.vendorRef)}</small>` : ''}</td><td>${esc(l.description)}${l.projectCode ? `<span class="chip">${esc(l.projectCode)}</span>` : ''}</td>
      <td class="nw">${esc(lineDelivery(po, l))}</td><td class="r nw">${qtyFmt(Number(l.qty) || 0)} <small>${esc(l.unit)}</small></td>
      <td class="r nw">${fr2(Number(l.unitPrice) || 0)}</td><td class="r nw"><b>${fr2((Number(l.qty) || 0) * (Number(l.unitPrice) || 0))}</b></td></tr>`).join('');
  const tiles: [string, string][] = [
    ['Date de commande', day(po.orderedAt)],
    ['Livraison prévue', day(po.expectedAt)],
    ['Conditions', terms(po, prof) || '—'],
    ['Transporteur', po.carrier || '—'],
  ];
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(po.no)}</title><style>${BASE}
:root{--ink:#12141c;--acc:#d97706;--acc2:#fbbf24;--mut:#6b7280;--line:#e5e7eb;--soft:#f6f4ef}
.band{background:radial-gradient(120% 160% at 100% 0%,#3a2a0e 0%,var(--ink) 55%);color:#fff;padding:.5in .55in .42in;position:relative;overflow:hidden}
.band::after{content:"";position:absolute;right:-.6in;top:-.9in;width:3.2in;height:3.2in;border-radius:50%;background:radial-gradient(circle,rgba(251,191,36,.28),transparent 68%)}
.band .r1{display:flex;justify-content:space-between;align-items:flex-start;position:relative;z-index:1}
.band img{height:34px}.band .k{font-size:8.5pt;letter-spacing:.22em;text-transform:uppercase;color:var(--acc2);font-weight:700;text-align:right}
.band .no{font-size:30pt;font-weight:800;letter-spacing:-.01em;text-align:right;line-height:1.05;margin-top:4px}
.band .sub{margin-top:18px;font-size:8.5pt;color:#c9ccd6;line-height:1.5;position:relative;z-index:1}
.stripe{height:5px;background:linear-gradient(90deg,var(--acc),var(--acc2))}
.body{padding:.3in .55in 0;flex:1;display:flex;flex-direction:column}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:-.62in;position:relative;z-index:2}
.tile{background:#fff;border:1px solid var(--line);border-top:3px solid var(--acc);border-radius:10px;padding:9px 12px;box-shadow:0 6px 16px rgba(18,20,28,.1)}
.tile span{display:block;font-size:6.8pt;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);font-weight:700}.tile b{display:block;font-size:10.5pt;margin-top:3px}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:20px}
.card{background:var(--soft);border-radius:10px;padding:12px 15px;font-size:9.5pt;line-height:1.5}
.card h4{margin:0 0 5px;font-size:7.5pt;letter-spacing:.14em;text-transform:uppercase;color:var(--acc);font-weight:800}.card .n{font-size:11pt;font-weight:800}
table.l{margin-top:20px;font-size:9pt}.l th{background:var(--ink);color:#fff;text-align:left;padding:8px 10px;font-size:7.5pt;letter-spacing:.08em;text-transform:uppercase;font-weight:700}
.l th:first-child{border-radius:8px 0 0 8px}.l th:last-child{border-radius:0 8px 8px 0}
.l td{padding:9px 10px;vertical-align:top;line-height:1.35;border-bottom:1px solid var(--line)}.l tr.z td{background:#fbfaf7}
.l small{color:var(--mut);display:block;font-size:7.5pt}.l td.r small{display:inline}.mono{font-family:Consolas,Menlo,monospace;font-size:8.5pt}
.chip{display:inline-block;margin-left:7px;padding:1px 7px;border-radius:999px;background:#fff3d6;color:#92590a;font-size:7.5pt;font-weight:700}
.r{text-align:right}.nw{white-space:nowrap}
.grow{flex:1}
.bottom{display:grid;grid-template-columns:1fr 2.9in;gap:22px;margin-top:20px;align-items:start}
.note{font-size:8.5pt;color:#444;line-height:1.55}.note b{display:block;font-size:7.5pt;letter-spacing:.12em;text-transform:uppercase;color:var(--acc);margin-bottom:3px}
.sum{border:1px solid var(--line);border-radius:12px;overflow:hidden;font-size:9.5pt}
.sum .ln{display:flex;justify-content:space-between;padding:7px 14px;border-bottom:1px solid var(--line)}
.sum .tot{display:flex;justify-content:space-between;align-items:baseline;padding:12px 14px;background:var(--ink);color:#fff}.sum .tot b{font-size:15pt;color:var(--acc2)}
.foot{margin-top:22px;display:flex;justify-content:space-between;align-items:center;padding:12px .55in 14px;border-top:1px solid var(--line);font-size:8pt;color:var(--mut)}
.foot svg{height:30px}
.ends{height:10px;background:linear-gradient(90deg,var(--acc),var(--acc2))}
</style></head><body><div class="page">
<div class="band"><div class="r1"><img src="${esc(a.logoWhiteUrl)}" alt="PUBCO"><div><div class="k">Bon de commande · Purchase order</div><div class="no">${esc(po.no)}</div></div></div>
<div class="sub">${esc(PUBCO.street)}, ${esc(PUBCO.city)} ${esc(PUBCO.country)}<br>${esc(PUBCO.tel)} · Fax ${esc(PUBCO.fax)} · ${esc(PUBCO.web.replace('http://', ''))}</div></div>
<div class="stripe"></div>
<div class="body">
<div class="tiles">${tiles.map(([k, v]) => `<div class="tile"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
<div class="parties"><div class="card"><h4>Fournisseur · Vendor ${esc(po.vendorNo ?? '')}</h4><div class="n">${esc(vend[0] ?? '')}</div>${vend.slice(1).map(esc).join('<br>')}</div>
<div class="card"><h4>Expédier à · Ship to</h4><div class="n">${esc(ship[0] ?? '')}</div>${ship.slice(1).map(esc).join('<br>')}${po.yourReference ? `<br><b>Réf. :</b> ${esc(po.yourReference)}` : ''}</div></div>
<div class="grow"><table class="l"><thead><tr><th style="width:15%">No.</th><th>Description</th><th>Livraison</th><th class="r">Qté</th><th class="r">Prix</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody></table></div>
<div class="bottom"><div class="note"><b>Notes</b>${po.notes ? esc(po.notes) : 'Merci de confirmer la réception de cette commande et la date de livraison.<br>Please confirm receipt of this order and the delivery date.'}</div>
<div class="sum">${t.discount ? `<div class="ln"><span>Sous-total</span><span>${fr2(t.sub)}</span></div><div class="ln"><span>Rabais (${po.discountPct} %)</span><span>−${fr2(t.discount)}</span></div>` : ''}<div class="ln"><span>Total hors taxes</span><span>${fr2(t.net)}</span></div>${t.taxes.map((x) => `<div class="ln"><span>${esc(x.label)}</span><span>${fr2(x.amount)}</span></div>`).join('')}<div class="tot"><span>Total ${esc(cur)}</span><b>${fr2(t.total)}</b></div></div></div>
</div>
<div class="foot"><span>Original · ${esc(day(po.documentDate || po.orderedAt))}</span>${code39Svg(po.no, { height: 30, color: '#12141c' })}<span>${esc(po.no)}</span></div><div class="ends"></div>
</div></body></html>`;
}
