import React, { useState, useEffect } from 'react';
import { X, Send, Loader2, MessageCircle, Flag, Ban } from 'lucide-react';
import { motion } from 'motion/react';
import { useAuth } from '../hooks/useAuth';
import { addComment, reportContent, blockUser } from '../services/dataService';
import { query, collection, orderBy, onSnapshot, limit } from 'firebase/firestore';
import { db, safeUnsubscribe } from '../lib/firestore';
import { LoadingBar } from './LoadingBar';
import { Post } from '../types';
import { Avatar } from './Avatar';
import { ReportModal } from './ReportModal';
import { useToast } from '../hooks/useToast';
import { landed } from '../lib/landed';
import { t } from '../i18n/i18n';
import { hasBadWords, maskBadWords } from '../lib/cleanWords';

import { useBackHandler } from '../lib/backButton';
export const CommentModal: React.FC<{ isOpen: boolean; onClose: () => void; post: Post | null }> = ({ isOpen, onClose, post }) => {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const [content, setContent] = useState('');
  const [comments, setComments] = useState<any[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [reportComment, setReportComment] = useState<any | null>(null);
  // Android Back closes this overlay instead of leaving the page behind it.
  useBackHandler(isOpen && !!post, () => { onClose(); return true; });

  useEffect(() => {
    if (!post?.id || !isOpen) return;
    const q = query(
      collection(db, `posts/${post.id}/comments`),
      // The newest 50, shown oldest first: ascending, the 51st comment never appeared, not even to its writer.
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const unsubscribe = onSnapshot(q, (snap) => {
      setComments(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })).reverse());
      setLoading(false);
    }, () => setLoading(false));
    return () => safeUnsubscribe(unsubscribe);
  }, [post?.id, isOpen]);

  useEffect(() => {
    if (!user || !isOpen) return;
    const unsub = onSnapshot(collection(db, `users/${user.uid}/blocks`), (snap) => {
      setBlockedIds(new Set(snap.docs.map(d => d.id)));
    }, () => { /* keeps the last list */ });
    return () => safeUnsubscribe(unsub);
  }, [user, isOpen]);

  const handleReportComment = async (reason: string) => {
    if (!user || !post?.id || !reportComment) return;
    await landed(reportContent({
      reporterId: user.uid,
      targetType: 'comment',
      targetId: reportComment.id,
      reportedUserId: reportComment.userId,
      postId: post.id,
      reason,
    })).catch((e) => { showToast(t('Something went wrong. Try again.'), 'error'); throw e; });
    showToast(t('Report submitted. Thank you.'), 'success');
  };

  const handleBlockFromComment = async (comment: any) => {
    if (!user) return;
    if (!window.confirm(t("Block {name}? You won't see their posts or comments anymore.", { name: comment.username }))) return;
    try { await landed(blockUser(user.uid, comment.userId)); }
    catch { showToast(t('Something went wrong. Try again.'), 'error'); return; }
    showToast(t('Blocked {name}', { name: comment.username }), 'success');
  };

  const handleSubmit = async () => {
    if (isSubmitting || !user || !profile || !post?.id || !content.trim()) return;
    if (hasBadWords(content)) { showToast(t('Please keep it friendly. Some words are not allowed here.'), 'error'); return; }
    setIsSubmitting(true);
    try {
      await landed(addComment(post.id, user.uid, profile.displayName, profile.photoURL, content));
      setContent('');
    } catch (e) { console.error(e); showToast(t('Something went wrong. Try again.'), 'error'); }
    finally { setIsSubmitting(false); }
  };

  if (!isOpen || !post) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center">
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose}
      />
      <motion.div
        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 28 }}
        className="relative w-full max-w-lg bg-surface border border-white/[0.06] sm:rounded-3xl rounded-t-3xl flex flex-col h-[85vh] sm:h-[600px]"
      >
        <div className="flex justify-between items-center p-5 border-b border-white/[0.06]">
          <div>
            <p className="text-eyebrow text-accent">{t('Comments')}</p>
            <p className="text-sm text-white font-medium mt-0.5">{t("On {name}'s post", { name: post.username })}</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-xl bg-white/[0.04] flex items-center justify-center text-text-dim" aria-label={t('Close')}>
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <LoadingBar label={t('Loading comments')} />
            </div>
          ) : comments.filter(c => !blockedIds.has(c.userId)).length > 0 ? (
            comments.filter(c => !blockedIds.has(c.userId)).map((comment) => (
              <div key={comment.id} className="flex gap-3 group">
                <Avatar src={comment.userPhoto} name={comment.username} size={32} />
                <div className="flex-1 space-y-1 min-w-0">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-white">{maskBadWords(comment.username)}</span>
                    <span className="text-xs text-text-mute">
                      {comment.createdAt?.toDate?.().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-sm text-white/85 leading-relaxed break-words">{maskBadWords(comment.content)}</p>
                </div>
                {comment.userId !== user?.uid && (
                  <div className="flex items-start gap-1 opacity-60">
                    <button
                      onClick={() => setReportComment(comment)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-text-mute hover:text-accent-2 transition-colors"
                      aria-label={t('Report comment')}
                      title={t('Report')}
                    >
                      <Flag size={13} />
                    </button>
                    <button
                      onClick={() => handleBlockFromComment(comment)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-text-mute hover:text-accent-2 transition-colors"
                      aria-label={t('Block user')}
                      title={t('Block')}
                    >
                      <Ban size={13} />
                    </button>
                  </div>
                )}
              </div>
            ))
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center gap-3 opacity-60">
              <MessageCircle size={32} className="text-text-dim/40" />
              <p className="text-sm text-text-dim">{t('Be the first to comment.')}</p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-white/[0.06] bg-surface-2/50">
          <div className="flex items-center gap-3">
            <Avatar src={profile?.photoURL} name={profile?.displayName} size={32} />
            <div className="flex-1 relative">
              <input
                placeholder={t('Write a comment…')}
                className="w-full glass rounded-xl pl-4 pr-11 h-11 text-sm text-white placeholder:text-text-dim/50 focus:outline-none focus:border-accent/40"
                maxLength={1000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
              />
              <button
                onClick={handleSubmit}
                disabled={isSubmitting || !content.trim()}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-accent text-bg flex items-center justify-center disabled:opacity-30"
                aria-label={t('Send')}
              >
                {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              </button>
            </div>
          </div>
        </div>
      </motion.div>

      <ReportModal
        isOpen={!!reportComment}
        onClose={() => setReportComment(null)}
        onSubmit={handleReportComment}
        targetLabel={reportComment ? t("{name}'s comment", { name: reportComment.username }) : undefined}
      />
    </div>
  );
};
