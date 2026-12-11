import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Send, Sparkles, XCircle } from 'lucide-react';
import { METAMORPHOSIS, type StageDef } from '@/components/Stages';
import { useCollection } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { estSettings, DEFAULT_EST_SETTINGS, materials } from './stores';
import { resolveSettings } from './defaults';
import { priceBreaks } from './pricing';
import type { Estimate, EstimateStatus, EstimatingSettings } from './types';

/** The 6 stages of an estimate: request -> processing (costing, review, approved) -> sent -> revision -> won | lost. */
export type EstStageKey = 'draft' | 'processing' | 'sent' | 'revision' | 'won' | 'lost';

export const EST_STAGES: (StageDef & { key: EstStageKey })[] = [
  { ...METAMORPHOSIS[0], key: 'draft', label: { fr: 'Demande', en: 'Request' } },
  { ...METAMORPHOSIS[1], key: 'processing', label: { fr: 'En traitement', en: 'In progress' } },
  { key: 'sent', icon: Send, label: { fr: 'Soumis', en: 'Submitted' } },
  { key: 'revision', icon: RotateCcw, label: { fr: 'Révision', en: 'Revision' } },
  { ...METAMORPHOSIS[3], key: 'won', label: { fr: 'Approuvé', en: 'Approved' } },
  { key: 'lost', icon: XCircle, label: { fr: 'Perdue', en: 'Lost' } },
];

/** Which of the 6 stages a status belongs to. */
export const estStageKey = (s: EstimateStatus): EstStageKey =>
  ({ draft: 'draft', costing: 'processing', review: 'processing', approved: 'processing', sent: 'sent', revision: 'revision', won: 'won', lost: 'lost' } as const)[s];

export const estStageIndex = (s: EstimateStatus): number => EST_STAGES.findIndex((x) => x.key === estStageKey(s));

export const EST_STATUS: Record<EstimateStatus, [L, string]> = {
  draft: [{ fr: 'Demande', en: 'Request' }, ''],
  costing: [{ fr: 'En traitement', en: 'In progress' }, 'badge-warn'],
  review: [{ fr: 'À réviser', en: 'To review' }, 'badge-accent'],
  approved: [{ fr: 'Prête à soumettre', en: 'Ready to submit' }, 'badge-info'],
  sent: [{ fr: 'Soumis', en: 'Submitted' }, 'badge-info'],
  revision: [{ fr: 'Révision', en: 'Revision' }, 'badge-warn'],
  won: [{ fr: 'Approuvé', en: 'Approved' }, 'badge-ok'],
  lost: [{ fr: 'Perdue', en: 'Lost' }, 'badge-err'],
};

/** Statuses in which the estimate content may still be changed (by estimating.edit). */
export const isEditable = (s: EstimateStatus) => s === 'draft' || s === 'costing' || s === 'review' || s === 'revision';

export function EstStatusBadge({ status }: { status: EstimateStatus }) {
  const { t } = useI18n();
  const [l, cls] = EST_STATUS[status];
  return <span className={`badge ${cls}`}>{t(l)}</span>;
}

/** Marks an estimate built automatically from a sales request (to be checked before approval). */
export function AutoBadge({ show }: { show?: boolean }) {
  const { t } = useI18n();
  if (!show) return null;
  return (
    <span
      className="badge badge-accent est-auto"
      title={t('Construite automatiquement à partir de la demande — à vérifier', 'Built automatically from the request — check before approving')}
    >
      <Sparkles size={11} /> Auto
    </span>
  );
}

export function useEstSettings(): EstimatingSettings {
  const [s, setS] = useState(() => resolveSettings(DEFAULT_EST_SETTINGS));
  useEffect(() => {
    const load = () => estSettings.get('settings').then((x) => setS(resolveSettings(x)));
    load();
    return estSettings.subscribe(load);
  }, []);
  return s;
}

/** Live price breaks for an estimate (provisional model). */
export function usePricing(e: Estimate | null) {
  const { rows: mats } = useCollection(materials);
  const settings = useEstSettings();
  return useMemo(() => {
    if (!e) return [];
    return priceBreaks(e.spec, e.quantities, e.marginPct, mats.find((m) => m.id === e.spec.materialId), settings);
  }, [e, mats, settings]);
}

/** Isometric preview of the box proportions (L × W × H). */
export function BoxPreview({ l, w, h, size = 240 }: { l: number; w: number; h: number; size?: number }) {
  const c = Math.cos(Math.PI / 6);
  const s = 0.5;
  const max = Math.max(l, w, h, 1);
  const k = 100 / max;
  const L = l * k,
    W = w * k,
    H = h * k;
  // Project a 3D point (x along L, y along W, z up) into 2D.
  const p = (x: number, y: number, z: number) => [(x - y) * c, (x + y) * s - z];
  const pts = {
    a: p(0, 0, H), b: p(L, 0, H), cc: p(L, W, H), d: p(0, W, H),
    e: p(L, 0, 0), f: p(L, W, 0), g: p(0, W, 0),
  };
  const all = Object.values(pts);
  const minX = Math.min(...all.map((q) => q[0])) - 24,
    maxX = Math.max(...all.map((q) => q[0])) + 24,
    minY = Math.min(...all.map((q) => q[1])) - 16,
    maxY = Math.max(...all.map((q) => q[1])) + 24;
  const poly = (...q: number[][]) => q.map((v) => v.join(',')).join(' ');
  const mid = (u: number[], v: number[]) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
  const mL = mid(pts.g, pts.f), mW = mid(pts.e, pts.f), mH = mid(pts.g, pts.d);
  return (
    <svg viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} width={size} height={size * 0.8} className="box-preview" aria-hidden="true">
      <polygon points={poly(pts.a, pts.b, pts.cc, pts.d)} className="bx-top" />
      <polygon points={poly(pts.b, pts.e, pts.f, pts.cc)} className="bx-right" />
      <polygon points={poly(pts.d, pts.cc, pts.f, pts.g)} className="bx-left" />
      <text x={mL[0] - 6} y={mL[1] + 18} className="bx-dim" textAnchor="middle">{`L ${l}`}</text>
      <text x={mW[0] + 10} y={mW[1] + 14} className="bx-dim">{`l ${w}`}</text>
      <text x={mH[0] - 10} y={mH[1]} className="bx-dim" textAnchor="end">{`H ${h}`}</text>
    </svg>
  );
}
