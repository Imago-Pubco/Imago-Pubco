/** Why a quote was lost. Short on purpose (9 choices) so that people really fill it in, and so that the statistics stay useful. */
import type { L } from '@/i18n';

export interface LostReason {
  key: string;
  label: L;
}

export const LOST_REASONS: LostReason[] = [
  { key: 'price', label: { fr: 'Prix trop élevé', en: 'Price too high' } },
  { key: 'lead_time', label: { fr: 'Délai de livraison trop long', en: 'Lead time too long' } },
  { key: 'competitor', label: { fr: 'Choisi un concurrent', en: 'Chose a competitor' } },
  { key: 'cancelled', label: { fr: 'Projet annulé / reporté', en: 'Project cancelled / postponed' } },
  { key: 'budget', label: { fr: 'Budget non disponible', en: 'Budget not available' } },
  { key: 'min_qty', label: { fr: 'Quantité minimum trop élevée', en: 'Minimum quantity too high' } },
  { key: 'specs', label: { fr: 'Spécifications non respectées (on ne pouvait pas faire ce qu’il voulait)', en: 'Specs not met (we could not make what they wanted)' } },
  { key: 'no_answer', label: { fr: 'Aucune réponse du client', en: 'No answer from the client' } },
  { key: 'other', label: { fr: 'Autre', en: 'Other' } },
];

export const lostLabel = (key: string): L => LOST_REASONS.find((r) => r.key === key)?.label ?? { fr: key, en: key };

/** What is kept on an estimate that was lost. */
export interface LostInfo {
  /** Keys of LOST_REASONS (one or more). */
  reasons: string[];
  /** Required when `other` is ticked. */
  other?: string;
  /** Who we lost against (optional, when `competitor` is ticked). */
  competitor?: string;
  /** What the competitor charged (optional): shows by how much we were too expensive. */
  competitorPrice?: number;
  note?: string;
  at: string;
  userId: string;
}
