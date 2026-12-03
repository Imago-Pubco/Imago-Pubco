import { useState, type CSSProperties, type ReactNode } from 'react';
import { FileText } from 'lucide-react';
import { fileUrl } from '@/modules/sales/stores';
import { useI18n } from '@/i18n';

export function Section({ id, title, icon, badge, actions, children }: { id: string; title: string; icon: ReactNode; badge?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="card est-section">
      <div className="card-head">
        <h3 className="row" style={{ gap: 8 }}>
          <span className="est-section-icon">{icon}</span>
          {title}
        </h3>
        <div className="row" style={{ gap: 8 }}>
          {badge}
          {actions}
        </div>
      </div>
      <div className="card-pad">{children}</div>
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
