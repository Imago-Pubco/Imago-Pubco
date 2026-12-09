/**
 * Turns a signature design and a person's directory profile into e-mail-safe HTML
 * (nested tables, inline styles, no scripts). Used by the editor preview and by the server,
 * so what the administrator sees is what Outlook receives.
 *
 * Rich text blocks carry HTML from the editor. It is never trusted: the caller passes a `sanitize`
 * function (sanitize-html on the server, DOMPurify in the browser, same allow-list); without one,
 * only the text of a rich block is shown.
 */
import { sectionsOf } from './layout.ts';
import { SIG_VARIABLES, type SigBlock, type SigDesign, type SigIcon, type SigNetwork, type SigProfile } from './types.ts';

export const IMAGE_PATH = '/sig-img/';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Replaces {{variable}} with the (escaped) value; unknown or empty variables give ''. */
export function fillVariables(text: string, p: Partial<SigProfile>, escape = true): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k: string) => {
    const v = ((p as Record<string, string | undefined>)[k] ?? '').trim();
    return escape ? esc(v) : v;
  });
}

const COLOR = /^#[0-9a-f]{3,8}$/i;
const color = (v: string | undefined, fallback: string) => (v && COLOR.test(v) ? v : fallback);
const FONT = /^[A-Za-z0-9 ,'-]{1,60}$/;

/** Only http(s), mailto and tel links; anything else (javascript:, data:) is dropped. */
export function safeUrl(url: string): string {
  const u = url.trim();
  if (/^(https?:\/\/|mailto:|tel:)/i.test(u)) return u;
  if (/^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(u)) return 'https://' + u;
  return '';
}

const telHref = (v: string) => 'tel:' + v.replace(/[^\d+]/g, '');

const ICONS: Record<Exclude<SigIcon, 'none'>, string> = { phone: 'T', mobile: 'C', mail: 'E', web: 'W', pin: 'A' };

export interface RenderOptions {
  /** Prefix for images stored on the Imago server ("/sig-img/…" becomes absolute). */
  baseUrl?: string;
  /** Used to decide whether a dated banner is shown. */
  today?: Date;
  /** Cleans the HTML of rich text blocks (required to show their formatting). */
  sanitize?: (html: string) => string;
  /**
   * Editor mode: every block gets a data-sig-block attribute (so a click can select it) and blocks that render
   * nothing show a dashed placeholder instead of vanishing. Never used for what is sent in e-mails.
   */
  editor?: boolean;
  /** Placeholder text per block type in editor mode. */
  labels?: Record<string, string>;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

function absolute(src: string, base: string) {
  if (src.startsWith(IMAGE_PATH)) return base.replace(/\/$/, '') + src;
  return /^https:\/\//i.test(src) ? src : '';
}

/* ---------- rich text ---------- */

/** Adds CSS in front of an element's own style (so what the author set still wins). */
function addStyle(html: string, tag: string, css: string): string {
  return html.replace(new RegExp(`<${tag}(\\s[^>]*)?>`, 'gi'), (_m, attrs: string | undefined) => {
    const a = attrs ?? '';
    const has = /\sstyle="([^"]*)"/i.exec(a);
    if (has) return `<${tag}${a.replace(has[0], ` style="${css};${has[1]}"`)}>`;
    return `<${tag}${a} style="${css}">`;
  });
}

const textOf = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();

function renderRich(b: Extract<SigBlock, { type: 'rich' }>, d: SigDesign, p: SigProfile, o: RenderOptions): string {
  const accent = color(d.style.accent, '#0f6cbd');
  let h: string;
  if (o.sanitize) {
    h = o.sanitize(b.html ?? '');
  } else {
    // No cleaner available: show the text only.
    h = (b.html ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|h[1-3]|li)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .split('\n')
      .map((l) => `<p>${esc(l.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_m, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[e] ?? ''))}</p>`)
      .join('');
  }
  // A paragraph or list item made only of variables the person has no value for goes away entirely.
  const drop = (inner: string) => {
    const vars = [...inner.matchAll(/\{\{\s*(\w+)\s*\}\}/g)];
    return vars.length > 0 && vars.every((m) => !((p as unknown as Record<string, string | undefined>)[m[1]] ?? '').trim()) && !/<img\b/i.test(inner);
  };
  h = h.replace(/<(p|li)(\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (m, _t: string, _a: string, inner: string) => {
    if (!drop(inner)) return m;
    // Keep the literal text around the variables only if there is any besides punctuation.
    return /[\p{L}\p{N}]/u.test(textOf(inner.replace(/\{\{\s*\w+\s*\}\}/g, ''))) ? m : '';
  });
  h = fillVariables(h, p);
  // Variables may have landed in links: check every address once more.
  h = h.replace(/\shref="([^"]*)"/gi, (m, v: string) => (/^(https?:|mailto:|tel:)/i.test(v.replace(/&amp;/g, '&')) ? m : ''));
  // Pictures stored on this server get their full address.
  h = h.replace(/(<img\b[^>]*\ssrc=")(\/sig-img\/[^"]+)"/gi, (_m, pre: string, src: string) => `${pre}${esc(absolute(src, o.baseUrl ?? ''))}"`);
  if (!textOf(h) && !/<img\b/i.test(h)) return '';
  h = addStyle(h, 'p', 'margin:0 0 4px 0;line-height:1.4');
  h = addStyle(h, 'h1', 'margin:0 0 4px 0;font-size:20px;line-height:1.25');
  h = addStyle(h, 'h2', 'margin:0 0 4px 0;font-size:17px;line-height:1.25');
  h = addStyle(h, 'h3', 'margin:0 0 4px 0;font-size:15px;line-height:1.25');
  h = addStyle(h, 'ul', 'margin:0 0 4px 18px;padding:0');
  h = addStyle(h, 'ol', 'margin:0 0 4px 18px;padding:0');
  h = addStyle(h, 'li', 'margin:0 0 2px 0');
  h = addStyle(h, 'a', `color:${accent};text-decoration:underline`);
  h = addStyle(h, 'img', 'border:0;outline:none;max-width:100%;height:auto;vertical-align:middle');
  return `<div>${h}</div>`;
}

/* ---------- blocks ---------- */

function renderBlock(b: SigBlock, d: SigDesign, p: SigProfile, o: RenderOptions): string {
  const accent = color(d.style.accent, '#0f6cbd');
  const text = color(d.style.color, '#222222');
  const size = d.style.size;
  switch (b.type) {
    case 'rich':
      return renderRich(b, d, p, o);
    case 'text': {
      const v = fillVariables(b.text, p).trim();
      if (!v) return '';
      const css = [
        `font-size:${Math.min(Math.max(b.size ?? size, 8), 40)}px`,
        `color:${color(b.color, text)}`,
        b.bold ? 'font-weight:bold' : '',
        b.italic ? 'font-style:italic' : '',
        b.uppercase ? 'text-transform:uppercase' : '',
        'line-height:1.35',
      ]
        .filter(Boolean)
        .join(';');
      return `<div style="${css}">${v.replace(/\r?\n/g, '<br>')}</div>`;
    }
    case 'line': {
      const raw = fillVariables(b.text, p, false).trim();
      // A line made only of punctuation left over from empty variables ("," or " - ") is dropped.
      if (!raw || !/[\p{L}\p{N}]/u.test(raw)) return '';
      const label = esc(raw);
      let inner = label;
      const href = b.link === 'tel' ? telHref(raw) : b.link === 'mailto' ? 'mailto:' + raw : b.link === 'url' ? safeUrl(raw) : '';
      if (href && href !== 'tel:') inner = `<a href="${esc(href)}" style="color:${accent};text-decoration:none">${label}</a>`;
      const lh = `font-size:${size}px;color:${text};line-height:1.45;${b.bold ? 'font-weight:bold;' : ''}`;
      if (b.icon === 'none') return `<div style="${lh}">${inner}</div>`;
      // Label and value side by side in a two-cell table: the same in every mail client (inline-block is not).
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tbody><tr><td valign="top" width="20" style="width:20px;padding:0;white-space:nowrap;font-size:${size}px;line-height:1.45;color:${accent};font-weight:bold">${ICONS[b.icon]}</td><td valign="top" style="padding:0;${lh}">${inner}</td></tr></tbody></table>`;
    }
    case 'image': {
      const t = o.today ?? new Date();
      if ((b.from && iso(t) < b.from) || (b.to && iso(t) > b.to)) return '';
      const src = absolute(fillVariables(b.src, p, false), o.baseUrl ?? '');
      if (!src) return '';
      const w = Math.min(Math.max(Math.round(b.width), 16), 640);
      const r = Math.min(Math.max(Math.round(b.radius ?? 0), 0), 200);
      const margin = b.align === 'center' ? 'margin:0 auto;' : b.align === 'right' ? 'margin:0 0 0 auto;' : '';
      const img = `<img src="${esc(src)}" width="${w}" alt="${esc(fillVariables(b.alt ?? '', p, false))}" style="display:block;${margin}border:0;outline:none;width:${w}px;max-width:100%;height:auto;${r ? `border-radius:${r}px;` : ''}">`;
      const href = b.href ? safeUrl(fillVariables(b.href, p, false)) : '';
      return href ? `<a href="${esc(href)}" style="text-decoration:none">${img}</a>` : img;
    }
    case 'social': {
      const items = b.items.map((i) => ({ ...i, url: safeUrl(i.url) })).filter((i) => i.url);
      if (!items.length) return '';
      const NAME: Record<SigNetwork, string> = { linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X', youtube: 'YouTube', web: 'Web' };
      return `<div style="font-size:${size}px;line-height:1.6">${items
        .map((i) => `<a href="${esc(i.url)}" style="color:${accent};text-decoration:none;font-weight:bold">${NAME[i.network]}</a>`)
        .join('<span style="color:#9aa0a6"> &nbsp;|&nbsp; </span>')}</div>`;
    }
    case 'divider':
      return `<div style="border-top:1px solid ${color(b.color, accent)};font-size:0;line-height:0;margin:2px 0">&nbsp;</div>`;
    case 'spacer':
      return `<div style="height:${Math.min(Math.max(Math.round(b.height), 2), 80)}px;font-size:0;line-height:0">&nbsp;</div>`;
    case 'legal': {
      const v = fillVariables(b.text, p).trim();
      return v ? `<div style="font-size:${Math.max(size - 3, 9)}px;color:#777777;line-height:1.35">${v.replace(/\r?\n/g, '<br>')}</div>` : '';
    }
  }
}

const SAFE_ID = /^[\w-]{1,40}$/;

function renderBlocks(blocks: SigBlock[], d: SigDesign, p: SigProfile, o: RenderOptions): string {
  const font = FONT.test(d.style.font) ? d.style.font : 'Arial';
  const base = `font-family:'${font}',Arial,Helvetica,sans-serif;font-size:${d.style.size}px;color:${color(d.style.color, '#222222')}`;
  // Blocks that render nothing (empty variable, banner out of its dates) vanish with no gap.
  return blocks
    .map((b) => {
      let h = renderBlock(b, d, p, o);
      if (!h && o.editor) {
        const label = o.labels?.[b.type] ?? b.type;
        h = `<div style="border:1px dashed #b8bec7;color:#8a919c;font-size:11px;padding:3px 8px;border-radius:4px;font-family:Arial,sans-serif">${esc(label)}</div>`;
      }
      if (!h) return '';
      const space = Math.min(Math.max(Math.round(b.space ?? 0), 0), 60);
      const bg = b.bg && COLOR.test(b.bg) ? b.bg : '';
      const align = b.align === 'center' || b.align === 'right' ? b.align : 'left';
      const pad = bg ? `${space + 8}px 10px ${space + 8}px 10px` : `${space}px 0 ${space + 4}px 0`;
      const mark = o.editor && SAFE_ID.test(b.id) ? ` data-sig-block="${b.id}" draggable="true"` : '';
      return `<tr><td${mark} style="padding:${pad};text-align:${align};${base};${bg ? `background-color:${bg}` : ''}">${h}</td></tr>`;
    })
    .join('');
}

/** Editor mode: a column with nothing in it still offers a place to drop. */
function emptyRow(o: RenderOptions): string {
  return `<tr><td style="padding:10px 8px;border:1px dashed #b8bec7;color:#8a919c;font-size:11px;font-family:Arial,sans-serif;text-align:center">${esc(o.labels?.drop ?? '+')}</td></tr>`;
}

/** The full signature as one HTML fragment: sections stacked top to bottom, each with 1 to 3 columns. */
export function renderSignature(d: SigDesign, p: SigProfile, o: RenderOptions = {}): string {
  const font = FONT.test(d.style.font) ? d.style.font : 'Arial';
  const wrap = `font-family:'${font}',Arial,Helvetica,sans-serif;font-size:${d.style.size}px;color:${color(d.style.color, '#222222')}`;
  const slotAttr = (slot: string) => (o.editor ? ` data-sig-slot="${slot}"` : '');
  const col = (blocks: SigBlock[], slot: string) =>
    `<table role="presentation"${slotAttr(slot)} cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%"><tbody>${renderBlocks(blocks, d, p, o) || (o.editor ? emptyRow(o) : '')}</tbody></table>`;
  const rows: string[] = [];
  let first = true;
  for (const s of sectionsOf(d)) {
    const cells = s.cols.map((blocks, i) => ({ html: col(blocks, `${s.id}:${i}`), has: blocks.length > 0 }));
    // A section with nothing to show is left out of the e-mail (no gap); the editor always draws it.
    const empty = s.cols.every((blocks) => !renderBlocks(blocks, d, p, o));
    if (empty && !o.editor) continue;
    const pad = first ? 0 : 8;
    const secAttr = o.editor && SAFE_ID.test(s.id) ? ` data-sig-section="${s.id}"` : '';
    first = false;
    if (s.columns === 1) {
      rows.push(`<tr><td valign="top"${secAttr} style="padding:${pad}px 0 0 0">${cells[0].html}</td></tr>`);
    } else {
      const widths = s.widths ?? [];
      const tds = cells.map((c, i) => {
        const last = i === cells.length - 1;
        const w = Math.min(Math.max(Math.round(widths[i] ?? 140), 40), 600);
        return `<td valign="top" style="padding:0${last ? '' : ' 16px 0 0'};${last ? '' : `width:${w}px`}"${last ? '' : ` width="${w}"`}>${c.html}</td>`;
      });
      rows.push(`<tr><td${secAttr} style="padding:${pad}px 0 0 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%"><tbody><tr>${tds.join('')}</tr></tbody></table></td></tr>`);
    }
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${wrap}"><tbody>${rows.join('')}</tbody></table>`;
}

/** The profile a signature is drawn with: each placeholder from Microsoft 365, from the person's Imago profile, or one then the other, as the design says. */
export function mergeProfile(o365: SigProfile, local: Partial<SigProfile> | undefined, design: Pick<SigDesign, 'source' | 'fieldSource'>): SigProfile {
  const out = { ...o365 };
  for (const { key } of SIG_VARIABLES) {
    const a = (o365[key] ?? '').trim();
    const b = (local?.[key] ?? '').trim();
    switch (design.fieldSource?.[key] ?? design.source ?? 'o365') {
      case 'local':
        out[key] = b;
        break;
      case 'o365-local':
        out[key] = a || b;
        break;
      case 'local-o365':
        out[key] = b || a;
        break;
      default:
        out[key] = a;
    }
  }
  return out;
}

/** A person's profile from directory fields (missing ones become empty). */
export function toProfile(u: Partial<SigProfile> & { userPrincipalName?: string }): SigProfile {
  return {
    displayName: u.displayName ?? '',
    givenName: u.givenName ?? '',
    surname: u.surname ?? '',
    jobTitle: u.jobTitle ?? '',
    department: u.department ?? '',
    officeLocation: u.officeLocation ?? '',
    mail: u.mail || u.userPrincipalName || '',
    mobilePhone: u.mobilePhone ?? '',
    businessPhone: u.businessPhone ?? '',
    companyName: u.companyName ?? '',
    street: u.street ?? '',
    city: u.city ?? '',
    state: u.state ?? '',
    postalCode: u.postalCode ?? '',
    country: u.country ?? '',
  };
}
