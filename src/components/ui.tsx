import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, CheckCircle2, AlertTriangle, X, ShieldOff } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';

/* ---------------- Page header ---------------- */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {subtitle && <p className="muted" style={{ margin: '6px 0 0' }}>{subtitle}</p>}
      </div>
      {actions && <div className="row row-wrap">{actions}</div>}
    </div>
  );
}

/* ---------------- Modal ---------------- */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  large,
  wide,
  full,
  backLabel,
  headerActions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  large?: boolean;
  /** Near full-screen window for big editors (tabs, plans, price tables). */
  wide?: boolean;
  /** True full screen: the whole window, no margin (item editor, quote screens). */
  full?: boolean;
  /** With `full`: shows a red "back" button at the left of the title that closes the window. */
  backLabel?: string;
  /** Buttons shown in the header, at the right of the title. */
  headerActions?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Rendered at the top of the document: an animated page (filter/transform) would otherwise trap the fixed backdrop
  // inside the page, and the window could open off-screen on long pages.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className={`modal ${large ? 'modal-lg' : ''} ${wide || full ? 'modal-xl' : ''} ${full ? 'modal-full' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
          >
            <div className="card-head">
              {full && backLabel && (
                <button className="btn modal-back" onClick={onClose}>
                  <ArrowLeft size={16} /> {backLabel}
                </button>
              )}
              <h3>{title}</h3>
              {headerActions && <div className="modal-head-actions">{headerActions}</div>}
              <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="card-pad">{children}</div>
            {footer && <div className="modal-foot">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ---------------- Toasts ---------------- */
interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'err';
}
const ToastCtx = createContext<(text: string, kind?: 'ok' | 'err') => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-stack" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              className="toast"
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 40 }}
            >
              {t.kind === 'ok' ? (
                <CheckCircle2 size={18} color="var(--ok)" />
              ) : (
                <AlertTriangle size={18} color="var(--err)" />
              )}
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* ---------------- Permission guards ---------------- */
export function Can({ permission, children, fallback = null }: { permission: string; children: ReactNode; fallback?: ReactNode }) {
  const { can } = useAuth();
  return <>{can(permission) ? children : fallback}</>;
}

export function RequirePermission({ permission, children }: { /** With a list, any one of them. */ permission: string | string[]; children: ReactNode }) {
  const { can } = useAuth();
  const { t } = useI18n();
  if ([permission].flat().some(can)) return <>{children}</>;
  return (
    <div className="page">
      <div className="card empty">
        <ShieldOff size={40} />
        <h3>{t('Accès refusé', 'Access denied')}</h3>
        <p className="small">
          {t(
            "Vous n'avez pas la permission requise. Contactez un administrateur.",
            "You don't have the required permission. Contact an administrator.",
          )}
          <br />
          <span className="mono faint">{permission}</span>
        </p>
      </div>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      {children && <div className="small">{children}</div>}
    </div>
  );
}
