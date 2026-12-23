import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, AudioLines, Loader2, Mic, PhoneOff, RotateCcw, Send, Sparkles, Square, User } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { RequirePermission, useToast } from '@/components/ui';
import { FINISHES, PACKAGING_TYPES, STYLES } from '../catalog';
import { itemsOf, withItems } from '../items';
import { aiQuoteTurn, fmtInch, itemFromReading, readingComplete, type AiQuoteTurn, type ChatMsg } from '../aiQuote';
import { dictaphoneAvailable, useDictaphone } from '../dictaphone';
import { append, useDictation } from '../voice';
import { useVoiceChat } from '../voiceChat';
import { estClients, estimates, materials, nextEstimateNo } from '../stores';
import { useEstSettings } from '../ui';
import { blankEstimate } from './EstimateEditor';

/** IA Quote: a conversation with the AI that asks what it needs to know, then creates the quote. */
export function AiQuote() {
  const { t, lang, fmtNum } = useI18n();
  const { user } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const settings = useEstSettings();
  const { rows: mats } = useCollection(materials);
  const { rows: allClients } = useCollection(estClients);
  const clients = allClients.filter((c) => !c.archived);

  const greeting = useMemo<ChatMsg>(
    () => ({
      role: 'assistant',
      content: t(
        'Bonjour ! Décris-moi ce que le client veut et je te poserai les questions qu’il me faut. Par exemple : « Boîte pliante 5 × 5 × 2 po, 5 000 unités, laminage mat ».',
        'Hello! Tell me what the customer wants and I will ask whatever I need. For example: “Folding box 5 × 5 × 2 in, 5,000 units, matte lamination”.',
      ),
    }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const startChoices = [t('Boîte pliante', 'Folding box'), t('Boîte rigide', 'Rigid box'), t('Carton ondulé', 'Corrugated'), t('Display', 'Display'), t('Gift set folder', 'Gift set folder'), t('Blister pack', 'Blister pack')];
  const [msgs, setMsgs] = useState<ChatMsg[]>([greeting]);
  const [turn, setTurn] = useState<AiQuoteTurn | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const [creating, setCreating] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const sendRef = useRef<(raw: string) => void>(() => {});
  const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;

  // "Conversation": hands-free, the answers are read aloud. "Dicter": the voice fills the message box.
  const voice = useVoiceChat({ lang: lang === 'en' ? 'en' : 'fr', onHeard: (x) => sendRef.current(x) });
  const dict = useDictaphone({ lang: lang === 'en' ? 'en' : 'fr', onText: (x) => setText((v) => append(v, x)) });
  const dictation = useDictation({ lang: lang === 'en' ? 'en' : 'fr', text, setText });
  const useAi = dictaphoneAvailable() && dict.error !== 'off';
  const dictating = useAi ? dict.recording : dictation.listening;
  const canDictate = useAi || dictation.supported;
  const toggleDictation = () => {
    if (voice.active) voice.stop();
    if (useAi) dict.toggle();
    else dictation.toggle();
  };
  const toggleConversation = () => {
    if (voice.active) return voice.stop();
    if (dictating) (useAi ? dict.stop : dictation.stop)();
    const last = msgs[msgs.length - 1];
    voice.start(last.role === 'assistant' ? last.content : '');
  };

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [msgs.length, busy]);

  const errorText = (e: unknown) => {
    const s = e instanceof ApiError ? e.status : 0;
    return s === 503 ? t('L’IA n’est pas activée sur le serveur.', 'AI is not enabled on the server.')
      : s === 429 ? t('Le quota d’utilisation de l’IA est atteint.', 'The AI usage allowance is used up.')
        : s === 502 && e instanceof Error && /ai_failed:auth/.test(e.message) ? t('Le fournisseur d’IA refuse la clé API du serveur. Un administrateur doit la vérifier (ANTHROPIC_API_KEY).', 'The AI provider refuses the server’s API key. An administrator must check it (ANTHROPIC_API_KEY).')
        : s === 502 && e instanceof Error && /ai_failed:model/.test(e.message) ? t('Le modèle d’IA configuré est introuvable chez le fournisseur. Un administrateur doit vérifier ANTHROPIC_MODEL.', 'The configured AI model is not found at the provider. An administrator must check ANTHROPIC_MODEL.')
        : s === 502 && e instanceof Error && /ai_failed:credit/.test(e.message) ? t('Le crédit du compte d’IA est épuisé. Un administrateur doit le recharger.', 'The AI account has no credit left. An administrator must top it up.')
        : s === 502 && e instanceof Error && /ai_failed:busy/.test(e.message) ? t('Le service d’IA est surchargé ou injoignable. Réessaie dans un moment.', 'The AI service is overloaded or unreachable. Try again in a moment.')
        : s === 502 && e instanceof Error && /ai_failed:(invalid|refused)/.test(e.message) ? t('L’IA a renvoyé une réponse inutilisable. Réessaie, ou reformule en une phrase.', 'The AI returned an unusable answer. Try again, or rephrase in one sentence.')
        : s === 401 ? t('Ta session a expiré. Reconnecte-toi puis réessaie.', 'Your session has expired. Sign in again, then try again.')
        : s === 403 ? t('Tu n’as pas le droit d’utiliser l’IA Quote (droit « Estimation : modifier »). Demande-le à un administrateur.', 'You are not allowed to use IA Quote (the “Estimating: edit” right). Ask an administrator.')
        : s === 404 ? t('Le serveur ne connaît pas encore l’IA Quote : il faut le mettre à jour (déployer la dernière version) puis le redémarrer.', 'The server does not know IA Quote yet: it must be updated (deploy the latest version) and restarted.')
        : s >= 500 ? t(`Le serveur a rencontré une erreur (${s}${e instanceof Error && e.message ? ' · ' + e.message : ''}). Consulte les journaux du serveur.`, `The server hit an error (${s}${e instanceof Error && e.message ? ' · ' + e.message : ''}). Check the server logs.`)
        : s === 0 || e instanceof TypeError ? t('Le serveur est injoignable. Vérifie ta connexion, puis réessaie.', 'The server cannot be reached. Check your connection, then try again.')
        : t(`L’IA n’a pas pu répondre${e instanceof Error && e.message ? ' (' + e.message + ')' : ''}. Réessaie, ou utilise le configurateur de produits.`, `The AI could not answer${e instanceof Error && e.message ? ' (' + e.message + ')' : ''}. Try again, or use the product configurator.`);
  };

  /** Sends `history` (ending with the user's message) and adds the AI's answer. */
  const ask = async (history: ChatMsg[]) => {
    setBusy(true);
    setFailed('');
    try {
      const next = await aiQuoteTurn(history, lang === 'en' ? 'en' : 'fr');
      setTurn(next);
      setMsgs([...history, { role: 'assistant', content: next.reply }]);
      voice.say(next.reply);
    } catch (e) {
      setFailed(errorText(e));
      voice.resume();
    } finally {
      setBusy(false);
    }
  };
  const send = (raw: string) => {
    const content = raw.trim();
    if (!content || busy) return;
    const history: ChatMsg[] = [...msgs, { role: 'user', content }];
    setMsgs(history);
    setText('');
    void ask(history);
  };
  sendRef.current = send;
  const retry = () => void ask(msgs);
  const restart = () => {
    voice.stop();
    setMsgs([greeting]);
    setTurn(null);
    setFailed('');
    setText('');
    boxRef.current?.focus();
  };

  const st = turn?.state;
  const r = st?.reading;
  const ready = !!turn?.ready && !!r && readingComplete(r);
  const typeLabel = r?.type ? t(PACKAGING_TYPES.find((p) => p.key === r.type)?.label ?? { fr: '', en: '' }) : '';
  const styleLabel = r?.type && r.style ? t(STYLES[r.type].find((s) => s.code === r.style)?.label ?? { fr: '', en: '' }) : '';
  const finishes = (r?.finishes ?? []).map((k) => t(FINISHES.find((f) => f.key === k)?.label ?? { fr: k, en: k })).join(', ');
  const lines: [string, string][] = [
    [t('Produit', 'Product'), [styleLabel || typeLabel].filter(Boolean).join('')],
    [t('Dimensions', 'Dimensions'), r && r.lengthMm > 0 ? `${fmtInch(r.lengthMm)} × ${fmtInch(r.widthMm)} × ${fmtInch(r.heightMm)} po (${Math.round(r.lengthMm)} × ${Math.round(r.widthMm)} × ${Math.round(r.heightMm)} mm)` : ''],
    [t('Quantités', 'Quantities'), r?.quantities.length ? r.quantities.map((n) => fmtNum(n)).join(' · ') : ''],
    [t('Impression', 'Printing'), r && r.printProcess === 'none' ? t('Sans impression', 'No print') : r && (r.colorsOutside > 0 || r.printProcess) ? [r.printProcess === 'digital' ? t('Numérique', 'Digital') : r.printProcess === 'flexo' ? 'Flexo' : 'Offset', r.colorsOutside ? `${r.colorsOutside}/${r.colorsInside}` : ''].filter(Boolean).join(' · ') : ''],
    [t('Finitions', 'Finishes'), finishes],
    [t('Client', 'Customer'), st?.customer ?? ''],
    [t('Projet', 'Project'), st?.project ?? ''],
    [t('Livraison', 'Delivery'), st?.dueDate ?? ''],
  ];

  /** Builds the estimate and its item from what the AI understood, then opens it. */
  const create = async () => {
    if (!turn || !user || !r || creating) return;
    voice.stop();
    setCreating(true);
    try {
      const said = msgs.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
      const label = t(STYLES[r.type || 'folding'].find((s) => s.code === r.style)?.label ?? PACKAGING_TYPES.find((p) => p.key === (r.type || 'folding'))!.label);
      const item = itemFromReading(r, { mats, marginPct: settings.defaultMarginPct, label, notes: said });
      const next = await blankEstimate(user.id);
      const known = clients.find((c) => c.name.trim().toLowerCase() === (st?.customer ?? '').trim().toLowerCase() && !!c.name.trim());
      const first = known?.contacts[0];
      next.customer = st?.customer ?? '';
      next.clientId = known?.id;
      next.contact = st?.contact || first?.name || '';
      next.email = st?.email || first?.email || '';
      next.project = st?.project || item.name;
      if (st?.dueDate) next.dueDate = st.dueDate;
      next.internalNotes = [t('Créée avec IA Quote.', 'Created with AI Quote.'), ...(r.assumptions.length ? [t('Hypothèses :', 'Assumptions:'), ...r.assumptions.map((a) => `- ${a}`)] : [])].join('\n');
      next.items = [item];
      next.no = await nextEstimateNo();
      next.history = [{ at: next.createdAt, userId: user.id, action: 'created' }, ...next.history];
      Object.assign(next, withItems(next, itemsOf(next)));
      await estimates.insert(next);
      await logAudit(user.id, 'estimating.create', `${next.no} ${next.customer}`);
      nav(`/estimating/${next.id}`, { replace: true, state: { fresh: true, focus: 'items' } });
    } catch (e) {
      setCreating(false);
      toast(e instanceof Error ? e.message : String(e), 'err');
    }
  };

  const lastIsAssistant = msgs[msgs.length - 1].role === 'assistant';
  const choices = busy || !lastIsAssistant ? [] : turn ? turn.choices : startChoices;

  return (
    <RequirePermission permission="estimating.edit">
      <Page wide>
        <div className="aq-top">
          <Link to="/estimating/new" className="btn btn-sm"><ArrowLeft size={14} /> {t('Retour', 'Back')}</Link>
          <div className="aq-title">
            <span className="aq-ico"><Sparkles size={18} /></span>
            <div>
              <h1>{t('IA Quote', 'AI Quote')}</h1>
              <p>{t('Une conversation pour préparer la soumission.', 'A conversation to prepare the quote.')}</p>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={restart} disabled={busy || msgs.length < 2}><RotateCcw size={14} /> {t('Recommencer', 'Start over')}</button>
        </div>

        <div className="aq-layout">
          <section className="aq-chat" aria-label={t('Conversation', 'Conversation')}>
            <div className="aq-log" role="log" aria-live="polite">
              {msgs.map((m, i) => (
                <div key={i} className={`aq-row ${m.role}`}>
                  <span className="aq-avatar" aria-hidden>{m.role === 'assistant' ? <Sparkles size={15} /> : <User size={15} />}</span>
                  <div className="aq-bubble">{m.content}</div>
                </div>
              ))}
              {busy && (
                <div className="aq-row assistant">
                  <span className="aq-avatar" aria-hidden><Sparkles size={15} /></span>
                  <div className="aq-bubble aq-typing" aria-label={t('L’IA écrit', 'The AI is typing')}><i /><i /><i /></div>
                </div>
              )}
              {failed && (
                <div className="aq-error" role="alert">
                  {failed}
                  <button type="button" className="btn btn-sm" onClick={retry}>{t('Réessayer', 'Try again')}</button>
                </div>
              )}
              <div ref={endRef} />
            </div>
            {choices.length > 0 && (
              <div className="aq-choices">
                {choices.map((c) => <button key={c} type="button" className="aq-chip" onClick={() => send(c)}>{c}</button>)}
              </div>
            )}
            {voice.active && (
              <div className="aq-voice" role="status">
                <span className={`aq-voice-dot ${voice.phase}`} aria-hidden="true"><AudioLines size={16} /></span>
                <div className="aq-voice-text">
                  <strong>
                    {voice.phase === 'listening' ? t('Je t’écoute…', 'Listening…') : voice.phase === 'speaking' ? t('L’IA te répond à voix haute…', 'The AI is answering out loud…') : t('L’IA réfléchit…', 'The AI is thinking…')}
                  </strong>
                  <span>{voice.phase === 'listening' && voice.interim ? voice.interim : t('Conversation vocale : parle naturellement, l’IA répond puis t’écoute de nouveau.', 'Voice conversation: speak naturally, the AI answers and then listens again.')}</span>
                </div>
                <button type="button" className="btn btn-sm" onClick={voice.stop}><PhoneOff size={14} /> {t('Terminer', 'End')}</button>
              </div>
            )}
            <div className="aq-tools">
              <button type="button" className={`btn btn-sm aq-tool${dictating ? ' on' : ''}`} onClick={toggleDictation} disabled={!canDictate || busy || dict.transcribing} aria-pressed={dictating}
                title={canDictate ? t('Dicter ta réponse : ta voix remplit la zone de texte', 'Dictate your answer: your voice fills the text box') : t('Dictée vocale : utilise Chrome ou Edge', 'Voice dictation: use Chrome or Edge')}>
                {dictating ? <Square size={14} /> : <Mic size={14} />}
                {dict.transcribing ? t('Transcription…', 'Transcribing…') : dictating ? (useAi ? `${t('Arrêter et transcrire', 'Stop and transcribe')} · ${clock(dict.seconds)}` : t('Arrêter la dictée', 'Stop dictation')) : t('Dicter', 'Dictate')}
              </button>
              <button type="button" className={`btn btn-sm aq-tool${voice.active ? ' on' : ''}`} onClick={toggleConversation} disabled={!voice.supported || creating} aria-pressed={voice.active}
                title={voice.supported ? t('Parler avec l’IA à voix haute : elle te répond aussi à voix haute', 'Talk to the AI out loud: it answers out loud too') : t('Conversation vocale : utilise Chrome ou Edge', 'Voice conversation: use Chrome or Edge')}>
                <AudioLines size={14} /> {voice.active ? t('Conversation en cours', 'Conversation on') : t('Conversation', 'Conversation')}
              </button>
              {dictation.listening && <span className="aq-tool-live"><span className="pg-rec" aria-hidden="true" /> {dictation.interim || t('Je t’écoute…', 'Listening…')}</span>}
              {dict.recording && <span className="aq-tool-live"><span className="pg-rec" aria-hidden="true" /> {t('Enregistrement : parle, puis « Arrêter et transcrire ».', 'Recording: speak, then “Stop and transcribe”.')}</span>}
              {(voice.error || dictation.error || (dict.error && dict.error !== 'off')) && (
                <span className="aq-tool-err" role="alert">
                  {[voice.error, dictation.error, dict.error].some((e) => e === 'denied')
                    ? t('Le micro est bloqué : autorise-le dans la barre d’adresse, puis recommence.', 'The microphone is blocked: allow it in the address bar, then try again.')
                    : [voice.error, dictation.error, dict.error].some((e) => e === 'nomic')
                      ? t('Aucun micro détecté.', 'No microphone found.')
                      : dict.error === 'empty'
                        ? t('Aucune parole détectée. Réessaie plus près du micro.', 'No speech detected. Try again closer to the microphone.')
                        : dict.error === 'quota'
                          ? t('Le quota mensuel d’IA est atteint.', 'The monthly AI quota is reached.')
                          : t('La voix n’a pas fonctionné. Réessaie.', 'The voice did not work. Try again.')}
                </span>
              )}
              {(voice.active || dictation.listening) && <span className="faint small aq-tool-note">{t('Chrome et Edge envoient l’audio à leur service de reconnaissance vocale.', 'Chrome and Edge send the audio to their own speech service.')}</span>}
            </div>
            <form className="aq-input" onSubmit={(e) => { e.preventDefault(); send(text); }}>
              <textarea
                ref={boxRef}
                rows={2}
                value={text}
                disabled={busy}
                placeholder={t('Écris ta réponse…', 'Write your answer…')}
                aria-label={t('Ton message', 'Your message')}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }}
                autoFocus
              />
              <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()} aria-label={t('Envoyer', 'Send')}>
                {busy ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
              </button>
            </form>
          </section>

          <aside className="aq-side">
            <div className="aq-card">
              <h3>{t('Ce que j’ai compris', 'What I understood')}</h3>
              <dl className="aq-facts">
                {lines.map(([k, v]) => (
                  <div key={k} className={v ? 'on' : ''}>
                    <dt>{k}</dt>
                    <dd>{v || '—'}</dd>
                  </div>
                ))}
              </dl>
              {r && r.assumptions.length > 0 && (
                <div className="aq-assume">
                  <b>{t('Hypothèses', 'Assumptions')}</b>
                  <ul>{r.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
                </div>
              )}
              <button type="button" className="btn btn-primary aq-create" disabled={!ready || busy || creating} onClick={() => void create()}>
                {creating ? <Loader2 size={16} className="spin" /> : null} {t('Créer la soumission', 'Create the quote')} <ArrowRight size={16} />
              </button>
              <p className="faint small" style={{ margin: '8px 0 0' }}>
                {ready
                  ? t('Tu peux créer la soumission maintenant, ou continuer à préciser.', 'You can create the quote now, or keep adding details.')
                  : t('Disponible dès que le produit, les dimensions et les quantités sont connus.', 'Available once the product, dimensions and quantities are known.')}
              </p>
            </div>
          </aside>
        </div>
      </Page>
    </RequirePermission>
  );
}
