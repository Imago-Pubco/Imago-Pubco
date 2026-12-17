/**
 * Voice dictation for text boxes, with a few spoken commands.
 * Uses the browser's speech recognition (Chrome and Edge). Those browsers send the audio to their own speech service
 * to turn it into text, so the screen says so. Where the browser has none, `dictationSupported` is false and nothing is offered.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/* ---------- minimal typing of the browser API (not in lib.dom for all targets) ---------- */
interface SpeechAlt { transcript: string }
interface SpeechRes { isFinal: boolean; 0: SpeechAlt; length: number }
interface SpeechEvent { resultIndex: number; results: ArrayLike<SpeechRes> }
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}
type RecognitionCtor = new () => Recognition;
const ctor = (): RecognitionCtor | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
/** A new browser speech recogniser, or undefined where there is none. */
export const newRecognition = (): Recognition | undefined => {
  const C = ctor();
  return C ? new C() : undefined;
};
export const dictationSupported = () => typeof window !== 'undefined' && !!ctor();

/* ---------- what was said → text or command ---------- */

export type VoiceAction = 'clear' | 'undo' | 'generate' | 'stop';
export interface Spoken {
  /** Text to add (may be empty). */
  text: string;
  /** A whole-phrase command, when the person said one. */
  action?: VoiceAction;
}

const norm = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.,!?]/g, '').replace(/\s+/g, ' ').trim();

/** Commands are only recognised when they are the WHOLE phrase, so that a sentence that contains the words is never taken for one. */
const COMMANDS: Record<'fr' | 'en', [VoiceAction, string[]][]> = {
  fr: [
    ['clear', ['efface tout', 'effacer tout', 'tout effacer', 'supprime tout', 'supprimer tout']],
    ['undo', ['annule', 'annuler', 'annule la derniere phrase', 'efface la derniere phrase', 'supprime la derniere phrase']],
    ['generate', ['configure le produit', 'configurer le produit', 'genere le produit', 'generer le produit', 'lance la configuration']],
    ['stop', ['arrete', 'arreter', 'arrete la dictee', 'arreter la dictee', 'stop', 'termine', 'terminer']],
  ],
  en: [
    ['clear', ['clear all', 'delete all', 'erase all', 'clear everything']],
    ['undo', ['undo', 'undo that', 'delete last sentence', 'delete that']],
    ['generate', ['configure the product', 'generate the product', 'start configuration']],
    ['stop', ['stop', 'stop dictation', 'stop listening', 'done']],
  ],
};

/** Spoken punctuation, longest first. */
const PUNCT: Record<'fr' | 'en', [RegExp, string][]> = {
  fr: [
    [/\bpoint d['’ ]?interrogation\b/gi, '?'],
    [/\bpoint d['’ ]?exclamation\b/gi, '!'],
    [/\bpoint[- ]virgule\b/gi, ';'],
    [/\bdeux[- ]points\b/gi, ':'],
    [/\bnouveau paragraphe\b/gi, '\n\n'],
    [/\b(?:nouvelle ligne|a la ligne|à la ligne)\b/gi, '\n'],
    [/\bouvre (?:la )?parenth[eè]se\b/gi, '('],
    [/\bferme (?:la )?parenth[eè]se\b/gi, ')'],
    [/\bvirgule\b/gi, ','],
    [/\bpoint\b(?=\s*$|\s+[A-ZÀ-Ý])/g, '.'],
  ],
  en: [
    [/\bquestion mark\b/gi, '?'],
    [/\bexclamation (?:mark|point)\b/gi, '!'],
    [/\bsemicolon\b/gi, ';'],
    [/\bcolon\b/gi, ':'],
    [/\bnew paragraph\b/gi, '\n\n'],
    [/\bnew line\b/gi, '\n'],
    [/\bopen parenthesis\b/gi, '('],
    [/\bclose parenthesis\b/gi, ')'],
    [/\bcomma\b/gi, ','],
    [/\b(?:period|full stop)\b/gi, '.'],
  ],
};

/** Turns one finished phrase into text to add, or a command. */
export function interpret(phrase: string, lang: 'fr' | 'en'): Spoken {
  const n = norm(phrase);
  for (const [action, words] of COMMANDS[lang]) if (words.includes(n)) return { text: '', action };
  let out = phrase.trim();
  for (const [re, rep] of PUNCT[lang]) out = out.replace(re, rep);
  out = out
    .replace(/\s+([,.;:!?)])/g, '$1') // no space before punctuation
    .replace(/\(\s+/g, '(')
    .replace(/\s*\n\s*/g, '\n')
    // "5 par 5 par 2", "5 x 5", "5 fois 5": dimensions
    .replace(/(\d(?:[.,]\d+)?)\s*(?:x|fois|par|by|times)\s*(?=\d)/gi, '$1 × ');
  return { text: out };
}

/** Joins a new piece to the existing text with the right space, and capitalises after a full stop or a line break. */
export function append(current: string, piece: string): string {
  if (!piece) return current;
  if (!current.trim()) return piece.charAt(0).toUpperCase() + piece.slice(1);
  const glued = /^[,.;:!?)]/.test(piece) || /[\n(]$/.test(current) ? '' : ' ';
  const afterStop = /[.!?]\s*$|\n\s*$/.test(current);
  const p = afterStop ? piece.charAt(0).toUpperCase() + piece.slice(1) : piece;
  return current.replace(/ +$/, '') + glued + p;
}

/* ---------- hook ---------- */

export type DictationError = 'denied' | 'nomic' | 'network' | 'other' | '';

/**
 * `text` is the current content, `setText` writes it. While listening, finished phrases are added to the text and the phrase being
 * spoken is returned as `interim` to show live. Commands call `onAction`.
 */
export function useDictation(opts: { lang: 'fr' | 'en'; text: string; setText: (v: string) => void; onAction?: (a: VoiceAction) => void }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<DictationError>('');
  const rec = useRef<Recognition | null>(null);
  const want = useRef(false); // the person wants to keep listening (the browser stops by itself after a silence)
  const latest = useRef(opts);
  latest.current = opts;
  const history = useRef<string[]>([]); // texts before each dictated phrase, for "undo"

  const stop = useCallback(() => {
    want.current = false;
    rec.current?.stop();
    setListening(false);
    setInterim('');
  }, []);

  const start = useCallback(() => {
    const C = ctor();
    if (!C) return;
    setError('');
    const r = new C();
    r.lang = latest.current.lang === 'fr' ? 'fr-CA' : 'en-CA';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const said = res[0].transcript;
        if (!res.isFinal) {
          live += said;
          continue;
        }
        const { text, action } = interpret(said, latest.current.lang);
        if (action === 'clear') {
          history.current.push(latest.current.text);
          latest.current.setText('');
          latest.current.text = '';
        } else if (action === 'undo') {
          const prev = history.current.pop();
          if (prev !== undefined) {
            latest.current.setText(prev);
            latest.current.text = prev;
          }
        } else if (action) {
          if (action === 'stop') stop();
          latest.current.onAction?.(action);
        } else if (text) {
          history.current.push(latest.current.text);
          const next = append(latest.current.text, text);
          latest.current.setText(next);
          latest.current.text = next; // the next phrase may arrive before React re-renders
        }
      }
      setInterim(live);
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      want.current = false;
      setListening(false);
      setInterim('');
      setError(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : e.error === 'audio-capture' ? 'nomic' : e.error === 'network' ? 'network' : 'other');
    };
    r.onend = () => {
      setInterim('');
      if (want.current) {
        try {
          r.start(); // restart after a silence
          return;
        } catch {
          /* fall through */
        }
      }
      setListening(false);
    };
    rec.current = r;
    want.current = true;
    try {
      r.start();
      setListening(true);
    } catch {
      want.current = false;
      setError('other');
    }
  }, [stop]);

  useEffect(() => () => {
    want.current = false;
    rec.current?.stop();
  }, []);

  return { supported: dictationSupported(), listening, interim, error, start, stop, toggle: () => (listening ? stop() : start()) };
}
