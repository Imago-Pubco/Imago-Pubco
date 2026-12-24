/**
 * The device's camera inside the page. Opening the phone's own camera app can make Android close the browser to free
 * memory, and what was typed is lost; here the page is never left. Used by Prod Floor and the nonconformity form.
 */
import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from './ui';
import './LiveCamera.css';

/** False on an address that is not secure (http), where browsers give no camera. */
export const hasCamera = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

const SIDE = 1600;

export function LiveCamera({ onShot, onClose }: { onShot: (photo: File) => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const last = useRef({ t, toast, onClose });
  last.current = { t, toast, onClose };

  useEffect(() => {
    let gone = false;
    let stream: MediaStream | null = null;
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }).then(
      (s) => {
        if (gone) return s.getTracks().forEach((x) => x.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      },
      () => {
        if (gone) return;
        const c = last.current;
        c.toast(c.t('Caméra non disponible. Autorisez-la dans le navigateur, ou choisissez une photo.', 'Camera not available. Allow it in the browser, or choose a picture.'), 'err');
        c.onClose();
      },
    );
    return () => {
      gone = true;
      stream?.getTracks().forEach((x) => x.stop());
    };
  }, []);

  const shoot = async () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    setBusy(true);
    const scale = Math.min(1, SIDE / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
    c.width = 0; // frees its memory now
    setBusy(false);
    if (blob) onShot(new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
  };

  return (
    <div className="live-camera">
      <video ref={video} autoPlay playsInline muted aria-label={t('Caméra', 'Camera')} onLoadedMetadata={() => setReady(true)} />
      <div className="row" style={{ gap: 10 }}>
        <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={busy || !ready} onClick={shoot}><Camera size={20} /> {t('Photographier', 'Take it')}</button>
        <button type="button" className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>
      </div>
    </div>
  );
}
