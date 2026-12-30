import React, { useState } from 'react';
import { X, Send, Loader2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useAuth } from '../hooks/useAuth';
import { createPost } from '../services/dataService';
import { useToast } from '../hooks/useToast';
import { landed } from '../lib/landed';
import { Avatar } from './Avatar';
import { t } from '../i18n/i18n';

import { useBackHandler } from '../lib/backButton';
export const CreatePostModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const [content, setContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Android Back closes this overlay instead of leaving the page behind it.
  useBackHandler(isOpen, () => { onClose(); return true; });

  const handleSubmit = async () => {
    if (!user || !profile || !content.trim()) return;
    setIsSubmitting(true);
    try {
      await landed(createPost(user.uid, profile.displayName, profile.photoURL, content));
      setContent('');
      onClose();
    } catch (error) {
      console.error(error);
      showToast(t('Something went wrong. Try again.'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose}
      />
      <motion.div
        initial={{ y: '100%' }} animate={{ y: 0 }}
        transition={{ type: 'spring', damping: 28 }}
        className="relative w-full max-w-lg bg-surface border border-white/[0.06] sm:rounded-3xl rounded-t-3xl p-5 space-y-4 max-h-[92dvh] overflow-y-auto overscroll-contain"
      >
        <div className="flex justify-between items-center">
          <div>
            <p className="text-eyebrow text-accent">{t('New post')}</p>
            <h2 className="font-display text-xl font-bold text-white tracking-tight">{t('Share your progress')}</h2>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-xl bg-white/[0.04] flex items-center justify-center text-text-dim" aria-label={t('Close')}>
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-3">
          <Avatar src={profile?.photoURL} name={profile?.displayName} size={40} />
          <textarea
            placeholder={t('What did you crush today?')}
            className="flex-1 glass rounded-2xl p-4 text-white text-sm placeholder:text-text-dim/50 focus:outline-none focus:border-accent/30 resize-none min-h-[120px]"
            maxLength={5000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            autoFocus
          />
        </div>

        <div className="flex justify-end pt-1">
          <button
            onClick={handleSubmit}
            disabled={isSubmitting || !content.trim()}
            className="btn-3d h-12 px-6 disabled:opacity-50"
          >
            {isSubmitting ? <Loader2 className="animate-spin" size={16} /> : <><Send size={14} /> {t('Post')}</>}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
