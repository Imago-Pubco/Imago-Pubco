/**
 * PostgreSQL storage. Every Imago collection is stored as JSON documents in one table,
 * which mirrors the front end's `Collection<T>` contract (list/get/insert/update/remove).
 * Connection settings come from the standard PG* variables (PGHOST, PGUSER, PGPASSWORD, PGDATABASE).
 */
import pg from 'pg';

export const pool = new pg.Pool({ max: 10 });

export type Doc = { id: string };

export async function migrate() {
  await pool.query(`
    create table if not exists docs (
      collection text not null,
      id text not null,
      seq bigserial,
      data jsonb not null,
      updated_at timestamptz not null default now(),
      primary key (collection, id)
    );
    create index if not exists docs_collection_seq on docs (collection, seq);

    create table if not exists sessions (
      id text primary key,
      user_id text not null,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      ip text,
      user_agent text
    );
    create index if not exists sessions_user on sessions (user_id);
    -- "View as" sessions: who is really behind them, and the session to go back to.
    alter table sessions add column if not exists impersonator_id text;
    alter table sessions add column if not exists parent_sid text;

    create table if not exists files (
      id text primary key,
      name text not null,
      content_type text not null,
      data bytea not null,
      created_at timestamptz not null default now()
    );

    create table if not exists meta (
      key text primary key,
      value jsonb not null
    );

    -- A customer's page finds its records by account, client, request or BC number.
    create index if not exists docs_account on docs ((data->>'accountId')) where data->>'accountId' is not null;
    create index if not exists docs_client on docs ((data->>'clientId')) where data->>'clientId' is not null;
    create index if not exists docs_request on docs ((data->>'requestId')) where data->>'requestId' is not null;
    create index if not exists docs_estimate on docs ((data->>'estimateId')) where data->>'estimateId' is not null;
    -- One live recommendation per rule and subject, whatever runs at the same time.
    create unique index if not exists docs_recommendation_live on docs ((data->>'key'))
      where collection = 'crm.recommendations' and data->>'status' in ('open', 'accepted', 'postponed');
    -- One open automatic task per rule and subject; one activity list per customer.
    create unique index if not exists docs_task_live on docs ((data->'auto'->>'key'))
      where collection = 'pm.tasks' and data->'auto'->>'key' is not null and data->>'status' <> 'done';
    -- A Microsoft account, an employee record and a salesperson code each belong to one Imago user.
    create unique index if not exists docs_identity_ms on docs ((data->'microsoft'->>'tenantId'), (data->'microsoft'->>'objectId'))
      where collection = 'core.identities' and data->'microsoft'->>'objectId' is not null;
    create unique index if not exists docs_identity_employee on docs ((data->>'employeeId')) where collection = 'core.identities' and data->>'employeeId' is not null;
    create unique index if not exists docs_identity_rep on docs ((data->>'salesCode')) where collection = 'core.identities' and coalesce(data->>'salesCode', '') <> '';
    -- One open task per e-mail and mailbox, whoever clicks first.
    create unique index if not exists docs_task_email on docs ((data->'email'->>'key'))
      where collection = 'pm.tasks' and data->'email'->>'key' is not null and data->>'status' <> 'done';
    create index if not exists docs_notice_user on docs ((data->>'userId')) where collection = 'tasks.notices';
    create index if not exists docs_dynamics_no on docs ((data->>'dynamicsNo')) where data->>'dynamicsNo' is not null;
    -- What a bulk replace or a delete removed, kept 90 days so it can be put back (see README, "Restore deleted documents").
    create table if not exists docs_trash (
      collection text not null,
      id text not null,
      data jsonb not null,
      reason text not null,
      deleted_at timestamptz not null default now()
    );
    create index if not exists docs_trash_at on docs_trash (deleted_at);
    create index if not exists docs_trash_collection on docs_trash (collection, deleted_at);
  `);
  try {
    // One BC number, one active account.
    await pool.query(`create unique index if not exists ${BC_NUMBER_INDEX} on docs ((data->>'dynamicsNo'))
      where collection = 'est.clients' and data->>'dynamicsNo' <> '' and coalesce(data->>'archived', '') <> 'true'`);
  } catch (e) {
    // Two saved clients already share a number: the server still starts, and account writes check the number themselves.
    if ((e as { code?: string }).code !== '23505') throw e;
    console.warn('[db] some clients share a Business Central number; merge them, then restart to enforce one account per number');
  }
  await pool.query("delete from docs_trash where deleted_at < now() - interval '90 days'");
}

export const BC_NUMBER_INDEX = 'docs_account_bc_number';

export async function listDocs<T = Doc>(collection: string): Promise<T[]> {
  const r = await pool.query('select data from docs where collection = $1 order by seq', [collection]);
  return r.rows.map((row) => row.data as T);
}

export async function getDoc<T = Doc>(collection: string, id: string): Promise<T | undefined> {
  const r = await pool.query('select data from docs where collection = $1 and id = $2', [collection, id]);
  return r.rows[0]?.data as T | undefined;
}

/** Several documents by id, in one read. */
export async function getDocs<T = Doc>(collection: string, ids: string[]): Promise<T[]> {
  if (!ids.length) return [];
  const r = await pool.query('select data from docs where collection = $1 and id = any($2::text[])', [collection, ids]);
  return r.rows.map((row) => row.data as T);
}

/** Inserts what is not there yet (same id, or refused by a unique index); returns what was really added. */
export async function insertNew<T extends Doc>(collection: string, docs: T[]): Promise<T[]> {
  if (!docs.length) return [];
  const r = await pool.query(
    'insert into docs (collection, id, data) select $1, x->>\'id\', x from jsonb_array_elements($2::jsonb) x on conflict do nothing returning data',
    [collection, JSON.stringify(docs)],
  );
  return r.rows.map((row) => row.data as T);
}

export async function insertDoc<T extends Doc>(collection: string, doc: T): Promise<T> {
  await pool.query('insert into docs (collection, id, data) values ($1, $2, $3)', [collection, doc.id, doc]);
  return doc;
}

/** Shallow-merge `patch` into an existing document (same semantics as the browser backend). */
export async function updateDoc<T extends Doc>(collection: string, id: string, patch: Partial<T>): Promise<T | undefined> {
  const r = await pool.query(
    `update docs set data = data || $3::jsonb, updated_at = now()
     where collection = $1 and id = $2 returning data`,
    [collection, id, { ...patch, id }],
  );
  return r.rows[0]?.data as T | undefined;
}

/** Collections that are copies of another system (Business Central, HubSpot) and are fetched again: not worth keeping a trash of. */
const NO_TRASH = (collection: string) => collection.startsWith('bc.') || collection === 'hubspotLeads' || collection === 'sessions';

export async function removeDoc(collection: string, id: string): Promise<void> {
  if (!NO_TRASH(collection)) {
    await pool.query("insert into docs_trash (collection, id, data, reason) select collection, id, data, 'delete' from docs where collection = $1 and id = $2", [collection, id]);
  }
  await pool.query('delete from docs where collection = $1 and id = $2', [collection, id]);
}

export async function replaceAll<T extends Doc>(collection: string, rows: T[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    if (!NO_TRASH(collection)) {
      await client.query("insert into docs_trash (collection, id, data, reason) select collection, id, data, 'replaceAll' from docs where collection = $1", [collection]);
    }
    await client.query('delete from docs where collection = $1', [collection]);
    for (const row of rows) {
      await client.query('insert into docs (collection, id, data) values ($1, $2, $3)', [collection, row.id, row]);
    }
    await client.query('commit');
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}

export async function countDocs(collection: string): Promise<number> {
  const r = await pool.query('select count(*)::int as n from docs where collection = $1', [collection]);
  return r.rows[0].n as number;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const r = await pool.query('select value from meta where key = $1', [key]);
  return r.rows[0]?.value as T | undefined;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await pool.query(
    'insert into meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value',
    [key, JSON.stringify(value)],
  );
}

export async function saveFile(id: string, name: string, contentType: string, data: Buffer) {
  await pool.query(
    'insert into files (id, name, content_type, data) values ($1, $2, $3, $4) on conflict (id) do nothing',
    [id, name, contentType, data],
  );
}

export async function getFile(id: string) {
  const r = await pool.query('select name, content_type, data from files where id = $1', [id]);
  const row = r.rows[0];
  return row ? { name: row.name as string, contentType: row.content_type as string, data: row.data as Buffer } : undefined;
}
