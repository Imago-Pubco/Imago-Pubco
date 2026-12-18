/**
 * A spinning indicator shown whenever the app waits for the server.
 *
 * Every request to the app's own server (the Imago API, Business Central through it, the dev BC proxy) goes
 * through window.fetch: it is wrapped once here to count the requests in flight. The indicator appears only when
 * one lasts longer than SHOW_AFTER_MS, so quick saves and background polls do not make it flicker, and stays at
 * least MIN_VISIBLE_MS once shown.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n } from '@/i18n';

const SHOW_AFTER_MS = 300;
const MIN_VISIBLE_MS = 400;

let inFlight = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

/** Requests to the app's own server only (relative URLs or this origin); never third-party ones. */
function isOwnServer(input: RequestInfo | URL): boolean {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

declare global {
  interface Window {
    __imagoBusyFetch?: boolean;
  }
}

if (typeof window !== 'undefined' && !window.__imagoBusyFetch) {
  window.__imagoBusyFetch = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isOwnServer(input)) return original(input, init);
    inFlight += 1;
    emit();
    const done = () => {
      inFlight = Math.max(0, inFlight - 1);
      emit();
    };
    // Counted until the response headers arrive (or it fails): the body of a JSON answer follows at once.
    return original(input, init).then(
      (res) => {
        done();
        return res;
      },
      (err: unknown) => {
        done();
        throw err;
      },
    );
  };
}

/** Shows the indicator while any other wait runs (work that does not go through fetch). */
export function trackBusy<T>(work: Promise<T>): Promise<T> {
  inFlight += 1;
  emit();
  return work.finally(() => {
    inFlight = Math.max(0, inFlight - 1);
    emit();
  });
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** True while at least one request to the server is in flight. */
export function useServerBusy(): boolean {
  return useSyncExternalStore(subscribe, () => inFlight > 0);
}

/** The spinner itself (in the top bar): appears after a short wait, never flickers. */
export function BusyIndicator() {
  const { t } = useI18n();
  const busy = useServerBusy();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (busy && !shown) {
      const id = window.setTimeout(() => setShown(true), SHOW_AFTER_MS);
      return () => window.clearTimeout(id);
    }
    if (!busy && shown) {
      const id = window.setTimeout(() => setShown(false), MIN_VISIBLE_MS);
      return () => window.clearTimeout(id);
    }
  }, [busy, shown]);

  const label = t('Chargement en cours…', 'Loading…');
  return (
    <span className={`busy-indicator${shown ? ' is-on' : ''}`} role="status" aria-live="polite" aria-hidden={!shown} title={shown ? label : undefined}>
      {shown && (
        <>
          <Loader2 size={16} className="spin" aria-hidden="true" />
          <span className="busy-indicator-text">{label}</span>
        </>
      )}
    </span>
  );
}
