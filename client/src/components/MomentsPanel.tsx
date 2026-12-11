import React, { useCallback, useEffect, useState } from 'react';
import {
  Compass,
  Heart,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import type { MomentPost } from '../../../shared/protocol.ts';
import { api, getMediaUrl } from '../services/api.ts';
import { useApp } from '../stores/AppContext.tsx';
import { Avatar } from './Avatar.tsx';
import { CreateMomentModal } from './CreateMomentModal.tsx';
import { ImageLightbox } from './ImageLightbox.tsx';

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const MomentsPanel: React.FC = () => {
  const {
    token,
    currentUser,
    momentRefreshTick,
    clearMomentUpdates,
    showToast,
  } = useApp();

  const [moments, setMoments] = useState<MomentPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [activeCommentPostId, setActiveCommentPostId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<{ userId: string; nickname: string } | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  const loadMoments = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.listMoments(token, 40);
      setMoments(res.moments);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载动态失败');
    } finally {
      setLoading(false);
    }
  }, [token, showToast]);

  useEffect(() => {
    clearMomentUpdates();
    void loadMoments();
  }, [clearMomentUpdates, loadMoments, momentRefreshTick]);

  if (!token || !currentUser) return null;

  const replaceMoment = (updated: MomentPost) => {
    setMoments((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  };

  const handleToggleLike = async (momentId: string) => {
    try {
      const res = await api.toggleMomentLike(token, momentId);
      replaceMoment(res.moment);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleDeleteMoment = async (momentId: string) => {
    try {
      await api.deleteMoment(token, momentId);
      setMoments((prev) => prev.filter((m) => m.id !== momentId));
      showToast('已删除动态');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleSubmitComment = async (e: React.FormEvent, momentId: string) => {
    e.preventDefault();
    const text = commentDraft.trim();
    if (!text || submittingComment) return;
    setSubmittingComment(true);
    try {
      const res = await api.addMomentComment(token, momentId, {
        content: text,
        replyToUserId: replyTo?.userId,
      });
      replaceMoment(res.moment);
      setCommentDraft('');
      setReplyTo(null);
      setActiveCommentPostId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '评论失败');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (momentId: string, commentId: string) => {
    try {
      const res = await api.deleteMomentComment(token, momentId, commentId);
      replaceMoment(res.moment);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除评论失败');
    }
  };

  return (
    <div className="flex-1 h-full bg-[var(--wf-canvas)] flex flex-col overflow-hidden">
      {/* Aligned 64px header */}
      <header className="h-[64px] px-6 border-b border-[var(--wf-border)] flex items-center justify-between shrink-0 bg-[var(--wf-canvas)]">
        <div className="flex items-center gap-2.5">
          <h2 className="text-[15px] font-bold text-[var(--wf-text)]">动态</h2>
          <span className="text-xs text-[var(--wf-text-muted)]">仅好友之间可见</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMoments()}
            title="刷新动态"
            className="w-8 h-8 rounded-full hover:bg-[var(--wf-sidebar)] text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] flex items-center justify-center cursor-pointer transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="px-4 py-1.5 rounded-full bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-[var(--wf-accent-text)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            发动态
          </button>
        </div>
      </header>

      {/* Feed */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-[640px] mx-auto space-y-5">
          {loading ? (
            <div className="py-20 text-center text-xs text-[var(--wf-text-muted)]">
              正在加载动态...
            </div>
          ) : moments.length === 0 ? (
            <div className="py-20 flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-2xl bg-[var(--wf-sidebar)] border border-[var(--wf-border)] flex items-center justify-center mb-3">
                <Compass className="w-6 h-6 text-[var(--wf-text-faint)]" />
              </div>
              <div className="text-sm font-semibold text-[var(--wf-text)]">还没有动态</div>
              <div className="text-xs text-[var(--wf-text-muted)] mt-1">
                点击右上角「发动态」，分享你的第一条图文吧
              </div>
            </div>
          ) : (
            moments.map((post) => {
              const isAuthor = post.authorId === currentUser.id;
              const isLikedByMe = post.likes.some((l) => l.userId === currentUser.id);
              const imgCols =
                post.imageIds.length === 1
                  ? 'grid-cols-1 max-w-[300px]'
                  : post.imageIds.length === 2 || post.imageIds.length === 4
                  ? 'grid-cols-2 max-w-[340px]'
                  : 'grid-cols-3 max-w-[390px]';

              return (
                <article
                  key={post.id}
                  className="bg-white rounded-2xl border border-[var(--wf-border)] p-5 space-y-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
                >
                  {/* Author row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        name={post.author.nickname}
                        color={post.author.avatarColor}
                        avatarMediaId={post.author.avatarMediaId}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--wf-text)] truncate">
                          {post.author.nickname}
                        </div>
                        <div className="text-[11px] text-[var(--wf-text-faint)]">
                          {formatRelativeTime(post.createdAt)}
                        </div>
                      </div>
                    </div>

                    {isAuthor && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteMoment(post.id)}
                        title="删除动态"
                        className="p-1.5 rounded-lg text-[var(--wf-text-faint)] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Content */}
                  {post.content && (
                    <p className="text-[13.5px] leading-relaxed text-[var(--wf-text)] whitespace-pre-wrap break-words select-text">
                      {post.content}
                    </p>
                  )}

                  {/* Image grid */}
                  {post.imageIds.length > 0 && (
                    <div className={`grid ${imgCols} gap-2`}>
                      {post.imageIds.map((imgId, idx) => {
                        const url = getMediaUrl(imgId, token);
                        return (
                          <button
                            key={`${imgId}_${idx}`}
                            type="button"
                            onClick={() => setLightboxUrl(url)}
                            className={`overflow-hidden rounded-xl border border-[var(--wf-border)] bg-[var(--wf-sidebar)] cursor-zoom-in ${
                              post.imageIds.length === 1 ? 'max-h-[260px]' : 'aspect-square'
                            }`}
                          >
                            <img
                              src={url}
                              alt=""
                              className="w-full h-full object-cover block"
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Action bar */}
                  <div className="flex items-center gap-4 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleToggleLike(post.id)}
                      className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
                        isLikedByMe
                          ? 'bg-[var(--wf-mine-bg)] text-[var(--wf-mine-text)]'
                          : 'text-[var(--wf-text-muted)] hover:bg-[var(--wf-sidebar)]'
                      }`}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${isLikedByMe ? 'fill-current text-[var(--wf-accent)]' : ''}`}
                      />
                      <span>{post.likes.length > 0 ? post.likes.length : '赞'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveCommentPostId((prev) =>
                          prev === post.id && !replyTo ? null : post.id,
                        );
                        setReplyTo(null);
                        setCommentDraft('');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full text-[var(--wf-text-muted)] hover:bg-[var(--wf-sidebar)] transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{post.comments.length > 0 ? post.comments.length : '评论'}</span>
                    </button>
                  </div>

                  {/* Likes & comments box */}
                  {(post.likes.length > 0 ||
                    post.comments.length > 0 ||
                    activeCommentPostId === post.id) && (
                    <div className="bg-[var(--wf-sidebar)] rounded-xl p-3 space-y-2 text-xs">
                      {post.likes.length > 0 && (
                        <div className="flex items-start gap-1.5 text-[var(--wf-text-muted)] leading-relaxed">
                          <Heart className="w-3.5 h-3.5 text-[var(--wf-accent)] fill-current shrink-0 mt-0.5" />
                          <span className="font-medium text-[var(--wf-text)]">
                            {post.likes.map((l) => l.nickname).join('、')}
                          </span>
                        </div>
                      )}

                      {post.likes.length > 0 && post.comments.length > 0 && (
                        <div className="border-t border-[var(--wf-border)]" />
                      )}

                      {post.comments.length > 0 && (
                        <div className="space-y-1.5">
                          {post.comments.map((c) => {
                            const canDeleteComment =
                              c.userId === currentUser.id || isAuthor;
                            return (
                              <div
                                key={c.id}
                                className="flex items-start justify-between gap-2 group"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveCommentPostId(post.id);
                                    setReplyTo(
                                      c.userId === currentUser.id
                                        ? null
                                        : { userId: c.userId, nickname: c.nickname },
                                    );
                                  }}
                                  className="text-left leading-relaxed text-[var(--wf-text)] hover:opacity-85 cursor-pointer flex-1"
                                >
                                  <span className="font-semibold text-[var(--wf-mine-text)]">
                                    {c.nickname}
                                  </span>
                                  {c.replyToNickname && (
                                    <>
                                      <span className="text-[var(--wf-text-muted)] mx-1">
                                        回复
                                      </span>
                                      <span className="font-semibold text-[var(--wf-mine-text)]">
                                        {c.replyToNickname}
                                      </span>
                                    </>
                                  )}
                                  <span className="text-[var(--wf-text-muted)]">：</span>
                                  <span className="select-text">{c.content}</span>
                                </button>

                                {canDeleteComment && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteComment(post.id, c.id)}
                                    className="text-[11px] text-[var(--wf-text-faint)] hover:text-[#DC2626] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                                  >
                                    删除
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {activeCommentPostId === post.id && (
                        <form
                          onSubmit={(e) => void handleSubmitComment(e, post.id)}
                          className="pt-1 flex items-center gap-2"
                        >
                          <input
                            type="text"
                            autoFocus
                            maxLength={500}
                            value={commentDraft}
                            onChange={(e) => setCommentDraft(e.target.value)}
                            placeholder={
                              replyTo ? `回复 ${replyTo.nickname}...` : '写一条评论...'
                            }
                            className="flex-1 px-3 py-1.5 rounded-xl bg-white border border-[var(--wf-border)] focus:outline-none focus:border-[var(--wf-accent)] text-xs text-[var(--wf-text)]"
                          />
                          <button
                            type="submit"
                            disabled={!commentDraft.trim() || submittingComment}
                            className="px-3 py-1.5 rounded-xl bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-45 text-[var(--wf-accent-text)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Send className="w-3 h-3" />
                            发送
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      {composerOpen && (
        <CreateMomentModal
          onClose={() => setComposerOpen(false)}
          onCreated={(created) => setMoments((prev) => [created, ...prev])}
        />
      )}

      {lightboxUrl && (
        <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />
      )}
    </div>
  );
};
