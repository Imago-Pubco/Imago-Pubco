/**
 * Puts back documents that a bulk replace or a delete removed (they are kept 90 days in the `docs_trash` table), or loads
 * documents from a JSON file (for example taken from a pg_dump backup). Never overwrites a document that exists now.
 *
 *   list     what is in the trash, newest first:   node --env-file=.env server/scripts/restore-docs.ts list [collection] [text]
 *   restore  one document, or all of a collection removed since a time:
 *            node --env-file=.env server/scripts/restore-docs.ts restore est.estimates <id>
 *            node --env-file=.env server/scripts/restore-docs.ts restore est.estimates --since "2026-12-22 08:00"
 *   file     documents from a JSON file (an array, or one document per line):
 *            node --env-file=.env server/scripts/restore-docs.ts file est.estimates zorah.json
 *
 * In Docker:  docker compose exec app node server/scripts/restore-docs.ts list est.estimates
 */
import fs from 'node:fs';
import { pool } from '../db.ts';

const [cmd, a, b, c] = process.argv.slice(2);
const label = (d: Record<string, unknown>) => [d.no, d.customer ?? d.name ?? d.title ?? d.project].filter(Boolean).join(' · ');

async function main() {
  if (cmd === 'list') {
    const r = await pool.query(
      `select collection, id, data, reason, deleted_at from docs_trash
       where ($1::text is null or collection = $1) and ($2::text is null or data::text ilike '%' || $2 || '%')
       order by deleted_at desc limit 200`,
      [a ?? null, b ?? null],
    );
    for (const x of r.rows) console.log(`${x.deleted_at.toISOString()}  ${x.reason.padEnd(10)} ${x.collection}  ${x.id}  ${label(x.data)}`);
    console.log(`${r.rowCount} document(s)`);
  } else if (cmd === 'restore' && a && b) {
    const since = b === '--since' ? c : undefined;
    if (b === '--since' && !c) throw new Error('--since needs a date and time');
    const r = await pool.query(
      `insert into docs (collection, id, data)
       select distinct on (id) collection, id, data from docs_trash
       where collection = $1 and ($2::text is null or id = $2) and ($3::timestamptz is null or deleted_at >= $3)
       order by id, deleted_at desc
       on conflict (collection, id) do nothing`,
      [a, since ? null : b, since ?? null],
    );
    console.log(`${r.rowCount} document(s) put back in ${a}. Reload the app.`);
  } else if (cmd === 'file' && a && b) {
    const text = fs.readFileSync(b, 'utf8').trim();
    const docs: Record<string, unknown>[] = text.startsWith('[') ? JSON.parse(text) : text.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    let n = 0;
    for (const d of docs) {
      if (typeof d.id !== 'string') throw new Error('a document has no id');
      const r = await pool.query('insert into docs (collection, id, data) values ($1, $2, $3) on conflict (collection, id) do nothing', [a, d.id, d]);
      n += r.rowCount ?? 0;
    }
    console.log(`${n} of ${docs.length} document(s) added to ${a}. Reload the app.`);
  } else {
    console.error('usage: restore-docs.ts list [collection] [text] | restore <collection> <id> | restore <collection> --since "<date time>" | file <collection> <file.json>');
    process.exitCode = 2;
  }
}
main().finally(() => pool.end());
