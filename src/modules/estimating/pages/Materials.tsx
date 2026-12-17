import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Layers, CloudDownload, RotateCcw } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE, api, uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { materials } from '../stores';
import type { Material } from '../types';
import { SourceTag } from '../SourceTag';
import { BcSyncButton } from '../BcSync';
import { costPerM2From, materialSource, mergeBcItems, restoreFromBc, type BcItemLite, type MaterialSource } from '../bcMaterials';

const CATEGORIES: { key: Material['category']; fr: string; en: string }[] = [
  { key: 'carton', fr: 'Carton plat', en: 'Paperboard' },
  { key: 'corrugated', fr: 'Carton ondulé', en: 'Corrugated' },
  { key: 'rigid', fr: 'Rigide', en: 'Rigid' },
  { key: 'plastic', fr: 'Plastique', en: 'Plastic' },
];

/** Material catalogue with indicative cost per m² (used by the pricing model). */
export function Materials() {
  const { t, fmtMoney } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows } = useCollection(materials);
  const [edit, setEdit] = useState<Material | null>(null);
  const manage = can('estimating.catalog');
  const [importing, setImporting] = useState(false);
  const stamp = rows.map((r) => r.bc?.syncedAt ?? '').sort().pop();

  const SOURCE: Record<MaterialSource, { cls: string; fr: string; en: string }> = {
    bc: { cls: 'badge-ok', fr: 'BC', en: 'BC' },
    modified: { cls: 'badge-warn', fr: 'Imago-override', en: 'Imago-override' },
    portal: { cls: '', fr: 'Imago', en: 'Imago' },
  };

  const save = async () => {
    if (!edit) return;
    if (await materials.get(edit.id)) await materials.update(edit.id, edit);
    else await materials.insert(edit);
    setEdit(null);
    toast(t('Matériau enregistré', 'Material saved'));
  };

  return (
    <Page>
      <PageHeader
        eyebrow={t('Estimation', 'Estimating')}
        title={t('Matériaux et tarifs', 'Materials & rates')}
        subtitle={t('Coûts indicatifs par m², utilisés pour le chiffrage. La colonne Source indique si la ligne vient de Business Central (lecture seule) ou si elle a été modifiée dans Imago (Imago-override).', 'Indicative cost per m², used for costing. The Source column shows whether a row comes from Business Central (read-only) or was changed in Imago (Imago-override).')}
        actions={
          manage && (
            <>
              {API_MODE && (
                <>
                  <BcSyncButton onFirst={() => setImporting(true)} />
                  <button className="btn" onClick={() => setImporting(true)}>
                    <CloudDownload size={16} /> {t('Importer de Business Central', 'Import from Business Central')}
                  </button>
                </>
              )}
              <button className="btn btn-primary" onClick={() => setEdit({ id: uid('mat_'), code: '', name: '', category: 'carton', caliper: '', costPerM2: 0 })}>
                <Plus size={16} /> {t('Matériau', 'Material')}
              </button>
            </>
          )
        }
      />
      {CATEGORIES.map((c) => {
        const list = rows.filter((r) => r.category === c.key);
        if (!list.length) return null;
        return (
          <div key={c.key} className="card" style={{ marginBottom: 16 }}>
            <div className="card-head">
              <h3>{t(c.fr, c.en)}</h3>
              <span className="row" style={{ gap: 8 }}>
                <SourceTag kind="mixed" bc={list.filter((m) => materialSource(m) === 'bc').length} modified={list.filter((m) => materialSource(m) === 'modified').length} portal={list.filter((m) => materialSource(m) === 'portal').length} />
                <span className="faint small">{list.length}</span>
              </span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>{t('Description', 'Description')}</th>
                    <th>{t('Épaisseur', 'Caliper')}</th>
                    <th className="num">{t('Coût / m²', 'Cost / m²')}</th>
                    <th>{t('Feuille (mm)', 'Sheet (mm)')}</th>
                    <th>{t('Fournisseur', 'Supplier')}</th>
                    <th>Source</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((m) => (
                    <tr key={m.id}>
                      <td className="mono">{m.code}</td>
                      <td>{m.name}</td>
                      <td className="muted">{m.caliper}</td>
                      <td className="num">{fmtMoney(m.costPerM2)}</td>
                      <td className="muted small">
                        {m.sheetWidthMm && m.sheetHeightMm ? `${m.sheetWidthMm} × ${m.sheetHeightMm}` : t('Réglage par défaut', 'Default setting')}
                      </td>
                      <td className="muted small">
                        {m.supplier ?? '—'}
                        {m.leadTimeDays ? <span className="faint"> · {m.leadTimeDays} {t('j', 'd')}</span> : null}
                      </td>
                      <td>
                        {(() => {
                          const src = materialSource(m);
                          const s = SOURCE[src];
                          return (
                            <span className={`badge ${s.cls}`} title={m.bc ? `BC ${m.bcNo} · ${m.bc.syncedAt.slice(0, 10)}` : undefined}>
                              {t(s.fr, s.en)}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="num">
                        {manage && (
                          <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                            {materialSource(m) === 'modified' && (
                              <button
                                className="btn btn-ghost btn-icon btn-sm"
                                title={t('Remettre les valeurs de Business Central', 'Restore the Business Central values')}
                                onClick={() => materials.update(m.id, restoreFromBc(m))}
                                aria-label="Restore"
                              >
                                <RotateCcw size={14} />
                              </button>
                            )}
                            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEdit(m)} aria-label="Edit">
                              <Pencil size={14} />
                            </button>
                            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => materials.remove(m.id)} aria-label="Delete">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {!rows.length && (
        <div className="card">
          <Empty icon={<Layers size={36} />} title={t('Aucun matériau', 'No materials')} />
        </div>
      )}

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={t('Matériau', 'Material')}
        footer={
          <>
            <button className="btn" onClick={() => setEdit(null)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" onClick={save} disabled={!edit?.code || !edit?.name}>{t('Enregistrer', 'Save')}</button>
          </>
        }
      >
        {edit && (
          <div className="form-grid">
            <label className="field">
              <span>Code</span>
              <input className="input mono" value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} />
            </label>
            <label className="field">
              <span>{t('Catégorie', 'Category')}</span>
              <select className="select" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value as Material['category'] })}>
                {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{t(c.fr, c.en)}</option>)}
              </select>
            </label>
            <label className="field span-2">
              <span>{t('Description', 'Description')}</span>
              <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </label>
            <label className="field">
              <span>{t('Épaisseur / cannelure', 'Caliper / flute')}</span>
              <input className="input" value={edit.caliper} onChange={(e) => setEdit({ ...edit, caliper: e.target.value })} />
            </label>
            {edit.bcNo && (
              <label className="field">
                <span>{t('Coût BC par feuille ($)', 'BC cost per sheet ($)')}</span>
                <input
                  className="input num"
                  type="number"
                  step="0.0001"
                  value={edit.bcUnitCost ?? 0}
                  onChange={(e) => {
                    const bcUnitCost = +e.target.value;
                    setEdit({ ...edit, bcUnitCost, costPerM2: costPerM2From(bcUnitCost, edit) ?? edit.costPerM2 });
                  }}
                />
              </label>
            )}
            <label className="field">
              <span>{t('Coût / m² ($)', 'Cost / m² ($)')}</span>
              <input className="input num" type="number" step="0.01" value={edit.costPerM2} onChange={(e) => setEdit({ ...edit, costPerM2: +e.target.value })} />
            </label>
            <label className="field">
              <span>{t('Largeur de feuille (mm)', 'Sheet width (mm)')}</span>
              <input
                className="input num"
                type="number"
                placeholder={t('Réglage par défaut', 'Default setting')}
                value={edit.sheetWidthMm ?? ''}
                onChange={(e) => { const next = { ...edit, sheetWidthMm: e.target.value === '' ? undefined : +e.target.value }; setEdit(edit.bcNo ? { ...next, costPerM2: costPerM2From(edit.bcUnitCost ?? 0, next) ?? next.costPerM2 } : next); }}
              />
            </label>
            <label className="field">
              <span>{t('Hauteur de feuille (mm)', 'Sheet height (mm)')}</span>
              <input
                className="input num"
                type="number"
                placeholder={t('Réglage par défaut', 'Default setting')}
                value={edit.sheetHeightMm ?? ''}
                onChange={(e) => { const next = { ...edit, sheetHeightMm: e.target.value === '' ? undefined : +e.target.value }; setEdit(edit.bcNo ? { ...next, costPerM2: costPerM2From(edit.bcUnitCost ?? 0, next) ?? next.costPerM2 } : next); }}
              />
            </label>
            <label className="field">
              <span>{t('Fournisseur', 'Supplier')}</span>
              <input className="input" value={edit.supplier ?? ''} onChange={(e) => setEdit({ ...edit, supplier: e.target.value || undefined })} />
            </label>
            <label className="field">
              <span>{t('Délai (jours)', 'Lead time (days)')}</span>
              <input
                className="input num"
                type="number"
                value={edit.leadTimeDays ?? ''}
                onChange={(e) => setEdit({ ...edit, leadTimeDays: e.target.value === '' ? undefined : +e.target.value })}
              />
            </label>
            <label className="field">
              <span>{t('Commande minimale', 'Minimum order')}</span>
              <input
                className="input num"
                type="number"
                value={edit.minOrder ?? ''}
                onChange={(e) => setEdit({ ...edit, minOrder: e.target.value === '' ? undefined : +e.target.value })}
              />
            </label>
          </div>
        )}
      </Modal>
      {importing && <ImportModal existing={rows} onClose={() => setImporting(false)} />}
      {stamp && <p className="faint small" style={{ marginTop: 8 }}>{t('Dernière importation de Business Central :', 'Last Business Central import:')} {stamp.slice(0, 16).replace('T', ' ')}</p>}
    </Page>
  );
}

/** Imports BC items (read-only: only GET requests reach BC) into the materials, tracking what came from BC. */
function ImportModal({ existing, onClose }: { existing: Material[]; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [cats, setCats] = useState<{ code: string; name: string }[] | null>(null);
  const [category, setCategory] = useState('');
  const [kind, setKind] = useState<Material['category']>('carton');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ code: string; name: string }[]>('/bc/item-categories').then(setCats).catch((e: Error) => setError(e.message));
  }, []);

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ rows: { no: string; name: string; unitCost?: number; blocked?: boolean; category?: string }[] }>(`/bc/data/items?category=${encodeURIComponent(category)}`);
      const items: BcItemLite[] = r.rows.map((x) => ({ no: x.no, name: x.name, unitCost: x.unitCost ?? 0, blocked: x.blocked, category: x.category ?? '' }));
      const res = mergeBcItems(existing, items, { category: kind, caliper: '' }, new Date().toISOString(), () => uid('mat_'));
      await materials.replaceAll(res.materials);
      toast(t(`Importé : ${res.added} ajouté(s), ${res.updated} mis à jour, ${res.keptEdits} override(s) Imago conservé(s)`, `Imported: ${res.added} added, ${res.updated} updated, ${res.keptEdits} Imago override(s) kept`));
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Importer de Business Central', 'Import from Business Central')}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" onClick={run} disabled={busy || !cats}>{busy ? t('Importation…', 'Importing…') : t('Importer', 'Import')}</button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        {t('Lecture seule : rien n’est écrit dans Business Central. Les lignes déjà importées et non modifiées suivent BC; celles que vous avez modifiées gardent vos valeurs.', 'Read-only: nothing is written to Business Central. Imported rows you did not edit follow BC; rows you edited keep your values.')}
      </p>
      <div className="form-grid">
        <label className="field span-2">
          <span>{t('Catégorie d’articles BC', 'BC item category')}</span>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} disabled={!cats}>
            <option value="">{t('Toutes les catégories', 'All categories')}</option>
            {(cats ?? []).map((c) => <option key={c.code} value={c.code}>{c.code}{c.name ? ` — ${c.name}` : ''}</option>)}
          </select>
        </label>
        <label className="field span-2">
          <span>{t('Catégorie de matériau pour les nouvelles lignes', 'Material category for new rows')}</span>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as Material['category'])}>
            {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{t(c.fr, c.en)}</option>)}
          </select>
        </label>
      </div>
      {error && <p style={{ color: 'var(--err, #c0392b)' }}>{error}</p>}
    </Modal>
  );
}
