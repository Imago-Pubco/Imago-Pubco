/**
 * Who may open a stored file (GET /api/files/:id).
 *
 * A file has no owner of its own: it belongs to the records that carry its id. A person may open it when they may read at
 * least one of those records, by the same rules as the rest of the API. A file just uploaded, not saved on a record yet, can
 * be opened by the person who sent it.
 */
import * as db from './db.ts';

/** The collections whose records can carry a file id. Signature and Align images have their own routes. */
export const FILE_COLLECTIONS = [
  'sales.requests',
  'est.estimates',
  'est.items',
  'est.materials',
  'est.operations',
  'est.products',
  'est.productCatalog',
  'wo.orders',
  'acc.mailbox',
  'acc.pos',
  'acc.invoices',
] as const;

const UPLOAD_TTL = 24 * 3600_000;
const uploads = new Map<string, { userId: string; at: number }>();

/** Remembers who sent a file, until it is saved on a record. */
export function noteUpload(fileId: string, userId: string) {
  const t = Date.now();
  for (const [id, u] of uploads) if (t - u.at > UPLOAD_TTL) uploads.delete(id);
  uploads.set(fileId, { userId, at: t });
}

export async function mayOpenFile(fileId: string, userId: string, mayRead: (collection: string) => boolean): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(fileId)) return false;
  const u = uploads.get(fileId);
  if (u && u.userId === userId && Date.now() - u.at <= UPLOAD_TTL) return true;
  const readable = FILE_COLLECTIONS.filter(mayRead);
  if (!readable.length) return false;
  // The id between quotes, as a whole JSON value (strpos: no wildcard to escape).
  const r = await db.pool.query('select 1 from docs where collection = any($1::text[]) and strpos(data::text, $2) > 0 limit 1', [readable, `"${fileId}"`]);
  return r.rows.length > 0;
}
