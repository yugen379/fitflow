import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronLeft, Send, Sparkles, Loader2, Mic } from 'lucide-react';
import { useNav } from '../lib/useNav';
import { useAuth } from '../hooks/useAuth';
import { useUnits } from '../hooks/useUnits';
import { PremiumGate } from '../components/PremiumGate';
import { canUse } from '../lib/features';
import { askCoach, CoachChatMessage } from '../services/geminiService';
import { buildCoachContext } from '../lib/coachContext';
import { haptic } from '../lib/haptics';
import { useToast } from '../hooks/useToast';
import { AIEntityOrb } from '../components/3d/AIEntityOrb';
import type { EntityState } from '../components/3d/AIEntityOrb';
import { t, msg, tDyn } from '../i18n/i18n';
import { startVoiceInput, voiceInputAvailable } from '../lib/voiceInput';

/** Voice for read-aloud and dictation, in the app's language. */

const STORAGE_KEY = (uid: string) => `ff_coach_chat_${uid}`;
export const FREE_COACH_PER_DAY = 3;

// Shown and sent in the person's language: the coach answers in it too.
const STARTERS = [
  msg('What should I eat after my workout?'),
  msg('How do I do a proper squat?'),
  msg("I'm too tired — should I train today?"),
  msg('How can I break my plateau?'),
  msg('Build me a 20-minute home workout'),
];

export const Coach: React.FC = () => {
  const navigate = useNav();
  const { profile } = useAuth();
  const units = useUnits();
  const { showToast } = useToast();
  const [messages, setMessages] = useState<CoachChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  /**
   * Back out of the transcript WITHOUT leaving the Coach.
   *
   * The screen has two states — the standby view (orb + starters) and the
   * transcript — but they were both derived from `messages.length`, so once a
   * question had been asked there was no way back to standby: the header's back
   * button popped the whole route and dumped the user on Home. This flag
   * separates "which view" from "is there history", so back returns to standby
   * and the conversation is still there (it also survives in localStorage).
   */
  const [standby, setStandby] = useState(false);

  // Free users get FREE_COACH_PER_DAY messages a day (the server enforces the
  // same number; this local count only drives the "x of 3 left" label). The
  // chat used to be a hard Pro wall, so most people never met the coach.
  const isPro = canUse('coach-chat', profile);
  const dayKey = new Date().toISOString().slice(0, 10);
  const freeKey = profile?.uid ? `ff_coach_free_${profile.uid}_${dayKey}` : '';
  const [freeUsed, setFreeUsed] = useState(0);
  useEffect(() => {
    if (!freeKey) return;
    try { setFreeUsed(Number(localStorage.getItem(freeKey)) || 0); } catch {}
  }, [freeKey]);
  const freeLeft = Math.max(0, FREE_COACH_PER_DAY - freeUsed);
  const locked = !isPro && freeLeft === 0;
  const bumpFree = (n: number) => {
    setFreeUsed(n);
    try { if (freeKey) localStorage.setItem(freeKey, String(n)); } catch {}
  };

  /**
   * Conversation state for the 3D entity. `responding` is inferred from the
   * newest message being the assistant's while nothing is in flight — the point
   * where the reply has landed and is being read.
   */
  const entityState: EntityState = listening
    ? 'listening'
    : thinking
      ? 'thinking'
      : messages.length > 0 && messages[messages.length - 1]?.role === 'coach'
        ? 'responding'
        : 'idle';
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stopVoiceRef = useRef<(() => void) | null>(null);
  // Voice typing: native recogniser in the app, Web Speech in a browser. The mic
  // is only shown where one of them exists (see lib/voiceInput).
  const [voiceSupported, setVoiceSupported] = useState(false);
  useEffect(() => {
    let alive = true;
    void voiceInputAvailable().then((ok) => { if (alive) setVoiceSupported(ok); });
    return () => { alive = false; stopVoiceRef.current?.(); };
  }, []);

  // Load saved conversation on mount. Once per person: on each return to the tab it put the saved copy over an answer that had come
  // in while another tab was open.
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!profile?.uid || loadedFor.current === profile.uid) return;
    loadedFor.current = profile.uid;
    try {
      const raw = localStorage.getItem(STORAGE_KEY(profile.uid));
      if (raw) setMessages(JSON.parse(raw));
    } catch {}
  }, [profile?.uid]);

  // Persist conversation
  useEffect(() => {
    if (!profile?.uid) return;
    try { localStorage.setItem(STORAGE_KEY(profile.uid), JSON.stringify(messages.slice(-40))); } catch {}
  }, [messages, profile?.uid]);

  // Auto-scroll on new messages
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, thinking]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || thinking) return;
    // The composer is wrapped in a PremiumGate, so this is unreachable in
    // normal use. It stays because a Gemini call costs real money and a
    // rendering bug must not be able to spend it. The server enforces the
    // same rule independently — see functions geminiProxy.
    if (locked) return;
    haptic('light');
    // Sending always means "show me the transcript", including from standby.
    setStandby(false);
    const userMsg: CoachChatMessage = { role: 'user', text: message };
    const next = [...messages, userMsg];
    setMessages(next);
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setThinking(true);
    try {
      // Today's meals, totals and targets ride along with the question so the
      // coach answers from the user's real day (the transcript stays clean).
      const context = await buildCoachContext(profile);
      const reply = await askCoach(`${message}\n\n${context}`, next.slice(0, -1), {
        goal: profile?.goal,
        weight: profile?.weight,
        age: profile?.age,
        // The data above stays metric; the coach is told to answer in these.
        units: units.prefs,
      });
      setMessages([...next, { role: 'coach', text: reply }]);
      if (!isPro) bumpFree(freeUsed + 1);
    } catch (e: any) {
      if (e?.message === 'coach_pro_only') {
        bumpFree(FREE_COACH_PER_DAY);
        setMessages([...next, { role: 'coach', text: t("Coach chat is part of FitFlow Pro. Upgrade to ask me anything, any time.") }]);
        return;
      }
      if (e?.message === 'coach_trial_used') {
        bumpFree(FREE_COACH_PER_DAY);
        setMessages([...next, { role: 'coach', text: t("That's your free coach messages for today. FitFlow Pro unlocks unlimited coaching — or come back tomorrow for 3 more.") }]);
        return;
      }
      setMessages([...next, { role: 'coach', text: t("Sorry — I hit an error. Try again.") }]);
    } finally {
      setThinking(false);
    }
  };

  /** Speech fills the text box (live), so the user can check or edit before sending. */
  const handleVoice = async () => {
    if (listening) { stopVoiceRef.current?.(); return; }
    haptic('selection');
    const before = input.trim();
    setListening(true);
    stopVoiceRef.current = await startVoiceInput({
      onText: (heard) => {
        const text = before ? `${before} ${heard}` : heard;
        setInput(text);
        const el = textareaRef.current;
        if (el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 120) + 'px'; }
      },
      onEnd: () => { setListening(false); stopVoiceRef.current = null; textareaRef.current?.focus(); },
      onError: (err) => {
        if (err === 'denied') showToast(t('Microphone blocked — allow it in your phone settings'), 'error');
        else if (err === 'failed') showToast(t('Could not hear that — try again'), 'info');
      },
    });
  };

  return (
    <div className="flex flex-col h-dvh bg-bg relative overflow-hidden">

      <header className="px-4 pt-4 pb-3 flex items-center gap-3 relative z-10 border-b border-white/[0.05]">
        <button
          onClick={() => {
            // One step at a time: transcript -> standby -> out of the Coach.
            if (messages.length > 0 && !standby) {
              setStandby(true);
              return;
            }
            // An explicit route, not navigate(-1): the Coach can be reached
            // from the dock, from Home, or by deep link, and popping history
            // from a deep link walks the user out of the app entirely.
            navigate('/');
          }}
          className="w-10 h-10 glass rounded-xl flex items-center justify-center text-text-dim hover:text-white"
          aria-label={messages.length > 0 && !standby ? t('Back to coach standby') : t('Back')}
        >
          <ChevronLeft size={18} />
        </button>
        <div className="flex-1">
          <p className="text-eyebrow text-accent">{t('AI Coach')}</p>
          <h1 className="font-display text-xl font-bold text-white tracking-tight leading-tight">{t('Ask anything')}</h1>
        </div>
        <div className="w-10 h-10 ai-gradient-box rounded-xl flex items-center justify-center">
          <Sparkles size={16} className="text-accent" />
        </div>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3 relative z-10">
        {messages.length === 0 || standby ? (
          <div className="flex flex-col items-center text-center gap-5 pt-8">
            {/* The entity, not a logo: shape and particle density track the
                conversation state, so "listening" and "thinking" are legible
                without a label. */}
            <div className="w-40 mx-auto -mb-2">
              <AIEntityOrb state={entityState} />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-white tracking-tight">
                {t('Your coach is on standby.')}
              </h2>
              <p className="text-text-dim text-sm mt-2 max-w-xs mx-auto leading-relaxed">
                {t('Ask about training, nutrition, recovery, or motivation. I remember our conversation.')}
              </p>
            </div>
            {messages.length > 0 ? (
              <button
                onClick={() => setStandby(false)}
                className="w-full h-12 rounded-2xl bg-accent text-bg font-semibold text-sm active:scale-[0.98] transition-transform"
              >
                {t('Resume conversation ({n} messages)', { n: messages.length })}
              </button>
            ) : null}

            <div className="w-full space-y-2 pt-2">
              {STARTERS.map((s, i) => (
                <motion.button
                  key={s}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 + i * 0.06 }}
                  onClick={() => send(tDyn(s))}
                  className="w-full text-left glass px-4 py-3 rounded-2xl text-sm text-white/85 hover:text-white hover:border-accent/30 transition-colors"
                >
                  <span className="text-accent mr-2">›</span>{tDyn(s)}
                </motion.button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 240, damping: 22 }}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div className={`max-w-[85%] flex gap-2 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                {m.role === 'coach' && (
                  <div className="w-7 h-7 shrink-0 rounded-full bg-accent/12 border border-accent/25 flex items-center justify-center mt-1">
                    <Sparkles size={12} className="text-accent" />
                  </div>
                )}
                <div className={`px-4 py-3 rounded-2xl ${
                  m.role === 'user'
                    ? 'bg-accent text-bg rounded-tr-md'
                    : 'glass text-white rounded-tl-md'
                }`}>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{m.text}</p>
                </div>
              </div>
            </motion.div>
          ))
        )}

        <AnimatePresence>
          {thinking && (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex gap-2"
            >
              <div className="w-7 h-7 rounded-full bg-accent/12 border border-accent/25 flex items-center justify-center mt-1">
                <Sparkles size={12} className="text-accent" />
              </div>
              <div className="glass px-4 py-3 rounded-2xl rounded-tl-md flex items-center gap-1.5">
                <motion.span
                  className="w-1.5 h-1.5 bg-accent rounded-full"
                  animate={{ opacity: [0.3, 1, 0.3] }}
                  transition={{ duration: 1, repeat: Infinity }}
                />
                <motion.span
                  className="w-1.5 h-1.5 bg-accent rounded-full"
                  animate={{ opacity: [0.3, 1, 0.3] }}
                  transition={{ duration: 1, repeat: Infinity, delay: 0.2 }}
                />
                <motion.span
                  className="w-1.5 h-1.5 bg-accent rounded-full"
                  animate={{ opacity: [0.3, 1, 0.3] }}
                  transition={{ duration: 1, repeat: Infinity, delay: 0.4 }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* The bottom padding clears the floating dock (fixed, bottom-4, ~92px
          tall with its grab handle). Without it the textarea and Send button
          sat entirely underneath the dock — you could not type to the coach.
          Plain colour, no backdrop blur: the chat never runs behind this bar, so
          the blur showed nothing, yet it froze the first opening for 122 ms. */}
      <div
        className="px-3 pt-2 relative z-10 border-t border-white/[0.05] bg-bg"
        style={{ paddingBottom: 'calc(6.5rem + env(safe-area-inset-bottom, 0px))' }}
      >
        {/* Gate the composer, not the page: the header, the back button and
            the transcript all stay usable, and what is locked is exactly the
            thing Pro buys. */}
        {!isPro && !locked && (
          <p className="text-[11px] text-text-dim text-center pb-2">
            {t('{left} of {total} free coach messages left today', { left: freeLeft, total: FREE_COACH_PER_DAY })}
          </p>
        )}
        <PremiumGate feature="coach-chat" className="min-h-[64px]" unlocked={!locked}>
        <div className="glass rounded-2xl flex items-end gap-2 p-2">
          {voiceSupported && (
            <button
              type="button"
              onClick={handleVoice}
              disabled={thinking}
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors disabled:opacity-30 ${
                listening
                  ? 'bg-accent-2/15 border border-accent-2/30 text-accent-2'
                  : 'bg-white/[0.04] hover:bg-white/[0.08] text-text-dim hover:text-accent'
              }`}
              aria-label={listening ? t('Stop voice input') : t('Voice input')}
              aria-pressed={listening}
              data-testid="coach-mic"
            >
              {listening
                ? <motion.span animate={{ scale: [1, 1.15, 1] }} transition={{ duration: 1, repeat: Infinity }}><Mic size={16} /></motion.span>
                : <Mic size={16} />}
            </button>
          )}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              const el = e.target;
              el.style.height = 'auto';
              el.style.height = Math.min(el.scrollHeight, 120) + 'px';
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); }
            }}
            placeholder={listening ? t('Listening…') : t('Ask your coach…')}
            rows={1}
            className="flex-1 bg-transparent text-white text-sm placeholder:text-text-mute resize-none focus:outline-none py-2 max-h-[120px] leading-snug"
          />
          <button
            onClick={() => send(input)}
            disabled={!input.trim() || thinking}
            className="w-9 h-9 rounded-xl bg-accent text-bg flex items-center justify-center disabled:opacity-30 shrink-0"
            aria-label={t('Send')}
          >
            {thinking ? <Loader2 className="animate-spin" size={16} /> : <Send size={14} />}
          </button>
        </div>
        </PremiumGate>
      </div>
    </div>
  );
};
