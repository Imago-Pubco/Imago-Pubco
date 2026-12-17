/**
 * Voice conversation: hands-free back and forth. The person speaks, the phrase is sent when they pause, the answer is read aloud,
 * then the microphone opens again. Uses the browser's speech recognition (Chrome, Edge) and speech synthesis; Chrome and Edge send
 * the audio to their own speech service to turn it into text, so the screen says so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { dictationSupported, newRecognition, type DictationError } from './voice';

export const voiceChatSupported = () => dictationSupported() && typeof window !== 'undefined' && 'speechSynthesis' in window;

export type VoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking';

/** Best installed voice for the language (fr-CA first for French). */
function pickVoice(lang: 'fr' | 'en'): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  const want = lang === 'fr' ? ['fr-CA', 'fr-FR', 'fr'] : ['en-CA', 'en-US', 'en'];
  for (const w of want) {
    const v = voices.find((x) => x.lang.replace('_', '-').toLowerCase().startsWith(w.toLowerCase()));
    if (v) return v;
  }
  return undefined;
}

/**
 * `onHeard` receives each finished phrase; the owner answers with `say(reply)`, or `resume()` when there is nothing to say.
 * While a phrase is being answered the microphone is closed, so the assistant never hears itself.
 */
export function useVoiceChat(opts: { lang: 'fr' | 'en'; onHeard: (text: string) => void }) {
  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<DictationError>('');
  const on = useRef(false);
  const phaseRef = useRef<VoicePhase>('idle');
  const rec = useRef<ReturnType<typeof newRecognition>>(undefined);
  const latest = useRef(opts);
  latest.current = opts;
  const listenRef = useRef<() => void>(() => {});

  const go = (p: VoicePhase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const stop = useCallback(() => {
    on.current = false;
    setActive(false);
    go('idle');
    setInterim('');
    try {
      rec.current?.abort?.();
    } catch {
      /* already stopped */
    }
    rec.current = undefined;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  const fail = useCallback((e: DictationError) => {
    setError(e);
    stop();
  }, [stop]);

  const listen = useCallback(() => {
    if (!on.current) return;
    const r = newRecognition();
    if (!r) return fail('other');
    r.lang = latest.current.lang === 'fr' ? 'fr-CA' : 'en-CA';
    r.continuous = false;
    r.interimResults = true;
    let heard = '';
    r.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) heard += `${res[0].transcript} `;
        else live += res[0].transcript;
      }
      setInterim(live || heard.trim());
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return; // silence: onend reopens the microphone
      fail(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : e.error === 'audio-capture' ? 'nomic' : e.error === 'network' ? 'network' : 'other');
    };
    r.onend = () => {
      rec.current = undefined;
      setInterim('');
      if (!on.current || phaseRef.current !== 'listening') return;
      const text = heard.trim();
      if (text) {
        go('thinking');
        latest.current.onHeard(text);
      } else {
        window.setTimeout(() => listenRef.current(), 250); // nothing said: keep listening
      }
    };
    rec.current = r;
    go('listening');
    try {
      r.start();
    } catch {
      fail('other');
    }
  }, [fail]);
  listenRef.current = listen;

  /** Reads `text` aloud, then opens the microphone again. Does nothing when the conversation is off. */
  const say = useCallback((text: string) => {
    if (!on.current) return;
    if (!('speechSynthesis' in window) || !text.trim()) return listen();
    go('speaking');
    try {
      rec.current?.abort?.();
    } catch {
      /* already stopped */
    }
    const next = () => {
      if (on.current && phaseRef.current === 'speaking') listenRef.current();
    };
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = latest.current.lang === 'fr' ? 'fr-CA' : 'en-CA';
      const v = pickVoice(latest.current.lang);
      if (v) u.voice = v;
      u.rate = 1.03;
      u.onend = next;
      u.onerror = next;
      synth.speak(u);
    } catch {
      next(); // no usable speech output: the text is on screen, keep listening
    }
  }, [listen]);

  /** Opens the microphone again after a turn that has nothing to read (an error, for instance). */
  const resume = useCallback(() => {
    if (on.current && phaseRef.current !== 'speaking') listen();
  }, [listen]);

  /** Starts the conversation; `opening` is read first (usually the assistant's last message). */
  const start = useCallback((opening = '') => {
    if (!voiceChatSupported()) return setError('other');
    setError('');
    on.current = true;
    setActive(true);
    if (opening) say(opening);
    else listen();
  }, [listen, say]);

  useEffect(() => () => {
    on.current = false;
    try {
      rec.current?.abort?.();
    } catch {
      /* already stopped */
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  return { supported: voiceChatSupported(), active, phase, interim, error, start, stop, say, resume };
}
