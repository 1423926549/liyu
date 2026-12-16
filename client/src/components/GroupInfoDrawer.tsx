import React, { useEffect, useMemo, useState } from 'react';
import { BellOff, Bot, Check, Edit3, Pin, Plus, Trash2, X } from 'lucide-react';
import { extractBotId, isBotConv, isFileHelperConv, type GroupInfo } from '../../../shared/protocol.ts';
import { api } from '../services/api.ts';
import type { LocalConversation } from '../services/localDb.ts';
import { getFriendDisplayName, useApp } from '../stores/AppContext.tsx';
import { Avatar, BotAvatar, FileHelperAvatar } from './Avatar.tsx';

interface GroupInfoDrawerProps {
  conversation: LocalConversation;
  group: GroupInfo | null;
  onClose: () => void;
}

export const GroupInfoDrawer: React.FC<GroupInfoDrawerProps> = ({
  conversation,
  group,
  onClose,
}) => {
  const {
    token,
    currentUser,
    friends,
    onlineUserIds,
    aiBots,
    toggleBotInGroup,
    setBotGroupReplyMode,
    openAiSettings,
    clearBotChatHistory,
    refreshDirectory,
    togglePinConversation,
    toggleMuteConversation,
    deleteConversation,
    updateFriendRemark,
    deleteFriend,
    showToast,
  } = useApp();
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(group?.name || conversation.title);
  const [inviting, setInviting] = useState(false);
  const [inviteIds, setInviteIds] = useState<Set<string>>(new Set());
  const [editingRemark, setEditingRemark] = useState(false);
  const [remarkInput, setRemarkInput] = useState('');
  const [confirmDeleteFriend, setConfirmDeleteFriend] = useState(false);

  const isHelper = Boolean(
    currentUser && isFileHelperConv(conversation.convId, currentUser.id),
  );
  const isBot = isBotConv(conversation.convId);
  const botId = extractBotId(conversation.convId);
  const activeBot = useMemo(
    () => (isBot && botId ? aiBots.find((b) => b.id === botId) ?? null : null),
    [isBot, botId, aiBots],
  );
  const directFriend = useMemo(() => {
    if (group || isHelper || isBot) return null;
    return friends.find((f) => f.id === conversation.targetId) ?? null;
  }, [group, isHelper, isBot, friends, conversation.targetId]);

  useEffect(() => {
    setEditingRemark(false);
    setConfirmDeleteFriend(false);
    setRemarkInput(directFriend?.remark || '');
  }, [conversation.convId, directFriend?.remark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const invitableFriends = useMemo(() => {
    if (!group) return [];
    const existing = new Set(group.members.map((m) => m.userId));
    return friends.filter((f) => !existing.has(f.id));
  }, [friends, group]);

  const handleRename = async () => {
    if (!token || !group || !nameInput.trim()) return;
    try {
      await api.renameGroup(token, group.id, nameInput.trim());
      await refreshDirectory();
      setEditingName(false);
      showToast('群名称已修改');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '修改失败');
    }
  };

  const handleInvite = async () => {
    if (!token || !group || inviteIds.size === 0) return;
    try {
      await api.addGroupMembers(token, group.id, Array.from(inviteIds));
      await refreshDirectory();
      setInviteIds(new Set());
      setInviting(false);
      showToast('已邀请新成员入群');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '邀请失败');
    }
  };

  return (
    <aside className="w-[260px] h-full bg-[var(--wf-sidebar)] border-l border-[var(--wf-border)] flex flex-col shrink-0">
      <div className="h-[64px] px-4 border-b border-[var(--wf-border)] flex items-center justify-between">
        <span className="text-sm font-semibold text-[var(--wf-text)]">
          {group ? '群聊信息' : '聊天信息'}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {group ? (
          <>
            <div>
              <div className="text-xs font-medium text-[var(--wf-text-muted)] mb-2.5">
                群成员 ({group.members.length})
              </div>
              <div className="grid grid-cols-4 gap-2.5">
                {group.members.map((m) => (
                  <div key={m.userId} className="flex flex-col items-center gap-1">
                    <Avatar
                      name={m.nickname}
                      color={m.avatarColor}
                      avatarMediaId={m.avatarMediaId}
                      size="sm"
                    />
                    <span className="text-[11px] text-[var(--wf-text-muted)] truncate w-full text-center">
                      {m.nickname}
                    </span>
                  </div>
                ))}
                {invitableFriends.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setInviting((v) => !v)}
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-[11px] border border-dashed border-[var(--wf-text-faint)] flex items-center justify-center text-[var(--wf-text-muted)] hover:border-[var(--wf-accent)] hover:text-[var(--wf-accent)]">
                      <Plus className="w-4 h-4" />
                    </div>
                    <span className="text-[11px] text-[var(--wf-text-muted)]">添加</span>
                  </button>
                )}
              </div>
            </div>

            {inviting && (
              <div className="bg-white rounded-xl border border-[var(--wf-border)] p-2.5 space-y-2">
                <div className="text-xs font-medium text-[var(--wf-text)]">选择好友加入</div>
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {invitableFriends.map((f) => {
                    const checked = inviteIds.has(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setInviteIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(f.id)) next.delete(f.id);
                            else next.add(f.id);
                            return next;
                          })
                        }
                        className="w-full px-2 py-1 flex items-center justify-between text-xs hover:bg-[var(--wf-sidebar)] rounded-lg cursor-pointer"
                      >
                        <span className="truncate">{f.nickname}</span>
                        {checked && <Check className="w-3.5 h-3.5 text-[var(--wf-accent)]" />}
                      </button>
                    );
                  })}
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setInviting(false)}
                    className="px-2.5 py-1 text-[11px] text-[var(--wf-text-muted)] bg-[var(--wf-sidebar)] rounded-full cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={inviteIds.size === 0}
                    onClick={() => void handleInvite()}
                    className="px-3 py-1 text-[11px] text-[var(--wf-accent-text)] bg-[var(--wf-accent)] disabled:opacity-50 rounded-full cursor-pointer"
                  >
                    邀请
                  </button>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-[var(--wf-border)]">
              <div className="text-xs font-medium text-[var(--wf-text-muted)] mb-1.5">
                群聊名称
              </div>
              {editingName ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="flex-1 px-2.5 py-1 text-xs bg-white border border-[var(--wf-accent)] rounded-lg focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRename()}
                    className="px-2.5 py-1 text-xs bg-[var(--wf-accent)] text-[var(--wf-accent-text)] rounded-lg cursor-pointer"
                  >
                    保存
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-[var(--wf-border)]">
                  <span className="text-xs font-medium text-[var(--wf-text)] truncate">
                    {group.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNameInput(group.name);
                      setEditingName(true);
                    }}
                    className="text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-[var(--wf-border)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--wf-text-muted)] inline-flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5 text-[#4F46E5]" />
                  群 AI 机器人
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openAiSettings();
                  }}
                  className="text-[11px] text-[var(--wf-accent)] hover:underline cursor-pointer"
                >
                  管理配置
                </button>
              </div>
              {aiBots.filter((b) => b.enabled).length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openAiSettings();
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-dashed border-[var(--wf-border)] hover:border-[var(--wf-accent)] text-[11px] text-[var(--wf-text-muted)] text-left cursor-pointer"
                >
                  暂未配置机器人，点击添加 Magpie / OpenAI 机器人接入群聊
                </button>
              ) : (
                <div className="space-y-1.5">
                  {aiBots
                    .filter((b) => b.enabled)
                    .map((bot) => {
                      const joined = bot.enabledGroupIds.includes(group.id);
                      const isAuto = bot.groupReplyMode !== 'mention_only';
                      return (
                        <div
                          key={bot.id}
                          className="bg-white px-2.5 py-2 rounded-xl border border-[var(--wf-border)] flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <BotAvatar color={bot.avatarColor} size="xs" />
                            <span className="truncate font-medium text-[var(--wf-text)]">
                              {bot.name}
                            </span>
                            {joined && (
                              <button
                                type="button"
                                onClick={() =>
                                  void setBotGroupReplyMode(
                                    bot.id,
                                    isAuto ? 'mention_only' : 'auto',
                                  )
                                }
                                title="点击切换回复方式"
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 cursor-pointer ${
                                  isAuto
                                    ? 'bg-[#EEF2FF] text-[#4F46E5]'
                                    : 'bg-[var(--wf-sidebar)] text-[var(--wf-text-muted)]'
                                }`}
                              >
                                {isAuto ? '自动回复' : '仅@回复'}
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void toggleBotInGroup(bot.id, group.id, !joined)
                            }
                            aria-label={`开关 ${bot.name}`}
                            className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                              joined
                                ? 'bg-[var(--wf-accent)] justify-end'
                                : 'bg-[#CBD5E1] justify-start'
                            }`}
                          >
                            <span className="w-3.5 h-3.5 rounded-full bg-white shadow-sm" />
                          </button>
                        </div>
                      );
                    })}
                  <p className="text-[10px] text-[var(--wf-text-faint)] leading-relaxed">
                    「自动回复」模式下在群里直接发言即可响应（发送 <code className="px-1 bg-white rounded">/画 描述</code> 可生图）；也可以切换为「仅@回复」。
                  </p>
                </div>
              )}
            </div>
          </>
        ) : isBot ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-[var(--wf-border)]">
              <BotAvatar color={conversation.avatarColor} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold text-[var(--wf-text)] truncate">
                    {activeBot?.name || conversation.title}
                  </span>
                  <span className="px-1 rounded bg-[#EEF2FF] text-[#4F46E5] text-[9px] font-bold">
                    AI
                  </span>
                </div>
                <div className="text-xs text-[var(--wf-text-muted)] truncate">
                  {activeBot ? `模型：${activeBot.model || '未设置'}` : '机器人未配置'}
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openAiSettings(botId);
                }}
                className="flex-1 py-2 rounded-xl bg-white border border-[var(--wf-border)] hover:bg-white/80 text-xs font-medium text-[var(--wf-text)] cursor-pointer"
              >
                编辑配置
              </button>
              {botId && (
                <button
                  type="button"
                  onClick={() => void clearBotChatHistory(botId)}
                  className="flex-1 py-2 rounded-xl bg-white border border-[var(--wf-border)] hover:bg-[#FEF2F2] text-xs font-medium text-[#DC2626] cursor-pointer"
                >
                  清空上下文
                </button>
              )}
            </div>
          </div>
        ) : isHelper ? (
          <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-[var(--wf-border)]">
            <FileHelperAvatar />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--wf-text)]">
                {conversation.title}
              </div>
              <div className="text-xs text-[var(--wf-text-muted)]">
                多端互传文件、图片与备忘
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-[var(--wf-border)]">
              <div className="relative shrink-0">
                <Avatar
                  name={conversation.title}
                  color={conversation.avatarColor}
                  avatarMediaId={directFriend?.avatarMediaId}
                />
                {onlineUserIds.has(conversation.targetId) && (
                  <span className="absolute -right-0.5 -bottom-0.5 w-2.5 h-2.5 rounded-full bg-[#22C55E] ring-2 ring-white" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[var(--wf-text)] truncate">
                  {directFriend ? getFriendDisplayName(directFriend) : conversation.title}
                </div>
                <div className="text-xs text-[var(--wf-text-muted)]">
                  {onlineUserIds.has(conversation.targetId) ? '当前在线' : '当前离线'}
                </div>
              </div>
            </div>

            {directFriend && (
              <div className="bg-white p-3 rounded-xl border border-[var(--wf-border)] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--wf-text-muted)]">备注名</span>
                  {!editingRemark && (
                    <button
                      type="button"
                      onClick={() => {
                        setRemarkInput(directFriend.remark || '');
                        setEditingRemark(true);
                      }}
                      className="text-[var(--wf-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      {directFriend.remark?.trim() || '设置'}
                    </button>
                  )}
                </div>
                {editingRemark && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={remarkInput}
                      onChange={(e) => setRemarkInput(e.target.value)}
                      placeholder="输入备注名"
                      maxLength={32}
                      className="flex-1 px-2 py-1 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-accent)] rounded-lg focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void updateFriendRemark(directFriend.id, remarkInput)
                          .then(() => setEditingRemark(false))
                          .catch((err) =>
                            showToast(err instanceof Error ? err.message : '保存失败'),
                          );
                      }}
                      className="px-2 py-1 text-[11px] bg-[var(--wf-accent)] text-[var(--wf-accent-text)] rounded-lg cursor-pointer"
                    >
                      保存
                    </button>
                  </div>
                )}
                {directFriend.remark?.trim() && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--wf-text-muted)]">昵称</span>
                    <span className="text-[var(--wf-text)] truncate max-w-[140px]">
                      {directFriend.nickname}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--wf-text-muted)]">梨语号</span>
                  <span className="text-[var(--wf-text)]">{directFriend.wechatId}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Conversation toggles: Pin & Mute */}
        <div className="pt-3 border-t border-[var(--wf-border)] space-y-2">
          <button
            type="button"
            onClick={() =>
              void togglePinConversation(conversation.convId, !conversation.pinned)
            }
            className="w-full bg-white px-3 py-2.5 rounded-xl border border-[var(--wf-border)] flex items-center justify-between text-xs hover:bg-white/80 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-[var(--wf-text)] font-medium">
              <Pin className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              置顶聊天
            </span>
            <span
              className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
                conversation.pinned ? 'bg-[var(--wf-accent)] justify-end' : 'bg-[#CBD5E1] justify-start'
              }`}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-white shadow-sm" />
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              void toggleMuteConversation(conversation.convId, !conversation.muted)
            }
            className="w-full bg-white px-3 py-2.5 rounded-xl border border-[var(--wf-border)] flex items-center justify-between text-xs hover:bg-white/80 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-[var(--wf-text)] font-medium">
              <BellOff className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              消息免打扰
            </span>
            <span
              className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
                conversation.muted ? 'bg-[var(--wf-accent)] justify-end' : 'bg-[#CBD5E1] justify-start'
              }`}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-white shadow-sm" />
            </span>
          </button>
        </div>

        {!isHelper && !isBot && (
          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                void deleteConversation(conversation.convId);
              }}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[var(--wf-border)] hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#DC2626] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              删除聊天记录
            </button>

            {directFriend && (
              confirmDeleteFriend ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      void deleteFriend(directFriend.id).catch((err) =>
                        showToast(err instanceof Error ? err.message : '删除好友失败'),
                      );
                    }}
                    className="flex-1 py-2 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
                  >
                    确认删除好友
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteFriend(false)}
                    className="px-3 py-2 rounded-xl bg-white border border-[var(--wf-border)] text-xs text-[var(--wf-text-muted)] cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteFriend(true)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[var(--wf-border)] hover:bg-[#FEF2F2] text-[var(--wf-text-muted)] hover:text-[#DC2626] text-xs font-medium cursor-pointer transition-colors"
                >
                  删除好友
                </button>
              )
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
