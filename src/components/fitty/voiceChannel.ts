// One voice at a time, app-wide. Every recorded voice or voiced clip (the win
// clip, his shout, a sticker's "Good job, buddy!", the welcome video, the
// re-entry sounds) goes through here: when one starts, whatever was speaking
// goes quiet at once, so two of them can never be heard over each other (the
// owner heard that as an echo, 2026-12-12). A video only goes mute, so its
// picture carries on; a plain sound is paused.
// The short synthesised UI tones in winSfx are not voices and do not use it.

let current: HTMLMediaElement | null = null;
/** A voice playing through the sound engine instead of a media element (winSfx speakThroughEngine). */
let engineStop: (() => void) | null = null;

const silence = (el: HTMLMediaElement): void => {
  try {
    if (el instanceof HTMLVideoElement) el.muted = true;
    else el.pause();
  } catch { /* already gone */ }
};

const audible = (el: HTMLMediaElement): boolean => !el.paused && !el.ended && !el.muted && el.volume > 0;

/** `el` is about to be heard: whatever else was speaking stops. */
export const takeVoice = (el: HTMLMediaElement): void => {
  engineStop?.();
  if (current && current !== el) silence(current);
  current = el;
};

/** A voice without a media element takes over; `stop` ends it when the next one starts. Returns how it gives the voice back. */
export const holdVoice = (stop: () => void): (() => void) => {
  engineStop?.();
  if (current) silence(current);
  current = null;
  engineStop = stop;
  return () => { if (engineStop === stop) engineStop = null; };
};

/** `el` has finished or been stopped. */
export const dropVoice = (el: HTMLMediaElement): void => {
  if (current === el) current = null;
};

/** Something is being heard right now. */
export const voiceBusy = (): boolean => engineStop !== null || (current !== null && audible(current));

/**
 * Follows a media element for its whole life: it takes the voice whenever it
 * becomes audible (starts playing unmuted, or is unmuted while playing) and
 * gives it back when it stops. Returns the detach function.
 */
export const speakThrough = (el: HTMLMediaElement, onHeard?: () => void): (() => void) => {
  const check = () => {
    if (audible(el)) { takeVoice(el); onHeard?.(); } else if (el.paused || el.ended || el.muted) dropVoice(el);
  };
  const stop = () => dropVoice(el);
  el.addEventListener('playing', check);
  el.addEventListener('volumechange', check);
  el.addEventListener('pause', stop);
  el.addEventListener('ended', stop);
  el.addEventListener('emptied', stop);
  return () => {
    el.removeEventListener('playing', check);
    el.removeEventListener('volumechange', check);
    el.removeEventListener('pause', stop);
    el.removeEventListener('ended', stop);
    el.removeEventListener('emptied', stop);
    dropVoice(el);
  };
};

/**
 * Plays a sound as the one voice: the previous voice is stopped right before
 * this one starts.
 */
export const playVoice = (el: HTMLMediaElement): Promise<void> => {
  speakThrough(el);
  takeVoice(el);
  return el.play();
};
