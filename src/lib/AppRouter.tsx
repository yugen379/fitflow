/**
 * react-router's BrowserRouter, with one addition: a navigation made through `swapNow` is shown at once.
 *
 * BrowserRouter puts every navigation in a React transition, so the new screen is built in small slices between animation frames. On a
 * busy phone that queue is the wait: the dock's highlight moved and the tab came 400 to 700 ms later (2026-12-28). The dock's five tabs are already
 * built (DockTabs), so showing one is a reveal and need not be sliced. Everything else keeps the transition.
 */
import React, { startTransition, useLayoutEffect, useState } from 'react';
import { Router, UNSAFE_createBrowserHistory as createBrowserHistory } from 'react-router-dom';

let now = false;

/** Run a navigation whose screen should replace this one without queueing behind animations. */
export const swapNow = (go: () => void): void => {
  now = true;
  try { go(); } finally { now = false; }
};

export const AppRouter: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [history] = useState(() => createBrowserHistory({ window, v5Compat: true }));
  const [at, setAt] = useState({ action: history.action, location: history.location });
  useLayoutEffect(() => history.listen((next) => {
    if (now) setAt(next); else startTransition(() => setAt(next));
  }), [history]);
  return <Router location={at.location} navigationType={at.action} navigator={history}>{children}</Router>;
};
