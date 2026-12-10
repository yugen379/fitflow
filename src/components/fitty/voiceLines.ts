// Which sticker lines have the owner's recorded voice (see scripts/voice-lines.mjs).
// A recording is English, so it is only used when the app shows that English line.
import { getLanguage } from '../../i18n/i18n';
import { VOICE_LINES } from './voiceLines.generated';

const FILES = import.meta.glob('../../assets/fitty/voice/*.{mp3,m4a}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export interface VoiceLine { src: string; levels: number[] }

export const voiceFor = (english: string): VoiceLine | null => {
  if (getLanguage() !== 'en') return null;
  const entry = VOICE_LINES[english];
  const src = entry && FILES[`../../assets/fitty/voice/${entry.file}`];
  return entry && src ? { src, levels: entry.levels } : null;
};
