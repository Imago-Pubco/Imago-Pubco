import type { TextItem } from './slipText';

/**
 * The text of each page of a PDF, with positions, read in the browser (pdf.js, loaded only when needed).
 * A scan or a photo saved as PDF has no text: its pages come back empty.
 */
export async function pdfTextPages(file: Blob): Promise<TextItem[][]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 }).promise;
  const pages: TextItem[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items.flatMap((i) => ('str' in i && i.str.trim() ? [{ x: i.transform[4], y: i.transform[5], str: i.str, w: i.width }] : []));
    pages.push(markTicks(items, darkSquares(await page.getOperatorList(), pdfjs.OPS)));
  }
  await doc.destroy();
  return pages;
}

type Box = [number, number, number, number];

/** Small dark squares painted on the page: Word prints a ticked checkbox as a black square over the "☐". */
function darkSquares(list: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>): Box[] {
  const out: Box[] = [];
  let dark = false;
  for (let i = 0; i < list.fnArray.length; i++) {
    const f = list.fnArray[i];
    const a = list.argsArray[i] as unknown[];
    if (f === OPS.setFillRGBColor) {
      const c = a as unknown as number[] | Record<string, number>;
      const rgb = Array.isArray(c) ? c : [c[0], c[1], c[2]];
      dark = rgb.every((v) => (v > 1 ? v < 90 : v < 0.35));
    } else if (f === OPS.setFillGray) dark = Number(a[0]) < 0.35;
    else if (f === OPS.constructPath && dark && [OPS.fill, OPS.eoFill].includes(list.fnArray[i + 1])) {
      const mm = a[2] as number[] | undefined;
      if (!Array.isArray(mm) && !(mm && typeof mm === 'object')) continue;
      const [x0, y0, x1, y1] = [mm[0], mm[1], mm[2], mm[3]];
      const w = x1 - x0;
      const h = y1 - y0;
      if (w > 3 && w < 14 && h > 3 && h < 14) out.push([x0, y0, x1, y1]);
    }
  }
  return out;
}

/** "☐" under a dark square becomes "☒". */
function markTicks(items: TextItem[], boxes: Box[]): TextItem[] {
  if (!boxes.length) return items;
  return items.map((i) => {
    if (!i.str.includes('☐')) return i;
    const hit = boxes.some(([x0, y0, x1, y1]) => i.x + 2 > x0 - 3 && i.x + 2 < x1 + 3 && i.y + 3 > y0 - 3 && i.y + 3 < y1 + 3);
    return hit ? { ...i, str: i.str.replace('☐', '☒') } : i;
  });
}
