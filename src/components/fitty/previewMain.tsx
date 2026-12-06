import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { FittyShowcase } from './FittyShowcase';

const rootEl = document.getElementById('character-root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <FittyShowcase />
    </React.StrictMode>,
  );
}
