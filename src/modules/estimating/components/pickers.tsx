import { useEffect, useMemo, useRef, useState } from 'react';
import { BcVendorInput } from '@/components/BcCombo';
import { ArrowLeft, ChevronRight, MapPin, Plus, Search } from 'lucide-react';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { estDestinations, estOperations, estProducts } from '../stores';
import { ensureCatalogs } from '../items';
import { listBcItems } from '../../database/bcItems';
import type { BcItemRow } from '../../database/bcItemTypes';
import type { Destination, OperationDef, OpKind, OpUnit, ProductDef } from '../types';
import { Field } from './ClientForm';

export const UNIT_LABEL: Record<OpUnit, { fr: string; en: string }> = {
  hour: { fr: 'heure', en: 'hour' },
  unit: { fr: 'pièce', en: 'piece' },
  thousand: { fr: '1 000 pièces', en: '1,000 pieces' },
  flat: { fr: 'forfait', en: 'flat' },
};

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div style={{ position: 'relative', marginBottom: 12 }}>
      <Search size={16} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
      <input className="input" style={{ paddingLeft: 34 }} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} autoFocus />
    </div>
  );
}

/* ---------------------------------------------------------------- operations */

/** Pick an operation: internal (shop) or external (supplier) → family → operation. A missing family or operation can be created on the spot. */
export function OperationPicker({ open, onClose, onPick, onlyKind }: { open: boolean; onClose: () => void; onPick: (d: OperationDef) => void; /** Offers one kind of operation only (the subcontracting card). */ onlyKind?: OpKind }) {
  const { t, fmtMoney } = useI18n();
  const toast = useToast();
  const { rows: allOps } = useCollection(estOperations);
  const rows = allOps.filter((r) => r.active !== false);
  const [kind, setKind] = useState<OpKind>(onlyKind ?? 'internal');
  const [q, setQ] = useState('');
  const [family, setFamily] = useState<string | null>(null);
  const [draft, setDraft] = useState<OperationDef | null>(null);
  useEffect(() => {
    if (onlyKind) setKind(onlyKind);
  }, [onlyKind]);

  useEffect(() => {
    if (open) {
      ensureCatalogs().catch(() => {});
      setQ('');
      setFamily(null);
      setDraft(null);
    }
  }, [open]);

  const families = useMemo(
    () => [...new Set(rows.filter((r) => r.kind === kind).map((r) => r.family))].filter((f) => f.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.localeCompare(b)),
    [rows, kind, q],
  );
  const ops = rows.filter((r) => r.kind === kind && r.family === family && r.name.toLowerCase().includes(q.toLowerCase()));

  const startDraft = (fam: string) =>
    setDraft({ id: uid('op_'), name: '', family: fam, kind, unit: kind === 'internal' ? 'hour' : 'flat', rate: 0, setup: 0, supplier: kind === 'external' ? '' : undefined });
  const saveDraft = async () => {
    if (!draft || !draft.name.trim()) return;
    const d = { ...draft, name: draft.name.trim() };
    try {
      await estOperations.insert(d);
    } catch {
      toast(t('Enregistrée pour cet item seulement (droit de catalogue requis)', 'Saved for this item only (catalog right needed)'), 'err');
    }
    setDraft(null);
    onPick(d);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={family ? `${t('Opération', 'Operation')} · ${family}` : t('Sélection d’une famille d’opération', 'Pick an operation family')}
      large
    >
      <div className="seg" role="tablist" style={{ marginBottom: 12, display: onlyKind ? 'none' : undefined }}>
        {(['internal', 'external'] as OpKind[]).map((k) => (
          <button key={k} role="tab" aria-selected={kind === k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => { setKind(k); setFamily(null); setQ(''); setDraft(null); }}>
            {k === 'internal' ? t('Interne (atelier)', 'Internal (shop)') : t('Externe (fournisseur)', 'External (supplier)')}
          </button>
        ))}
      </div>

      {draft ? (
        <div className="stack">
          <button className="btn btn-ghost btn-sm" onClick={() => setDraft(null)} style={{ alignSelf: 'flex-start' }}>
            <ArrowLeft size={14} /> {t('Retour', 'Back')}
          </button>
          <div className="form-grid">
            <Field label={t('Famille', 'Family')} span={2}>
              <input className="input" value={draft.family} onChange={(e) => setDraft({ ...draft, family: e.target.value })} />
            </Field>
            <Field label={t('Nom de l’opération', 'Operation name')} span={3}>
              <input className="input" autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label={t('Unité', 'Unit')}>
              <select className="select" value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value as OpUnit })}>
                {(Object.keys(UNIT_LABEL) as OpUnit[]).map((u) => (
                  <option key={u} value={u}>{t(UNIT_LABEL[u])}</option>
                ))}
              </select>
            </Field>
            <Field label={t('Tarif ($ / unité)', 'Rate ($ / unit)')}>
              <input className="input num" type="number" min={0} step="0.01" value={draft.rate} onChange={(e) => setDraft({ ...draft, rate: +e.target.value })} />
            </Field>
            <Field label={t('Mise en route ($)', 'Set-up ($)')}>
              <input className="input num" type="number" min={0} step="0.01" value={draft.setup} onChange={(e) => setDraft({ ...draft, setup: +e.target.value })} />
            </Field>
            {kind === 'external' && (
              <Field label={t('Fournisseur', 'Supplier')} span={2}>
                <BcVendorInput value={draft.supplier ?? ''} onChange={(supplier) => setDraft({ ...draft, supplier })} />
              </Field>
            )}
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn btn-primary" disabled={!draft.name.trim()} onClick={saveDraft}>{t('Créer et ajouter', 'Create and add')}</button>
          </div>
        </div>
      ) : family === null ? (
        <>
          <SearchBox value={q} onChange={setQ} placeholder={t('Recherche…', 'Search…')} />
          <div className="pick-list">
            {families.map((f) => (
              <button key={f} className="pick-row" onClick={() => { setFamily(f); setQ(''); }}>
                <strong>{f}</strong>
                <ChevronRight size={16} className="faint" />
              </button>
            ))}
            {q.trim() && !families.some((f) => f.toLowerCase() === q.trim().toLowerCase()) && (
              <button className="pick-row" onClick={() => { startDraft(q.trim()); }}>
                <span><Plus size={14} /> {t(`Nouvelle famille « ${q.trim()} »`, `New family "${q.trim()}"`)}</span>
              </button>
            )}
            {!families.length && !q.trim() && <p className="faint small">{t('Aucune famille.', 'No family.')}</p>}
          </div>
        </>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 12 }}>
            <button className="btn btn-ghost btn-sm" onClick={() => { setFamily(null); setQ(''); }}>
              <ArrowLeft size={14} /> {t('Familles', 'Families')}
            </button>
            <span className="spacer" />
            <button className="btn btn-sm" onClick={() => startDraft(family)}>
              <Plus size={14} /> {t('Nouvelle opération', 'New operation')}
            </button>
          </div>
          <SearchBox value={q} onChange={setQ} placeholder={t('Rechercher une opération…', 'Search an operation…')} />
          <div className="pick-list">
            {ops.map((o) => (
              <button key={o.id} className="pick-row" onClick={() => onPick(o)}>
                <span>
                  <strong>{o.name}</strong>
                  {o.supplier && <span className="faint small"> · {o.supplier}</span>}
                </span>
                <span className="faint small">{fmtMoney(o.rate)} / {t(UNIT_LABEL[o.unit])}{o.setup ? ` + ${fmtMoney(o.setup)}` : ''}</span>
              </button>
            ))}
            {!ops.length && <p className="faint small">{t('Aucune opération dans cette famille.', 'No operation in this family.')}</p>}
          </div>
        </>
      )}
    </Modal>
  );
}

/* ---------------------------------------------------------------- products */

/** Pick a product to pack or ship the item in; a new product can be created at the bottom. */
export function ProductPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (p: ProductDef) => void }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const toast = useToast();
  const { rows } = useCollection(estProducts);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProductDef | null>(null);
  // Source: the live Business Central items (default) or the products already in Imago.
  const [src, setSrc] = useState<'bc' | 'imago'>('bc');
  const [bc, setBc] = useState<BcItemRow[]>([]);
  const [bcMore, setBcMore] = useState(false);
  const [bcState, setBcState] = useState<'loading' | 'idle' | 'error'>('loading');
  const [bcCat, setBcCat] = useState<string | null>(null);
  const [inStock, setInStock] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (open) {
      ensureCatalogs().catch(() => {});
      setQ('');
      setCat(null);
      setBcCat(null);
      setInStock(false);
      setSrc('bc');
    }
  }, [open]);

  // Business Central items, searched after a pause in typing (read only).
  useEffect(() => {
    if (!open || src !== 'bc') return;
    const my = ++seq.current;
    setBcState('loading');
    const id = setTimeout(
      () => {
        listBcItems(q, 0, { hideBlocked: true, inStock: inStock || undefined, category: bcCat ?? undefined })
          .then((r) => {
            if (my !== seq.current) return;
            setBc(r.rows.filter((i) => !/service/i.test(i.type)));
            setBcMore(r.hasMore);
            setBcState('idle');
          })
          .catch(() => {
            if (my !== seq.current) return;
            setBc([]);
            setBcState('error');
          });
      },
      q ? 300 : 0,
    );
    return () => clearTimeout(id);
  }, [open, src, q, inStock, bcCat]);

  const bcCats = useMemo(() => [...new Set([...bc.map((i) => i.category), ...(bcCat ? [bcCat] : [])].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [bc, bcCat]);

  /** An item that already became a product is picked as that product; otherwise it becomes one now, with its BC cost. */
  const pickBc = async (i: BcItemRow) => {
    const have = rows.find((p) => p.bcNo === i.number);
    if (have) return onPick(have);
    const cost = i.unitCost ?? 0;
    const p: ProductDef = { id: uid('prod_'), code: i.number, category: i.category, description: i.name, unitCost: cost, bcNo: i.number, bcCategory: i.category, bc: { description: i.name, unitCost: cost, syncedAt: new Date().toISOString() } };
    try {
      await estProducts.insert(p);
    } catch {
      toast(t('Utilisé pour cet item seulement (droit de catalogue requis)', 'Used for this item only (catalog right needed)'), 'err');
    }
    onPick(p);
  };

  const cats = [...new Set(rows.map((r) => r.category))].sort((a, b) => a.localeCompare(b));
  const shown = rows.filter((r) => (!cat || r.category === cat) && [r.code, r.category, r.description].some((v) => v.toLowerCase().includes(q.toLowerCase())));

  const save = async () => {
    if (!draft || !draft.description.trim()) return;
    const p = { ...draft, code: draft.code.trim() || `NEW-${Date.now().toString().slice(-5)}`, description: draft.description.trim() };
    try {
      await estProducts.insert(p);
    } catch {
      toast(t('Utilisé pour cet item seulement (droit de catalogue requis)', 'Used for this item only (catalog right needed)'), 'err');
    }
    setDraft(null);
    onPick(p);
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={t('Sélection d’un produit', 'Pick a product')}
        wide
        footer={
          <button className="btn btn-primary" onClick={() => setDraft({ id: uid('prod_'), code: '', category: cat ?? '', description: '', unitCost: 0 })}>
            <Plus size={16} /> {t('Créer un nouveau produit', 'Create a new product')}
          </button>
        }
      >
        <div className="chips" style={{ marginBottom: 10 }} role="tablist">
          <button role="tab" aria-selected={src === 'bc'} className={`chip ${src === 'bc' ? 'on' : ''}`} onClick={() => setSrc('bc')}>{t('Business Central', 'Business Central')}</button>
          <button role="tab" aria-selected={src === 'imago'} className={`chip ${src === 'imago' ? 'on' : ''}`} onClick={() => setSrc('imago')}>{t('Produits Imago', 'Imago products')}</button>
        </div>
        <SearchBox value={q} onChange={setQ} placeholder={src === 'bc' ? t('Recherche par numéro ou description (Business Central)…', 'Search by number or description (Business Central)…') : t('Recherche…', 'Search…')} />
        {src === 'bc' ? (
          <>
            <div className="chips" style={{ marginBottom: 12 }}>
              <button className={`chip ${bcCat === null ? 'on' : ''}`} onClick={() => setBcCat(null)}>{t('Toutes les catégories', 'All categories')}</button>
              {bcCats.map((c) => (
                <button key={c} className={`chip ${bcCat === c ? 'on' : ''}`} onClick={() => setBcCat(c)}>{c}</button>
              ))}
              <span className="spacer" />
              <label className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> {t('En stock seulement', 'In stock only')}</label>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('N°', 'No.')}</th>
                    <th>{t('Description', 'Description')}</th>
                    <th>{t('Catégorie', 'Category')}</th>
                    <th>{t('Unité', 'Unit')}</th>
                    <th className="num">{t('Inventaire', 'Inventory')}</th>
                    <th className="num">{t('Coût', 'Cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {bc.map((i) => {
                    const mine = rows.find((p) => p.bcNo === i.number);
                    return (
                      <tr key={i.id} className="clickable" onClick={() => void pickBc(i)}>
                        <td className="mono"><strong>{i.number}</strong></td>
                        <td>{i.name}{mine && <span className="badge badge-ok" style={{ marginLeft: 6 }}>{t('déjà dans Imago', 'already in Imago')}</span>}</td>
                        <td>{i.category}</td>
                        <td>{i.unit}</td>
                        <td className="num">{i.inventory === null ? '—' : <span style={i.inventory <= 0 ? { color: 'var(--danger, #da291c)' } : undefined}>{fmtNum(i.inventory)}</span>}</td>
                        <td className="num">{i.unitCost === null ? '—' : fmtMoney(i.unitCost)}</td>
                      </tr>
                    );
                  })}
                  {bcState === 'loading' && !bc.length && <tr><td colSpan={6} className="faint">{t('Chargement des articles de Business Central…', 'Loading the Business Central items…')}</td></tr>}
                  {bcState === 'error' && <tr><td colSpan={6} className="faint">{t('Business Central est indisponible pour le moment. Les produits Imago restent disponibles.', 'Business Central is not available right now. Imago products are still available.')}</td></tr>}
                  {bcState === 'idle' && !bc.length && <tr><td colSpan={6} className="faint">{t('Aucun article.', 'No item.')}</td></tr>}
                </tbody>
              </table>
            </div>
            {bcMore && <p className="faint small" style={{ margin: '8px 0 0' }}>{t('D’autres articles existent : précisez la recherche ou la catégorie.', 'More items exist: narrow the search or the category.')}</p>}
            <p className="faint small" style={{ margin: '6px 0 0' }}>{t('Lu dans Business Central (lecture seule). Choisir un article l’ajoute aux produits Imago avec son coût BC.', 'Read from Business Central (read only). Picking an item adds it to the Imago products with its BC cost.')}</p>
          </>
        ) : (
        <>
        <div className="chips" style={{ marginBottom: 12 }}>
          <button className={`chip ${cat === null ? 'on' : ''}`} onClick={() => setCat(null)}>{t('Toutes les catégories', 'All categories')}</button>
          {cats.map((c) => (
            <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>
          ))}
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Code', 'Code')}</th>
                <th>{t('Catégorie', 'Category')}</th>
                <th>{t('Description', 'Description')}</th>
                <th className="num">{t('Coût', 'Cost')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className="clickable" onClick={() => onPick(p)}>
                  <td className="mono"><strong>{p.code}</strong></td>
                  <td>{p.category}</td>
                  <td>{p.description}</td>
                  <td className="num">{fmtMoney(p.unitCost)}</td>
                </tr>
              ))}
              {!shown.length && (
                <tr><td colSpan={4} className="faint">{t('Aucun produit.', 'No product.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        </>
        )}
      </Modal>
      <Modal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={t('Nouveau produit', 'New product')}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDraft(null)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={!draft?.description.trim()} onClick={save}>{t('Créer et choisir', 'Create and pick')}</button>
          </>
        }
      >
        {draft && (
          <div className="form-grid">
            <Field label={t('Code', 'Code')}>
              <input className="input" value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} placeholder="MP06-011" />
            </Field>
            <Field label={t('Catégorie', 'Category')}>
              <input className="input" list="prod-cats" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} />
              <datalist id="prod-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field label={t('Coût par emballage ($)', 'Cost per package ($)')}>
              <input className="input num" type="number" min={0} step="0.01" value={draft.unitCost} onChange={(e) => setDraft({ ...draft, unitCost: +e.target.value })} />
            </Field>
            <Field label={t('Description', 'Description')} span={3}>
              <input className="input" autoFocus value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}

/* ---------------------------------------------------------------- destinations */

export type DestinationChoice = { id?: string; name: string; address?: string; defaultCost?: number };

/** Pick where to ship: the saved places, a one-time address, or save a new place. */
export function DestinationPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (d: DestinationChoice) => void }) {
  const { t, fmtMoney } = useI18n();
  const { rows } = useCollection(estDestinations);
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<Destination | null>(null);

  useEffect(() => {
    if (open) {
      ensureCatalogs().catch(() => {});
      setQ('');
      setDraft(null);
    }
  }, [open]);

  const shown = rows.filter((r) => [r.name, r.address ?? ''].some((v) => v.toLowerCase().includes(q.toLowerCase())));
  const typed = q.trim();
  const exact = rows.some((r) => r.name.toLowerCase() === typed.toLowerCase());

  const save = async () => {
    if (!draft || !draft.name.trim()) return;
    const d = { ...draft, name: draft.name.trim() };
    try {
      await estDestinations.insert(d);
    } catch {
      /* one-time use */
    }
    setDraft(null);
    onPick(d);
  };

  return (
    <Modal open={open} onClose={onClose} title={t('Sélection d’une destination', 'Pick a destination')}>
      {draft ? (
        <div className="stack">
          <button className="btn btn-ghost btn-sm" onClick={() => setDraft(null)} style={{ alignSelf: 'flex-start' }}>
            <ArrowLeft size={14} /> {t('Retour', 'Back')}
          </button>
          <div className="form-grid">
            <Field label={t('Nom du lieu', 'Place name')} span={3}>
              <input className="input" autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label={t('Adresse (optionnel)', 'Address (optional)')} span={3}>
              <input className="input" value={draft.address ?? ''} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
            </Field>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn btn-primary" disabled={!draft.name.trim()} onClick={save}>{t('Enregistrer et choisir', 'Save and pick')}</button>
          </div>
        </div>
      ) : (
        <>
          <SearchBox value={q} onChange={setQ} placeholder={t('Rechercher un lieu ou une adresse…', 'Search a place or address…')} />
          <div className="pick-list">
            {shown.map((d) => (
              <button key={d.id} className="pick-row" onClick={() => onPick(d)}>
                <span>
                  <MapPin size={14} className="faint" /> <strong>{d.name}</strong>
                  {d.address && <span className="faint small"> · {d.address}</span>}
                </span>
                {d.defaultCost ? <span className="faint small">{fmtMoney(d.defaultCost)}</span> : null}
              </button>
            ))}
            {typed && !exact && (
              <>
                <button className="pick-row" onClick={() => onPick({ name: typed })}>
                  <span>{t(`Utiliser « ${typed} » (une seule fois)`, `Use "${typed}" (once)`)}</span>
                </button>
                <button className="pick-row" onClick={() => setDraft({ id: uid('dest_'), name: typed })}>
                  <span><Plus size={14} /> {t(`Enregistrer « ${typed} » comme lieu`, `Save "${typed}" as a place`)}</span>
                </button>
              </>
            )}
            {!shown.length && !typed && <p className="faint small">{t('Aucune destination enregistrée.', 'No saved destination.')}</p>}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-sm" onClick={() => setDraft({ id: uid('dest_'), name: '' })}>
              <Plus size={14} /> {t('Nouvelle destination', 'New destination')}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
