import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, FileText, Maximize2 } from 'lucide-react';
import { Modal } from '@/components/ui';
import { fileUrl } from '@/modules/sales/stores';
import { useI18n } from '@/i18n';

/** Folded / open state of a section, remembered on this computer (key = the section's id). */
export function useFold(id: string): [boolean, () => void] {
  const key = `imago:ui:est-fold:${id}`;
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(key) === '1');
  const toggle = () =>
    setCollapsed((c) => {
      localStorage.setItem(key, c ? '0' : '1');
      return !c;
    });
  return [collapsed, toggle];
}

/** The red triangle that hides or shows a section. */
export function FoldButton({ collapsed, onClick, controls, label }: { collapsed: boolean; onClick: () => void; controls: string; label: string }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="est-fold"
      aria-expanded={!collapsed}
      aria-controls={controls}
      aria-label={`${collapsed ? t('Afficher', 'Show') : t('Masquer', 'Hide')} ${label}`}
      title={collapsed ? t('Afficher', 'Show') : t('Masquer', 'Hide')}
      onClick={onClick}
    >
      {collapsed ? <ChevronRight size={22} strokeWidth={3} /> : <ChevronDown size={22} strokeWidth={3} />}
    </button>
  );
}

export function Section({ id, title, icon, badge, actions, children }: { id: string; title: string; icon: ReactNode; badge?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const [collapsed, toggle] = useFold(id);
  return (
    <section id={id} className="card est-section">
      <div className="card-head">
        <h3 className="row" style={{ gap: 8 }}>
          <FoldButton collapsed={collapsed} onClick={toggle} controls={`${id}-body`} label={title} />
          <span className="est-section-icon">{icon}</span>
          {title}
        </h3>
        <div className="row" style={{ gap: 8 }}>
          {badge}
          {actions}
        </div>
      </div>
      {/* Hidden, not removed: what is typed inside stays. */}
      <div className="card-pad" id={`${id}-body`} style={collapsed ? { display: 'none' } : undefined}>{children}</div>
    </section>
  );
}

export function EField({ label, span2, children, style }: { label: string; span2?: boolean; children: ReactNode; style?: CSSProperties }) {
  return (
    <label className={`field ${span2 ? 'span-2' : ''}`} style={style}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function SourceFiles({ ids, title }: { ids: string[]; title: string }) {
  if (!ids.length) return null;
  return (
    <div className="est-sources">
      {title && <div className="label" style={{ marginBottom: 8 }}>{title}</div>}
      <div className="src-grid">
        {ids.map((id) => (
          <SourceTile key={id} id={id} />
        ))}
      </div>
    </div>
  );
}

/** Images show as thumbnails; anything that does not render (PDFs, other documents) becomes a link. */
function SourceTile({ id }: { id: string }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const href = fileUrl(id);
  if (failed) {
    return (
      <a className="src-tile src-link" href={href} target="_blank" rel="noreferrer">
        <FileText size={22} />
        <span className="small">{t('Ouvrir le fichier', 'Open file')}</span>
      </a>
    );
  }
  return (
    <a className="src-tile" href={href} target="_blank" rel="noreferrer" aria-label={t('Ouvrir le fichier', 'Open file')}>
      <img src={href} alt="" loading="lazy" onError={() => setFailed(true)} />
    </a>
  );
}

const extOf = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '');

/** A browser address for the file: the server's route, or, for a file kept on this computer, a blob (PDF viewers refuse long data addresses). */
function useViewUrl(id: string, pdf: boolean): string {
  const raw = fileUrl(id);
  const [url, setUrl] = useState(pdf && raw.startsWith('data:') ? '' : raw);
  useEffect(() => {
    if (!(pdf && raw.startsWith('data:'))) { setUrl(raw); return; }
    let made = '';
    let gone = false;
    fetch(raw).then((r) => r.blob()).then((b) => {
      made = URL.createObjectURL(b);
      if (!gone) setUrl(made);
    }).catch(() => setUrl(raw));
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [raw, pdf]);
  return url;
}

/**
 * The file as a picture on the page: an image as it is, a PDF drawn by the browser (first page, fitted),
 * any other format (AI, EPS, DXF…) as a card that opens it.
 */
export function FilePreview({ id, name, height = 380 }: { id: string; name: string; height?: number }) {
  const { t } = useI18n();
  const ext = extOf(name);
  const isPdf = ext === 'pdf';
  const isImage = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext);
  const url = useViewUrl(id, isPdf);
  const [big, setBig] = useState(false);
  const view = (h: number | string) =>
    isPdf ? (
      url ? <iframe className="fp-frame" title={name} src={`${url}#toolbar=0&navpanes=0&view=Fit`} style={{ height: h }} /> : <div className="fp-wait" style={{ height: h }}>{t('Chargement…', 'Loading…')}</div>
    ) : isImage ? (
      <img className="fp-img" alt={name} src={url} style={{ maxHeight: h }} />
    ) : (
      <a className="fp-card" href={url} target="_blank" rel="noreferrer" style={{ height: h }}>
        <FileText size={34} />
        <strong>{name}</strong>
        <span className="small faint">{t(`Format .${ext || '?'} : l’aperçu n’est pas possible ici, cliquez pour ouvrir le fichier.`, `.${ext || '?'} file: no preview here, click to open it.`)}</span>
      </a>
    );
  return (
    <figure className="fp">
      <figcaption>
        <span className="fp-name" title={name}>{name}</span>
        {(isPdf || isImage) && (
          <>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" title={t('Agrandir', 'Enlarge')} aria-label={t('Agrandir', 'Enlarge')} onClick={() => setBig(true)}><Maximize2 size={15} /></button>
            <a className="btn btn-ghost btn-icon btn-sm" href={url} target="_blank" rel="noreferrer" title={t('Ouvrir dans un onglet', 'Open in a tab')} aria-label={t('Ouvrir dans un onglet', 'Open in a tab')}><ExternalLink size={15} /></a>
          </>
        )}
      </figcaption>
      <div className="fp-body">{view(height)}</div>
      {big && (
        <Modal open full onClose={() => setBig(false)} title={name}>
          <div className="fp-big">{view('calc(100vh - 150px)')}</div>
        </Modal>
      )}
    </figure>
  );
}
