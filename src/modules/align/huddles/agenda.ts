/**
 * Agenda times: a line of the agenda (a heading, a paragraph or a list line) that ends with a duration,
 * e.g. "Révision du plan d'action ........ 20 minutes", is an agenda item with that allotted time.
 */

export interface AgendaItem {
  title: string;
  minutes: number;
}

// Leaders (dots, dashes, spaces) then "20 min", "20 minutes", "20mn", "20 m".
const TIME = /^([\s\S]*?)[\s.…·_\-–—:]*\b(\d{1,3})\s*(?:minutes?|min|mn|m)\.?\s*$/i;
const LINES = 'h1, h2, h3, p';

function parseLine(text: string): AgendaItem | null {
  const m = TIME.exec(text.replace(/\u00a0/g, ' ').trim());
  if (!m) return null;
  const title = m[1].replace(/[\s.…·_\-–—:]+$/, '').trim();
  const minutes = Number(m[2]);
  return title && minutes > 0 ? { title, minutes } : null;
}

/** Elements that are agenda lines (a paragraph inside a heading-less list item counts too). */
function lineElements(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(LINES)].filter((el) => !el.closest('td, th') && !el.querySelector(LINES));
}

export function parseAgenda(cleanHtml: string): AgendaItem[] {
  if (!cleanHtml) return [];
  const doc = new DOMParser().parseFromString(`<div>${cleanHtml}</div>`, 'text/html');
  return lineElements(doc.body).map((el) => parseLine(el.textContent ?? '')).filter((x): x is AgendaItem => !!x);
}

/**
 * The agenda as shown: on each timed line the leaders and the duration are taken out of the text and shown as a
 * time chip on the right (the line's own formatting is kept). Input is already cleaned HTML; nothing is added
 * but a class and an escaped chip.
 */
export function decorateAgenda(cleanHtml: string): string {
  if (!cleanHtml) return cleanHtml;
  const doc = new DOMParser().parseFromString(`<div>${cleanHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;
  let n = 0;
  for (const el of lineElements(root)) {
    const full = el.textContent ?? '';
    const item = parseLine(full);
    if (!item) continue;
    // Remove the trailing leaders + duration from the text nodes, from the end.
    const norm = full.replace(/\u00a0/g, ' ');
    let cut = full.length - (norm.indexOf(item.title) + item.title.length);
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    for (let i = texts.length - 1; i >= 0 && cut > 0; i--) {
      const t = texts[i];
      const take = Math.min(cut, t.data.length);
      t.data = t.data.slice(0, t.data.length - take);
      cut -= take;
    }
    n += 1;
    const title = doc.createElement('span');
    title.className = 'agenda-line-title';
    while (el.firstChild) title.appendChild(el.firstChild);
    const chip = doc.createElement('span');
    chip.className = 'agenda-line-time';
    chip.textContent = `${item.minutes} min`;
    el.classList.add('agenda-line');
    el.setAttribute('data-agenda', String(n - 1));
    el.append(title, chip);
  }
  return root.innerHTML;
}

export const fmtClock = (ms: number) => {
  const s = Math.floor(Math.abs(ms) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Each "Titre 1" with what follows it (up to the next Titre 1) becomes a section that opens and closes
 * (<details>): the heading stays visible, its bullets show on demand. Text before the first heading stays as is;
 * a heading with nothing under it stays a plain heading. Input is already cleaned HTML.
 */
export function sectionAgenda(cleanHtml: string): string {
  if (!cleanHtml) return cleanHtml;
  const doc = new DOMParser().parseFromString(`<div>${cleanHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;
  const out = doc.createElement('div');
  let body: HTMLElement | null = null;
  for (const node of [...root.childNodes]) {
    if (node.nodeType === 1 && (node as Element).tagName === 'H1') {
      const details = doc.createElement('details');
      details.className = 'agenda-section';
      const summary = doc.createElement('summary');
      const chev = doc.createElement('span');
      chev.className = 'agenda-chev';
      chev.setAttribute('aria-hidden', 'true');
      summary.append(chev, node);
      body = doc.createElement('div');
      body.className = 'agenda-section-body';
      details.append(summary, body);
      out.append(details);
    } else if (body) body.append(node);
    else out.append(node);
  }
  // A section with nothing visible under it: back to a plain heading.
  for (const d of [...out.querySelectorAll<HTMLElement>('details.agenda-section')]) {
    const b = d.querySelector('.agenda-section-body')!;
    if (!b.textContent?.trim() && !b.querySelector('img, table, hr')) d.replaceWith(d.querySelector('h1')!);
  }
  return out.innerHTML;
}

/** One section of the agenda as entered: a main line with its allotted time, and detail lines under it. */
export interface AgendaDetail {
  text: string;
  /** User id of the person responsible, or null. */
  owner: string | null;
}

export interface AgendaSection {
  title: string;
  minutes: number;
  details: AgendaDetail[];
}

/** Own text of a list item (without its sub-lists). */
function ownText(li: Element): string {
  let s = '';
  for (const n of li.childNodes) {
    if (n.nodeType === 1 && /^(UL|OL)$/.test((n as Element).tagName)) continue;
    s += n.textContent ?? '';
  }
  return s.replace(/\u00a0/g, ' ').trim();
}

/**
 * Sections from a stored agenda (HTML): each Titre 1 — or any line that ends with a duration — starts a section;
 * the other lines (bullets, paragraphs) are its details. Formatting inside lines is not kept.
 */
export function parseSections(cleanHtml: string): AgendaSection[] {
  if (!cleanHtml) return [];
  const doc = new DOMParser().parseFromString(`<div>${cleanHtml}</div>`, 'text/html');
  const out: AgendaSection[] = [];
  const add = (text: string, heading: boolean, owner: string | null = null) => {
    const t = text.replace(/\u00a0/g, ' ').trim();
    if (!t) return;
    const timed = parseLine(t);
    if (heading || timed) out.push(timed ? { title: timed.title, minutes: timed.minutes, details: [] } : { title: t, minutes: 0, details: [] });
    else {
      if (!out.length) out.push({ title: '', minutes: 0, details: [] });
      out[out.length - 1].details.push({ text: t, owner });
    }
  };
  const walk = (el: Element) => {
    if (/^(UL|OL)$/.test(el.tagName)) {
      for (const li of el.children) {
        if (li.tagName !== 'LI') continue;
        add(ownText(li), false, li.getAttribute('data-owner') || null);
        for (const sub of li.children) if (/^(UL|OL)$/.test(sub.tagName)) walk(sub);
      }
    } else if (el.tagName === 'H1') add(el.textContent ?? '', true);
    else if (/^(P|H2|H3|BLOCKQUOTE|PRE|DIV)$/.test(el.tagName)) add(el.textContent ?? '', false);
  };
  for (const el of (doc.body.firstElementChild as HTMLElement).children) walk(el);
  return out;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The agenda as stored: a Titre 1 per section ("Title ........ 20 minutes") and its details as bullets. */
export function serializeSections(sections: AgendaSection[]): string {
  return sections
    .map((s) => ({ ...s, title: s.title.trim(), details: s.details.map((d) => ({ ...d, text: d.text.trim() })).filter((d) => d.text) }))
    .filter((s) => s.title || s.details.length)
    .map((s) => {
      const head = s.title ? `<h1>${esc(s.title)}${s.minutes > 0 ? ` ........ ${s.minutes} minutes` : ''}</h1>` : '';
      const body = s.details.length ? `<ul>${s.details.map((d) => `<li${d.owner ? ` data-owner="${esc(d.owner).replace(/"/g, '&quot;')}"` : ''}><p>${esc(d.text)}</p></li>`).join('')}</ul>` : '';
      return head + body;
    })
    .join('');
}

/**
 * Shown agenda: each detail line with a person responsible gets that person's name as a chip on the right.
 * Input is cleaned HTML; the name is added as escaped text.
 */
export function ownersAgenda(cleanHtml: string, nameOf: (id: string) => string | null, hrefFor?: (id: string) => string): string {
  if (!cleanHtml || !cleanHtml.includes('data-owner')) return cleanHtml;
  const doc = new DOMParser().parseFromString(`<div>${cleanHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;
  for (const li of root.querySelectorAll('li[data-owner]')) {
    const owner = li.getAttribute('data-owner') ?? '';
    const name = nameOf(owner);
    if (!name) continue;
    const line = li.querySelector(':scope > p') ?? li;
    line.classList.add('agenda-detail');
    // A link to the person's page in the huddle when there is one (opened in the app, see onAgendaLink).
    const chip = doc.createElement(hrefFor ? 'a' : 'span');
    chip.className = 'agenda-owner';
    if (hrefFor) chip.setAttribute('href', hrefFor(owner));
    chip.textContent = name;
    line.append(chip);
  }
  return root.innerHTML;
}
