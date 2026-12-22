import type { L } from '@/i18n';
import type { ShipmentStatus } from './types';

export const SHIPMENT_STATUS: Record<ShipmentStatus, [L, string]> = {
  planned: [{ fr: 'Prévue', en: 'Planned' }, 'badge-info'],
  shipped: [{ fr: 'Expédiée', en: 'Shipped' }, 'badge-warn'],
  delivered: [{ fr: 'Livrée', en: 'Delivered' }, 'badge-ok'],
  cancelled: [{ fr: 'Annulée', en: 'Cancelled' }, 'badge-err'],
};
