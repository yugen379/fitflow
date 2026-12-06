import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './character.css';
import { PhoneFramePreview } from './PhoneFramePreview';

const rootEl = document.getElementById('character-root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <PhoneFramePreview />
    </React.StrictMode>,
  );
}
