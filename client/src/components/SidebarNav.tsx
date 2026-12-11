import React from 'react';
import {
  Compass,
  MessageCircle,
  Settings,
  Users,
} from 'lucide-react';
import { useApp } from '../stores/AppContext.tsx';
import { Avatar } from './Avatar.tsx';

interface SidebarNavProps {
  onOpenProfile: () => void;
  onOpenSettings: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  onOpenProfile,
  onOpenSettings,
}) => {
  const {
    currentUser,
    connectionStatus,
    activeTab,
    setActiveTab,
    totalUnread,
    pendingRequestCount,
    hasMomentUpdates,
  } = useApp();

  if (!currentUser) return null;

  const dotColor =
    connectionStatus === 'connected'
      ? 'bg-[#22C55E]'
      : connectionStatus === 'connecting'
      ? 'bg-[#F59E0B]'
      : 'bg-[#EF4444]';

  const statusTitle =
    connectionStatus === 'connected'
      ? '在线'
      : connectionStatus === 'connecting'
      ? '正在重连...'
      : '离线';

  return (
    <aside className="w-[64px] h-full bg-[var(--wf-rail)] border-r border-[var(--wf-border)] flex flex-col items-center py-4 justify-between shrink-0">
      <div className="flex flex-col items-center gap-5">
        <button
          type="button"
          onClick={onOpenProfile}
          title={`${currentUser.nickname} · ${statusTitle}（点击修改个人信息）`}
          className="relative cursor-pointer hover:opacity-90 transition-opacity"
        >
          <Avatar
            name={currentUser.nickname}
            color={currentUser.avatarColor}
            avatarMediaId={currentUser.avatarMediaId}
            size="sm"
          />
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--wf-rail)] ${dotColor}`}
          />
        </button>

        <nav className="flex flex-col items-center gap-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            title="聊天"
            className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
              activeTab === 'chats'
                ? 'bg-white text-[var(--wf-accent)] shadow-[0_2px_8px_rgba(15,23,42,0.06)]'
                : 'text-[var(--wf-text-muted)] hover:bg-white/60 hover:text-[var(--wf-text)]'
            }`}
          >
            <MessageCircle className="w-[19px] h-[19px]" />
            {totalUnread > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--wf-dot)] text-white text-[10px] font-semibold flex items-center justify-center border-2 border-[var(--wf-rail)]">
                {totalUnread > 99 ? '99+' : totalUnread}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('contacts')}
            title="好友与群聊"
            className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
              activeTab === 'contacts'
                ? 'bg-white text-[var(--wf-accent)] shadow-[0_2px_8px_rgba(15,23,42,0.06)]'
                : 'text-[var(--wf-text-muted)] hover:bg-white/60 hover:text-[var(--wf-text)]'
            }`}
          >
            <Users className="w-[19px] h-[19px]" />
            {pendingRequestCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--wf-dot)] text-white text-[10px] font-semibold flex items-center justify-center border-2 border-[var(--wf-rail)]">
                {pendingRequestCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('moments')}
            title="动态"
            className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
              activeTab === 'moments'
                ? 'bg-white text-[var(--wf-accent)] shadow-[0_2px_8px_rgba(15,23,42,0.06)]'
                : 'text-[var(--wf-text-muted)] hover:bg-white/60 hover:text-[var(--wf-text)]'
            }`}
          >
            <Compass className="w-[19px] h-[19px]" />
            {hasMomentUpdates && activeTab !== 'moments' && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--wf-dot)]" />
            )}
          </button>
        </nav>
      </div>

      <button
        type="button"
        onClick={onOpenSettings}
        title="应用设置"
        className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--wf-text-muted)] hover:bg-white/60 hover:text-[var(--wf-text)] transition-colors cursor-pointer"
      >
        <Settings className="w-[18px] h-[18px]" />
      </button>
    </aside>
  );
};
