import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileText } from 'lucide-react';
import { useI18n, type L } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { quoteReport } from '../quoteCheckStore';
import { reportCsv, type QuoteReport, type QuoteVerdict } from '../quoteReconcile';
import { QUOTE_STATUS } from '../types';

const VERDICT: Record<QuoteVerdict, { label: L; cls: string }> = {
  short: { label: { fr: 'Prix envoyé trop bas', en: 'Price sent too low' }, cls: 'badge-err' },
  over: { label: { fr: 'Prix envoyé trop haut', en: 'Price sent too high' }, cls: 'badge-warn' },
  changed: { label: { fr: 'Estimation modifiée depuis : à vérifier', en: 'Estimate changed since: to check' }, cls: 'badge-warn' },
  incomplete: { label: { fr: 'Quantité manquante', en: 'Quantity missing' }, cls: '' },
  no_estimate: { label: { fr: 'Estimation introuvable', en: 'Estimate not found' }, cls: '' },
  match: { label: { fr: 'Prix exact', en: 'Price correct' }, cls: 'badge-ok' },
};

/** Ventes → Vérification des prix: the quotes already sent against the full price of their estimate. Nothing is changed. */
export function QuoteCheck() {
  const { t, fmtMoney, fmtDate, fmtNum } = useI18n();
  const [report, setReport] = useState<QuoteReport>();
  const [err, setErr] = useState('');
  const [only, setOnly] = useState<QuoteVerdict | ''>('');
  useEffect(() => void quoteReport().then(setReport, (e) => setErr(e instanceof Error ? e.message : String(e))), []);

  const heads = [t('Soumission', 'Quote'), t('Envoyée le', 'Sent'), t('Client', 'Customer'), t('Projet', 'Project'), t('Statut', 'Status'), t('Articles', 'Items'), t('Quantité', 'Quantity'), t('Prix envoyé', 'Price sent'), t('Prix complet', 'Full price'), t('Écart', 'Difference'), t('Devise', 'Currency'), t('Résultat', 'Result'), t('Dossier de production', 'Production file'), t('Total du dossier', 'File total')];
  const download = () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([reportCsv(report, heads, (v) => t(VERDICT[v].label), (s) => t(QUOTE_STATUS[s].label))], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `verification-soumissions-${report.generatedAt.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const rows = (report?.rows ?? []).filter((r) => !only || r.verdict === only);

  return (
    <Page wide>
      <PageHeader eyebrow={t('Ventes', 'Sales')} title={t('Vérification des prix envoyés', 'Check of the prices sent')}
        subtitle={t('Compare chaque soumission déjà envoyée au prix complet de son estimation. Lecture seule : les soumissions gardent leurs valeurs d’origine.', 'Compares each quote already sent with the full price of its estimate. Read only: quotes keep their original values.')}
        actions={<button className="btn" disabled={!report?.rows.length} onClick={download}><Download size={16} aria-hidden="true" /> {t('Exporter (Excel)', 'Export (Excel)')}</button>} />
      {err && <div className="card card-pad" role="alert">{err}</div>}
      {!report && !err && <p className="muted">{t('Calcul en cours…', 'Calculating…')}</p>}
      {report && !report.rows.length && <Empty icon={<FileText size={28} />} title={t('Aucune soumission envoyée', 'No quote sent')} />}
      {report && report.rows.length > 0 && (
        <>
          <p style={{ marginTop: 0 }}>
            {t(`Écart certain sur les soumissions en vigueur : ${fmtMoney(report.shortTotal)}, dont ${fmtMoney(report.acceptedShortTotal)} sur des soumissions acceptées.`, `Certain difference on current quotes: ${fmtMoney(report.shortTotal)}, of which ${fmtMoney(report.acceptedShortTotal)} on accepted quotes.`)}{' '}
            <span className="muted">{t('Quand l’estimation, un matériau ou un taux a changé depuis l’envoi, l’écart n’est qu’une indication.', 'When the estimate, a material or a rate changed since it was sent, the difference is only an indication.')}</span>
          </p>
          <div className="sl-toolbar">
            <button className="sl-chip-filter" aria-pressed={!only} onClick={() => setOnly('')}>{t('Toutes', 'All')} ({report.rows.length})</button>
            {(Object.keys(VERDICT) as QuoteVerdict[]).filter((v) => report.counts[v]).map((v) => <button key={v} className="sl-chip-filter" aria-pressed={only === v} onClick={() => setOnly(only === v ? '' : v)}>{t(VERDICT[v].label)} ({report.counts[v]})</button>)}
          </div>
          <div className="card table-wrap">
            <table className="table">
              <thead><tr>{heads.map((h, i) => (i === 10 || i === 13 ? null : <th key={h} className={i > 4 && i < 10 ? 'num' : ''}>{h}</th>))}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.quoteId}>
                    <td><Link className="mono" to={`/sales?r=${encodeURIComponent(r.requestId)}`}>{r.no}</Link></td>
                    <td className="nowrap">{fmtDate(r.sentAt)}</td>
                    <td>{r.customer || '—'}</td>
                    <td>{r.project || '—'}</td>
                    <td><span className={`badge ${QUOTE_STATUS[r.status].cls}`}>{t(QUOTE_STATUS[r.status].label)}</span></td>
                    <td className="num">{r.items || '—'}</td>
                    <td className="num">{fmtNum(r.quantity)}</td>
                    <td className="num">{fmtMoney(r.sentTotal)}</td>
                    <td className="num">{r.fullTotal == null ? '—' : fmtMoney(r.fullTotal)}</td>
                    <td className="num">{r.difference == null ? '—' : fmtMoney(r.difference)}</td>
                    <td><span className={`badge ${VERDICT[r.verdict].cls}`}>{t(VERDICT[r.verdict].label)}</span></td>
                    <td className="mono">{r.workOrderNo ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Page>
  );
}
