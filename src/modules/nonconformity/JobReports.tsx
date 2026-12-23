/** Nonconformities inside a production file: raised when the waste recorded goes past the limit, shown next to the operations. */
import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useToast } from '@/components/ui';
import { useI18n } from '@/i18n';
import type { FileOp } from '@/modules/workorders/fromEstimate';
import type { Nonconformity } from './model';
import { checkJobOp, jobOpOf, useJobReports, type JobItem } from './stores';
import { ReportModal } from './ReportForm';

/** The reports of a file, and the check to run after a waste is recorded. `ask` opens the form at once when a report is required. */
export function useJobNc(workOrderId: string) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const reports = useJobReports(workOrderId);
  const [openId, setOpenId] = useState<string | null>(null);
  /** Shown at once, before the list is read again. */
  const [fresh, setFresh] = useState<Nonconformity | null>(null);
  const check = async (op: FileOp, item: JobItem, rejects: number | undefined, ask = true) => {
    const input = jobOpOf(op, item, rejects);
    try {
      const report = await checkJobOp(workOrderId, input, user?.displayName ?? '');
      if (report?.status !== 'draft') return;
      if (ask) {
        setFresh(report);
        setOpenId(report.id);
      }
    } catch (e) {
      toast(t(`Vérification de la limite de 5 % impossible : ${(e as Error).message}`, `The 5% limit could not be checked: ${(e as Error).message}`), 'err');
    }
  };
  const shown = openId ? (reports.find((n) => n.id === openId) ?? (fresh?.id === openId ? fresh : null)) : null;
  const close = () => { setOpenId(null); setFresh(null); };
  const modal = shown && <ReportModal key={shown.id} nc={shown} all={reports} onClose={close} />;
  return { reports, check, open: setOpenId, modal };
}

/** One line per report of the file; a click opens it. */
export function JobReports({ reports, onOpen }: { reports: Nonconformity[]; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  if (!reports.length) return null;
  const order = { draft: 0, open: 1, closed: 2 };
  return (
    <div className="nc-strip">
      {[...reports].sort((a, b) => order[a.status] - order[b.status] || b.no.localeCompare(a.no)).map((n) => (
        <button key={n.id} type="button" className={`nc-chip is-${n.status}`} onClick={() => onOpen(n.id)}>
          <ShieldAlert size={14} aria-hidden="true" />
          <b>{n.no || t('Non-conformité à compléter', 'Nonconformity to complete')}</b>
          <span>{n.opLabel || n.step}</span>
          <em>{n.status === 'draft' ? t('Compléter', 'Fill in') : n.status === 'open' ? t('Ouverte', 'Open') : t('Fermée', 'Closed')}</em>
        </button>
      ))}
    </div>
  );
}
