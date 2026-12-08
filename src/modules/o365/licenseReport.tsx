/** Printable license report with the Pubco logo: opens in a new window and offers "Save as PDF" through the print dialog. */
import { renderToStaticMarkup } from 'react-dom/server';
import { Butterfly } from '@/components/Butterfly';
import { skuName } from './skus';
import type { O365License, O365Tenant, O365User } from './types';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface ReportOptions {
  tenant: O365Tenant;
  lang: 'fr' | 'en';
  /** The organisation's own logo (data URL) when it is set and drawn normally; otherwise the Pubco butterfly. */
  logo?: string | null;
  appName: string;
  /** One license with the people it is assigned to. */
  license?: O365License;
  holders?: Pick<O365User, 'displayName' | 'userPrincipalName' | 'accountEnabled'>[];
  /** Or the summary of every license. */
  licenses?: O365License[];
}

export function openLicenseReport(o: ReportOptions): boolean {
  const fr = o.lang === 'fr';
  const t = (a: string, b: string) => (fr ? a : b);
  const date = new Date().toLocaleDateString(fr ? 'fr-CA' : 'en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
  const logo = o.logo ? `<img src="${esc(o.logo)}" alt="" style="height:54px;max-width:200px;object-fit:contain">` : renderToStaticMarkup(<Butterfly size={64} />);

  let title: string;
  let body: string;
  if (o.license) {
    const l = o.license;
    const holders = [...(o.holders ?? [])].sort((a, b) => a.displayName.localeCompare(b.displayName));
    title = skuName(l.skuPartNumber);
    body = `
      <div class="kpis">
        <div><b>${l.total}</b><span>${t('Licences achetées', 'Licenses purchased')}</span></div>
        <div><b>${holders.length}</b><span>${t('Attribuées', 'Assigned')}</span></div>
        <div><b>${Math.max(l.total - holders.length, 0)}</b><span>${t('Disponibles', 'Available')}</span></div>
      </div>
      <h2>${t('Utilisateurs affectés', 'Assigned users')}</h2>
      ${
        holders.length
          ? `<table><thead><tr><th>#</th><th>${t('Nom', 'Name')}</th><th>${t('Courriel', 'Email')}</th><th>${t('Statut', 'Status')}</th></tr></thead><tbody>${holders
              .map((h, i) => `<tr><td>${i + 1}</td><td>${esc(h.displayName)}</td><td>${esc(h.userPrincipalName)}</td><td>${h.accountEnabled ? t('Actif', 'Active') : t('Bloqué', 'Blocked')}</td></tr>`)
              .join('')}</tbody></table>`
          : `<p class="muted">${t('Cette licence n’est attribuée à personne.', 'This license is not assigned to anyone.')}</p>`
      }`;
  } else {
    const list = [...(o.licenses ?? [])].sort((a, b) => skuName(a.skuPartNumber).localeCompare(skuName(b.skuPartNumber)));
    title = t('Sommaire des licences', 'License summary');
    body = `<table><thead><tr><th>${t('Licence', 'License')}</th><th class="n">${t('Achetées', 'Purchased')}</th><th class="n">${t('Attribuées', 'Assigned')}</th><th class="n">${t('Libres', 'Free')}</th></tr></thead><tbody>${list
      .map((l) => `<tr><td>${esc(skuName(l.skuPartNumber))}<div class="sku">${esc(l.skuPartNumber)}</div></td><td class="n">${l.total}</td><td class="n">${l.consumed}</td><td class="n">${Math.max(l.total - l.consumed, 0)}</td></tr>`)
      .join('')}</tbody></table>`;
  }

  const html = `<!doctype html><html lang="${o.lang}"><head><meta charset="utf-8"><title>${esc(title)} — ${esc(o.tenant.name)}</title>
<style>
  @page { size: letter; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1c2733; margin: 0; font-size: 12px; }
  header { display: flex; align-items: center; gap: 18px; padding-bottom: 14px; border-bottom: 3px solid #1f74c2; margin-bottom: 22px; }
  header .t { flex: 1; }
  header .org { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #16809f; font-weight: 600; }
  header h1 { margin: 2px 0 0; font-size: 22px; }
  header .d { text-align: right; color: #5b6b7c; font-size: 11px; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: #5b6b7c; margin: 24px 0 8px; }
  .kpis { display: flex; gap: 12px; }
  .kpis div { flex: 1; border: 1px solid #d5dde6; border-radius: 8px; padding: 12px 14px; background: #f5f8fb; }
  .kpis b { display: block; font-size: 26px; color: #1f74c2; }
  .kpis span { color: #5b6b7c; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: .06em; color: #5b6b7c; border-bottom: 2px solid #d5dde6; padding: 6px 8px; }
  td { padding: 7px 8px; border-bottom: 1px solid #e6ebf0; }
  tr:nth-child(even) td { background: #fafcfd; }
  tr { break-inside: avoid; }
  .n { text-align: right; }
  .sku, .muted { color: #7a8896; font-size: 10.5px; }
  footer { margin-top: 28px; padding-top: 8px; border-top: 1px solid #d5dde6; color: #7a8896; font-size: 10px; display: flex; justify-content: space-between; }
</style></head><body>
<header>${logo}<div class="t"><div class="org">${esc(o.appName)} · ${esc(o.tenant.name)}</div><h1>${esc(title)}</h1></div><div class="d">${t('Rapport des licences Microsoft 365', 'Microsoft 365 license report')}<br>${date}</div></header>
${body}
<footer><span>${esc(o.appName)} — ${t('Gestion O365', 'O365 management')}</span><span>${date}</span></footer>
<script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 250); });</script>
</body></html>`;

  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
