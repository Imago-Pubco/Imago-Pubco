/**
 * The assistant's search across Imago: the pages a person can open, and every record they may read.
 * With the server the records are searched there (same read rules as the rest of the API); with `npm run dev`
 * the browser's own demo data is searched.
 */
import { API_MODE, api, collection } from '@/data/db';
import { canAccessModule, flatNav, modules } from '@/modules/registry';
import { SEARCH_SOURCES, norm, queryWords, scoreRecord, type Rec, type SearchHit } from './searchSources';

export type { SearchHit };

const PAGE_KIND = { fr: 'Page', en: 'Page' };

type Names = Record<string, { fr: string; en: string }>;

/** Imago's pages (each module and each of its menu entries) the person can open, matched on their names; shown with the sidebar's names (e.g. CRM, Achats), found by those and by the module's own. */
function searchPages(words: string[], can: (p: string) => boolean, lang: 'fr' | 'en', names: Names): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const m of modules) {
    if (!canAccessModule(m, can)) continue;
    const name = names[m.id] ?? m.name;
    const moduleText = norm(`${name.fr} ${name.en} ${m.name.fr} ${m.name.en} ${m.tagline.fr} ${m.tagline.en}`);
    const entries = [{ path: '', label: name, permission: undefined as string | undefined }, ...flatNav(m.nav)];
    for (const n of entries) {
      if (n.permission && !can(n.permission)) continue;
      const label = norm(`${n.label.fr} ${n.label.en}`);
      const hay = `${label} ${moduleText}`;
      if (!words.every((w) => hay.includes(w))) continue;
      const score = 2 + words.filter((w) => label.includes(w)).length * 4;
      const url = n.path ? `${m.path}/${n.path}` : m.path;
      hits.push({ kind: PAGE_KIND, title: n.path ? `${name[lang]} › ${n.label[lang]}` : name[lang], sub: m.tagline[lang], url, score });
    }
  }
  // One entry per address.
  return [...new Map(hits.map((h) => [h.url, h])).values()];
}

/** Records in the browser's demo data (no server). */
async function searchLocal(words: string[]): Promise<SearchHit[]> {
  const out: SearchHit[] = [];
  for (const src of SEARCH_SOURCES) {
    let rows: Rec[] = [];
    try {
      rows = (await collection<{ id: string }>(src.collection).list()) as unknown as Rec[];
    } catch {
      continue; // not in the demo data
    }
    for (const d of rows) {
      const hit = scoreRecord(src, d, words);
      if (hit) out.push(hit);
    }
  }
  return out;
}

export interface SearchResult {
  words: string[];
  pages: SearchHit[];
  records: SearchHit[];
}

export async function searchImago(q: string, can: (p: string) => boolean, lang: 'fr' | 'en', names: Names = {}): Promise<SearchResult> {
  const words = queryWords(q).slice(0, 6);
  if (!words.length) return { words, pages: [], records: [] };
  const pages = searchPages(words, can, lang, names)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  let records: SearchHit[] = [];
  try {
    records = API_MODE ? (await api<{ hits: SearchHit[] }>(`/search?q=${encodeURIComponent(q)}`)).hits : (await searchLocal(words)).sort((a, b) => b.score - a.score).slice(0, 30);
  } catch {
    records = [];
  }
  return { words, pages, records };
}
