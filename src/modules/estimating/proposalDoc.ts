/** The printed customer proposal (one letter page, like the shop's "Proposition client"): header with the logo, the client / number / date row, the texts, the price table, the terms and the signature. Pure: no React. */

export type ProposalTemplate = 'v1' | 'v2' | 'v3' | 'v4';

export interface ProposalDocData {
  /** Look of the page (default v1, the classic one). */
  template?: ProposalTemplate;
  /** Absolute URL of the logo image. */
  logoUrl: string;
  /** The white version of the logo, for the dark header of v3. */
  logoWhiteUrl?: string;
  /** The Pubco butterfly (white), drawn in glowing gold on the hero of v4. */
  iconUrl?: string;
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

/** The part of each look that changes: the extra CSS. The price table, the terms and the signature keep one structure (the page is editable in place). */
function templateCss(t: ProposalTemplate, iconUrl = ''): string {
  if (t === 'v2')
    return `
body.v2 { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #17251d; }
.v2 .head2 { display: flex; justify-content: space-between; align-items: flex-end; padding-bottom: 14px; border-bottom: 3px solid #2a7f55; }
.v2 .head2 img { width: 2in; height: auto; display: block; }
.v2 .head2 .addr2 { font-size: 8.5px; color: #5d6f64; margin-top: 6px; line-height: 1.5; }
.v2 .tt { text-align: right; }
.v2 .tt .kicker { display: block; font-size: 10px; letter-spacing: .28em; text-transform: uppercase; color: #2a7f55; font-weight: 700; }
.v2 .tt .no { display: block; font-size: 26px; font-weight: 300; letter-spacing: -.01em; margin-top: 2px; }
.v2 .cards2 { display: grid; grid-template-columns: 2.4fr 1.1fr 1.1fr 0.9fr; gap: 10px; margin: 18px 0 20px; }
.v2 .card2 { border: 1px solid #cfdcd3; border-radius: 10px; padding: 9px 12px; background: #f4f9f6; }
.v2 .card2 small { display: block; font-size: 8.5px; letter-spacing: .14em; text-transform: uppercase; color: #5d6f64; font-weight: 700; margin-bottom: 3px; }
.v2 .card2 b { font-size: 13px; font-weight: 600; }
.v2 .card2.cl b { font-size: 15px; }
.v2 .card2 .att2 { font-size: 10px; color: #5d6f64; margin-top: 2px; }
.v2 .intro { font-size: 12.5px; line-height: 1.55; color: #33473b; margin: 0 0 14px; padding-left: 12px; border-left: 3px solid #2a7f55; }
.v2 table.f th { font-size: 8.5px; letter-spacing: .12em; text-transform: uppercase; color: #5d6f64; width: 1.35in; padding: 7px 14px 7px 0; border-bottom: 1px solid #e1ebe5; }
.v2 table.f td { padding: 7px 0; border-bottom: 1px solid #e1ebe5; font-size: 12px; }
.v2 table.p { margin-top: 26px; border: 1px solid #cfdcd3; border-radius: 10px; overflow: hidden; border-collapse: separate; border-spacing: 0; }
.v2 table.p td { border: 0; border-bottom: 1px solid #e1ebe5; padding: 7px 10px; }
.v2 table.p td:first-child { border-right: 1px solid #e1ebe5; color: #5d6f64; font-size: 11px; }
.v2 table.p tr.hd td { background: #2a7f55; color: #fff; border-bottom: 0; }
.v2 table.p tr.hd td:first-child { color: #d6efe1; }
.v2 table.p tr:last-child td { background: #e6f2eb; font-weight: 700; border-bottom: 0; font-size: 13px; }
.v2 .terms { color: #5d6f64; }
.v2 .sign .line { border-top: 2px solid #2a7f55; }
.v2 .foot { border-top: 1px solid #cfdcd3; margin-top: auto; }
`;
  if (t === 'v3')
    return `
body.v3 { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #151515; }
.v3 .band3 { display: flex; justify-content: space-between; align-items: center; padding: 18px 22px; background: radial-gradient(420px 160px at 92% -20%, rgba(34, 211, 238, .55), transparent 65%), linear-gradient(120deg, #1b1a4b 0%, #3527c4 58%, #6a4cff 100%); color: #fff; border-radius: 14px 14px 0 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v3 .band3 img { width: 1.9in; height: auto; display: block; }
.v3 .band3 .tt { text-align: right; }
.v3 .band3 .kicker { display: block; font-size: 10px; letter-spacing: .32em; text-transform: uppercase; color: #9fefff; font-weight: 700; }
.v3 .band3 .no { display: block; font-size: 24px; font-weight: 300; margin-top: 2px; }
.v3 .red3 { height: 5px; background: linear-gradient(90deg, #22d3ee, #7c5cff); border-radius: 0 0 4px 4px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v3 .grid3 { display: grid; grid-template-columns: 2.05in 1fr; gap: 22px; margin-top: 18px; }
.v3 .side3 { background: #f1f0ff; border: 1px solid #dcd8fa; border-radius: 10px; padding: 14px 14px; align-self: start; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v3 .side3 .blk { margin-bottom: 12px; }
.v3 .side3 small { display: block; font-size: 8.5px; letter-spacing: .16em; text-transform: uppercase; color: #4a44a8; font-weight: 700; margin-bottom: 2px; }
.v3 .side3 .val { font-size: 12.5px; font-weight: 600; }
.v3 .side3 .val.name { font-size: 15px; line-height: 1.25; }
.v3 .side3 .att3 { font-size: 10px; color: #666; margin-top: 2px; }
.v3 .side3 .co { margin-top: 14px; padding-top: 10px; border-top: 1px solid #d3cff6; font-size: 8.5px; color: #5a56a0; line-height: 1.55; }
.v3 .intro { font-size: 12.5px; line-height: 1.55; margin: 0 0 12px; }
.v3 table.f th { font-size: 8.5px; letter-spacing: .12em; text-transform: uppercase; color: #4a44a8; width: 1.25in; padding: 6px 12px 6px 0; border-bottom: 1px solid #e3e1f7; }
.v3 table.f td { padding: 6px 0; border-bottom: 1px solid #e3e1f7; font-size: 11.5px; }
.v3 table.p { margin-top: 24px; border: 1.5px solid #3527c4; border-collapse: separate; border-spacing: 0; border-radius: 12px; overflow: hidden; background: #fff; }
.v3 table.p td { border: 0; border-bottom: 1px solid #e3e1f7; padding: 9px 12px; }
.v3 table.p td:first-child { border-right: 1px solid #e3e1f7; color: #4a44a8; font-size: 9.5px; letter-spacing: .14em; text-transform: uppercase; font-weight: 700; background: #f1f0ff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v3 table.p tr.hd td { background: #f1f0ff; border-bottom: 2px solid #3527c4; color: #1b1a4b; padding-block: 11px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v3 table.p tr.hd td.q { font-size: 17px; font-weight: 700; letter-spacing: -.01em; }
.v3 table.p td.r { font-size: 13px; color: #1b1a4b; }
.v3 table.p tr:last-child td { background: #3527c4; border-bottom: 0; border-top: 0; font-weight: 700; font-size: 14px; color: #fff; padding-block: 12px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v3 table.p tr:last-child td:first-child { background: #1b1a4b; color: #9fefff; }
.v3 .foot { border-top: 2px solid #3527c4; }
.v3 .terms { color: #4a4770; }
.v3 .sign .line { border-top: 1px solid #3527c4; }
@media screen { .v3 .band3 { margin-top: 0; } }
`;
  if (t === 'v4')
    return `
body.v4 { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #0d1424; }
.v4 .hero4 { position: relative; overflow: hidden; border-radius: 16px; color: #fff; padding: 18px 26px 14px; min-height: 2.05in; display: flex; flex-direction: column; justify-content: space-between;
  background: radial-gradient(520px 200px at 88% 8%, rgba(233, 196, 106, .38), transparent 62%), radial-gradient(380px 190px at 6% 112%, rgba(70, 120, 220, .30), transparent 62%), linear-gradient(135deg, #03060d 0%, #091326 58%, #101b34 100%);
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v4 .hero4::before { content: ""; position: absolute; inset: 0; background-image: repeating-linear-gradient(0deg, rgba(255,255,255,.035) 0 1px, transparent 1px 26px), repeating-linear-gradient(90deg, rgba(255,255,255,.035) 0 1px, transparent 1px 26px); -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 45%, #000 100%); mask-image: linear-gradient(90deg, transparent 0%, #000 45%, #000 100%); }
.v4 .hero4 .dots { position: absolute; inset: 0; background:
  radial-gradient(circle at 62% 24%, rgba(240, 205, 120, .85) 0 2px, transparent 3px), radial-gradient(circle at 71% 70%, rgba(240, 205, 120, .6) 0 1.5px, transparent 3px),
  radial-gradient(circle at 54% 58%, rgba(255, 255, 255, .55) 0 1px, transparent 2px), radial-gradient(circle at 93% 82%, rgba(240, 205, 120, .7) 0 2px, transparent 4px),
  radial-gradient(circle at 80% 14%, rgba(255, 255, 255, .6) 0 1px, transparent 2px), radial-gradient(circle at 46% 22%, rgba(240, 205, 120, .5) 0 1.5px, transparent 3px); }
.v4 .ico4 { position: absolute; right: .42in; top: .12in; width: 2.35in; height: 2.2in; background: linear-gradient(135deg, #f7e3a6 0%, #d4a94e 48%, #8f6a22 100%); opacity: .9;
  -webkit-mask: url("__ICON__") center / contain no-repeat; mask: url("__ICON__") center / contain no-repeat; filter: drop-shadow(0 0 16px rgba(233, 196, 106, .5)); }
.v4 .hero4 > .hc { position: relative; }
.v4 .toprow { display: flex; align-items: center; gap: 12px; }
.v4 .toprow img { width: 1.55in; height: auto; display: block; }
.v4 .kick4 { margin-top: 12px; font-size: 10px; letter-spacing: .34em; text-transform: uppercase; color: #e9c46a; font-weight: 700; }
.v4 .no4 { margin: 2px 0 2px; font-size: 34px; line-height: 1.05; font-weight: 300; letter-spacing: -.02em; }
.v4 .no4 b { font-weight: 700; }
.v4 .for4 { font-size: 12.5px; color: #b9c4dc; }
.v4 .for4 b { color: #fff; font-weight: 600; }
.v4 .chips4 { position: relative; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.v4 .chip4 { padding: 6px 12px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, .2); background: rgba(255, 255, 255, .07); font-size: 11px; color: #e8eefb; backdrop-filter: blur(6px); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v4 .chip4 small { display: block; font-size: 8px; letter-spacing: .16em; text-transform: uppercase; color: #e9c46a; font-weight: 700; margin-bottom: 1px; }
.v4 .gold4 { height: 3px; margin: 0 0 14px; border-radius: 0 0 4px 4px; background: linear-gradient(90deg, #8f6a22, #f3dc9a 50%, #8f6a22); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v4 .intro { font-size: 13px; line-height: 1.6; color: #26314a; margin: 0 0 12px; padding-left: 14px; border-left: 3px solid #d4a94e; }
.v4 table.f th { font-size: 8.5px; letter-spacing: .14em; text-transform: uppercase; color: #8a7340; width: 1.3in; padding: 7px 14px 7px 0; border-bottom: 1px solid #e8e3d4; }
.v4 table.f td { padding: 7px 0; border-bottom: 1px solid #e8e3d4; font-size: 11.5px; }
.v4 table.p { margin-top: 18px; border: 0; border-collapse: separate; border-spacing: 0; border-radius: 14px; overflow: hidden; background: #fff; box-shadow: 0 0 0 1.5px #0b1322; }
.v4 table.p td { border: 0; border-bottom: 1px solid #ece7d7; padding: 9px 12px; }
.v4 table.p td:first-child { border-right: 1px solid #ece7d7; color: #8a7340; font-size: 9.5px; letter-spacing: .14em; text-transform: uppercase; font-weight: 700; background: #faf7ee; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v4 table.p tr.hd td { background: linear-gradient(135deg, #060b16, #0f1b34); border-bottom: 0; padding-block: 12px; color: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v4 table.p tr.hd td:first-child { background: #060b16; color: #e9c46a; }
.v4 table.p tr.hd td.q { font-size: 18px; font-weight: 600; color: #f3dc9a; letter-spacing: -.01em; }
.v4 table.p td.r { font-size: 13px; color: #26314a; }
.v4 table.p tr:last-child td { background: linear-gradient(135deg, #060b16, #0f1b34); border-bottom: 0; color: #f3dc9a; font-weight: 700; font-size: 14.5px; padding-block: 13px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.v4 table.p tr:last-child td:first-child { background: #060b16; color: #e9c46a; }
.v4 .foot { border-top: 2px solid #0b1322; }
.v4 .terms { color: #55607a; }
.v4 .sign .line { border-top: 1px solid #0b1322; }
@media print { .v4 .hero4 { min-height: 2in; } }
`.split('__ICON__').join(esc(iconUrl));
  return '';
}

/** What v2, v3 and v4 share: strong type (titles and key words in bold), a centred price table, and the free height of the page shared out between the lines, so the sheet is full. */
const FULL_CSS = `
body:not(.v1) .page { display: flex; flex-direction: column; }
body:not(.v1) .fgrow { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }
body:not(.v1) .fgrow table.f { flex: 1 1 auto; height: 100%; }
body:not(.v1) .intro { font-size: 14px; font-weight: 600; line-height: 1.5; margin-bottom: 14px; }
body:not(.v1) table.f th { font-size: 10.5px; font-weight: 800; color: #111; letter-spacing: .1em; vertical-align: middle; width: 1.5in; padding-block: 5px; }
body:not(.v1) table.f td { font-size: 12.5px; font-weight: 600; line-height: 1.4; padding-block: 5px; vertical-align: middle; color: #111; }
body:not(.v1) table.f td:empty::before, body:not(.v1) table.f td[data-ph]:empty::before { font-weight: 400; }
body:not(.v1) table.p { margin-top: 14px; }
body:not(.v1) table.p td { text-align: center; font-weight: 700; }
body:not(.v1) table.p td:first-child { text-align: center; width: 1.45in; font-weight: 800; font-size: 10.5px; }
body:not(.v1) table.p td.q { font-size: 20px; font-weight: 800; text-align: center; }
body:not(.v1) table.p td.r { font-size: 15px; text-align: center; }
body:not(.v1) table.p tr:last-child td { font-size: 17px; font-weight: 800; }
body:not(.v1) table.p tr:last-child td:first-child { font-size: 11px; }
body:not(.v1) .foot { padding-top: 14px; margin-top: 12px; }
body:not(.v1) .terms { font-size: 9px; }
body:not(.v1) .sign .line { font-size: 13px; font-weight: 800; }
body.v2 .card2 b { font-size: 14px; font-weight: 800; } body.v2 .card2.cl b { font-size: 17px; } body.v2 .tt .no { font-weight: 700; }
body.v3 .band3 .no { font-weight: 700; } body.v3 .side3 .val { font-weight: 800; font-size: 13px; color: #1b1a4b; } body.v3 .side3 .val.name { font-size: 16px; }
body.v3 .grid3 { flex: 1 1 auto; } body.v3 .side3 { align-self: stretch; display: flex; flex-direction: column; justify-content: space-between; } body.v3 .side3 .co { margin-top: auto; font-size: 9px; }
body.v3 .side3 small { font-weight: 800; color: #3527c4; } body.v2 .card2 small { font-weight: 800; color: #111; }
body.v4 .no4 { font-weight: 700; } body.v4 .for4 { font-size: 13.5px; } body.v4 .for4 b { font-weight: 800; }
body.v4 .chip4 { font-weight: 700; font-size: 12px; }
/* full bleed: no white border; the header is edge to edge, the rest keeps a 0.5in inner margin */
@page { size: letter; margin: 0; }
@media screen { body:not(.v1) .page { padding: 0; } }
@media print { body:not(.v1) .page { width: 8.5in; height: 11in; min-height: 0; } }
body:not(.v1) .page > * { margin-left: .5in; margin-right: .5in; }
body:not(.v1) .page > table.p { width: calc(100% - 1in); }
body:not(.v1) .page > .head2, body:not(.v1) .page > .hero4, body:not(.v1) .page > .band3, body:not(.v1) .page > .red3, body:not(.v1) .page > .gold4 { margin-left: 0; margin-right: 0; border-radius: 0; }
body:not(.v1) .page > .foot { margin-bottom: .3in; }
body:not(.v1) .page::after { content: ""; flex: none; height: .2in; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body.v2 .page::after { background: #2a7f55; }
body.v3 .page::after { background: linear-gradient(90deg, #22d3ee, #7c5cff); }
body.v4 .page::after { background: linear-gradient(90deg, #8f6a22, #f3dc9a 50%, #8f6a22); }
body.v2 .head2 { padding: .42in .5in 16px; background: #f1f8f4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body.v3 .band3 { padding: .42in .5in; }
body.v4 .hero4 { padding: .45in .5in 18px; min-height: 2.5in; }
body.v4 .hero4 .ico4 { right: .55in; top: .3in; }
body.v4 .hero4 .dots { inset: 0; }
body.v4 .gold4 { margin-bottom: 16px; }
@media print { body.v4 .hero4 { min-height: 2.45in; } }
`;

export function proposalHtml(d: ProposalDocData): string {
  const tpl: ProposalTemplate = d.template ?? 'v1';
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
  const intro = `<p class="intro"${ed(d, 'intro', 'Introduction')}>${lines(d.intro)}</p>`;
  const facts = `<table class="f"><tbody>${rows}</tbody></table>`;
  const contactLine = (cls: string) => (d.contact ? `<div class="${cls}">${esc(L.contactPrefix)} ${esc(d.contact)} Att:</div>` : '');
  const topHtml =
    tpl === 'v2'
      ? `<div class="head2"><div><img src="${esc(d.logoUrl)}" alt="PUBCO"><div class="addr2">${esc(COMPANY.address)}<br>${esc(COMPANY.tel)} · ${esc(COMPANY.web)}</div></div><div class="tt"><span class="kicker">${esc(L.title)}</span><span class="no">${esc(d.proposalNo)}</span></div></div>
<div class="cards2">
<div class="card2 cl"><small>${esc(L.client)}${d.clientCode ? ` · ${esc(d.clientCode)}` : ''}</small><b>${esc(d.clientName)}</b>${contactLine('att2')}</div>
<div class="card2"><small>${esc(L.proposal)}</small><b>${esc(d.proposalNo)}</b></div>
<div class="card2"><small>${esc(L.date)}</small><b${ed(d, 'date', 'Date')}>${esc(d.date)}</b></div>
<div class="card2"><small>${esc(L.pages)}</small><b>${esc(L.page)} 1 / 1</b></div>
</div>
<div class="fgrow">${intro}${facts}</div>`
      : tpl === 'v4'
        ? `<div class="hero4"><div class="dots"></div><div class="ico4"></div>
<div class="hc"><div class="toprow"><img src="${esc(d.logoWhiteUrl || d.logoUrl)}" alt="PUBCO"></div>
<div class="kick4">${esc(L.title)}</div><div class="no4">${esc(d.proposalNo)}</div>
<div class="for4">${esc(d.clientName) ? `<b>${esc(d.clientName)}</b>` : ''}${d.contact ? ` · ${esc(L.contactPrefix)} ${esc(d.contact)}` : ''}</div></div>
<div class="chips4">${d.clientCode ? `<div class="chip4"><small>${esc(L.client)}</small>${esc(d.clientCode)}</div>` : ''}<div class="chip4"><small>${esc(L.date)}</small><span${ed(d, 'date', 'Date')}>${esc(d.date)}</span></div><div class="chip4"><small>${esc(L.pages)}</small>${esc(L.page)} 1 / 1</div><div class="chip4"><small>PUBCO</small>${esc(COMPANY.web)}</div></div></div>
<div class="gold4"></div>
<div class="fgrow">${intro}${facts}</div>`
      : tpl === 'v3'
        ? `<div class="band3"><img src="${esc(d.logoWhiteUrl || d.logoUrl)}" alt="PUBCO"><div class="tt"><span class="kicker">${esc(L.title)}</span><span class="no">${esc(d.proposalNo)}</span></div></div><div class="red3"></div>
<div class="grid3"><aside class="side3">
<div class="blk"><small>${esc(L.client)}${d.clientCode ? ` · ${esc(d.clientCode)}` : ''}</small><div class="val name">${esc(d.clientName)}</div>${contactLine('att3')}</div>
<div class="blk"><small>${esc(L.proposal)}</small><div class="val">${esc(d.proposalNo)}</div></div>
<div class="blk"><small>${esc(L.date)}</small><div class="val"${ed(d, 'date', 'Date')}>${esc(d.date)}</div></div>
<div class="blk"><small>${esc(L.pages)}</small><div class="val">${esc(L.page)} 1 / 1</div></div>
<div class="co">${esc(COMPANY.address)}<br>${esc(COMPANY.tel)}<br>${esc(COMPANY.web)}</div>
</aside><main class="fgrow">${intro}${facts}</main></div>`
        : `<div class="head"><div><img src="${esc(d.logoUrl)}" alt="PUBCO"><div class="addr"><span>${esc(COMPANY.address)}</span></div><div class="addr" style="margin-top:2px"><span>${esc(COMPANY.tel)}</span><span>${esc(COMPANY.web)}</span></div></div><div class="title">${esc(L.title)}</div></div>
<div class="meta">
<div><div class="h"><span>${esc(L.client)}</span><small>${esc(d.clientCode)}</small></div><div class="v name">${esc(d.clientName)}</div></div>
<div><div class="h"><span>${esc(L.proposal)}</span></div><div class="v">${esc(d.proposalNo)}</div></div>
<div><div class="h"><span>${esc(L.date)}</span></div><div class="v"${ed(d, 'date', 'Date')}>${esc(d.date)}</div></div>
<div><div class="h"><span>${esc(L.pages)}</span></div><div class="v">${esc(L.page)} 1 / 1</div></div>
${contactLine('att')}
</div>
<hr>
${intro}
${facts}`;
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
${templateCss(tpl, d.iconUrl)}${tpl === 'v1' ? '' : FULL_CSS}</style></head><body class="${tpl}"><div class="page">
${topHtml}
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
