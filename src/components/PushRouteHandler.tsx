// Opens the screen a tapped push is about (src/services/pushOpenService.ts).
// Mounted only inside the signed-in app with a complete profile, so a tap that
// cold-starts the app waits through sign-in and never lands on Login or
// Onboarding. Each tap is taken once (takePushRoute), so it never opens twice.
import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  OPEN_MEAL_LOG_EVENT, OPEN_MEAL_LOG_FLAG, PUSH_COMEBACK_EVENT, PUSH_COMEBACK_FLAG,
  subscribePushRoute, takePushRoute,
} from '../lib/pushRoute';

const setFlag = (k: string) => { try { sessionStorage.setItem(k, '1'); } catch { /* storage blocked */ } };

export const PushRouteHandler: React.FC = () => {
  const navigate = useNavigate();
  React.useEffect(() => {
    const go = () => {
      const r = takePushRoute();
      if (!r) return;
      // Flags first: the screen reads them when it shows, the event covers a
      // screen that is already on show.
      if (r.intent === 'meals') setFlag(OPEN_MEAL_LOG_FLAG);
      if (r.intent === 'comeback') setFlag(PUSH_COMEBACK_FLAG);
      navigate(r.route);
      const ev = r.intent === 'meals' ? OPEN_MEAL_LOG_EVENT : r.intent === 'comeback' ? PUSH_COMEBACK_EVENT : null;
      if (ev) window.setTimeout(() => window.dispatchEvent(new Event(ev)), 0);
    };
    go();
    return subscribePushRoute(go);
  }, [navigate]);
  return null;
};
