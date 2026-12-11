/**
 * Dictaphone: records the voice in the browser, then the Imago server sends the audio to OpenAI speech-to-text and returns the text.
 * Works in every browser that can record (Chrome, Edge, Firefox, Safari). Claude cannot read audio, so this part is always OpenAI.
 * Nothing is kept: the server forwards the audio and drops it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { API_MODE } from '@/data/db';

export const recorderSupported = () => typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
/** The AI dictaphone needs the Imago server (in the demo version there is nothing to send the audio to). */
export const dictaphoneAvailable = () => API_MODE && recorderSupported();

export type DictaphoneError = 'denied' | 'nomic' | 'off' | 'quota' | 'failed' | 'empty' | 'tooLong' | '';
const MAX_SECONDS = 300;

/** First container the browser can record: webm (Chrome, Firefox) or mp4 (Safari). */
function pickType(): string {
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) if (MediaRecorder.isTypeSupported(t)) return t;
  return '';
}

async function transcribe(blob: Blob, lang: 'fr' | 'en'): Promise<string> {
  const res = await fetch(`/api/estimating/transcribe?lang=${lang}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Imago': '1', 'Content-Type': blob.type || 'audio/webm' },
    body: blob,
  });
  if (!res.ok) {
    let code = 'failed';
    try {
      code = ((await res.json()) as { error?: string }).error ?? code;
    } catch {
      /* no body */
    }
    throw new Error(res.status === 429 ? 'quota' : code === 'transcribe_off' ? 'off' : code === 'empty' ? 'empty' : 'failed');
  }
  return ((await res.json()) as { text?: string }).text ?? '';
}

export function useDictaphone(opts: { lang: 'fr' | 'en'; onText: (text: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<DictaphoneError>('');
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const latest = useRef(opts);
  latest.current = opts;
  const cancelled = useRef(false);

  const release = () => {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };

  const stop = useCallback(() => {
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  }, []);

  const start = useCallback(async () => {
    setError('');
    cancelled.current = false;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = s;
      const type = pickType();
      const r = new MediaRecorder(s, type ? { mimeType: type } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = async () => {
        release();
        setRecording(false);
        if (cancelled.current) return;
        const blob = new Blob(chunks.current, { type: r.mimeType || type || 'audio/webm' });
        if (blob.size < 1500) return setError('empty'); // nothing was said
        setTranscribing(true);
        try {
          const text = (await transcribe(blob, latest.current.lang)).trim();
          if (text) latest.current.onText(text);
          else setError('empty');
        } catch (e) {
          setError(e instanceof Error && ['quota', 'off', 'empty'].includes(e.message) ? (e.message as DictaphoneError) : 'failed');
        } finally {
          setTranscribing(false);
        }
      };
      rec.current = r;
      r.start(1000);
      setSeconds(0);
      setRecording(true);
      timer.current = setInterval(() => {
        setSeconds((n) => {
          if (n + 1 >= MAX_SECONDS) stop(); // a long recording is cut and transcribed, not lost
          return n + 1;
        });
      }, 1000);
    } catch (e) {
      release();
      const name = e instanceof DOMException ? e.name : '';
      setError(name === 'NotFoundError' ? 'nomic' : 'denied');
    }
  }, [stop]);

  useEffect(() => () => {
    cancelled.current = true;
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
    release();
  }, []);

  return { recording, transcribing, seconds, error, start, stop, toggle: () => (recording ? stop() : void start()), maxSeconds: MAX_SECONDS };
}
