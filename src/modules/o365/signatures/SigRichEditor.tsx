/**
 * Rich text for a signature block (Tiptap): font, size, colour, bold / italic / underline / strike, lists, links,
 * pictures (uploaded to the signature image store) and {{variables}}. Output is HTML; it is cleaned again whenever a
 * signature is built (server/sigSanitize.ts) and when it is previewed, so what is formatted here is all that survives.
 */
import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { Placeholder } from '@tiptap/extensions';
import { Bold, Eraser, ImagePlus, Italic, Link2, List, ListOrdered, Strikethrough, Underline, Unlink } from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import { o365 } from '../connector';
import { SIG_FONTS, SIG_VARIABLES } from './types';
import '@/components/richtext/richtext.css';

const SIZES = ['', '10px', '11px', '12px', '13px', '14px', '16px', '18px', '20px', '24px', '28px', '32px'];
const COLORS = ['#222222', '#555555', '#0f6cbd', '#da291c', '#d97706', '#16a34a', '#7c3aed', '#db2777', '#000000', '#ffffff'];
const IMG_SIZES = [40, 60, 80, 100, 120, 160, 200, 240];

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export function SigRichEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
        code: false,
        blockquote: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https', protocols: ['http', 'https', 'mailto', 'tel'] },
      }),
      TextStyleKit.configure({ lineHeight: false, backgroundColor: false }),
      Image.configure({ inline: true, allowBase64: false }),
      Placeholder.configure({ placeholder: t('Écrivez ici… utilisez { } pour insérer une donnée de l’annuaire', 'Write here… use { } to insert a directory field') }),
    ],
    content: value,
    editorProps: { attributes: { class: 'rt-content rt-editable', style: 'min-height:110px' } },
    onUpdate: ({ editor: ed }) => changeRef.current(ed.getHTML()),
  });

  // Follow the value when it changes from outside (another block selected), not while typing.
  useEffect(() => {
    if (!editor || editor.isFocused) return;
    if (value !== editor.getHTML()) editor.commands.setContent(value, { emitUpdate: false });
  }, [value, editor]);

  const s = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            font: (e.getAttributes('textStyle').fontFamily as string | undefined) ?? '',
            size: (e.getAttributes('textStyle').fontSize as string | undefined) ?? '',
            color: (e.getAttributes('textStyle').color as string | undefined) ?? '#222222',
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            underline: e.isActive('underline'),
            strike: e.isActive('strike'),
            bullet: e.isActive('bulletList'),
            ordered: e.isActive('orderedList'),
            link: e.isActive('link'),
            image: e.isActive('image'),
            imageWidth: Number(e.getAttributes('image').width) || 0,
          }
        : null,
  });

  if (!editor || !s) return null;
  const c = () => editor.chain().focus();

  const setLink = () => {
    const prev = (editor.getAttributes('link').href as string | undefined) ?? '';
    const url = window.prompt(t('Adresse du lien : https://…, mailto:{{mail}} ou tel:{{mobilePhone}}', 'Link address: https://…, mailto:{{mail}} or tel:{{mobilePhone}}'), prev);
    if (url === null) return;
    const v = url.trim();
    if (!v) return void c().extendMarkRange('link').unsetLink().run();
    const href = /^(https?:|mailto:|tel:)/i.test(v) ? v : `https://${v}`;
    c().extendMarkRange('link').setLink({ href }).run();
  };

  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 1.5 * 1024 * 1024) return toast(t('Image trop lourde (1,5 Mo maximum).', 'Image too large (1.5 MB maximum).'), 'err');
    setUploading(true);
    try {
      const { url } = await o365.sigUploadImage(f.name, await readBase64(f));
      c().setImage({ src: url, alt: f.name.replace(/\.[^.]+$/, '').slice(0, 80), width: 120 } as { src: string }).run();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setUploading(false);
    }
  };

  const B = ({ on, title, onClick, children, disabled }: { on?: boolean; title: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) => (
    <button type="button" className={`rt-btn ${on ? 'on' : ''}`} title={title} aria-label={title} aria-pressed={on} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );

  return (
    <div className="rt-editor">
      <div className="rt-toolbar" role="toolbar" aria-label={t('Mise en forme', 'Formatting')}>
        <select className="rt-select" value={s.font} onChange={(e) => (e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run())} aria-label={t('Police', 'Font')}>
          <option value="">{t('Police', 'Font')}</option>
          {SIG_FONTS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <select className="rt-select rt-size" value={s.size} onChange={(e) => (e.target.value ? c().setFontSize(e.target.value).run() : c().unsetFontSize().run())} aria-label={t('Taille', 'Size')}>
          {SIZES.map((x) => (
            <option key={x} value={x}>
              {x ? x.replace('px', '') : t('Taille', 'Size')}
            </option>
          ))}
        </select>
        <span className="rt-sep" />
        <B on={s.bold} title={t('Gras', 'Bold')} onClick={() => c().toggleBold().run()}><Bold size={15} /></B>
        <B on={s.italic} title={t('Italique', 'Italic')} onClick={() => c().toggleItalic().run()}><Italic size={15} /></B>
        <B on={s.underline} title={t('Souligné', 'Underline')} onClick={() => c().toggleUnderline().run()}><Underline size={15} /></B>
        <B on={s.strike} title={t('Barré', 'Strikethrough')} onClick={() => c().toggleStrike().run()}><Strikethrough size={15} /></B>
        <span className="rt-sep" />
        <span className="sig-swatches" title={t('Couleur du texte', 'Text colour')}>
          {COLORS.map((col) => (
            <button key={col} type="button" className="rt-swatch" style={{ background: col }} onMouseDown={(e) => e.preventDefault()} onClick={() => c().setColor(col).run()} aria-label={col} />
          ))}
          <input type="color" className="sig-colorpick" value={/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#222222'} onChange={(e) => c().setColor(e.target.value).run()} aria-label={t('Autre couleur', 'Other colour')} />
          <button type="button" className="rt-swatch rt-swatch-none" title={t('Couleur par défaut', 'Default colour')} onMouseDown={(e) => e.preventDefault()} onClick={() => c().unsetColor().run()}>×</button>
        </span>
        <span className="rt-sep" />
        <B on={s.bullet} title={t('Liste à puces', 'Bulleted list')} onClick={() => c().toggleBulletList().run()}><List size={15} /></B>
        <B on={s.ordered} title={t('Liste numérotée', 'Numbered list')} onClick={() => c().toggleOrderedList().run()}><ListOrdered size={15} /></B>
        <span className="rt-sep" />
        <B on={s.link} title={t('Lien', 'Link')} onClick={setLink}><Link2 size={15} /></B>
        {s.link && <B title={t('Retirer le lien', 'Remove link')} onClick={() => c().unsetLink().run()}><Unlink size={15} /></B>}
        <B title={t('Insérer une image', 'Insert a picture')} disabled={uploading} onClick={() => fileRef.current?.click()}><ImagePlus size={15} /></B>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
        <B title={t('Effacer la mise en forme', 'Clear formatting')} onClick={() => c().unsetAllMarks().clearNodes().run()}><Eraser size={15} /></B>
        <span className="rt-sep" />
        <select
          className="rt-select"
          value=""
          aria-label={t('Insérer une donnée de l’annuaire', 'Insert a directory field')}
          onChange={(e) => {
            if (e.target.value) c().insertContent(`{{${e.target.value}}}`).run();
          }}
        >
          <option value="">{'{ } ' + t('Donnée', 'Field')}</option>
          {SIG_VARIABLES.map((v) => (
            <option key={v.key} value={v.key}>
              {lang === 'fr' ? v.fr : v.en}
            </option>
          ))}
        </select>
        {s.image && (
          <select className="rt-select rt-size" value={s.imageWidth || ''} onChange={(e) => c().updateAttributes('image', { width: Number(e.target.value) }).run()} aria-label={t('Largeur de l’image', 'Picture width')}>
            <option value="">{t('Largeur', 'Width')}</option>
            {IMG_SIZES.map((w) => (
              <option key={w} value={w}>
                {w}px
              </option>
            ))}
          </select>
        )}
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}

export type { Editor };
