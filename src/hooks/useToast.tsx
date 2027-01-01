import React, { createContext, useContext, useState, useCallback, useMemo, ReactNode, Suspense, lazy } from 'react';

import type { Toast, ToastVariant } from '../components/ToastViewport';
import { noteReviewError } from '../lib/reviewPrompt';
import { uiSound } from '../lib/uiSfx';

// Loaded on the first toast, not at boot — see components/ToastViewport.tsx.
const ToastViewport = lazy(() => import('../components/ToastViewport'));

interface ToastContextType {
  showToast: (message: string, variant?: ToastVariant, options?: { action?: Toast['action']; durationMs?: number }) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((message: string, variant: ToastVariant = 'success', options?: { action?: Toast['action']; durationMs?: number }) => {
    const id = Math.random().toString(36).substring(2, 9);
    // Never ask for a review right after the user saw something go wrong.
    if (variant === 'error') noteReviewError();
    // The toast is the confirmation: a soft chime when something landed, a low two-note when it failed.
    if (variant === 'error') uiSound('error', 'toast');
    else if (variant === 'success') uiSound('success', 'toast');
    setToasts((prev) => [...prev, { id, message, variant, action: options?.action }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, options?.durationMs ?? 3500);
  }, []);

  // the same object every time: a new one drew every page again when a toast came and when it went
  const value = useMemo(() => ({ showToast }), [showToast]);
  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="ff-toasts fixed bottom-40 left-4 right-4 z-[9999] flex flex-col items-center gap-2 pointer-events-none"
        aria-live="polite"
        aria-atomic="true"
      >
        {toasts.length > 0 && (
          <Suspense fallback={null}>
            <ToastViewport toasts={toasts} onDismiss={removeToast} />
          </Suspense>
        )}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};
