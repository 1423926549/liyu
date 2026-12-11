import React, { useMemo } from 'react';
import { Check, MessageSquare, UserCheck, UserPlus, Users, X } from 'lucide-react';
import type { GroupInfo, UserProfile } from '../../../shared/protocol.ts';
import { useApp } from '../stores/AppContext.tsx';
import { Avatar, GroupAvatar } from './Avatar.tsx';

export type SelectedContactTarget =
  | { kind: 'requests' }
  | { kind: 'friend'; friend: UserProfile }
  | { kind: 'group'; group: GroupInfo };

interface ContactsListPaneProps {
  selected: SelectedContactTarget;
  onSelect: (target: SelectedContactTarget) => void;
  onOpenAddFriend: () => void;
  onOpenCreateGroup: () => void;
}

export const ContactsListPane: React.FC<ContactsListPaneProps> = ({
  selected,
  onSelect,
  onOpenAddFriend,
  onOpenCreateGroup,
}) => {
  const { friends, groups, pendingRequestCount } = useApp();

  return (
    <div className="w-[276px] h-full bg-[var(--wf-sidebar)] border-r border-[var(--wf-border)] flex flex-col shrink-0 overflow-hidden">
      <div className="h-[64px] px-3.5 border-b border-[var(--wf-border)] flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenAddFriend}
          className="flex-1 py-1.5 text-xs font-medium bg-white hover:bg-white/80 border border-[var(--wf-border)] text-[var(--wf-text)] rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
          加好友
        </button>
        <button
          type="button"
          onClick={onOpenCreateGroup}
          className="flex-1 py-1.5 text-xs font-medium bg-white hover:bg-white/80 border border-[var(--wf-border)] text-[var(--wf-text)] rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Users className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
          新建群聊
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1">
        <div className="px-2 py-1 text-[11px] font-medium text-[var(--wf-text-muted)]">
          新的朋友
        </div>
        <button
          type="button"
          onClick={() => onSelect({ kind: 'requests' })}
          className={`w-full px-3 py-2.5 rounded-2xl flex items-center justify-between text-left cursor-pointer transition-all ${
            selected.kind === 'requests'
              ? 'bg-[var(--wf-card-active)] shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
              : 'hover:bg-white/60'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[11px] bg-[var(--wf-mine-bg)] text-[var(--wf-mine-text)] flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
            <span className="text-[13px] font-semibold text-[var(--wf-text)]">
              好友申请
            </span>
          </div>
          {pendingRequestCount > 0 && (
            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--wf-dot)] text-white text-[10px] font-semibold flex items-center justify-center">
              {pendingRequestCount}
            </span>
          )}
        </button>

        <div className="px-2 pt-2 pb-1 text-[11px] font-medium text-[var(--wf-text-muted)]">
          群聊 ({groups.length})
        </div>
        {groups.map((grp) => (
          <button
            key={grp.id}
            type="button"
            onClick={() => onSelect({ kind: 'group', group: grp })}
            className={`w-full px-3 py-2 rounded-2xl flex items-center gap-2.5 text-left cursor-pointer transition-all ${
              selected.kind === 'group' && selected.group.id === grp.id
                ? 'bg-[var(--wf-card-active)] shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                : 'hover:bg-white/60'
            }`}
          >
            <GroupAvatar members={grp.members} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-[var(--wf-text)] truncate">
                {grp.name}
              </div>
              <div className="text-[11px] text-[var(--wf-text-muted)]">
                {grp.members.length} 人
              </div>
            </div>
          </button>
        ))}

        <div className="px-2 pt-2 pb-1 text-[11px] font-medium text-[var(--wf-text-muted)]">
          联系人 ({friends.length})
        </div>
        {friends.map((friend) => (
          <button
            key={friend.id}
            type="button"
            onClick={() => onSelect({ kind: 'friend', friend })}
            className={`w-full px-3 py-2 rounded-2xl flex items-center gap-2.5 text-left cursor-pointer transition-all ${
              selected.kind === 'friend' && selected.friend.id === friend.id
                ? 'bg-[var(--wf-card-active)] shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                : 'hover:bg-white/60'
            }`}
          >
            <Avatar
              name={friend.nickname}
              color={friend.avatarColor}
              avatarMediaId={friend.avatarMediaId}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-[var(--wf-text)] truncate">
                {friend.nickname}
              </div>
              <div className="text-[11px] text-[var(--wf-text-muted)] truncate">
                {friend.wechatId}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

interface ContactsDetailPaneProps {
  selected: SelectedContactTarget;
  onOpenAddFriend: () => void;
}

export const ContactsDetailPane: React.FC<ContactsDetailPaneProps> = ({
  selected,
  onOpenAddFriend,
}) => {
  const {
    currentUser,
    friendRequests,
    openDirectChat,
    openGroupChat,
    respondFriendRequest,
  } = useApp();

  const incomingRequests = useMemo(
    () => friendRequests.filter((r) => r.toUserId === currentUser?.id),
    [friendRequests, currentUser?.id],
  );

  return (
    <div className="flex-1 h-full bg-[var(--wf-canvas)] overflow-y-auto">
      {selected.kind === 'requests' && (
        <div className="max-w-[540px] mx-auto p-8">
          <div className="flex items-center justify-between mb-6 pb-3 border-b border-[var(--wf-border)]">
            <h2 className="text-base font-bold text-[var(--wf-text)]">新的朋友</h2>
            <button
              type="button"
              onClick={onOpenAddFriend}
              className="px-4 py-1.5 text-xs font-semibold bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-[var(--wf-accent-text)] rounded-full cursor-pointer"
            >
              搜索添加好友
            </button>
          </div>

          {incomingRequests.length === 0 ? (
            <div className="py-16 text-center text-xs text-[var(--wf-text-muted)]">
              暂无好友申请，点击右上角「搜索添加好友」即可添加好友
            </div>
          ) : (
            <div className="space-y-3">
              {incomingRequests.map((req) => (
                <div
                  key={req.id}
                  className="bg-[var(--wf-sidebar)]/55 rounded-2xl border border-[var(--wf-border)] px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      name={req.fromUser?.nickname || '?'}
                      color={req.fromUser?.avatarColor}
                      avatarMediaId={req.fromUser?.avatarMediaId}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--wf-text)] truncate">
                        {req.fromUser?.nickname || req.fromUserId}
                      </div>
                      <div className="text-xs text-[var(--wf-text-muted)] truncate mt-0.5">
                        {req.greeting}
                      </div>
                    </div>
                  </div>

                  {req.status === 'pending' ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => respondFriendRequest(req.id, 'accept')}
                        className="px-3.5 py-1.5 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-[var(--wf-accent-text)] text-xs font-semibold rounded-full inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        同意
                      </button>
                      <button
                        type="button"
                        onClick={() => respondFriendRequest(req.id, 'reject')}
                        className="px-3 py-1.5 bg-white border border-[var(--wf-border)] hover:bg-[var(--wf-sidebar)] text-[var(--wf-text-muted)] text-xs rounded-full inline-flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        拒绝
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-[var(--wf-text-muted)] shrink-0">
                      {req.status === 'accepted' ? '已添加' : '已拒绝'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {selected.kind === 'friend' && (
        <div className="max-w-[420px] mx-auto pt-16 px-6">
          <div className="bg-white rounded-2xl border border-[var(--wf-border)] p-7 shadow-[0_6px_24px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-4 pb-5 border-b border-[var(--wf-border)]">
              <Avatar
                name={selected.friend.nickname}
                color={selected.friend.avatarColor}
                avatarMediaId={selected.friend.avatarMediaId}
                size="lg"
              />
              <div>
                <h3 className="text-lg font-bold text-[var(--wf-text)]">
                  {selected.friend.nickname}
                </h3>
                <div className="text-xs text-[var(--wf-text-muted)] mt-1">
                  梨语号：{selected.friend.wechatId}
                </div>
              </div>
            </div>

            <div className="py-4 text-xs text-[var(--wf-text-muted)] space-y-2.5 border-b border-[var(--wf-border)]">
              <div>
                <span className="text-[var(--wf-text-faint)] mr-3">用户名</span>
                <span className="text-[var(--wf-text)] font-medium">
                  {selected.friend.username}
                </span>
              </div>
              <div>
                <span className="text-[var(--wf-text-faint)] mr-3">个性签名</span>
                <span className="text-[var(--wf-text)]">
                  {selected.friend.signature || '暂无签名'}
                </span>
              </div>
            </div>

            <div className="pt-5 flex justify-center">
              <button
                type="button"
                onClick={() => void openDirectChat(selected.friend)}
                className="px-8 py-2 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-[var(--wf-accent-text)] text-sm font-semibold rounded-full inline-flex items-center gap-2 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                发消息
              </button>
            </div>
          </div>
        </div>
      )}

      {selected.kind === 'group' && (
        <div className="max-w-[440px] mx-auto pt-14 px-6">
          <div className="bg-white rounded-2xl border border-[var(--wf-border)] p-7 shadow-[0_6px_24px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-4 pb-5 border-b border-[var(--wf-border)]">
              <GroupAvatar members={selected.group.members} size="lg" />
              <div>
                <h3 className="text-lg font-bold text-[var(--wf-text)]">
                  {selected.group.name}
                </h3>
                <div className="text-xs text-[var(--wf-text-muted)] mt-1">
                  共 {selected.group.members.length} 位成员
                </div>
              </div>
            </div>

            <div className="py-4 grid grid-cols-4 gap-3 border-b border-[var(--wf-border)]">
              {selected.group.members.map((m) => (
                <div key={m.userId} className="flex flex-col items-center gap-1.5">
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
            </div>

            <div className="pt-5 flex justify-center">
              <button
                type="button"
                onClick={() => void openGroupChat(selected.group)}
                className="px-8 py-2 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-[var(--wf-accent-text)] text-sm font-semibold rounded-full inline-flex items-center gap-2 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                进入群聊
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
