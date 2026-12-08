/**
 * Browser-side cleaning for signatures. Own DOMPurify instance, so its rules never mix with the other
 * rich-text areas of Imago. `cleanRich` = what a rich text block may contain (same allow-list as the server,
 * server/sigSanitize.ts); `cleanPreview` = a finished signature shown inside the portal.
 */
import DOMPurify from 'dompurify';

const purify = DOMPurify(window);

export const SIG_IMAGE_SRC = /^\/sig-img\/sigimg_[0-9a-f]{16}$/;
const HREF = /^(https?:|mailto:|tel:)/i;

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$/i;
const STYLE_RULES: Record<string, RegExp> = {
  color: COLOR,
  'background-color': COLOR,
  'font-family': /^[\w\s,'"-]{1,80}$/,
  'font-size': /^\d{1,2}(\.\d)?(px|pt)$/,
  'font-weight': /^(normal|bold|[1-9]00)$/,
  'font-style': /^(normal|italic)$/,
  'text-decoration': /^(none|underline|line-through)$/,
  'text-align': /^(left|right|center)$/,
};

/** Keeps only the allowed CSS properties, with safe values. */
function cleanStyle(style: string): string {
  return style
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const i = d.indexOf(':');
      return i < 0 ? null : ([d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()] as const);
    })
    .filter((x): x is readonly [string, string] => !!x && !!STYLE_RULES[x[0]]?.test(x[1]))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
}

let richMode = false;
purify.addHook('afterSanitizeAttributes', (node) => {
  if (!richMode) return;
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') ?? '';
    if (!HREF.test(href)) node.removeAttribute('href');
  }
  if (node.tagName === 'IMG' && !SIG_IMAGE_SRC.test(node.getAttribute('src') ?? '')) node.remove();
  if (node.hasAttribute('style')) {
    const s = cleanStyle(node.getAttribute('style') ?? '');
    if (s) node.setAttribute('style', s);
    else node.removeAttribute('style');
  }
});

const RICH = {
  ALLOWED_TAGS: ['p', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's', 'span', 'div', 'a', 'ul', 'ol', 'li', 'img'],
  ALLOWED_ATTR: ['href', 'src', 'alt', 'width', 'height', 'style'],
  ALLOW_DATA_ATTR: false,
  ALLOWED_URI_REGEXP: /^(https?:|mailto:|tel:|\/sig-img\/)/i,
};

export function cleanRich(html: string): string {
  richMode = true;
  try {
    return purify.sanitize(String(html ?? '').slice(0, 60_000), RICH) as unknown as string;
  } finally {
    richMode = false;
  }
}

/** A finished signature (tables, inline styles) for display in the portal; block markers are kept for the editor canvas. */
export function cleanPreview(html: string): string {
  richMode = false;
  return purify.sanitize(html, { ADD_ATTR: ['data-sig-block', 'data-sig-slot', 'data-sig-section', 'draggable', 'valign'], ALLOW_DATA_ATTR: false }) as unknown as string;
}
