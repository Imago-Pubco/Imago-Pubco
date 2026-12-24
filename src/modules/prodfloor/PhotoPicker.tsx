/** Pictures of an entry, taken in the page or chosen on the device. */
import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { LiveCamera, hasCamera } from '@/components/LiveCamera';
import { useToast } from '@/components/ui';
import { resizeImage } from '@/components/richtext/images';

export interface Shot {
  file: File;
  url: string;
}
export const MAX_SHOTS = 8;

export function PhotoPicker({ shots, onChange }: { shots: Shot[]; onChange: (update: (list: Shot[]) => Shot[]) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const all = useRef(shots);
  all.current = shots;
  const full = shots.length >= MAX_SHOTS;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      all.current.forEach((s) => URL.revokeObjectURL(s.url));
    };
  }, []);
  const add = (file: File) => {
    if (!alive.current) return;
    const shot = { file, url: URL.createObjectURL(file) };
    onChange((list) => [...list, shot].slice(0, MAX_SHOTS));
  };
  /** One at a time: a phone's full-size pictures are heavy. */
  const choose = async (files: File[]) => {
    setBusy(true);
    try {
      for (const f of files.slice(0, MAX_SHOTS - shots.length)) {
        const b = await resizeImage(f);
        add(new File([b], f.name, { type: b.type }));
      }
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pfl-photos">
      {camera && !full && <LiveCamera onShot={add} onClose={() => setCamera(false)} />}
      {!camera && !full && (
        <div className="row row-wrap" style={{ gap: 10 }}>
          {hasCamera() && <button type="button" className="btn pfl-cam" disabled={busy} onClick={() => setCamera(true)}><Camera size={20} /> {shots.length ? t('Une autre photo', 'Another picture') : t('Prendre une photo', 'Take a picture')}</button>}
          <button type="button" className="btn pfl-cam" disabled={busy} onClick={() => picker.current?.click()}><ImagePlus size={20} /> {t('Choisir', 'Choose')}</button>
        </div>
      )}
      {shots.length > 0 && (
        <div className="pfl-shots">
          {shots.map((s, i) => (
            <span key={s.url}>
              <img className="pfl-photo" src={s.url} alt={`${t('Photo', 'Picture')} ${i + 1}`} />
              <button type="button" className="btn btn-icon btn-sm" aria-label={t(`Retirer la photo ${i + 1}`, `Remove picture ${i + 1}`)} onClick={() => { URL.revokeObjectURL(s.url); onChange((l) => l.filter((x) => x !== s)); }}><X size={14} /></button>
            </span>
          ))}
        </div>
      )}
      <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void choose(f); }} />
    </div>
  );
}
