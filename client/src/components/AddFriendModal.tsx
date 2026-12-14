import React, { useEffect, useState } from 'react';
import { Search, UserPlus, X } from 'lucide-react';
import type { UserProfile } from '../../../shared/protocol.ts';
import { api } from '../services/api.ts';
import { useApp } from '../stores/AppContext.tsx';
import { Avatar } from './Avatar.tsx';

interface AddFriendModalProps {
  onClose: () => void;
}

export const AddFriendModal: React.FC<AddFriendModalProps> = ({ onClose }) => {
  const { token, showToast, openDirectChat } = useApp();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Array<UserProfile & { isFriend: boolean }>>([]);
  const [searching, setSearching] = useState(false);
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());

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

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !query.trim()) return;
    setSearching(true);
    try {
      const res = await api.searchUsers(token, query.trim());
      setResults(res.users);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '搜索失败');
    } finally {
      setSearching(false);
    }
  };

  const handleAdd = async (user: UserProfile) => {
    if (!token) return;
    try {
      await api.sendFriendRequest(token, user.id, '你好，我想加你为好友');
      setSentIds((prev) => new Set(prev).add(user.id));
      showToast(`已向 ${user.nickname} 发送好友申请`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送申请失败');
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/25 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] bg-white rounded-2xl shadow-[0_16px_40px_rgba(15,23,42,0.12)] border border-[var(--wf-border)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--wf-border)] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--wf-text)]">添加好友</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleSearch}
          className="p-4 border-b border-[var(--wf-border)] flex gap-2"
        >
          <div className="flex-1 flex items-center bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl px-3 py-1.5 focus-within:bg-white focus-within:border-[var(--wf-accent)]">
            <Search className="w-4 h-4 text-[var(--wf-text-faint)] mr-1.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入用户名、梨语号或昵称"
              className="w-full text-xs bg-transparent focus:outline-none text-[var(--wf-text)]"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-4 py-1.5 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-[var(--wf-accent-text)] text-xs font-semibold rounded-xl cursor-pointer"
          >
            {searching ? '搜索中' : '搜索'}
          </button>
        </form>

        <div className="max-h-[300px] overflow-y-auto p-3 space-y-1.5">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--wf-text-muted)]">
              输入关键词查找其他用户
            </div>
          ) : (
            results.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between px-3 py-2 rounded-xl hover:bg-[var(--wf-sidebar)]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar
                    name={u.nickname}
                    color={u.avatarColor}
                    avatarMediaId={u.avatarMediaId}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--wf-text)] truncate">
                      {u.nickname}
                    </div>
                    <div className="text-[11px] text-[var(--wf-text-muted)] truncate">
                      梨语号: {u.wechatId}
                    </div>
                  </div>
                </div>

                {u.isFriend ? (
                  <button
                    type="button"
                    onClick={() => {
                      void openDirectChat(u);
                      onClose();
                    }}
                    className="px-3 py-1 bg-[var(--wf-sidebar)] text-[var(--wf-text)] text-xs font-medium rounded-full cursor-pointer"
                  >
                    发消息
                  </button>
                ) : sentIds.has(u.id) ? (
                  <span className="text-xs text-[var(--wf-text-muted)]">已发送</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleAdd(u)}
                    className="px-3 py-1 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-[var(--wf-accent-text)] text-xs font-semibold rounded-full inline-flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    添加
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
