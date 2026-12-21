/** The printed customer proposal (one letter page, like the shop's "Proposition client"): header with the logo, the client / number / date row, the texts, the price table, the terms and the signature. Pure: no React. */

export interface ProposalDocData {
  /** Absolute URL of the logo image. */
  logoUrl: string;
  /** Certification logos (GMP, Eco Smart, HACCP) printed under the signature. */
  certLogos?: string[];
  clientName: string;
  clientCode: string;
  /** Contact of the client ("a/s ... Att:"). */
  contact: string;
  proposalNo: string;
  date: string;
  intro: string;
  fields: { k: string; label: string; text: string }[];
  /** Texts can be typed in the page itself (the preview): every field is shown and reports its changes to the parent. */
  editable?: boolean;
  /** One column per quantity. `unit` is the price per unit or per 1 000, as chosen. */
  /** The price table: row labels and, per column, one cell per row. First row is the header, the last one the bold total. */
  table: { labels: string[]; cols: string[][] };
  terms: string;
  signedBy: string;
  labels: { title: string; client: string; proposal: string; date: string; pages: string; page: string; quantity: string; total: string; by: string; contactPrefix: string };
}

export const DEFAULT_TERMS = [
  'Les prix excluent les taxes, sont valables 30 jours et peuvent varier selon le coût du papier.',
  'Le montant exact sera confirmé à la commande.',
  'PUBCO garantit la conformité au bon de travail. Sa responsabilité est limitée au remboursement du montant facturé et exclut tout dommage particulier ou indirect.',
  'Pour les commandes de co-packing, tous les matériaux doivent être reçus avant le début. Un retard impactera la livraison. Des frais supplémentaires s’appliqueront pour toute demande spéciale ou urgente non prévue.',
  'L’assurance des marchandises en entrepôt est limitée à 5M$, ajustable selon la valeur des biens.',
].join('\n');

export const COMPANY = { address: '12705, rue du Parc, Mirabel QC  J7J 0W5, Canada', tel: 'Tel: 450 433-4272', web: 'www.pubco.com' };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lines = (s: string) => esc(s);
const ed = (d: ProposalDocData, k: string, ph = '') => (d.editable ? ` data-k="${k}" data-ph="${esc(ph)}" contenteditable="plaintext-only" spellcheck="false"` : '');

export function proposalHtml(d: ProposalDocData): string {
  const L = d.labels;
  const rows = d.fields.filter((f) => d.editable || f.text.trim()).map((f) => `<tr><th>${esc(f.label)} :</th><td${ed(d, f.k, f.label)}>${lines(f.text)}</td></tr>`).join('');
  const R = d.table.labels.length;
  const cell = (k: 'cell' | 'label', r: number, c: number, text: string, ph: string) =>
    d.editable ? `<span class="ce" data-k="${k}" data-r="${r}" data-c="${c}" data-ph="${esc(ph)}" contenteditable="plaintext-only" spellcheck="false">${esc(text)}</span>` : esc(text);
  const tableRows = d.table.labels
    .map((label, r) => {
      const tot = r === R - 1 && R > 1;
      const cells = d.table.cols
        .map((col, c) => {
          const del = d.editable && r === 0 && d.table.cols.length > 1 ? `<button type="button" class="tb del" data-op="delCol" data-c="${c}" title="Retirer cette colonne">×</button>` : '';
          return `<td class="${r === 0 ? 'q' : 'r'}${tot ? ' b' : ''}">${cell('cell', r, c, col[r] ?? '', '…')}${del}</td>`;
        })
        .join('');
      const end = !d.editable
        ? '<td class="fill"></td>'
        : r === 0
          ? '<td class="fill"><button type="button" class="tb add" data-op="addCol" title="Ajouter une colonne">+</button></td>'
          : r > 0 && r < R - 1
            ? `<td class="fill"><button type="button" class="tb del" data-op="delRow" data-r="${r}" title="Retirer cette ligne">×</button></td>`
            : '<td class="fill"></td>';
      return `<tr class="${r === 0 ? 'hd' : ''}"><td class="lab">${cell('label', r, 0, label, '…')}</td>${cells}${end}</tr>`;
    })
    .join('');
  const addRow = d.editable ? '<div class="tbar"><button type="button" class="tb-line" data-op="addRow">+ Ajouter une ligne</button><button type="button" class="tb-line" data-op="addCol">+ Ajouter une colonne</button></div>' : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(L.title)} ${esc(d.proposalNo)}</title>
<style>
@page { size: letter; margin: 0.45in 0.5in; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; }
body { font: 11px/1.45 Verdana, Geneva, "DejaVu Sans", sans-serif; color: #111; }
.page { width: 7.5in; min-height: 10.1in; margin: 0 auto; padding: 0; display: flex; flex-direction: column; }
.head { display: flex; justify-content: space-between; align-items: flex-start; }
.head img { width: 2.45in; height: auto; display: block; }
.addr { font-size: 9px; margin-top: 6px; display: flex; gap: 40px; }
.title { font-size: 27px; font-weight: 400; margin: 14px 4px 0 0; }
.meta { display: grid; grid-template-columns: 2.55fr 1.5fr 1.3fr 1.2fr; gap: 0 18px; margin-top: 26px; }
.meta .h { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #555; font-size: 13px; padding-bottom: 2px; }
.meta .h small { font-size: 9.5px; }
.meta .v { font-size: 13px; padding-top: 8px; }
.meta .name { font-size: 16px; }
.att { font-size: 11px; margin-top: 8px; grid-column: 1 / 2; }
hr { border: 0; border-top: 1.5px solid #111; margin: 14px 0 22px; }
.intro { margin: 0 0 22px 2px; font-size: 12px; }
table.f { border-collapse: collapse; width: 100%; }
table.f th { width: 1.45in; text-align: right; vertical-align: top; font-weight: 700; padding: 3px 12px 3px 0; font-size: 12px; white-space: nowrap; }
table.f td { vertical-align: top; padding: 3px 0; font-size: 12px; }
table.p { border-collapse: collapse; width: 100%; margin-top: 34px; border: 1.5px solid #111; font-size: 12px; }
table.p td { border: 1px solid #111; padding: 4px 8px; }
table.p tr.hd td { background: #e6e6e6; font-weight: 700; }
table.p td { position: relative; }
table.p td:first-child { width: 1.3in; text-align: right; font-weight: 400; border-right: 1.5px solid #111; }
table.p td.q { text-align: right; font-size: 13px; font-weight: 700; width: 1.45in; white-space: nowrap; }
table.p td.r { text-align: right; white-space: nowrap; }
table.p td.b { font-weight: 700; }
table.p td.fill { border-right: 0; width: 26px; padding: 2px; text-align: center; }
.ce { display: inline-block; min-width: 3ch; }
td.lab .ce { min-width: 5ch; }
.tb { border: 0; border-radius: 50%; width: 18px; height: 18px; cursor: pointer; font: 700 13px/18px Verdana, sans-serif; padding: 0; }
.tb.add { background: #dbe8ff; color: #1f55c4; }
.tb.del { background: #fde3e0; color: #b3261e; }
td.q .tb.del { position: absolute; top: -9px; right: -9px; z-index: 2; opacity: 0; }
td.q:hover .tb.del { opacity: 1; }
.tbar { display: flex; gap: 8px; margin-top: 8px; }
.tb-line { border: 1px dashed #8aa6dd; background: #f3f7ff; color: #1f55c4; border-radius: 6px; padding: 3px 10px; font: 11px Verdana, sans-serif; cursor: pointer; }
.tb-line:hover { background: #e3edff; }
table.p tr.hd td:first-child { font-weight: 400; }
.foot { margin-top: auto; padding-top: 34px; display: flex; justify-content: space-between; align-items: flex-end; gap: 28px; }
.terms { width: 4.1in; font-size: 8.5px; line-height: 1.5; text-align: justify; white-space: pre-wrap; }
.sign { width: 2.7in; }
.certs { display: flex; justify-content: flex-end; align-items: center; gap: 12px; margin-top: 12px; }
.certs img { height: 0.85in; width: auto; display: block; }
.sign .line { border-top: 1px solid #111; padding-top: 3px; text-align: right; font-size: 12px; }
td, .intro, .terms, .v, .sign span { white-space: pre-wrap; }
[contenteditable] { outline: 0; border-radius: 3px; }
[contenteditable]:hover { background: #eef5ff; box-shadow: 0 0 0 1px #9ec2ff; }
[contenteditable]:focus { background: #fffbe6; box-shadow: 0 0 0 1.5px #e0a800; }
[contenteditable]:empty::before { content: attr(data-ph); color: #aaa; font-style: italic; }
@media screen { body { background: #d7d9dc; padding: 14px 0; } .page { background: #fff; width: 8.5in; padding: 0.45in 0.5in; min-height: 11in; box-shadow: 0 1px 8px rgba(0,0,0,.3); } }
@media print { .tb, .tbar { display: none !important; } table.p td.fill { width: 0; padding: 0; } .page { min-height: 0; height: 10.05in; } [contenteditable]:hover, [contenteditable]:focus { background: none; box-shadow: none; } [contenteditable]:empty::before { content: ''; } table.f tr:has(td:empty) { display: none; } }
</style></head><body><div class="page">
<div class="head"><div><img src="${esc(d.logoUrl)}" alt="PUBCO"><div class="addr"><span>${esc(COMPANY.address)}</span></div><div class="addr" style="margin-top:2px"><span>${esc(COMPANY.tel)}</span><span>${esc(COMPANY.web)}</span></div></div><div class="title">${esc(L.title)}</div></div>
<div class="meta">
<div><div class="h"><span>${esc(L.client)}</span><small>${esc(d.clientCode)}</small></div><div class="v name">${esc(d.clientName)}</div></div>
<div><div class="h"><span>${esc(L.proposal)}</span></div><div class="v">${esc(d.proposalNo)}</div></div>
<div><div class="h"><span>${esc(L.date)}</span></div><div class="v"${ed(d, 'date', 'Date')}>${esc(d.date)}</div></div>
<div><div class="h"><span>${esc(L.pages)}</span></div><div class="v">${esc(L.page)} 1 / 1</div></div>
${d.contact ? `<div class="att">${esc(L.contactPrefix)} ${esc(d.contact)} Att:</div>` : ''}
</div>
<hr>
<p class="intro"${ed(d, 'intro', 'Introduction')}>${lines(d.intro)}</p>
<table class="f"><tbody>${rows}</tbody></table>
<table class="p"><tbody>
${tableRows}
</tbody></table>${addRow}
<div class="foot"><div class="terms"${ed(d, 'terms', 'Conditions')}>${esc(d.terms)}</div><div class="sign"><div class="line">${esc(L.by)} <span${ed(d, 'signedBy', L.by)}>${esc(d.signedBy)}</span></div>${d.certLogos?.length ? `<div class="certs">${d.certLogos.map((u) => `<img src="${esc(u)}" alt="">`).join('')}</div>` : ''}</div></div>
</div>${d.editable ? `<script>(function(){var NL=String.fromCharCode(10);function post(m){m.imagoProposal=true;parent.postMessage(m,'*');}function size(){post({op:'size',v:document.documentElement.scrollHeight});}
document.querySelectorAll('[data-k]').forEach(function(el){
el.addEventListener('input',function(){var v=el.innerText;if(v.charAt(v.length-1)===NL){v=v.slice(0,-1);}var k=el.dataset.k;if(k==='cell'||k==='label'){post({op:k,r:+el.dataset.r,c:+el.dataset.c,v:v});}else{post({k:k,v:v});}size();});
el.addEventListener('keydown',function(e){var k=el.dataset.k;if(e.key==='Enter'&&(k==='date'||k==='signedBy'||k==='cell'||k==='label')){e.preventDefault();el.blur();}});});
document.querySelectorAll('[data-op]').forEach(function(b){b.addEventListener('click',function(){post({op:b.dataset.op,r:+b.dataset.r,c:+b.dataset.c});});});
size();})();</script>` : ''}</body></html>`;
}
