import React from 'react';
import { isIosApp } from '../lib/platform';
import { openExternal } from '../lib/openExternal';
import { t } from '../i18n/i18n';

/**
 * iPhone app: where health numbers come from, and "check with a doctor", next to
 * the numbers themselves (App Store rule 1.4.1). Renders nothing elsewhere.
 */
const SOURCES = {
  food: { name: 'Dietary Guidelines for Americans', url: 'https://www.dietaryguidelines.gov' },
  sleep: { name: 'CDC: About Sleep', url: 'https://www.cdc.gov/sleep/about/' },
  bmi: { name: 'CDC: Body Mass Index', url: 'https://www.cdc.gov/bmi/' },
  steps: { name: 'Compendium of Physical Activities', url: 'https://pacompendium.com' },
} as const;

export const HealthNote: React.FC<{ about: keyof typeof SOURCES }> = ({ about }) => {
  if (!isIosApp()) return null;
  const s = SOURCES[about];
  return (
    <p className="px-1 text-xs text-text-dim leading-relaxed" data-testid="health-note">
      {t('These numbers are general estimates for healthy adults, not medical advice. Check with a doctor before you change your diet or training.')}{' '}
      {t('Source:')}{' '}
      <button type="button" onClick={() => void openExternal(s.url)} className="text-accent underline underline-offset-2">{s.name}</button>
    </p>
  );
};
