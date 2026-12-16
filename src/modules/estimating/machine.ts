import type { OperationDef } from './types';

/**
 * Machine an operation runs on: the one typed on its sheet, else the equipment named in its notes ("Équipement : Eve",
 * as written by the shop's equipment file). Empty when the operation is not tied to a machine.
 */
export function machineOf(op: Pick<OperationDef, 'machine' | 'notes'>): string {
  const own = op.machine?.trim();
  if (own) return own;
  const m = /^\s*(?:Équipement|Equipement|Equipment)\s*:\s*(.+)$/im.exec(op.notes ?? '');
  if (!m) return '';
  // "Trotec Speedy 400 • unité à valider": what follows the bullet is a remark about the capacity, not the machine
  return m[1].split('•')[0].trim();
}
