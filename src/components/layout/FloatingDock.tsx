/**
 * Floating spatial navigation dock.
 *
 * A frosted glass bar that hovers above the content rather than sitting on the
 * edge of the screen, with an active pill that slides between tabs — so the
 * indicator physically travels rather than fading out and in somewhere else.
 * That continuity is the whole point: it tells you where you came from. (It is
 * a CSS transform, not a shared `layoutId`: see the note on the pill below.)
 *
 * Carried over from the previous dock because they were right:
 *   • swipe down to dismiss, swipe up (or tap the tab) to bring it back;
 *   • route chunks prefetch the moment a finger lands on a tab, so the
 *     navigation itself resolves from cache.
 *
 * Accessibility: every item is a real link with a visible label, the active one
 * carries `aria-current`, and every target clears 44px.
 */

import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { PanInfo } from 'motion/react';
import { ChevronUp, Dumbbell, Home, Sparkles, User, Utensils } from 'lucide-react';

import { cn } from '../../lib/utils';
import { haptic } from '../../lib/haptics';
import { prefetchPathHandlers } from '../../lib/prefetch';
import { SPRING } from '../../lib/motion';
import { swapNow } from '../../lib/AppRouter';
import { spawnRipple } from '../ui/WaterRipple';
import { msg, t, tDyn } from '../../i18n/i18n';

// Five tabs, not seven: at phone width seven made the labels 9.5px and the
// targets cramped. Steps is reached from the Step Hub card on Home, Awards
// from the Profile menu (and from the Steps page).
const navItems = [
  { id: 'home', label: msg('Home'), icon: Home, path: '/' },
  { id: 'track', label: msg('Fuel'), icon: Utensils, path: '/track' },
  { id: 'workout', label: msg('Train'), icon: Dumbbell, path: '/workout' },
  { id: 'coach', label: msg('Coach'), icon: Sparkles, path: '/coach' },
  { id: 'profile', label: msg('You'), icon: User, path: '/profile' },
];

/**
 * The route-dependent half of the dock. It lives in its own component so a
 * navigation re-renders only this, never the draggable wrapper above it: motion
 * calls projection.willUpdate() on EVERY render of a drag element, which
 * measured the page's scroll and layout (measureScroll, ~220 ms at 4x CPU) at
 * the exact moment the new tab was being shown.
 */
const DockNav: React.FC = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // The tab just tapped. The highlight moves to it in the very next frame and the screen is swapped right after that frame, so a
  // tap answers at once however heavy the tab being opened is.
  const [tapped, setTapped] = useState<string | null>(null);
  useEffect(() => { setTapped(null); }, [pathname]);
  const shown = tapped ?? pathname;
  // Same matching as NavLink: Home only on exactly "/", the rest by prefix.
  const activeIndex = navItems.findIndex((item) =>
    item.path === '/' ? shown === '/' : shown === item.path || shown.startsWith(`${item.path}/`));
  return (
    <nav
      id="bottom-nav"
      aria-label={t('Primary')}
      className="glass-spatial relative h-[4.25rem] px-2 flex justify-between items-center gap-0.5"
      style={{ borderRadius: '1.5rem' }}
    >
      {/* The active-tab highlight: ONE element slid by a CSS transform.
          It used a shared-layout animation (layoutId), which made the
          animation library measure element boxes on every tab switch —
          forced synchronous layout at the exact moment the new tab was
          being shown. Five equal slots make the position plain
          arithmetic, so nothing is measured and the slide runs on the GPU. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-2 top-1/2 -translate-y-1/2 h-[3.25rem]">
        <div
          className="h-full relative"
          style={{
            width: 'calc((100% - 0.5rem) / 5)',
            transform: `translateX(calc(${Math.max(activeIndex, 0)} * (100% + 0.125rem)))`,
            opacity: activeIndex < 0 ? 0 : 1,
            transition: 'transform 320ms cubic-bezier(0.2, 0.9, 0.25, 1.05), opacity 160ms ease-out',
          }}
        >
          <div
            className="absolute inset-x-0.5 inset-y-0 rounded-2xl"
            style={{
              background: 'rgba(204,255,0,0.11)',
              border: '1px solid rgba(204,255,0,0.28)',
              boxShadow: '0 0 22px -6px rgba(204,255,0,0.55), inset 0 1px 0 rgba(255,255,255,0.1)',
            }}
          />
        </div>
      </div>
      {navItems.map((item, index) => {
        // Both the ripple and the prefetcher want onPointerDown, and a
        // spread would silently win over an inline handler declared
        // above it. Compose explicitly so a tap does both.
        const prefetch = prefetchPathHandlers(item.path);
        const isActive = index === activeIndex;
        return (
        <NavLink
          key={item.id}
          to={item.path}
          end={item.path === '/'}
          onPointerEnter={prefetch.onPointerEnter}
          onFocus={prefetch.onFocus}
          onPointerDown={(event) => {
            void haptic('selection');
            spawnRipple(event.currentTarget, event.clientX, event.clientY, 'lime');
            prefetch.onPointerDown();
          }}
          onClick={(event) => {
            // a plain tap only: open-in-new-tab and the like stay the link's own business
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (pathname === item.path) { navigate(item.path, { replace: true }); return; } // what the link itself did
            setTapped(item.path);
            requestAnimationFrame(() => window.setTimeout(() => swapNow(() => navigate(item.path)), 0));
          }}
          className="flex-1 min-w-0 relative overflow-hidden rounded-2xl isolate"
        >
            <div className="relative flex flex-col items-center justify-center py-2 min-h-[3.25rem]">
              <div
                className={cn(
                  'relative flex flex-col items-center justify-center gap-1 transition-colors duration-200',
                  isActive ? 'text-accent' : 'text-text-dim',
                )}
              >
                <TabIcon icon={item.icon} active={isActive} />
                <span className="text-[11px] font-semibold tracking-tight leading-none">{tDyn(item.label)}</span>
              </div>
            </div>
        </NavLink>
        );
      })}
    </nav>
  );
};

const FloatingDockImpl: React.FC = () => {
  const [hidden, setHidden] = useState(false);
  // While the on-screen keyboard is up, the dock sat on top of it and squeezed
  // the Coach chat into a strip. A text field being focused is the reliable
  // signal across Android WebViews (visualViewport resizing is not).
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (el: Element | null) =>
      !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' &&
        !['checkbox', 'radio', 'button', 'range', 'file', 'submit'].includes((el as HTMLInputElement).type)) ||
        (el as HTMLElement).isContentEditable);
    const sync = () => setTyping(isField(document.activeElement));
    const later = () => { setTimeout(sync, 0); };
    // Android's Back closes the keyboard but leaves the field focused, so the dock
    // stayed hidden for good. The window growing back to full height means the
    // keyboard is gone: drop the focus so the dock returns.
    let tallest = window.innerHeight;
    const onResize = () => {
      tallest = Math.max(tallest, window.innerHeight);
      const el = document.activeElement as HTMLElement | null;
      if (window.innerHeight >= tallest - 80 && isField(el)) el?.blur();
    };
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', later);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', later);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  const handleDragEnd = (_event: unknown, info: PanInfo) => {
    if (info.offset.y > 28 || info.velocity.y > 400) {
      void haptic('medium');
      setHidden(true);
    } else if (info.offset.y < -28 || info.velocity.y < -400) {
      void haptic('medium');
      setHidden(false);
    }
  };

  return (
    <>
      <AnimatePresence>
        {!hidden && !typing && (
          <motion.div
            key="dock"
            initial={{ y: 120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 140, opacity: 0 }}
            transition={SPRING.fluid}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.6 }}
            onDragEnd={handleDragEnd}
            className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[94%] max-w-md z-[60] safe-area-bottom touch-pan-x"
          >
            {/* Grab handle — communicates the swipe affordance. */}
            <div className="flex justify-center pb-1.5 cursor-grab active:cursor-grabbing select-none">
              <div className="w-10 h-1 rounded-full bg-white/15" />
            </div>

            <DockNav />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pull-tab, so a dismissed dock is always recoverable. */}
      <AnimatePresence>
        {hidden && (
          <motion.button
            key="dock-tab"
            type="button"
            initial={{ y: 60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 60, opacity: 0 }}
            transition={SPRING.snap}
            onClick={() => {
              void haptic('medium');
              setHidden(false);
            }}
            aria-label={t('Show navigation')}
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] w-16 h-11 rounded-2xl glass-spatial flex items-center justify-center text-text-dim active:scale-95 transition-transform"
          >
            <ChevronUp size={18} aria-hidden="true" />
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
};

// Memoised: the parent layout re-renders on navigation, and that must not reach
// the drag wrapper either (see DockNav).

// Duolingo-style tab hit: the icon squashes down, springs up taller than itself,
// lands, and a small lime burst pops behind it. Only on becoming active; reduced
// motion keeps it still.
const TabIcon: React.FC<{ icon: React.ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean | 'true' }>; active: boolean }> = ({ icon: Icon, active }) => {
  const still = !!useReducedMotion();
  const hit = active && !still;
  return (
    <motion.span key={active ? 'on' : 'off'} className="relative inline-flex" style={{ originY: 1 }}
      initial={hit ? { scaleX: 1, scaleY: 1, y: 0 } : false}
      animate={hit ? { scaleX: [1, 1.25, 0.86, 1.06, 1], scaleY: [1, 0.72, 1.2, 0.95, 1], y: [0, 1, -5, 0, 0] } : { scaleX: 1, scaleY: 1, y: 0 }}
      transition={hit ? { duration: 0.46, times: [0, 0.2, 0.5, 0.78, 1], ease: 'easeOut' } : { duration: 0 }}>
      <Icon size={21} strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
      {hit && Array.from({ length: 5 }, (_, i) => {
        const ang = -Math.PI / 2 + ((i - 2) / 4) * Math.PI * 1.1;
        return (
          <motion.span key={i} aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-[3px] w-[3px] -ml-[1.5px] -mt-[1.5px] rounded-full bg-accent"
            initial={{ x: 0, y: 0, opacity: 0 }} animate={{ x: Math.cos(ang) * 17, y: Math.sin(ang) * 17, opacity: [0, 1, 0] }}
            transition={{ duration: 0.42, delay: 0.12, ease: 'easeOut' }} />
        );
      })}
    </motion.span>
  );
};

export const FloatingDock = React.memo(FloatingDockImpl);

export default FloatingDock;
