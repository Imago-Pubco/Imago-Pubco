import { useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, FileText } from 'lucide-react';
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
