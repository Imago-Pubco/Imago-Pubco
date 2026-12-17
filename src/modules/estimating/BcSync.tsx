import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { API_MODE, api, uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { materials } from './stores';
import { mergeBcItems, syncCategories, type BcItemLite } from './bcMaterials';
import { estProducts } from './stores';
import { mergeBcProducts, productSyncCategories } from './bcProducts';

/**
 * "Synchroniser avec BC": re-reads, from Business Central (GET only), the item categories already imported into Materials &
 * rates. Unedited rows follow BC, edited rows keep the Imago values. Estimation only: nothing in Accounting is touched.
 * Without any BC material yet, `onFirst` opens the import window.
 */
export function BcSyncButton({ onFirst }: { onFirst?: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const { rows } = useCollection(materials);
  const [busy, setBusy] = useState(false);
  if (!API_MODE) return null;
  const last = rows.map((r) => r.bc?.syncedAt ?? '').sort().pop();

  const run = async () => {
    const cats = syncCategories(rows);
    if (!cats.length) return onFirst?.();
    setBusy(true);
    try {
      const items: BcItemLite[] = [];
      for (const c of cats) {
        const r = await api<{ rows: { no: string; name: string; unitCost?: number; blocked?: boolean; category?: string }[] }>(`/bc/data/items?category=${encodeURIComponent(c)}`);
        items.push(...r.rows.map((x) => ({ no: x.no, name: x.name, unitCost: x.unitCost ?? 0, blocked: x.blocked, category: x.category ?? c })));
      }
      const res = mergeBcItems(rows, items, { category: 'carton', caliper: '' }, new Date().toISOString(), () => uid('mat_'));
      await materials.replaceAll(res.materials);
      toast(t(`Synchronisé : ${res.added} ajouté(s), ${res.updated} mis à jour, ${res.keptEdits} override(s) Imago conservé(s)`, `Synced: ${res.added} added, ${res.updated} updated, ${res.keptEdits} Imago override(s) kept`));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="row" style={{ gap: 8, alignItems: 'center' }}>
      {last && <span className="faint small">{t('Dernière synchro', 'Last sync')} {last.slice(0, 16).replace('T', ' ')}</span>}
      <button className="btn" onClick={run} disabled={busy} title={t('Relit les articles BC déjà importés (lecture seule)', 'Re-reads the BC items already imported (read-only)')}>
        <RefreshCw size={16} /> {busy ? t('Synchronisation…', 'Syncing…') : t('Synchroniser avec BC', 'Sync with BC')}
      </button>
    </span>
  );
}

/** Reads BC items (GET only) of the given categories. */
export async function fetchBcItems(categories: string[]): Promise<BcItemLite[]> {
  const items: BcItemLite[] = [];
  for (const c of categories) {
    const r = await api<{ rows: { no: string; name: string; unitCost?: number; blocked?: boolean; category?: string }[] }>(`/bc/data/items?category=${encodeURIComponent(c)}`);
    items.push(...r.rows.map((x) => ({ no: x.no, name: x.name, unitCost: x.unitCost ?? 0, blocked: x.blocked, category: x.category ?? c })));
  }
  return items;
}

/** Same as the materials button, for the packaging products of the Database module. */
export function BcProductsSyncButton({ onFirst }: { onFirst?: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const { rows } = useCollection(estProducts);
  const [busy, setBusy] = useState(false);
  if (!API_MODE) return null;
  const last = rows.map((r) => r.bc?.syncedAt ?? '').sort().pop();
  const run = async () => {
    const cats = productSyncCategories(rows);
    if (!cats.length) return onFirst?.();
    setBusy(true);
    try {
      const res = mergeBcProducts(rows, await fetchBcItems(cats), new Date().toISOString(), () => uid('prod_'));
      await estProducts.replaceAll(res.products);
      toast(t(`Synchronisé : ${res.added} ajouté(s), ${res.updated} mis à jour, ${res.keptEdits} override(s) Imago conservé(s)`, `Synced: ${res.added} added, ${res.updated} updated, ${res.keptEdits} Imago override(s) kept`));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="row" style={{ gap: 8, alignItems: 'center' }}>
      {last && <span className="faint small">{t('Dernière synchro', 'Last sync')} {last.slice(0, 16).replace('T', ' ')}</span>}
      <button className="btn" onClick={run} disabled={busy}>
        <RefreshCw size={16} /> {busy ? t('Synchronisation…', 'Syncing…') : t('Synchroniser avec BC', 'Sync with BC')}
      </button>
    </span>
  );
}

/**
 * "Importer de Business Central", row by row: pick a BC item category, load the list (a read), tick the items to bring into Imago,
 * import only those. `extra` holds the fields the caller needs for new rows.
 */
export function BcImportModal({ title, onClose, onImport, extra }: { title: string; onClose: () => void; onImport: (items: BcItemLite[]) => Promise<string>; extra?: ReactNode }) {
  const { t } = useI18n();
  const toast = useToast();
  const [cats, setCats] = useState<{ code: string; name: string }[] | null>(null);
  const [category, setCategory] = useState('');
  const [items, setItems] = useState<BcItemLite[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ code: string; name: string }[]>('/bc/item-categories').then(setCats).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    setItems(null);
    setPicked(new Set());
  }, [category]);

  const shown = useMemo(() => (items ?? []).filter((i) => `${i.no} ${i.name}`.toLowerCase().includes(q.toLowerCase())), [items, q]);
  const load = async () => {
    setBusy(true);
    setError('');
    try {
      const list = (await fetchBcItems([category])).filter((i) => !i.blocked);
      setItems(list);
      setPicked(new Set(list.map((i) => i.no)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const run = async () => {
    setBusy(true);
    setError('');
    try {
      toast(await onImport((items ?? []).filter((i) => picked.has(i.no))));
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (no: string) => setPicked((s) => { const n = new Set(s); if (n.has(no)) n.delete(no); else n.add(no); return n; });

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={title}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          {items ? (
            <button className="btn btn-primary" onClick={run} disabled={busy || !picked.size}>{busy ? t('Importation…', 'Importing…') : t(`Importer ${picked.size} article(s)`, `Import ${picked.size} item(s)`)}</button>
          ) : (
            <button className="btn btn-primary" onClick={load} disabled={busy || !cats}>{busy ? t('Lecture de BC…', 'Reading BC…') : t('Charger la liste de BC', 'Load the BC list')}</button>
          )}
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        {t('Lecture seule : rien n’est écrit dans Business Central. Cochez les articles à importer. Les lignes déjà importées et non modifiées suivent BC; celles marquées Imago-override gardent vos valeurs.', 'Read-only: nothing is written to Business Central. Tick the items to import. Rows already imported and unedited follow BC; rows marked Imago-override keep your values.')}
      </p>
      <div className="form-grid">
        <label className="field span-2">
          <span>{t('Catégorie d’articles BC', 'BC item category')}</span>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} disabled={!cats}>
            <option value="">{t('Toutes les catégories', 'All categories')}</option>
            {(cats ?? []).map((c) => <option key={c.code} value={c.code}>{c.code}{c.name ? ` — ${c.name}` : ''}</option>)}
          </select>
        </label>
        {extra}
      </div>
      {items && (
        <>
          <div className="row" style={{ gap: 8, margin: '12px 0 8px' }}>
            <input className="input" style={{ maxWidth: 260 }} placeholder={t('Rechercher…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn btn-sm" onClick={() => setPicked(new Set([...picked, ...shown.map((i) => i.no)]))}>{t('Tout cocher', 'Tick all')}</button>
            <button className="btn btn-sm" onClick={() => setPicked(new Set([...picked].filter((n) => !shown.some((i) => i.no === n))))}>{t('Décocher', 'Untick')}</button>
            <span className="faint small">{picked.size} / {items.length}</span>
          </div>
          <div className="table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
            <table className="table">
              <tbody>
                {shown.slice(0, 500).map((i) => (
                  <tr key={i.no} className="clickable" onClick={() => toggle(i.no)}>
                    <td style={{ width: 28 }}><input type="checkbox" checked={picked.has(i.no)} onChange={() => toggle(i.no)} onClick={(e) => e.stopPropagation()} /></td>
                    <td className="mono">{i.no}</td>
                    <td>{i.name}</td>
                    <td className="num">{i.unitCost ? i.unitCost.toFixed(2) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {error && <p style={{ color: 'var(--err, #c0392b)' }}>{error}</p>}
    </Modal>
  );
}
