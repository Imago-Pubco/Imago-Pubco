/** A small Excel (.xlsx) and CSV reader: every sheet as rows of text. No dependency; also runs in the tests. */

export interface Sheet {
  name: string;
  rows: string[][];
}

/** A file larger than this once unpacked is refused rather than freezing the page. */
const MAX_BYTES = 60_000_000;

async function unzip(buf: ArrayBuffer): Promise<(name: string) => Promise<string>> {
  const v = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  const files = new Map<string, { at: number; size: number; method: number }>();
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const len = v.getUint16(p + 28, true);
    files.set(new TextDecoder().decode(new Uint8Array(buf, p + 46, len)), { at: v.getUint32(p + 42, true), size: v.getUint32(p + 20, true), method: v.getUint16(p + 10, true) });
    p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  let total = 0;
  return async (name) => {
    const f = files.get(name);
    if (!f) return '';
    const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const raw = new Uint8Array(buf, from, f.size);
    if (f.method === 0) return new TextDecoder().decode(raw);
    const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const dec = new TextDecoder();
    let out = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return out + dec.decode();
      total += value.byteLength;
      if (total > MAX_BYTES) throw new Error('too large');
      out += dec.decode(value, { stream: true });
    }
  };
}

const unescape = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name] ?? m));
/** Text of a cell or shared string: its runs, without the phonetic hints. */
const textOf = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescape(m[1])).join('');
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? '';

/** "AB12" -> 27 */
function columnOf(ref: string): number {
  let n = 0;
  for (const c of ref) {
    const k = c.charCodeAt(0) - 64;
    if (k < 1 || k > 26) break;
    n = n * 26 + k;
  }
  return n - 1;
}

export async function readXlsx(buf: ArrayBuffer): Promise<Sheet[]> {
  const get = await unzip(buf);
  const book = await get('xl/workbook.xml');
  if (!book) throw new Error('not a workbook');
  const rels = new Map([...(await get('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s([^>]*?)\/?>/g)].map((m) => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? ''));
  const out: Sheet[] = [];
  for (const [, tag] of book.matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    if (attr(tag, 'state')) continue; // hidden
    const target = rels.get(attr(tag, 'r:id')) ?? '';
    const xml = await get(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const rows: string[][] = [];
    for (const [, rowTag, body] of xml.matchAll(/<row\s([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row: string[] = [];
      for (const [, cellTag, inner = ''] of (body ?? '').matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = attr(cellTag, 't');
        const raw = unescape(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '');
        const text = type === 's' ? (shared[Number(raw)] ?? '') : type === 'inlineStr' ? textOf(inner) : type === 'e' ? '' : type || !raw ? raw : String(Number(raw)); // 12.300000000000001 stays as Excel stored it
        const at = columnOf(attr(cellTag, 'r'));
        row[at < 0 ? row.length : at] = text.replace(/\s+/g, ' ').trim();
      }
      rows[Number(attr(rowTag, 'r') || rows.length + 1) - 1] = Array.from(row, (c) => c ?? '');
    }
    out.push({ name: unescape(attr(tag, 'name')), rows: Array.from(rows, (r) => r ?? []) });
  }
  return out;
}

export function readCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i <= src.length; i++) {
    const c = src[i];
    if (quoted && c !== undefined) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') cell += src[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep || c === '\n' || c === undefined) {
      row.push(cell.replace(/\s+/g, ' ').trim());
      cell = '';
      if (c !== sep) {
        if (c === '\n' || row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else cell += c;
  }
  return rows;
}

export async function readTable(file: File): Promise<Sheet[]> {
  const buf = await file.arrayBuffer();
  if (new Uint8Array(buf.slice(0, 2)).join() === '80,75') return readXlsx(buf);
  if (/\.xls$/i.test(file.name)) throw new Error('old xls');
  const utf8 = new TextDecoder().decode(buf);
  // Excel's own "CSV" is in the Windows alphabet: accents would be lost read as UTF-8.
  return [{ name: file.name, rows: readCsv(utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buf) : utf8) }];
}
