import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCheck,
  MessageSquarePlus,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { isBotConv, isFileHelperConv } from '../../../shared/protocol.ts';
import { formatMessagePreview } from '../data/stickers.ts';
import { localDb, type LocalConversation, type SearchMessageHit } from '../services/localDb.ts';
import { getFriendDisplayName, useApp } from '../stores/AppContext.tsx';
import { Avatar, BotAvatar, FileHelperAvatar, GroupAvatar } from './Avatar.tsx';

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
    currentUser,
    conversations,
    activeConvId,
    selectConversation,
    friends,
    groups,
    openDirectChat,
    onlineUserIds,
    typingConvIds,
    botBusyConvIds,
    togglePinConversation,
    toggleMuteConversation,
    markConversationRead,
    deleteConversation,
  } = useApp();

  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [msgHits, setMsgHits] = useState<SearchMessageHit[]>([]);
  const [convMenu, setConvMenu] = useState<{
    x: number;
    y: number;
    conv: LocalConversation;
  } | null>(null);

  useEffect(() => {
    if (!convMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setConvMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [convMenu]);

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
        getFriendDisplayName(f).toLowerCase().includes(q) ||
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
      <div
        className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1"
        onScroll={() => {
          if (convMenu) setConvMenu(null);
        }}
      >
        {query.trim() ? (
          <div className="space-y-2.5">
            {filteredConvs.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--wf-text-muted)]">
                  会话
                </div>
                {filteredConvs.map((conv) => {
                  const isHelper = Boolean(
                    currentUser && isFileHelperConv(conv.convId, currentUser.id),
                  );
                  const isBot = isBotConv(conv.convId);
                  return (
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
                      ) : isHelper ? (
                        <FileHelperAvatar size="sm" />
                      ) : isBot ? (
                        <BotAvatar color={conv.avatarColor} size="sm" />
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
                          {conv.lastMsgPreview
                            ? formatMessagePreview(conv.lastMsgPreview)
                            : '暂无消息'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {matchedFriends.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--wf-text-muted)]">
                  联系人
                </div>
                {matchedFriends.map((f) => {
                  const displayName = getFriendDisplayName(f);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => openDirectChat(f)}
                      className="w-full px-2.5 py-2 rounded-2xl flex items-center gap-2.5 hover:bg-white/65 text-left cursor-pointer"
                    >
                      <Avatar
                        name={displayName}
                        color={f.avatarColor}
                        avatarMediaId={f.avatarMediaId}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-[var(--wf-text)] truncate">
                          {displayName}
                        </div>
                        <div className="text-[11px] text-[var(--wf-text-muted)] truncate">
                          {f.remark?.trim() ? `昵称：${f.nickname}` : f.wechatId}
                        </div>
                      </div>
                    </button>
                  );
                })}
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
            const isHelper = Boolean(
              currentUser && isFileHelperConv(conv.convId, currentUser.id),
            );
            const isBot = isBotConv(conv.convId);
            const isPeerOnline =
              conv.convType === 'direct' &&
              !isHelper &&
              !isBot &&
              onlineUserIds.has(conv.targetId);
            const isPeerTyping = typingConvIds.has(conv.convId);
            const isBotBusy = botBusyConvIds.has(conv.convId);

            return (
              <button
                key={conv.convId}
                type="button"
                onClick={() => selectConversation(conv.convId)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setConvMenu({ x: e.clientX, y: e.clientY, conv });
                }}
                className={`w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 text-left transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[var(--wf-card-active)] shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                    : conv.pinned
                    ? 'bg-white/45 hover:bg-white/75'
                    : 'hover:bg-white/65'
                }`}
              >
                <div className="relative shrink-0">
                  {conv.convType === 'group' ? (
                    <GroupAvatar members={grp?.members ?? []} />
                  ) : isHelper ? (
                    <FileHelperAvatar />
                  ) : isBot ? (
                    <BotAvatar color={conv.avatarColor} />
                  ) : (
                    <Avatar
                      name={conv.title}
                      color={conv.avatarColor}
                      avatarMediaId={friendAvatarMap.get(conv.targetId)}
                    />
                  )}
                  {isPeerOnline && (
                    <span
                      title="在线"
                      className="absolute -right-0.5 -bottom-0.5 w-2.5 h-2.5 rounded-full bg-[#22C55E] ring-2 ring-white"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-[13px] font-semibold text-[var(--wf-text)] truncate">
                        {conv.title}
                      </span>
                      {isBot && (
                        <span className="px-1 py-0.2 rounded bg-[#EEF2FF] text-[#4F46E5] text-[9px] font-bold shrink-0">
                          AI
                        </span>
                      )}
                      {conv.pinned && (
                        <Pin className="w-3 h-3 text-[var(--wf-accent)] shrink-0" />
                      )}
                    </div>
                    <span className="text-[10px] text-[var(--wf-text-faint)] shrink-0">
                      {formatConvTime(conv.lastMsgTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-[12px] text-[var(--wf-text-muted)] truncate">
                      {isBotBusy ? (
                        <span className="text-[#4F46E5] font-medium">
                          AI 正在回复...
                        </span>
                      ) : isPeerTyping ? (
                        <span className="text-[var(--wf-accent)] font-medium">
                          对方正在输入...
                        </span>
                      ) : (
                        <>
                          {conv.hasMention && (
                            <span className="text-[#EF4444] font-semibold mr-1">
                              [有人@我]
                            </span>
                          )}
                          {conv.lastMsgPreview
                            ? formatMessagePreview(conv.lastMsgPreview)
                            : isHelper
                            ? '可发文字、图片或文件给自己'
                            : isBot
                            ? '支持文本对话与 /画 生图'
                            : '点击开始聊天'}
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {conv.muted && (
                        <BellOff className="w-3 h-3 text-[var(--wf-text-faint)]" />
                      )}
                      {conv.unreadCount > 0 &&
                        (conv.muted ? (
                          <span className="w-2 h-2 rounded-full bg-[var(--wf-dot)] opacity-75" />
                        ) : (
                          <span className="min-w-[17px] h-[17px] px-1 rounded-full bg-[var(--wf-dot)] text-white text-[10px] font-semibold flex items-center justify-center">
                            {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                          </span>
                        ))}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {convMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setConvMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setConvMenu(null);
            }}
          />
          <div
            className="fixed z-50 w-40 bg-white border border-[var(--wf-border)] rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5 text-xs select-none"
            style={{
              left: Math.max(8, Math.min(convMenu.x, window.innerWidth - 172)),
              top: Math.max(8, Math.min(convMenu.y, window.innerHeight - 190)),
            }}
          >
            <button
              type="button"
              onClick={() => {
                const target = convMenu.conv;
                setConvMenu(null);
                void togglePinConversation(target.convId, !target.pinned);
              }}
              className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
            >
              {convMenu.conv.pinned ? (
                <PinOff className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              ) : (
                <Pin className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              )}
              <span>{convMenu.conv.pinned ? '取消置顶' : '置顶聊天'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = convMenu.conv;
                setConvMenu(null);
                void toggleMuteConversation(target.convId, !target.muted);
              }}
              className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
            >
              {convMenu.conv.muted ? (
                <Bell className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              )}
              <span>{convMenu.conv.muted ? '开启消息提醒' : '消息免打扰'}</span>
            </button>

            {convMenu.conv.unreadCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  const target = convMenu.conv;
                  setConvMenu(null);
                  void markConversationRead(target.convId);
                }}
                className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
                <span>标为已读</span>
              </button>
            )}

            {(!currentUser || !isFileHelperConv(convMenu.conv.convId, currentUser.id)) && (
              <>
                <div className="my-1 border-t border-[var(--wf-border)]" />
                <button
                  type="button"
                  onClick={() => {
                    const target = convMenu.conv;
                    setConvMenu(null);
                    void deleteConversation(target.convId);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-[#FEF2F2] text-[#DC2626] flex items-center gap-2 text-left cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除聊天</span>
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
