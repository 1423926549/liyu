import React, { useEffect, useMemo, useState } from 'react';
import { MessageSquarePlus, Plus, Search, UserPlus, X } from 'lucide-react';
import { formatMessagePreview } from '../data/stickers.ts';
import { localDb, type SearchMessageHit } from '../services/localDb.ts';
import { useApp } from '../stores/AppContext.tsx';
import { Avatar, GroupAvatar } from './Avatar.tsx';

interface ConversationListProps {
  onOpenAddFriend: () => void;
  onOpenCreateGroup: () => void;
}

function formatConvTime(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export const ConversationList: React.FC<ConversationListProps> = ({
  onOpenAddFriend,
  onOpenCreateGroup,
}) => {
  const {
    conversations,
    activeConvId,
    selectConversation,
    friends,
    groups,
    openDirectChat,
  } = useApp();

  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [msgHits, setMsgHits] = useState<SearchMessageHit[]>([]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setMsgHits([]);
      return;
    }
    let cancelled = false;
    localDb.searchMessages(trimmed, 20).then((hits) => {
      if (!cancelled) setMsgHits(hits);
    });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const friendAvatarMap = useMemo(
    () => new Map(friends.map((f) => [f.id, f.avatarMediaId ?? null])),
    [friends],
  );

  const filteredConvs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.lastMsgPreview.toLowerCase().includes(q),
    );
  }, [conversations, query]);

  const matchedFriends = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return friends.filter(
      (f) =>
        f.nickname.toLowerCase().includes(q) ||
        f.username.toLowerCase().includes(q) ||
        f.wechatId.toLowerCase().includes(q),
    );
  }, [friends, query]);

  return (
    <div className="w-[276px] h-full bg-[var(--wf-sidebar)] border-r border-[var(--wf-border)] flex flex-col shrink-0 overflow-hidden">
      {/* Aligned 64px top bar with Search + '+' button */}
      <div className="h-[64px] px-3.5 border-b border-[var(--wf-border)] flex items-center gap-2 relative shrink-0">
        <div className="flex-1 flex items-center bg-white border border-[var(--wf-border)] focus-within:border-[var(--wf-accent)] rounded-xl px-3 py-1.5 transition-colors">
          <Search className="w-3.5 h-3.5 text-[var(--wf-text-faint)] mr-2 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索联系人或聊天记录"
            className="w-full bg-transparent text-xs text-[var(--wf-text)] placeholder:text-[var(--wf-text-faint)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          title="发起群聊 / 添加好友"
          className="w-8 h-8 rounded-xl bg-white hover:bg-white/80 border border-[var(--wf-border)] text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
            <div className="absolute right-3.5 top-14 z-30 w-36 bg-white border border-[var(--wf-border)] rounded-xl shadow-[0_10px_28px_rgba(15,23,42,0.08)] p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenCreateGroup();
                }}
                className="w-full px-3 py-2 rounded-lg flex items-center gap-2 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] text-left cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                发起群聊
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAddFriend();
                }}
                className="w-full px-3 py-2 rounded-lg flex items-center gap-2 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] text-left cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                添加好友
              </button>
            </div>
          </>
        )}
      </div>

      {/* Conversation list / search results */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1">
        {query.trim() ? (
          <div className="space-y-2.5">
            {filteredConvs.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--wf-text-muted)]">
                  会话
                </div>
                {filteredConvs.map((conv) => (
                  <button
                    key={conv.convId}
                    type="button"
                    onClick={() => selectConversation(conv.convId)}
                    className={`w-full px-2.5 py-2.5 rounded-2xl flex items-center gap-2.5 text-left transition-all cursor-pointer ${
                      activeConvId === conv.convId
                        ? 'bg-[var(--wf-card-active)] shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                        : 'hover:bg-white/65'
                    }`}
                  >
                    {conv.convType === 'group' ? (
                      <GroupAvatar
                        members={groupMap.get(conv.targetId)?.members ?? []}
                        size="sm"
                      />
                    ) : (
                      <Avatar
                        name={conv.title}
                        color={conv.avatarColor}
                        avatarMediaId={friendAvatarMap.get(conv.targetId)}
                        size="sm"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] text-[var(--wf-text)] truncate font-semibold">
                        {conv.title}
                      </div>
                      <div className="text-[11px] text-[var(--wf-text-muted)] truncate mt-0.5">
                        {conv.lastMsgPreview || '暂无消息'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {matchedFriends.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--wf-text-muted)]">
                  联系人
                </div>
                {matchedFriends.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => openDirectChat(f)}
                    className="w-full px-2.5 py-2 rounded-2xl flex items-center gap-2.5 hover:bg-white/65 text-left cursor-pointer"
                  >
                    <Avatar
                      name={f.nickname}
                      color={f.avatarColor}
                      avatarMediaId={f.avatarMediaId}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-[var(--wf-text)] truncate">
                        {f.nickname}
                      </div>
                      <div className="text-[11px] text-[var(--wf-text-muted)] truncate">
                        {f.wechatId}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {msgHits.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--wf-text-muted)]">
                  聊天记录
                </div>
                {msgHits.map((hit) => (
                  <button
                    key={hit.clientMsgId}
                    type="button"
                    onClick={() => selectConversation(hit.convId)}
                    className="w-full px-3 py-2 rounded-xl text-left hover:bg-white/65 cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--wf-text)] truncate">
                        {hit.convTitle}
                      </span>
                      <span className="text-[10px] text-[var(--wf-text-faint)]">
                        {formatConvTime(hit.createdAt)}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--wf-text-muted)] truncate mt-0.5">
                      {formatMessagePreview(hit.content)}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {filteredConvs.length === 0 &&
              matchedFriends.length === 0 &&
              msgHits.length === 0 && (
                <div className="px-4 py-10 text-center text-xs text-[var(--wf-text-muted)]">
                  未找到相关联系人或消息
                </div>
              )}
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-4 py-12 text-center text-xs text-[var(--wf-text-muted)]">
            暂无会话，可在左侧「好友」栏选择联系人开始聊天
          </div>
        ) : (
          conversations.map((conv) => {
            const isActive = activeConvId === conv.convId;
            const grp = conv.convType === 'group' ? groupMap.get(conv.targetId) : undefined;
            return (
              <button
                key={conv.convId}
                type="button"
                onClick={() => selectConversation(conv.convId)}
                className={`w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 text-left transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[var(--wf-card-active)] shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                    : 'hover:bg-white/65'
                }`}
              >
                <div className="relative shrink-0">
                  {conv.convType === 'group' ? (
                    <GroupAvatar members={grp?.members ?? []} />
                  ) : (
                    <Avatar
                      name={conv.title}
                      color={conv.avatarColor}
                      avatarMediaId={friendAvatarMap.get(conv.targetId)}
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[13px] font-semibold text-[var(--wf-text)] truncate">
                      {conv.title}
                    </span>
                    <span className="text-[10px] text-[var(--wf-text-faint)] shrink-0">
                      {formatConvTime(conv.lastMsgTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-[12px] text-[var(--wf-text-muted)] truncate">
                      {conv.lastMsgPreview ? formatMessagePreview(conv.lastMsgPreview) : '点击开始聊天'}
                    </span>
                    {conv.unreadCount > 0 && (
                      <span className="min-w-[17px] h-[17px] px-1 rounded-full bg-[var(--wf-dot)] text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
                        {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
