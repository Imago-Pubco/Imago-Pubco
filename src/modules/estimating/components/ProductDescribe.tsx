import { useRef, useState } from 'react';
import { AlertTriangle, FileText, Sparkles, UploadCloud, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { aiAvailable } from '../describe';

const MAX_FILES = 8;
const MAX_MB = 8;
const fileOk = (f: File) => (f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(png|jpe?g|webp|gif|pdf)$/i.test(f.name)) && f.size <= MAX_MB * 1024 * 1024;

interface Props {
  text: string;
  onText: (v: string) => void;
  files: File[];
  onFiles: (f: File[]) => void;
  busy: boolean;
  error: string;
  editable: boolean;
  onGenerate: () => void;
}

/** "By description" mode of the product generator: free text + attachments, then the AI configures the product. */
export function ProductDescribe({ text, onText, files, onFiles, busy, error, editable, onGenerate }: Props) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [rejected, setRejected] = useState(0);

  const add = (list: FileList | File[]) => {
    const all = Array.from(list);
    const good = all.filter(fileOk);
    setRejected(all.length - good.length);
    onFiles([...files, ...good].slice(0, MAX_FILES));
  };
  const ready = (text.trim().length > 0 || files.length > 0) && editable && !busy;

  return (
    <div className="pg-describe">
      <div className="pg-head">
        <span className="pg-eyebrow">PUBCO</span>
        <h2>{t('Décrire le produit', 'Describe the product')}</h2>
      </div>
      <p className="muted" style={{ margin: '0 0 12px' }}>
        {t(
          'Écrivez ce que le client demande (type de produit, dimensions, quantités, impression, finitions) et ajoutez ses fichiers. L’IA configure le produit, crée l’item et donne un prix budgétaire.',
          'Write what the customer asks for (product type, size, quantities, print, finishes) and add their files. The AI configures the product, creates the item and gives a budget price.',
        )}
      </p>

      <fieldset disabled={!editable || busy} className="pg-fieldset">
        <label className="pg-card pg-desc-box">
          <strong>{t('Description', 'Description')}</strong>
          <textarea
            className="pg-input"
            rows={8}
            value={text}
            onChange={(e) => onText(e.target.value)}
            placeholder={t(
              'Ex. : Boîte pliante 5 × 5 × 2 po pour un coffret de cadeau, carton blanc, impression CMJN recto, estampage doré sur le logo et laminage mat. 5 000 et 10 000 unités. Livraison dans 4 semaines.',
              'E.g. Folding carton 5 × 5 × 2 in for a gift set, white board, CMYK print, gold foil on the logo and matte lamination. 5,000 and 10,000 units. Delivery in 4 weeks.',
            )}
          />
        </label>

        <div className="pg-card">
          <strong>{t('Pièces jointes', 'Attachments')}</strong>
          <div
            className="pg-drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              add(e.dataTransfer.files);
            }}
          >
            <UploadCloud size={20} />
            <span>{t('Glissez des fichiers ici, ou', 'Drag files here, or')}</span>
            <button type="button" className="btn btn-sm" onClick={() => input.current?.click()}>
              {t('Choisir des fichiers', 'Choose files')}
            </button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              accept="image/*,application/pdf"
              onChange={(e) => {
                if (e.target.files) add(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          <p className="faint small" style={{ margin: '6px 0 0' }}>
            {t(`Images ou PDF (gabarits, dessins, maquettes, photos), ${MAX_MB} Mo chacun, ${MAX_FILES} fichiers au plus.`, `Images or PDFs (dielines, drawings, mock-ups, photos), ${MAX_MB} MB each, up to ${MAX_FILES} files.`)}
          </p>
          {rejected > 0 && (
            <p className="pg-warn small">
              <AlertTriangle size={14} /> {t(`${rejected} fichier(s) refusé(s) : format non pris en charge ou trop lourd.`, `${rejected} file(s) refused: unsupported type or too large.`)}
            </p>
          )}
          {files.length > 0 && (
            <ul className="pg-files">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`}>
                  <FileText size={15} />
                  <span className="pg-file-name">{f.name}</span>
                  <small className="faint">{(f.size / 1024 / 1024).toFixed(1)} Mo</small>
                  <button type="button" className="icon-btn" aria-label={t('Retirer', 'Remove')} onClick={() => onFiles(files.filter((_, j) => j !== i))}>
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </fieldset>

      {!aiAvailable && (
        <p className="pg-note small">
          {t(
            'Mode démo : sans le serveur Imago, une lecture simple des mots-clés remplace l’IA et les pièces jointes ne sont pas lues.',
            'Demo mode: without the Imago server, a simple keyword reading replaces the AI and attachments are not read.',
          )}
        </p>
      )}
      {error && (
        <p className="pg-warn" role="alert">
          <AlertTriangle size={14} /> {error}
        </p>
      )}
      <button type="button" className="pg-cta pg-generate" onClick={onGenerate} disabled={!ready}>
        <Sparkles size={18} /> {busy ? t('Configuration en cours…', 'Configuring…') : t('Configurer le produit avec l’IA', 'Configure the product with AI')}
      </button>
    </div>
  );
}
