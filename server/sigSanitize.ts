/**
 * Cleans the HTML of rich text blocks in e-mail signatures before it is put in an e-mail.
 * Allow-list only: formatting the signature editor produces, links (http, https, mailto, tel) and pictures stored
 * by the signature manager. The browser applies the same rules (src/modules/o365/signatures/sanitizeClient.ts).
 */
import sanitizeHtml from 'sanitize-html';

/** Signature pictures: stored by this server, written relative and made absolute when the e-mail is built. */
export const SIG_IMAGE_SRC = /^\/sig-img\/sigimg_[0-9a-f]{16}$/;

const COLOR = [/^#[0-9a-f]{3,8}$/i, /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/i];
const STYLED = ['p', 'h1', 'h2', 'h3', 'span', 'li', 'div', 'a', 'strong', 'em', 'u', 's'];

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's', 'span', 'div', 'a', 'ul', 'ol', 'li', 'img'],
  allowedAttributes: {
    a: ['href', 'style'],
    img: ['src', 'alt', 'width', 'height'],
    ...Object.fromEntries(STYLED.filter((t) => t !== 'a').map((t) => [t, ['style']])),
  },
  allowedStyles: {
    '*': {
      color: COLOR,
      'background-color': COLOR,
      'font-family': [/^[\w\s,'"-]{1,80}$/],
      'font-size': [/^\d{1,2}(\.\d)?(px|pt)$/],
      'font-weight': [/^(normal|bold|[1-9]00)$/],
      'font-style': [/^(normal|italic)$/],
      'text-decoration': [/^(none|underline|line-through)$/],
      'text-align': [/^(left|right|center)$/],
    },
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: [] },
  allowProtocolRelative: false,
  // Pictures keep a relative address; nothing else is accepted.
  exclusiveFilter: (frame) => frame.tag === 'img' && !SIG_IMAGE_SRC.test(frame.attribs.src ?? ''),
};

export function sanitizeSigHtml(html: string): string {
  return sanitizeHtml(String(html ?? '').slice(0, 60_000), OPTIONS);
}
