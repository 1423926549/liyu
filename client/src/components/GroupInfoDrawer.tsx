import React, { useEffect, useMemo, useState } from 'react';
import { Check, Edit3, Plus, X } from 'lucide-react';
import type { GroupInfo } from '../../../shared/protocol.ts';
import { api } from '../services/api.ts';
import type { LocalConversation } from '../services/localDb.ts';
import { useApp } from '../stores/AppContext.tsx';
import { Avatar } from './Avatar.tsx';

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
  const { token, friends, refreshDirectory, showToast } = useApp();
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(group?.name || conversation.title);
  const [inviting, setInviting] = useState(false);
  const [inviteIds, setInviteIds] = useState<Set<string>>(new Set());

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
          </>
        ) : (
          <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-[var(--wf-border)]">
            <Avatar name={conversation.title} color={conversation.avatarColor} />
            <div>
              <div className="text-sm font-semibold text-[var(--wf-text)]">
                {conversation.title}
              </div>
              <div className="text-xs text-[var(--wf-text-muted)]">单聊会话</div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
