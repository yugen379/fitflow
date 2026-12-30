import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Heart, MessageCircle, Share2, MoreHorizontal, Plus, Flag, Ban, Users, Flame, UserPlus, Trophy, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { likePost, blockUser, reportContent } from '../services/dataService';
import { Post } from '../types';
import { useAuth } from '../hooks/useAuth';
import { LoadingBar } from '../components/LoadingBar';
import { query, collection, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db, safeUnsubscribe } from '../lib/firestore';
import { landed } from '../lib/landed';
import { Logo } from '../components/Logo';
import { CreatePostModal } from '../components/CreatePostModal';
import { EditPostModal } from '../components/EditPostModal';
import { CommentModal } from '../components/CommentModal';
import { ReportModal } from '../components/ReportModal';
import { Avatar } from '../components/Avatar';
import { useToast } from '../hooks/useToast';
import { haptic } from '../lib/haptics';
import { t } from '../i18n/i18n';
import { maskBadWords } from '../lib/cleanWords';
import { FriendStreaksSection } from '../components/FriendStreaksSection';
import { FriendSocialSection } from '../components/FriendSocialSection';
import {
  FriendStreak, friendStreakErrorMessage, inviteFriendStreak, watchFriendStreaks,
} from '../services/friendStreakService';
import { FollowGraph, followUser, unfollowUser, watchFollowGraph } from '../services/followService';

/** Where I stand with another user, for the follow / streak buttons. */
type Relation = 'self' | 'blocked' | 'none' | 'following' | 'mutual' | 'paired';

export const Community: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPostModalOpen, setIsPostModalOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [commentingPost, setCommentingPost] = useState<Post | null>(null);
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'Feed' | 'Ranks'>('Feed');
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [reportTarget, setReportTarget] = useState<Post | null>(null);

  // Subscribe only once signed in, and again if the user changes. On a cold
  // start (deep link / reload straight into /community) these listeners used
  // to open before auth was restored; Firestore refused them, a refused
  // listener never recovers, and the feed sat on "Loading feed" forever.
  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(50));
    // Leaderboards read the public mirror. /users carries health, contact and
    // billing data and is owner-only.
    const uQ = query(collection(db, 'public_profiles'), orderBy('points', 'desc'), limit(10));

    const unsubPosts = onSnapshot(q, (snap) => {
      setPosts(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Post)));
      setLoading(false);
    }, () => setLoading(false));

    const unsubUsers = onSnapshot(uQ, (snap) => {
      setLeaderboard(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, () => { /* leaderboard is optional */ });

    return () => {
      safeUnsubscribe(unsubPosts);
      safeUnsubscribe(unsubUsers);
    };
  }, [uid]);

  // Subscribe to the people this user has blocked, so their content disappears.
  useEffect(() => {
    if (!user) { setBlockedIds(new Set()); return; }
    const unsub = onSnapshot(collection(db, `users/${user.uid}/blocks`), (snap) => {
      setBlockedIds(new Set(snap.docs.map(d => d.id)));
    }, () => { /* keeps the last list */ });
    return () => safeUnsubscribe(unsub);
  }, [user]);

  const visiblePosts = useMemo(
    () => posts.filter(p => !blockedIds.has(p.userId)),
    [posts, blockedIds],
  );

  // Friend streaks + the follow graph they are built on (mutual follows only).
  const [friendStreaks, setFriendStreaks] = useState<FriendStreak[] | null>(null);
  const [graph, setGraph] = useState<FollowGraph>({ following: new Set(), followers: new Set() });
  const [socialBusy, setSocialBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!uid) { setFriendStreaks(null); return; }
    const unsubStreaks = watchFriendStreaks(uid, setFriendStreaks, () => setFriendStreaks([]));
    const unsubGraph = watchFollowGraph(uid, setGraph, () => { /* follow buttons stay in their last state */ });
    return () => {
      safeUnsubscribe(unsubStreaks);
      safeUnsubscribe(unsubGraph);
    };
  }, [uid]);

  const relationTo = (other: string): Relation => {
    if (!uid || !other || other === uid) return 'self';
    if (blockedIds.has(other)) return 'blocked';
    if (friendStreaks?.some((s) => s.partnerUid === other)) return 'paired';
    if (!graph.following.has(other)) return 'none';
    return graph.followers.has(other) ? 'mutual' : 'following';
  };

  const handleFollow = async (other: string, name: string) => {
    if (!uid || socialBusy) return;
    const rel = relationTo(other);
    if (rel === 'self' || rel === 'blocked') return;
    if (rel !== 'none' && !window.confirm(t('Unfollow {name}?', { name }))) return;
    haptic('light');
    setSocialBusy(other);
    try {
      if (rel === 'none') {
        await followUser(uid, other);
        showToast(t('Following {name}', { name }), 'success');
      } else {
        await unfollowUser(uid, other);
      }
    } catch {
      showToast(t('Something went wrong. Try again.'), 'error');
    } finally {
      setSocialBusy(null);
    }
  };

  const handleInviteStreak = async (other: string, name: string) => {
    if (!uid || socialBusy || relationTo(other) !== 'mutual') return;
    haptic('medium');
    setSocialBusy(other);
    try {
      await inviteFriendStreak(other);
      showToast(t('Friend streak invite sent to {name}', { name }), 'success');
    } catch (e) {
      showToast(friendStreakErrorMessage(e), 'error');
    } finally {
      setSocialBusy(null);
    }
  };

  const handleLike = async (postId: string) => {
    if (!user) return;
    await likePost(postId, user.uid);
  };

  const handleBlock = async (post: Post) => {
    if (!user) return;
    if (!window.confirm(t("Block {name}? You won't see their posts or comments anymore.", { name: post.username }))) return;
    haptic('medium');
    try { await landed(blockUser(user.uid, post.userId)); }
    catch { showToast(t('Something went wrong. Try again.'), 'error'); return; }
    showToast(t('Blocked {name}', { name: post.username }), 'success');
  };

  const handleSubmitReport = async (reason: string) => {
    if (!user || !reportTarget?.id) return;
    await landed(reportContent({
      reporterId: user.uid,
      targetType: 'post',
      targetId: reportTarget.id,
      reportedUserId: reportTarget.userId,
      reason,
    })).catch((e) => { showToast(t('Something went wrong. Try again.'), 'error'); throw e; });
    showToast(t('Report submitted. Thank you.'), 'success');
  };

  const handleShare = async (post: Post) => {
    haptic('light');
    const text = `${t('{name} on FitFlow:', { name: post.username })}\n${post.content || ''}`.trim();
    const url = typeof window !== 'undefined' ? window.location.origin : 'https://gen-lang-client-0893216108.web.app';
    if (typeof navigator !== 'undefined' && (navigator as any).share) {
      try { await (navigator as any).share({ title: t('FitFlow post'), text, url }); return; }
      catch { /* user cancelled — fall through */ }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      showToast(t('Post copied to clipboard'), 'success');
    } catch {
      showToast(t('Could not share'), 'error');
    }
  };

  return (
    <div className="pb-24 pt-4 bg-bg min-h-screen">
      <header className="px-4 space-y-4 mb-5">
        <div className="flex justify-between items-center pt-2">
          <div>
            <p className="text-eyebrow text-accent">{t('Community')}</p>
            <h1 className="font-display text-3xl font-bold text-white tracking-tight leading-tight mt-1">{t('Feed')}</h1>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => setIsPostModalOpen(true)}
            className="w-11 h-11 bg-accent text-bg rounded-2xl flex items-center justify-center shadow-[0_12px_32px_-8px_rgba(198,255,61,0.5)]"
            aria-label={t('New post')}
          >
            <Plus size={20} strokeWidth={2.5} />
          </motion.button>
        </div>

        <div className="flex bg-surface rounded-xl p-1 border border-white/[0.06]">
          {(['Feed', 'Ranks'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition-all ${activeTab === tab ? 'bg-accent text-bg' : 'text-text-dim hover:text-white'}`}
            >
              {tab === 'Feed' ? t('Feed') : t('Leaderboard')}
            </button>
          ))}
        </div>
      </header>

      {uid && (
        <div className="px-4 mb-5">
          <button
            onClick={() => navigate('/friends')}
            className="w-full h-14 flex items-center gap-3 border-t border-b border-white/[0.08] text-left"
            data-testid="community-friends-link"
          >
            <UserPlus size={20} className="text-accent shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-white">{t('Friends')}</span>
              <span className="block text-xs text-text-dim">{t('Add friends and see their streaks')}</span>
            </span>
            <span className="num text-sm font-semibold text-white tabular-nums">
              {[...graph.following].filter((u) => graph.followers.has(u) && !blockedIds.has(u)).length}
            </span>
            <ChevronRight size={18} className="text-text-dim shrink-0" aria-hidden="true" />
          </button>
        </div>
      )}
      {uid && <FriendStreaksSection uid={uid} streaks={friendStreaks} />}
      {uid && <FriendSocialSection uid={uid} />}

      <AnimatePresence mode="wait">
        {activeTab === 'Feed' ? (
          <motion.div 
            key="feed"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            className="space-y-6"
          >
            {loading ? (
              <div className="p-10">
                <LoadingBar label={t('Loading feed')} />
              </div>
            ) : visiblePosts.length > 0 ? (
              visiblePosts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  onLike={() => handleLike(post.id!)}
                  onEdit={() => setEditingPost(post)}
                  onComment={() => setCommentingPost(post)}
                  onShare={() => handleShare(post)}
                  onReport={() => setReportTarget(post)}
                  onBlock={() => handleBlock(post)}
                  isOwnPost={user?.uid === post.userId}
                  relation={relationTo(post.userId)}
                  onFollow={() => handleFollow(post.userId, post.username)}
                  onInviteStreak={() => handleInviteStreak(post.userId, post.username)}
                />
              ))
            ) : (
              <div className="text-center p-12 space-y-3">
                <Users size={40} className="mx-auto text-text-mute" aria-hidden="true" />
                <p className="text-text-dim text-sm">{t('Feed is empty. Be the first to post.')}</p>
                <button onClick={() => setIsPostModalOpen(true)} className="btn-primary mt-2 px-4 py-2 text-xs">
                  {t('Create post')}
                </button>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div 
            key="ranks"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="px-6 space-y-3"
          >
            <button
              onClick={() => navigate('/league')}
              className="w-full h-14 flex items-center gap-3 border-b border-white/[0.08] text-left"
            >
              <Trophy size={20} className="text-accent-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-white">{t('Weekly league')}</span>
                <span className="block text-xs text-text-dim">{t('Climb from Bronze to Apex every week')}</span>
              </span>
              <ChevronRight size={18} className="text-text-dim shrink-0" aria-hidden="true" />
            </button>
            {leaderboard.filter((u) => !blockedIds.has(u.id)).map((u, i) => (
              <div key={u.id} className="glass flex items-center justify-between p-4 relative overflow-hidden">
                <div className="flex items-center gap-3 z-10 min-w-0">
                  <div className={`num w-8 h-8 shrink-0 rounded-lg flex items-center justify-center text-sm font-bold ${
                    i === 0 ? 'bg-accent text-bg' :
                    i === 1 ? 'bg-white/[0.08] text-white' :
                    i === 2 ? 'bg-accent-2/15 text-accent-2' :
                    'bg-surface border border-white/[0.06] text-text-dim'
                  }`}>
                    {i + 1}
                  </div>
                  <div className="w-9 h-9 shrink-0 rounded-full border border-white/10 overflow-hidden">
                    <Avatar src={u.photoURL} name={u.displayName} size={36} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-white font-medium text-sm truncate">{maskBadWords(u.displayName)}</p>
                    {/* No streak in the mirror = the person keeps it private (Friends screen). */}
                    {typeof u.streak === 'number' && (
                      <p className="num text-xs text-text-dim mt-0.5">🔥 {t('{n} day streak', { n: u.streak })}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3 z-10">
                  <SocialButton
                    relation={relationTo(u.id)}
                    busy={socialBusy === u.id}
                    name={u.displayName || t('Athlete')}
                    onFollow={() => handleFollow(u.id, u.displayName || t('Athlete'))}
                    onInviteStreak={() => handleInviteStreak(u.id, u.displayName || t('Athlete'))}
                  />
                  <div className="text-right">
                    <p className="num font-display text-base font-bold text-white leading-none">{u.points || 0}</p>
                    <p className="text-xs text-accent font-medium mt-1">XP</p>
                  </div>
                </div>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <CreatePostModal isOpen={isPostModalOpen} onClose={() => setIsPostModalOpen(false)} />
      <EditPostModal 
        isOpen={!!editingPost} 
        onClose={() => setEditingPost(null)} 
        post={editingPost} 
      />
      <CommentModal
        isOpen={!!commentingPost}
        onClose={() => setCommentingPost(null)}
        post={commentingPost}
      />
      <ReportModal
        isOpen={!!reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmit={handleSubmitReport}
        targetLabel={reportTarget ? t("{name}'s post", { name: reportTarget.username }) : undefined}
      />
    </div>
  );
};

/**
 * Follow / start-a-streak control on a leaderboard row. One button at a time:
 * Follow, then (once they follow back) Start streak. "Following" while waiting
 * for a follow back; tapping it offers to unfollow. Nothing for yourself, for
 * someone you blocked, or once a streak or invite with them exists.
 */
const SocialButton: React.FC<{
  relation: Relation;
  busy: boolean;
  name: string;
  onFollow: () => void;
  onInviteStreak: () => void;
}> = ({ relation, busy, name, onFollow, onInviteStreak }) => {
  if (relation === 'self' || relation === 'blocked' || relation === 'paired') return null;
  if (relation === 'mutual') {
    return (
      <button onClick={onInviteStreak} disabled={busy}
        className="h-11 px-3 rounded-full bg-accent text-bg text-xs font-semibold flex items-center gap-1 disabled:opacity-60"
        aria-label={t('Start a friend streak with {name}', { name })}>
        <Flame size={14} aria-hidden="true" /> {t('Streak')}
      </button>
    );
  }
  return (
    <button onClick={onFollow} disabled={busy}
      className={cn('h-11 px-3 rounded-full text-xs font-semibold flex items-center gap-1 border disabled:opacity-60',
        relation === 'none' ? 'border-accent/60 text-accent' : 'border-white/[0.12] text-text-dim')}
      aria-label={relation === 'none' ? t('Follow {name}', { name }) : t('Unfollow {name}', { name })}>
      {relation === 'none' && <UserPlus size={14} aria-hidden="true" />}
      {relation === 'none' ? t('Follow') : t('Following')}
    </button>
  );
};

const PostCard: React.FC<{
  post: Post,
  onLike: () => void,
  onEdit: () => void,
  onComment: () => void,
  onShare: () => void,
  onReport: () => void,
  onBlock: () => void,
  isOwnPost: boolean,
  relation: Relation,
  onFollow: () => void,
  onInviteStreak: () => void,
}> = ({ post, onLike, onEdit, onComment, onShare, onReport, onBlock, isOwnPost, relation, onFollow, onInviteStreak }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  return (
  <motion.div
    initial={{ opacity: 0, y: 10 }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true }}
    className="bg-bg border-y border-[#222] overflow-hidden"
  >
    <div className="px-4 py-3 flex justify-between items-center">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-accent-soft to-accent p-[2px]">
          <div className="w-full h-full rounded-full bg-bg overflow-hidden">
            <Avatar src={post.userPhoto} name={post.username} size={36} />
          </div>
        </div>
        <div>
          <h4 className="text-white font-medium text-sm">{maskBadWords(post.username)}</h4>
          <span className="text-text-dim text-xs">
             {post.createdAt?.toDate ? post.createdAt.toDate().toLocaleDateString() : t('Just now')}
          </span>
        </div>
      </div>
      <div className="relative" ref={menuRef}>
        <button
          onClick={() => isOwnPost ? onEdit() : setMenuOpen(o => !o)}
          className="w-9 h-9 rounded-xl text-text-dim hover:text-white transition-colors flex items-center justify-center"
          aria-label={t('More options')}
        >
          <MoreHorizontal size={18} />
        </button>
        {!isOwnPost && menuOpen && (
          <div className="absolute right-0 top-10 z-20 w-52 bg-surface-2 border border-white/[0.08] rounded-xl shadow-2xl overflow-hidden py-1">
            {(relation === 'none' || relation === 'following' || relation === 'mutual') && (
              <button
                onClick={() => { setMenuOpen(false); onFollow(); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-white hover:bg-white/[0.05] transition-colors"
              >
                <UserPlus size={15} className="text-accent" /> {relation === 'none' ? t('Follow {name}', { name: post.username }) : t('Unfollow {name}', { name: post.username })}
              </button>
            )}
            {relation === 'mutual' && (
              <button
                onClick={() => { setMenuOpen(false); onInviteStreak(); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-white hover:bg-white/[0.05] transition-colors"
              >
                <Flame size={15} className="text-accent" /> {t('Start a friend streak')}
              </button>
            )}
            <button
              onClick={() => { setMenuOpen(false); onReport(); }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-white hover:bg-white/[0.05] transition-colors"
            >
              <Flag size={15} className="text-accent-2" /> {t('Report post')}
            </button>
            <button
              onClick={() => { setMenuOpen(false); onBlock(); }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-white hover:bg-white/[0.05] transition-colors"
            >
              <Ban size={15} className="text-accent-2" /> {t('Block {name}', { name: post.username })}
            </button>
          </div>
        )}
      </div>
    </div>

    {post.mediaUrl && (
      <div className="aspect-video w-full bg-surface">
        <img src={post.mediaUrl} className="w-full h-full object-cover" alt={t('Post content')} />
      </div>
    )}

    <div className="px-4 pt-3 pb-4 space-y-3">
      {post.content && <p className="text-white text-sm leading-relaxed">{maskBadWords(post.content)}</p>}

      <div className="flex items-center gap-5 pt-1">
        <button
          onClick={onLike}
          className="flex items-center gap-1.5 text-text-dim hover:text-accent transition-colors"
        >
          <Heart size={18} className={post.likesCount > 0 ? 'text-accent fill-accent' : ''} />
          <span className="num text-xs font-medium">{post.likesCount}</span>
        </button>
        <button
          onClick={onComment}
          className="flex items-center gap-1.5 text-text-dim hover:text-white transition-colors"
        >
          <MessageCircle size={18} />
          <span className="num text-xs font-medium">{post.commentsCount}</span>
        </button>
        <button onClick={onShare} className="text-text-dim hover:text-white transition-colors ml-auto" aria-label={t('Share')}>
          <Share2 size={18} />
        </button>
      </div>
    </div>
  </motion.div>
  );
};
