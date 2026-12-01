/**
 * Voice typing: speech -> text in the box, for the Coach chat.
 *
 * Android's WebView has no Web Speech API (no SpeechRecognition and no
 * speechSynthesis), which is why the old browser-only mic showed "not
 * supported" in the app and every "Listen" button did nothing. On native this
 * uses @capacitor-community/speech-recognition (Android's own recogniser, needs
 * RECORD_AUDIO); in a browser it falls back to the Web Speech API where one
 * exists. Where neither exists the caller hides the mic.
 */
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import type { PluginListenerHandle } from '@capacitor/core';
import { getLanguage, type Lang } from '../i18n/i18n';

export const SPEECH_LANG: Record<Lang, string> = { en: 'en-US', ms: 'ms-MY', id: 'id-ID', es: 'es-ES', pt: 'pt-BR', hi: 'hi-IN' };
export const speechLang = (lang: Lang = getLanguage()): string => SPEECH_LANG[lang] || 'en-US';

type WebSR = new () => {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void; stop: () => void;
};
const webSR = (): WebSR | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: WebSR; webkitSpeechRecognition?: WebSR };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

export type VoiceError = 'denied' | 'unavailable' | 'failed';

export interface VoiceHandlers {
  /** Called with the full text heard so far (replace, don't append). */
  onText: (text: string) => void;
  /** Called once when listening ends, for any reason. */
  onEnd: () => void;
  onError: (error: VoiceError) => void;
}

/** Whether this device can do voice typing at all. Never throws. */
export const voiceInputAvailable = async (): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    try { return (await SpeechRecognition.available()).available; } catch { return false; }
  }
  return webSR() !== null;
};

/** Start listening; resolves to a stop function. Errors go to onError, never thrown. */
export const startVoiceInput = async (h: VoiceHandlers): Promise<() => void> => {
  let ended = false;
  const end = () => { if (!ended) { ended = true; h.onEnd(); } };

  if (Capacitor.isNativePlatform()) {
    const handles: PluginListenerHandle[] = [];
    const cleanup = () => { for (const x of handles) void x.remove(); handles.length = 0; };
    try {
      let perm = (await SpeechRecognition.checkPermissions()).speechRecognition;
      if (perm !== 'granted') perm = (await SpeechRecognition.requestPermissions()).speechRecognition;
      if (perm !== 'granted') { h.onError('denied'); end(); return () => {}; }
      handles.push(await SpeechRecognition.addListener('partialResults', (d) => {
        const text = d.matches?.[0];
        if (text) h.onText(text);
      }));
      handles.push(await SpeechRecognition.addListener('listeningState', (d) => {
        if (d.status === 'stopped') { cleanup(); end(); }
      }));
      // With partialResults the promise resolves at once; text arrives via the listener.
      const res = await SpeechRecognition.start({ language: speechLang(), maxResults: 1, partialResults: true, popup: false });
      if (res?.matches?.[0]) h.onText(res.matches[0]);
    } catch {
      cleanup();
      h.onError('failed');
      end();
    }
    return () => { void SpeechRecognition.stop().catch(() => {}); };
  }

  const SR = webSR();
  if (!SR) { h.onError('unavailable'); end(); return () => {}; }
  const rec = new SR();
  rec.lang = speechLang();
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    let text = '';
    for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
    if (text) h.onText(text.trim());
  };
  rec.onerror = (e) => { h.onError(e?.error === 'not-allowed' || e?.error === 'service-not-allowed' ? 'denied' : 'failed'); };
  rec.onend = end;
  try { rec.start(); } catch { h.onError('failed'); end(); }
  return () => { try { rec.stop(); } catch { /* already stopped */ } };
};
