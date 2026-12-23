import { useState } from 'react';
import { CheckCheck, Mail, Pencil, Plus, UserRoundX } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { Page } from '@/components/Page';
import { Modal, PageHeader } from '@/components/ui';
import { api, API_MODE } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { useRun } from '@/modules/tasks/bits';
import { useLive } from '@/modules/tasks/store';
import type { IdentityRow, SharedMailbox } from '@/modules/workspace/model';
import '@/modules/workspace/workspace.css';

interface People {
  mode: 'off' | 'demo' | 'live' | 'app'; today: string; rows: IdentityRow[]; shared: SharedMailbox[];
  staff: { id: string; name: string; department: string }[]; reps: { code: string; name: string }[]; directory: { objectId: string; name: string; address: string }[];
}
const at = (id: string) => `/workspace/admin/people/${encodeURIComponent(id)}`;
const ALERT: Record<IdentityRow['alerts'][number], L> = {
  left: { fr: 'Parti selon les RH, compte encore actif', en: 'Left according to HR, account still active' },
  disabled: { fr: 'Compte désactivé chez Microsoft', en: 'Account disabled at Microsoft' },
  employee_gone: { fr: 'La fiche RH liée n’existe plus', en: 'The linked HR record no longer exists' },
};

function Edit({ r, d, onClose, reload }: { r: IdentityRow; d: People; onClose: () => void; reload: () => void }) {
  const { t } = useI18n();
  const { run, busy } = useRun();
  const [v, setV] = useState({ employeeId: r.employeeId || r.found.employeeId || '', managerId: r.managerId || r.found.managerId || '', salesCode: r.salesCode || r.found.salesCode || '', objectId: r.microsoft?.objectId || r.found.objectId || '', noMailbox: r.noMailbox });
  const [reason, setReason] = useState<string | null>(null);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const taken = (k: 'employeeId' | 'salesCode', x: string) => d.rows.some((o) => o.id !== r.id && o[k] === x);
  const save = () => {
    const body: Record<string, unknown> = {};
    for (const k of ['employeeId', 'managerId', 'salesCode'] as const) if (v[k] !== r[k]) body[k] = v[k] || null;
    if (v.noMailbox !== r.noMailbox) body.noMailbox = v.noMailbox;
    if (!r.microsoft && v.objectId && !v.noMailbox) body.objectId = v.objectId;
    if (!Object.keys(body).length) return onClose();
    void run(() => api(at(r.id), { method: 'PUT', body }), t('Enregistré', 'Saved')).then((x) => { if (x) { reload(); onClose(); } });
  };
  const unlink = () => run(() => api(at(r.id), { method: 'PUT', body: { objectId: null, reason } }), t('Compte Microsoft délié', 'Microsoft account unlinked')).then((x) => { if (x) { reload(); onClose(); } });
  const pick = (label: string, k: 'employeeId' | 'managerId' | 'salesCode', options: [string, string][]) => (
    <label className="field"><span>{label}</span><select className="select" value={v[k]} onChange={(e) => set({ [k]: e.target.value })}><option value="">—</option>{options.map(([x, l]) => <option key={x} value={x}>{l}</option>)}</select></label>
  );
  return (
    <Modal open onClose={onClose} title={r.name} footer={<><button type="button" className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{t('Enregistrer', 'Save')}</button></>}>
      <div className="ws-form">
        {pick(t('Fiche RH', 'HR record'), 'employeeId', d.staff.filter((e) => !taken('employeeId', e.id)).map((e) => [e.id, `${e.name}${e.department ? ` (${e.department})` : ''}`]))}
        {pick(t('Relève de', 'Reports to'), 'managerId', d.rows.filter((x) => x.active && x.id !== r.id).map((x) => [x.id, x.name]))}
        {pick(t('Code de vendeur Business Central', 'Business Central salesperson code'), 'salesCode', d.reps.filter((x) => !taken('salesCode', x.code)).map((x) => [x.code, `${x.code} · ${x.name}`]))}
        <label className="check"><input type="checkbox" checked={v.noMailbox} onChange={(e) => set({ noMailbox: e.target.checked })} /> {t('Pas de boîte courriel personnelle', 'No mailbox of their own')}</label>
        <div className="field"><span>{t('Compte Microsoft 365', 'Microsoft 365 account')}</span>
          {r.microsoft ? (
            <>
              <span>{r.microsoft.address} <span className="faint small">{r.microsoft.objectId}</span></span>
              {reason === null ? <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start', justifySelf: 'start' }} onClick={() => setReason('')}>{t('Délier', 'Unlink')}</button>
                : <div className="row" style={{ gap: 6 }}><input className="input" autoFocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('Raison (gardée dans l’historique)', 'Reason (kept in the history)')} aria-label={t('Raison', 'Reason')} /><button type="button" className="btn" disabled={!reason.trim() || busy} onClick={() => void unlink()}>{t('Délier', 'Unlink')}</button></div>}
            </>
          ) : v.noMailbox ? <span className="muted small">{t('Aucun', 'None')}</span>
            : d.directory.length ? <select className="select" value={v.objectId} onChange={(e) => set({ objectId: e.target.value })} aria-label={t('Compte Microsoft 365', 'Microsoft 365 account')}><option value="">—</option>{d.directory.filter((x) => !d.rows.some((o) => o.microsoft?.objectId === x.objectId)).map((x) => <option key={x.objectId} value={x.objectId}>{x.name} ({x.address})</option>)}</select>
            : <span className="muted small">{t('Se liera à la première connexion de la personne, si l’adresse est la même.', 'Will be linked when the person first connects, if the address is the same.')}</span>}
        </div>
      </div>
    </Modal>
  );
}

function Departure({ r, d, onClose, reload }: { r: IdentityRow; d: People; onClose: () => void; reload: () => void }) {
  const { t } = useI18n();
  const { run, busy } = useRun();
  const { data: s } = useLive<{ tasks: number; waiting: number; connected: boolean; reports: number; shared: string[] }>(`/workspace/admin/departure/${encodeURIComponent(r.id)}`, 'pm.tasks');
  const [to, setTo] = useState(r.managerId);
  const needs = !!s && (s.tasks > 0 || s.reports > 0);
  const go = () => run(() => api(`/workspace/admin/departure/${encodeURIComponent(r.id)}`, { method: 'POST', body: { toId: to } }), t('Compte fermé et travail transmis', 'Account closed and work handed over')).then((x) => { if (x) { reload(); onClose(); } });
  return (
    <Modal open onClose={onClose} title={t(`Départ de ${r.name}`, `${r.name} is leaving`)} footer={<><button type="button" className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button type="button" className="btn btn-danger" disabled={busy || !s || (needs && !to)} onClick={() => void go()}>{t('Fermer le compte', 'Close the account')}</button></>}>
      {!s ? <p className="muted">{t('Chargement…', 'Loading…')}</p> : (
        <div className="ws-form">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>{t('Le compte Imago est désactivé et ses sessions sont fermées.', 'The Imago account is deactivated and its sessions are closed.')}</li>
            <li>{s.connected ? t('L’accès à sa boîte Outlook est effacé d’Imago.', 'The access to their Outlook mailbox is erased from Imago.') : t('Aucune boîte Outlook n’est connectée.', 'No Outlook mailbox is connected.')}</li>
            {s.shared.length > 0 && <li>{t(`Retrait des boîtes partagées : ${s.shared.join(', ')}.`, `Removed from the shared mailboxes: ${s.shared.join(', ')}.`)}</li>}
            <li>{t(`Tâches ouvertes à transmettre : ${s.tasks} (réponses attendues : ${s.waiting}).`, `Open tasks to hand over: ${s.tasks} (awaited answers: ${s.waiting}).`)}</li>
            {s.reports > 0 && <li>{t(`Personnes à rattacher à la relève : ${s.reports}.`, `People moved to the successor: ${s.reports}.`)}</li>}
          </ul>
          <label className="field"><span>{t('Qui reprend', 'Who takes over')}</span><select className="select" value={to} onChange={(e) => setTo(e.target.value)}><option value="">—</option>{d.rows.filter((x) => x.active && x.id !== r.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <p className="small muted">{t('Le compte Microsoft 365 se ferme chez Microsoft, pas ici. L’historique reste.', 'The Microsoft 365 account is closed at Microsoft, not here. The history stays.')}</p>
        </div>
      )}
    </Modal>
  );
}

function SharedEdit({ box, d, onClose, reload }: { box: SharedMailbox | null; d: People; onClose: () => void; reload: () => void }) {
  const { t } = useI18n();
  const { run, busy } = useRun();
  const [v, setV] = useState<Omit<SharedMailbox, 'id'>>(box ? { name: box.name, address: box.address, memberIds: box.memberIds, active: box.active } : { name: '', address: '', memberIds: [], active: true });
  const id = box?.id ?? v.address.split('@')[0].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const save = () => {
    if (!box && d.shared.some((b) => b.id === id)) return void run(() => Promise.reject(new Error('exists')));
    void run(() => api(`/workspace/admin/shared/${id}`, { method: 'PUT', body: v }), t('Enregistré', 'Saved')).then((x) => { if (x) { reload(); onClose(); } });
  };
  return (
    <Modal open onClose={onClose} title={box ? box.name : t('Boîte partagée', 'Shared mailbox')} footer={<><button type="button" className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button type="button" className="btn btn-primary" disabled={busy || !v.name.trim() || !v.address.includes('@')} onClick={save}>{t('Enregistrer', 'Save')}</button></>}>
      <div className="ws-form">
        <label className="field"><span>{t('Nom', 'Name')}</span><input className="input" maxLength={100} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
        <label className="field"><span>{t('Adresse', 'Address')}</span><input className="input" type="email" maxLength={200} value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} /></label>
        <div className="field"><span>{t('Membres', 'Members')}</span><div className="tk-pop-list">{d.rows.filter((x) => x.active).map((x) => <label key={x.id} className="check tk-pop-item"><input type="checkbox" checked={v.memberIds.includes(x.id)} onChange={(e) => setV({ ...v, memberIds: e.target.checked ? [...v.memberIds, x.id] : v.memberIds.filter((y) => y !== x.id) })} /> {x.name}</label>)}</div></div>
        <label className="check"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> {t('Visible dans Imago', 'Visible in Imago')}</label>
        <p className="small muted">{t('Être membre ici ne suffit pas : Microsoft 365 doit aussi donner à la personne l’accès à cette boîte.', 'Being a member here is not enough: Microsoft 365 must also give the person access to this mailbox.')}</p>
      </div>
    </Modal>
  );
}

/** Administration → Identités: one line per user, what is confirmed and what Imago proposes. */
export function People() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { run, busy } = useRun();
  const { data: d, failed, reload } = useLive<People>('/workspace/admin/people', 'core.identities users rh.employees');
  const [edit, setEdit] = useState<IdentityRow>();
  const [leave, setLeave] = useState<IdentityRow>();
  const [box, setBox] = useState<SharedMailbox | 'new'>();
  const again = () => void reload();
  if (!API_MODE || !d) return <Page><PageHeader title={t('Identités', 'Identities')} /><p className="muted">{failed || !API_MODE ? t('Cette page a besoin du serveur d’Imago.', 'This page needs the Imago server.') : t('Chargement…', 'Loading…')}</p></Page>;
  const waiting = d.rows.filter((r) => r.active && Object.keys(r.found).length);
  const confirm = async () => {
    if (!window.confirm(t(`Confirmer les propositions affichées pour ${waiting.length} personnes ?`, `Confirm the proposals shown for ${waiting.length} people?`))) return;
    for (const r of waiting) await run(() => api(at(r.id), { method: 'PUT', body: r.found }));
    again();
  };
  const name = (id: string) => d.rows.find((x) => x.id === id)?.name ?? '';
  const cell = (known: string, found: string | undefined) => known || (found ? <span className="ws-found">{found} ({t('proposé', 'proposed')})</span> : <span className="faint">—</span>);
  const staff = (id?: string) => d.staff.find((e) => e.id === id);
  return (
    <Page wide>
      <PageHeader title={t('Identités', 'Identities')} subtitle={t('Qui est chaque utilisateur : fiche RH, gestionnaire, code de vendeur et compte Microsoft 365.', 'Who each user is: HR record, manager, salesperson code and Microsoft 365 account.')}
        actions={waiting.length > 0 ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void confirm()}><CheckCheck size={16} aria-hidden="true" /> {t(`Confirmer les propositions (${waiting.length})`, `Confirm the proposals (${waiting.length})`)}</button> : undefined} />
      {d.mode !== 'live' && d.mode !== 'app' && <p className="ws-result">{d.mode === 'demo' ? t('Démonstration : les comptes et les boîtes Microsoft sont fictifs.', 'Demonstration: the Microsoft accounts and mailboxes are fictitious.') : t('Les boîtes Outlook personnelles ne sont pas activées sur ce serveur (M365_MODE). Le reste de cette page fonctionne.', 'Personal Outlook mailboxes are not turned on for this server (M365_MODE). The rest of this page works.')}</p>}
      <div className="table-wrap"><table className="table ws-people">
        <thead><tr><th>{t('Utilisateur', 'User')}</th><th>{t('Fiche RH', 'HR record')}</th><th>{t('Relève de', 'Reports to')}</th><th>{t('Code BC', 'BC code')}</th><th>Microsoft 365</th><th><span className="tk-sr">{t('Actions', 'Actions')}</span></th></tr></thead>
        <tbody>{d.rows.map((r) => {
          const e = staff(r.found.employeeId);
          return (
            <tr key={r.id} className={r.active ? '' : 'faint'}>
              <td><strong>{r.name}</strong>{!r.active && <span className="small"> ({t('inactif', 'inactive')})</span>}<div className="small muted">{r.email}</div>{r.alerts.map((x) => <div key={x} className="ws-alert">{t(ALERT[x])}</div>)}</td>
              <td>{cell(r.employee, e?.name)}<div className="small muted">{[r.department || e?.department, r.title].filter(Boolean).join(' · ')}</div></td>
              <td>{cell(name(r.managerId), name(r.found.managerId ?? ''))}</td>
              <td>{cell(r.salesCode, r.found.salesCode)}</td>
              <td>{r.noMailbox ? <span className="muted">{t('Sans boîte personnelle', 'No mailbox of their own')}</span> : cell(r.microsoft?.address ?? '', d.directory.find((x) => x.objectId === r.found.objectId)?.address)}{r.connected && <div className="small muted">{t('Boîte connectée', 'Mailbox connected')}</div>}</td>
              <td><div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setEdit(r)} title={t('Modifier', 'Edit')} aria-label={t(`Modifier ${r.name}`, `Edit ${r.name}`)}><Pencil size={15} /></button>
                {r.active && r.id !== user?.id && <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setLeave(r)} title={t('Départ', 'Departure')} aria-label={t(`Départ de ${r.name}`, `${r.name} is leaving`)}><UserRoundX size={15} /></button>}
              </div></td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <section className="tk-block">
        <div className="row"><h2 style={{ margin: 0 }}>{t('Boîtes partagées', 'Shared mailboxes')}</h2><span className="spacer" /><button type="button" className="btn btn-sm" onClick={() => setBox('new')}><Plus size={14} aria-hidden="true" /> {t('Ajouter', 'Add')}</button></div>
        {d.shared.length ? <ul className="md-plain" style={{ marginTop: 8 }}>{d.shared.map((b) => <li key={b.id}><button type="button" onClick={() => setBox(b)}><Mail size={15} className="faint" aria-hidden="true" /><span className="md-ap">{b.name} <span className="muted">{b.address}</span></span><span className="muted small">{b.active ? t(`${b.memberIds.length} membre${b.memberIds.length > 1 ? 's' : ''}`, `${b.memberIds.length} member${b.memberIds.length === 1 ? '' : 's'}`) : t('Masquée', 'Hidden')}</span></button></li>)}</ul> : <p className="muted small">{t('Aucune.', 'None.')}</p>}
      </section>
      {edit && <Edit r={edit} d={d} onClose={() => setEdit(undefined)} reload={again} />}
      {leave && <Departure r={leave} d={d} onClose={() => setLeave(undefined)} reload={again} />}
      {box && <SharedEdit box={box === 'new' ? null : box} d={d} onClose={() => setBox(undefined)} reload={again} />}
    </Page>
  );
}
