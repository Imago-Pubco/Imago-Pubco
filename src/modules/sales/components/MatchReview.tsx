import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, RefreshCw, Undo2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { Empty, useToast } from '@/components/ui';
import { ClientPicker } from '@/modules/estimating/components/ClientPicker';
import type { Linkable, Matching, MatchReason, MatchRow } from '../accounts';
import { getMatching, linkRecords, markDistinct, mergeAccounts, syncBcAccounts } from '../accountStore';

const KIND: Record<Linkable, L> = {
  'sales.requests': { fr: 'Demande', en: 'Request' },
  'est.estimates': { fr: 'Estimation', en: 'Estimate' },
  'wo.orders': { fr: 'Dossier de production', en: 'Production file' },
};
const REASON: Record<MatchReason, L> = {
  estimate: { fr: 'client choisi sur l’estimation', en: 'client chosen on the estimate' },
  request: { fr: 'compte de la demande', en: 'the request’s account' },
  email: { fr: 'même courriel', en: 'same e-mail' },
  domain: { fr: 'même domaine de courriel', en: 'same e-mail domain' },
  name: { fr: 'même nom', en: 'same name' },
  several: { fr: 'plusieurs comptes possibles', en: 'several possible accounts' },
  '': { fr: 'aucun compte trouvé', en: 'no account found' },
};
const RIGHT: Record<Linkable, string> = { 'sales.requests': 'sales.access', 'est.estimates': 'estimating.access', 'wo.orders': 'workorders.access' };
/** A link for those who can open the page, plain text for the others (Accounting may only confirm matches). */
function To({ right, to, className, children }: { right: string; to: string; className?: string; children: ReactNode }) {
  const { can } = useAuth();
  return can(right) ? <Link to={to} className={className}>{children}</Link> : <span className={className}>{children}</span>;
}
const hrefOf = (c: Linkable, id: string) => (c === 'sales.requests' ? `/sales?r=${encodeURIComponent(id)}` : c === 'est.estimates' ? `/estimating/${encodeURIComponent(id)}` : `/workorders/dossier/${encodeURIComponent(id)}`);
const label = (a: { name: string; dynamicsNo?: string }) => (a.dynamicsNo ? `${a.name} (${a.dynamicsNo})` : a.name);
const PAGE = 100;

/**
 * Ventes → Correspondances: the records made before accounts existed, each with the account proposed.
 * A person confirms; only the link is written, the typed name stays, and every link can be undone.
 */
export function MatchReview() {
  const { t, fmtDate } = useI18n();
  const { user, can } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<Matching>();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [chosen, setChosen] = useState<Record<string, { id: string; name: string }>>({});
  const [limit, setLimit] = useState(PAGE);
  const [syncNote, setSyncNote] = useState('');

  const load = useCallback(async () => {
    try {
      const m = await getMatching();
      setData(m);
      setErr('');
      // Only the certain ones are ticked beforehand.
      setPicked(new Set(m.rows.filter((r) => r.level === 'certain').map((r) => r.id)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      toast(await fn());
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  const targetOf = (r: MatchRow) => chosen[r.id]?.id || (r.level === 'none' ? '' : r.candidates[0]?.id ?? '');
  const ready = (data?.rows ?? []).filter((r) => picked.has(r.id) && targetOf(r));
  const confirm = () => run(async () => {
    const r = await linkRecords(ready.map((x) => ({ collection: x.collection, id: x.id, accountId: targetOf(x), reason: chosen[x.id]?.id ? 'manual' : x.reason })), user?.id);
    return r.refused.length ? t(`${r.linked} lié(s), ${r.refused.length} refusé(s)`, `${r.linked} linked, ${r.refused.length} refused`) : t(`${r.linked} dossier(s) lié(s)`, `${r.linked} record(s) linked`);
  });
  const choose = (r: MatchRow, a: { id: string; name: string } | null) => {
    setChosen((c) => ({ ...c, [r.id]: a ?? { id: '', name: '' } }));
    setPicked((p) => { const n = new Set(p); if (a?.id) n.add(r.id); else n.delete(r.id); return n; });
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  if (err) return <div className="card card-pad" role="alert">{err}</div>;
  if (!data) return <p className="muted">{t('Lecture des dossiers…', 'Reading records…')}</p>;
  const count = (l: MatchRow['level']) => data.rows.filter((r) => r.level === l).length;

  return (
    <>
      {API_MODE && can('sales.customers') && (
        <section className="card card-pad cu-block">
          <h3>{t('Comptes des clients de Business Central', 'Accounts of the Business Central customers')}</h3>
          <p className="small muted" style={{ marginTop: 0 }}>{t('Crée dans Imago le compte des clients qui n’en ont pas. Business Central est seulement lu.', 'Creates the Imago account of the customers that have none. Business Central is only read.')}</p>
          <button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { setSyncNote(t('Lecture de Business Central…', 'Reading Business Central…')); try { const r = await syncBcAccounts(); setSyncNote(''); return t(`${r.created} compte(s) créé(s) sur ${r.read} clients lus`, `${r.created} account(s) created out of ${r.read} customers read`); } catch (e) { setSyncNote(''); throw e; } })}>
            <RefreshCw size={14} aria-hidden="true" /> {t('Créer les comptes manquants', 'Create the missing accounts')}
          </button>
          {syncNote && <span className="small muted" role="status"> {syncNote}</span>}
        </section>
      )}

      {data.duplicates.length > 0 && (
        <section className="card card-pad cu-block">
          <h3>{t('Doublons possibles', 'Possible duplicates')} ({data.duplicates.length})</h3>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t('À garder', 'Keep')}</th><th>{t('Doublon', 'Duplicate')}</th><th /></tr></thead>
              <tbody>
                {data.duplicates.map((d) => (
                  <tr key={d.keep.id + d.other.id}>
                    <td><To right="sales.access" to={`/sales/accounts/${encodeURIComponent(d.keep.id)}`}>{label(d.keep)}</To></td>
                    <td><To right="sales.access" to={`/sales/accounts/${encodeURIComponent(d.other.id)}`}>{label(d.other)}</To></td>
                    <td className="num nowrap">
                      <button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { await mergeAccounts(d.other.id, d.keep.id); return t('Comptes fusionnés', 'Accounts merged'); })}>{t('Fusionner', 'Merge')}</button>{' '}
                      <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(async () => { await markDistinct(d.keep.id, d.other.id); return t('Gardés séparés', 'Kept separate'); })}>{t('Pas un doublon', 'Not a duplicate')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card card-pad cu-block">
        <h3>{t('Dossiers sans compte', 'Records without an account')} ({data.rows.length})</h3>
        {!data.rows.length ? <Empty icon={<Check size={28} />} title={t('Tous les dossiers ont leur compte', 'Every record has its account')} /> : (
          <>
            <div className="sl-toolbar">
              <span className="small muted">{t(`${count('certain')} certaine(s), ${count('probable')} probable(s), ${count('none')} sans proposition`, `${count('certain')} certain, ${count('probable')} probable, ${count('none')} without a proposal`)}</span>
              <span className="spacer" />
              <button className="btn btn-primary" disabled={busy || !ready.length} onClick={() => void confirm()}><Check size={16} aria-hidden="true" /> {t(`Confirmer (${ready.length})`, `Confirm (${ready.length})`)}</button>
            </div>
            <div className="table-wrap" style={{ overflow: 'visible' }}>
              <table className="table">
                <thead><tr><th /><th>{t('Dossier', 'Record')}</th><th>{t('Client inscrit', 'Client as typed')}</th><th>{t('Compte proposé', 'Proposed account')}</th><th>{t('Pourquoi', 'Why')}</th></tr></thead>
                <tbody>
                  {data.rows.slice(0, limit).map((r) => {
                    const own = chosen[r.id];
                    const first = r.level === 'none' ? undefined : r.candidates[0];
                    return (
                      <tr key={r.collection + r.id}>
                        <td><input type="checkbox" checked={picked.has(r.id) && !!targetOf(r)} disabled={!targetOf(r)} onChange={() => toggle(r.id)} aria-label={t(`Confirmer ${r.no}`, `Confirm ${r.no}`)} /></td>
                        <td><To right={RIGHT[r.collection]} to={hrefOf(r.collection, r.id)} className="mono">{r.no}</To><div className="small muted">{t(KIND[r.collection])} · {fmtDate(r.createdAt)}</div></td>
                        <td>{r.customer || '—'}<div className="small muted">{[r.email, r.project].filter(Boolean).join(' · ')}</div></td>
                        <td style={{ minWidth: 240 }}>
                          {own || !first ? (
                            <>
                              <ClientPicker className="input" value={own?.name ?? ''} selectedId={own?.id} editable placeholder={t('Choisir un compte…', 'Choose an account…')} ariaLabel={t(`Compte de ${r.no}`, `Account of ${r.no}`)}
                                onText={(v) => { setChosen((c) => ({ ...c, [r.id]: { id: '', name: v } })); setPicked((p) => { const n = new Set(p); n.delete(r.id); return n; }); }} onPick={(a) => choose(r, { id: a.id, name: a.name })} />
                              {r.level === 'none' && !own?.id && r.candidates.map((c) => <button key={c.id} className="btn btn-ghost btn-sm" onClick={() => choose(r, c)}>{label(c)}</button>)}
                            </>
                          ) : (
                            <>{label(first)} <button className="btn btn-ghost btn-sm" onClick={() => choose(r, null)}>{t('Changer', 'Change')}</button></>
                          )}
                        </td>
                        <td className="small"><span className={`badge ${r.level === 'certain' ? 'badge-ok' : r.level === 'probable' ? 'badge-warn' : ''}`}>{r.level === 'certain' ? t('Certaine', 'Certain') : r.level === 'probable' ? t('Probable', 'Probable') : t('À choisir', 'To choose')}</span> {t(REASON[r.reason])}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {data.rows.length > limit && <button className="btn" onClick={() => setLimit(limit + PAGE)}>{t('Afficher plus', 'Show more')}</button>}
          </>
        )}
      </section>

      {data.linked.length > 0 && (
        <section className="card card-pad cu-block">
          <h3>{t('Liens confirmés récemment', 'Recently confirmed links')}</h3>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {data.linked.slice(0, 25).map((l) => (
                  <tr key={l.collection + l.id}>
                    <td><To right={RIGHT[l.collection]} to={hrefOf(l.collection, l.id)} className="mono">{l.no}</To></td>
                    <td>{l.customer || '—'}</td>
                    <td>→ {label(l.account)}</td>
                    <td className="small muted">{fmtDate(l.at)}</td>
                    <td className="num"><button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(async () => { await linkRecords([{ collection: l.collection, id: l.id, accountId: null }], user?.id); return t('Lien retiré', 'Link removed'); })}><Undo2 size={14} aria-hidden="true" /> {t('Annuler', 'Undo')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
