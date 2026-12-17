import { useEffect, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { uid } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { PACKAGING_TYPES, STYLES } from '../catalog';
import { productCatalog } from '../stores';
import type { PackagingType } from '../types';

/** What the generator needs to select the entry just created. */
export interface Created {
  product: string;
  style: string;
  variantId: string;
  dims: [number, number, number];
  family: PackagingType;
}

export type AddMode = 'type' | 'style' | 'variant';

interface Props {
  mode: AddMode | null;
  onClose: () => void;
  /** Key of the product type the new style goes under (mode "style"), or of the type of the style (mode "variant"). */
  kindKey: string;
  /** Call a new model a "box style" (box products) or a plain "model" (displays, blister…). */
  boxWording?: boolean;
  /** The style a new box style goes under, and the values to start from. */
  style?: { key: string; family: PackagingType; code: string; dims: [number, number, number] };
  onCreated: (c: Created) => void;
}

/** Picture of a model, scaled to 900 px and kept as a JPEG data URL (a cut-out on a white background). */
async function toPhoto(file: File): Promise<string> {
  const src = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('unreadable'));
    im.src = src;
  });
  const w = img.naturalWidth || 900;
  const h = img.naturalHeight || 675;
  const scale = Math.min(1, 900 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  let out = canvas.toDataURL('image/jpeg', 0.85);
  if (out.length > 450_000) out = canvas.toDataURL('image/jpeg', 0.7);
  if (out.length > 450_000) throw new Error('too large');
  return out;
}

const num = (s: string) => Number(s.replace(',', '.'));

/** Adds a product type, a product style or a box style to the product generator. */
export function ProductCatalogModal({ mode, onClose, kindKey, style, boxWording = true, onCreated }: Props) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [family, setFamily] = useState<PackagingType>('folding');
  const [code, setCode] = useState('');
  const [l, setL] = useState('5');
  const [w, setW] = useState('5');
  const [h, setH] = useState('2');
  const [photo, setPhoto] = useState('');
  const [contain, setContain] = useState(false);
  const [busy, setBusy] = useState(false);

  // Start from the style the new entry belongs to.
  useEffect(() => {
    if (!mode) return;
    setName('');
    setPhoto('');
    setContain(false);
    const fam = mode === 'type' ? 'folding' : style?.family ?? 'folding';
    setFamily(fam);
    setCode(mode === 'type' ? STYLES[fam][0].code : style?.code ?? STYLES[fam][0].code);
    const d = mode === 'type' ? [5, 5, 2] : style?.dims ?? [5, 5, 2];
    setL(String(d[0]));
    setW(String(d[1]));
    setH(String(d[2]));
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mode) return null;
  const dims: [number, number, number] = [num(l), num(w), num(h)];
  const dimsOk = dims.every((n) => Number.isFinite(n) && n > 0);
  const valid = name.trim().length > 0 && dimsOk;
  const title =
    mode === 'type' ? t('Ajouter un type de produit', 'Add a product type')
      : mode === 'style' ? t('Ajouter un style de produit', 'Add a product style')
        : boxWording ? t('Ajouter un style de boîte', 'Add a box style') : t('Ajouter un modèle', 'Add a model');
  const nameLabel = mode === 'type' ? t('Nom du type', 'Type name') : mode === 'style' ? t('Nom du style', 'Style name') : boxWording ? t('Nom du style de boîte', 'Box style name') : t('Nom du modèle', 'Model name');
  const lockedFamily = mode === 'variant';

  const pickFamily = (f: PackagingType) => {
    setFamily(f);
    setCode(STYLES[f][0].code);
  };

  const choosePhoto = async (file?: File) => {
    if (!file) return;
    try {
      setPhoto(await toPhoto(file));
    } catch {
      toast(t('Image illisible ou trop lourde.', 'Unreadable or too large image.'), 'err');
    }
  };

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const at = new Date().toISOString();
      const base = { name: name.trim(), createdAt: at };
      if (mode === 'type') {
        const type = await productCatalog.insert({ id: uid('pc_'), kind: 'type', ...base });
        const st = await productCatalog.insert({ id: uid('pc_'), kind: 'style', parent: type.id, ...base, family, code, dims });
        onCreated({ product: type.id, style: st.id, variantId: '', dims, family });
      } else if (mode === 'style') {
        const st = await productCatalog.insert({ id: uid('pc_'), kind: 'style', parent: kindKey, ...base, family, code, dims });
        onCreated({ product: kindKey, style: st.id, variantId: '', dims, family });
      } else if (style) {
        const v = await productCatalog.insert({ id: uid('pc_'), kind: 'variant', parent: style.key, ...base, code, dims, photo, contain });
        onCreated({ product: kindKey, style: style.key, variantId: v.id, dims, family: style.family });
      }
      toast(t('Ajouté.', 'Added.'));
      onClose();
    } catch {
      toast(t('Impossible d’enregistrer. Vérifiez vos droits sur le catalogue.', 'Could not save. Check your catalog permissions.'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const codes = STYLES[family];
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void save()}>{t('Ajouter', 'Add')}</button>
        </>
      }
    >
      <div className="form-grid pcm-grid">
        <label className="field span-2">
          <span>{nameLabel}</span>
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} />
        </label>
        {!lockedFamily && (
          <label className="field">
            <span>{t('Famille d’emballage', 'Packaging family')}</span>
            <select className="select" value={family} onChange={(e) => pickFamily(e.target.value as PackagingType)}>
              {PACKAGING_TYPES.map((p) => <option key={p.key} value={p.key}>{t(p.label)}</option>)}
            </select>
          </label>
        )}
        <label className="field">
          <span>{t('Se calcule comme', 'Priced like')}</span>
          <select className="select" value={code} onChange={(e) => setCode(e.target.value)}>
            {codes.map((c) => <option key={c.code} value={c.code}>{t(c.label)}</option>)}
          </select>
        </label>
        <div className="field span-2">
          <span>{t('Dimensions typiques (pouces)', 'Typical size (inches)')}</span>
          <div className="pcm-dims">
            <input className="input" inputMode="decimal" aria-label={t('Longueur', 'Length')} value={l} onChange={(e) => setL(e.target.value)} />
            <span>×</span>
            <input className="input" inputMode="decimal" aria-label={t('Largeur', 'Width')} value={w} onChange={(e) => setW(e.target.value)} />
            <span>×</span>
            <input className="input" inputMode="decimal" aria-label={t('Hauteur', 'Height')} value={h} onChange={(e) => setH(e.target.value)} />
          </div>
        </div>
        {mode === 'variant' && (
          <div className="field span-2">
            <span>{t('Photo', 'Photo')}</span>
            <div className="pcm-photo">
              {photo ? <img src={photo} alt="" className={contain ? 'contain' : ''} /> : <div className="pcm-photo-ph"><ImagePlus size={22} />{t('Photo à venir', 'Photo to come')}</div>}
              <div className="pcm-photo-actions">
                <label className="btn btn-sm">
                  <ImagePlus size={14} /> {photo ? t('Changer la photo', 'Change photo') : t('Choisir une photo', 'Choose a photo')}
                  <input type="file" accept="image/*" hidden onChange={(e) => { void choosePhoto(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {photo && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPhoto('')}><Trash2 size={14} /> {t('Retirer', 'Remove')}</button>}
                <label className="row" style={{ gap: 6 }}>
                  <input type="checkbox" checked={contain} onChange={(e) => setContain(e.target.checked)} />
                  <span className="small">{t('Produit détouré (fond blanc)', 'Cut-out product (white background)')}</span>
                </label>
              </div>
            </div>
            <p className="faint small" style={{ margin: '6px 0 0' }}>{t('Sans photo, la tuile affiche « Photo à venir ». Tu pourras en ajouter une plus tard en supprimant et recréant le style.', 'Without a photo the tile shows “Photo to come”. To add one later, delete and re-create the style.')}</p>
          </div>
        )}
        {mode === 'type' && <p className="faint small span-2" style={{ margin: 0 }}>{t('Le type est créé avec un premier style du même nom. Tu pourras y ajouter d’autres styles et des styles de boîte.', 'The type is created with a first style of the same name. You can add more styles and box styles to it.')}</p>}
      </div>
    </Modal>
  );
}
