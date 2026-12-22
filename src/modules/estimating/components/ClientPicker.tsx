import { useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { Loader2 } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import { estClients } from '../stores';
import type { EstClient } from '../types';
import { importBcClient, useBcCustomerSearch } from '../bcClients';

/**
 * Client search used by the quote ("Vendu à", "Facturé à") and by Projet's new file: the clients saved in Imago first,
 * then the Business Central customers (read only). Picking a BC customer saves it as an Imago client with its address,
 * contacts and terms, so everything that reads the client reads it from there.
 */
export function ClientPicker({
  value,
  selectedId,
  editable,
  placeholder,
  ariaLabel,
  inputRef,
  className = 'qh-input qh-name',
  autoFocus,
  onText,
  onPick,
  footer,
}: {
  value: string;
  selectedId?: string;
  editable: boolean;
  placeholder: string;
  ariaLabel: string;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
  autoFocus?: boolean;
  onText: (v: string) => void;
  onPick: (c: EstClient) => void;
  /** Shown at the bottom of the list (the "not in the list" block of the quote). */
  footer?: (close: () => void) => ReactNode;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { rows: all } = useCollection(estClients);
  const clients = useMemo(() => all.filter((c) => !c.archived), [all]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const blurTimer = useRef<number | undefined>(undefined);
  const q = value.trim().toLowerCase();
  const matches = useMemo(
    () => (q ? clients.filter((c) => [c.name, c.dynamicsNo ?? ''].some((v) => v.toLowerCase().includes(q))) : [...clients]).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8),
    [clients, q],
  );
  const bc = useBcCustomerSearch(value, open && editable && !selectedId, clients);
  const foot = footer?.(() => setOpen(false));
  const hasMenu = open && editable && (matches.length > 0 || bc.rows.length > 0 || bc.loading || !!foot);

  const pickBc = async (row: (typeof bc.rows)[number]) => {
    if (busy) return;
    setBusy(row.number);
    try {
      onPick(await importBcClient(row, clients));
      setOpen(false);
    } catch {
      toast(t('Impossible d’enregistrer ce client.', 'Could not save this client.'), 'err');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="client-combo" style={{ position: 'relative' }}>
      <input
        ref={inputRef}
        className={className}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        onChange={(e) => {
          onText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          window.clearTimeout(blurTimer.current);
          setOpen(true);
        }}
        onBlur={() => {
          blurTimer.current = window.setTimeout(() => setOpen(false), 150);
        }}
        autoComplete="off"
        role="combobox"
        aria-expanded={hasMenu}
        aria-autocomplete="list"
      />
      {hasMenu && (
        <div className="client-menu" role="listbox">
          {matches.map((c) => (
            <button key={c.id} type="button" role="option" aria-selected={c.id === selectedId} className="client-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(c); setOpen(false); }}>
              <strong>{c.name}</strong>
              <span className="faint small">{[c.dynamicsNo, [c.city, c.province].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || t('Aucune adresse', 'No address')}</span>
            </button>
          ))}
          {(bc.rows.length > 0 || bc.loading) && (
            <div className="client-group">
              {t('Business Central', 'Business Central')}
              {bc.loading && <Loader2 size={12} className="spin" aria-label={t('Recherche…', 'Searching…')} />}
            </div>
          )}
          {bc.rows.map((r) => {
            const blocked = r.blocked.toLowerCase() === 'all';
            return (
              <button key={r.number} type="button" role="option" aria-selected={false} className="client-opt" disabled={blocked || !!busy} onMouseDown={(e) => e.preventDefault()} onClick={() => void pickBc(r)}>
                <strong>{r.name}</strong>
                <span className="faint small">
                  {busy === r.number ? t('Lecture de la fiche…', 'Reading the card…') : [r.number, [r.city, r.province].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
                  {blocked && ` · ${t('Bloqué', 'Blocked')}`}
                </span>
              </button>
            );
          })}
          {foot}
        </div>
      )}
    </div>
  );
}
