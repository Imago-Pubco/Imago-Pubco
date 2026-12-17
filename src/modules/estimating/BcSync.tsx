import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { API_MODE, api, uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import { materials } from './stores';
import { mergeBcItems, syncCategories, type BcItemLite } from './bcMaterials';
import { estProducts } from './stores';
import { mergeBcProducts, productSyncCategories } from './bcProducts';

/**
 * "Synchroniser avec BC": re-reads, from Business Central (GET only), the item categories already imported into Materials &
 * rates. Unedited rows follow BC, edited rows keep the portal values. Estimation only: nothing in Accounting is touched.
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
      toast(t(`Synchronisé : ${res.added} ajouté(s), ${res.updated} mis à jour, ${res.keptEdits} modification(s) du portail conservée(s)`, `Synced: ${res.added} added, ${res.updated} updated, ${res.keptEdits} portal edit(s) kept`));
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
      toast(t(`Synchronisé : ${res.added} ajouté(s), ${res.updated} mis à jour, ${res.keptEdits} modification(s) du portail conservée(s)`, `Synced: ${res.added} added, ${res.updated} updated, ${res.keptEdits} portal edit(s) kept`));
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
