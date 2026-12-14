import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { api } from '../services/api.ts';
import { useApp } from '../stores/AppContext.tsx';
import { Avatar } from './Avatar.tsx';

interface CreateGroupModalProps {
  onClose: () => void;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({ onClose }) => {
  const { token, friends, refreshDirectory, openGroupChat, showToast } = useApp();
  const [groupName, setGroupName] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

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

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (selectedIds.size === 0) {
      showToast('请至少选择 1 位好友');
      return;
    }
    const name =
      groupName.trim() ||
      friends
        .filter((f) => selectedIds.has(f.id))
        .slice(0, 3)
        .map((f) => f.nickname)
        .join('、');

    setSubmitting(true);
    try {
      const res = await api.createGroup(token, name, Array.from(selectedIds));
      await refreshDirectory();
      await openGroupChat(res.group);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '建群失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/25 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleCreate}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[400px] bg-white rounded-2xl shadow-[0_16px_40px_rgba(15,23,42,0.12)] border border-[var(--wf-border)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--wf-border)] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--wf-text)]">发起群聊</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <label className="block text-xs text-[var(--wf-text-muted)] mb-1">
              群聊名称（可选）
            </label>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="留空将自动按成员昵称命名"
              className="w-full px-3 py-2 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl focus:outline-none focus:bg-white focus:border-[var(--wf-accent)]"
            />
          </div>

          <div>
            <div className="text-xs text-[var(--wf-text-muted)] mb-1.5">
              选择好友（已选 {selectedIds.size} 人）
            </div>
            <div className="max-h-[220px] overflow-y-auto border border-[var(--wf-border)] rounded-xl divide-y divide-[var(--wf-border)]">
              {friends.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--wf-text-muted)]">
                  暂无好友可拉入
                </div>
              ) : (
                friends.map((f) => {
                  const checked = selectedIds.has(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => toggle(f.id)}
                      className="w-full px-3 py-2 flex items-center justify-between hover:bg-[var(--wf-sidebar)] cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar
                          name={f.nickname}
                          color={f.avatarColor}
                          avatarMediaId={f.avatarMediaId}
                          size="sm"
                        />
                        <span className="text-xs font-medium text-[var(--wf-text)]">
                          {f.nickname}
                        </span>
                      </div>
                      <div
                        className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                          checked
                            ? 'bg-[var(--wf-accent)] border-[var(--wf-accent)] text-[var(--wf-accent-text)]'
                            : 'border-[var(--wf-border)]'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-[var(--wf-sidebar)]/50 border-t border-[var(--wf-border)] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs text-[var(--wf-text-muted)] bg-white border border-[var(--wf-border)] rounded-full cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || selectedIds.size === 0}
            className="px-4 py-1.5 text-xs font-semibold text-[var(--wf-accent-text)] bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-50 rounded-full cursor-pointer"
          >
            {submitting ? '创建中...' : '确定'}
          </button>
        </div>
      </form>
    </div>
  );
};
