import { useRef, useState } from 'react';
import { AlertTriangle, FileText, Mic, MicOff, Sparkles, Square, UploadCloud, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { aiAvailable } from '../describe';
import { append, useDictation } from '../voice';
import { dictaphoneAvailable, useDictaphone } from '../dictaphone';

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
  const { t, lang } = useI18n();
  const voice = useDictation({
    lang,
    text,
    setText: onText,
    onAction: (a) => {
      if (a === 'generate' && readyRef.current) onGenerate();
    },
  });
  const readyRef = useRef(false);
  const textRef = useRef(text);
  textRef.current = text;
  // AI dictaphone (records, OpenAI transcribes): needs the server. Without it, or when the server has no OpenAI key, the browser's own dictation is offered.
  const dict = useDictaphone({ lang, onText: (x) => onText(append(textRef.current, x)) });
  const useAi = dictaphoneAvailable() && dict.error !== 'off';
  const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  const input = useRef<HTMLInputElement>(null);
  const [rejected, setRejected] = useState(0);

  const add = (list: FileList | File[]) => {
    const all = Array.from(list);
    const good = all.filter(fileOk);
    setRejected(all.length - good.length);
    onFiles([...files, ...good].slice(0, MAX_FILES));
  };
  const ready = (text.trim().length > 0 || files.length > 0) && editable && !busy;
  readyRef.current = ready;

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
        <div className="pg-card pg-desc-box">
          <div className="pg-voice-head">
            <strong>{t('Description', 'Description')}</strong>
            {useAi ? (
              <button
                type="button"
                className={`btn btn-sm pg-mic${dict.recording ? ' on' : ''}`}
                aria-pressed={dict.recording}
                disabled={dict.transcribing}
                onClick={dict.toggle}
                title={t('Enregistrer la description : l’IA la transcrit', 'Record the description: the AI transcribes it')}
              >
                {dict.recording ? <Square size={14} /> : <Mic size={14} />}
                {dict.transcribing
                  ? t('Transcription…', 'Transcribing…')
                  : dict.recording
                    ? `${t('Arrêter et transcrire', 'Stop and transcribe')} · ${clock(dict.seconds)}`
                    : t('Dictaphone', 'Dictaphone')}
              </button>
            ) : voice.supported ? (
              <button
                type="button"
                className={`btn btn-sm pg-mic${voice.listening ? ' on' : ''}`}
                aria-pressed={voice.listening}
                onClick={voice.toggle}
                title={t('Dicter la description à voix haute', 'Dictate the description out loud')}
              >
                {voice.listening ? <MicOff size={14} /> : <Mic size={14} />}
                {voice.listening ? t('Arrêter la dictée', 'Stop dictation') : t('Dicter', 'Dictate')}
              </button>
            ) : (
              <span className="faint small">{t('Dictée vocale : utilisez Chrome ou Edge', 'Voice dictation: use Chrome or Edge')}</span>
            )}
          </div>
          <textarea
            className="pg-input"
            rows={8}
            aria-label={t('Description', 'Description')}
            value={text}
            onChange={(e) => onText(e.target.value)}
            placeholder={t(
              'Ex. : Boîte pliante 5 × 5 × 2 po pour un coffret de cadeau, carton blanc, impression CMJN recto, estampage doré sur le logo et laminage mat. 5 000 et 10 000 unités. Livraison dans 4 semaines.',
              'E.g. Folding carton 5 × 5 × 2 in for a gift set, white board, CMYK print, gold foil on the logo and matte lamination. 5,000 and 10,000 units. Delivery in 4 weeks.',
            )}
          />
          {dict.recording && (
            <p className="pg-voice-live" role="status">
              <span className="pg-rec" aria-hidden="true" /> {t('Enregistrement en cours : parlez, puis cliquez « Arrêter et transcrire ».', 'Recording: speak, then click “Stop and transcribe”.')} ({clock(dict.seconds)} / {clock(dict.maxSeconds)})
            </p>
          )}
          {dict.transcribing && <p className="pg-voice-live" role="status">{t('L’IA transcrit votre enregistrement…', 'The AI is transcribing your recording…')}</p>}
          {dict.error && dict.error !== 'off' && (
            <p className="small pg-voice-err" role="alert">
              {dict.error === 'denied'
                ? t('Le micro est bloqué : autorisez-le dans la barre d’adresse du navigateur, puis recommencez.', 'The microphone is blocked: allow it in the browser’s address bar, then try again.')
                : dict.error === 'nomic'
                  ? t('Aucun micro détecté.', 'No microphone found.')
                  : dict.error === 'empty'
                    ? t('Aucune parole détectée. Réessayez en parlant plus près du micro.', 'No speech detected. Try again closer to the microphone.')
                    : dict.error === 'quota'
                      ? t('Le quota mensuel d’IA est atteint. Contactez un administrateur.', 'The monthly AI quota is reached. Contact an administrator.')
                      : t('La transcription a échoué. Réessayez.', 'Transcription failed. Try again.')}
            </p>
          )}
          {dict.error === 'off' && (
            <p className="faint small" role="status">
              {t('La transcription par IA n’est pas configurée sur le serveur (OPENAI_API_KEY) : la dictée du navigateur est utilisée.', 'AI transcription is not configured on the server (OPENAI_API_KEY): the browser’s dictation is used.')}
            </p>
          )}
          {voice.listening && (
            <p className="pg-voice-live" role="status">
              <span className="pg-rec" aria-hidden="true" /> {voice.interim || t('Je vous écoute…', 'Listening…')}
            </p>
          )}
          {voice.error && (
            <p className="small pg-voice-err" role="alert">
              {voice.error === 'denied'
                ? t('Le micro est bloqué : autorisez-le dans la barre d’adresse du navigateur, puis recommencez.', 'The microphone is blocked: allow it in the browser’s address bar, then try again.')
                : voice.error === 'nomic'
                  ? t('Aucun micro détecté.', 'No microphone found.')
                  : voice.error === 'network'
                    ? t('Le service de reconnaissance vocale du navigateur est injoignable.', 'The browser’s speech service cannot be reached.')
                    : t('La dictée s’est arrêtée. Réessayez.', 'Dictation stopped. Try again.')}
            </p>
          )}
          {useAi && (
            <p className="faint small" style={{ margin: '6px 0 0' }}>
              {t(
                'Parlez naturellement, y compris les dimensions et les quantités. L’enregistrement est envoyé à OpenAI pour être transcrit, puis supprimé : rien n’est conservé.',
                'Speak naturally, including sizes and quantities. The recording is sent to OpenAI to be transcribed, then deleted: nothing is kept.',
              )}
            </p>
          )}
          {!useAi && voice.supported && (
            <p className="faint small" style={{ margin: '6px 0 0' }}>
              {t(
                'Dites « virgule », « point », « nouvelle ligne », « annule » (dernière phrase), « efface tout », « arrête » ou « configure le produit ». Le navigateur envoie l’audio à son service de reconnaissance vocale pour le transformer en texte.',
                'Say “comma”, “period”, “new line”, “undo” (last phrase), “clear all”, “stop” or “configure the product”. The browser sends the audio to its speech service to turn it into text.',
              )}
            </p>
          )}
        </div>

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
