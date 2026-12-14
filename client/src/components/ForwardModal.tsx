import React, { useEffect, useMemo, useState } from 'react';
import { Check, Search, Send, X } from 'lucide-react';
import {
  FILE_HELPER_TITLE,
  makeDirectConvId,
  makeFileHelperConvId,
  makeGroupConvId,
} from '../../../shared/protocol.ts';
import { getFriendDisplayName, useApp, type ForwardTarget } from '../stores/AppContext.tsx';
import { Avatar, FileHelperAvatar, GroupAvatar } from './Avatar.tsx';

interface ForwardModalProps {
  summary: string;
  onConfirm: (targets: ForwardTarget[]) => Promise<void>;
  onClose: () => void;
}

export const ForwardModal: React.FC<ForwardModalProps> = ({
  summary,
  onConfirm,
  onClose,
}) => {
  const { currentUser, friends, groups } = useApp();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Map<string, ForwardTarget>>(new Map());
  const [sending, setSending] = useState(false);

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

  const allTargets = useMemo(() => {
    if (!currentUser) return [];
    const list: Array<
      ForwardTarget & {
        kind: 'helper' | 'friend' | 'group';
        avatarMediaId?: string | null;
        members?: typeof groups[number]['members'];
        searchKey: string;
      }
    > = [
      {
        kind: 'helper',
        convId: makeFileHelperConvId(currentUser.id),
        convType: 'direct',
        targetId: currentUser.id,
        title: FILE_HELPER_TITLE,
        avatarColor: '#10B981',
        searchKey: `${FILE_HELPER_TITLE} file helper wenjian`,
      },
    ];

    for (const f of friends) {
      const display = getFriendDisplayName(f);
      list.push({
        kind: 'friend',
        convId: makeDirectConvId(currentUser.id, f.id),
        convType: 'direct',
        targetId: f.id,
        title: display,
        avatarColor: f.avatarColor,
        avatarMediaId: f.avatarMediaId,
        searchKey: `${display} ${f.nickname} ${f.username} ${f.wechatId}`.toLowerCase(),
      });
    }

    for (const g of groups) {
      list.push({
        kind: 'group',
        convId: makeGroupConvId(g.id),
        convType: 'group',
        targetId: g.id,
        title: g.name,
        avatarColor: '#07C160',
        members: g.members,
        searchKey: g.name.toLowerCase(),
      });
    }

    return list;
  }, [currentUser, friends, groups]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allTargets;
    return allTargets.filter((t) => t.searchKey.includes(q));
  }, [allTargets, query]);

  const toggleTarget = (item: ForwardTarget) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(item.convId)) next.delete(item.convId);
      else next.set(item.convId, item);
      return next;
    });
  };

  const handleConfirm = async () => {
    if (selected.size === 0 || sending) return;
    setSending(true);
    try {
      await onConfirm(Array.from(selected.values()));
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-[420px] max-w-full bg-white rounded-2xl border border-[var(--wf-border)] shadow-[0_20px_50px_rgba(15,23,42,0.18)] overflow-hidden flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--wf-border)] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[var(--wf-text)]">转发给</h3>
            <p className="text-[11px] text-[var(--wf-text-muted)] truncate max-w-[300px] mt-0.5">
              {summary}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 border-b border-[var(--wf-border)]">
          <div className="flex items-center bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus-within:border-[var(--wf-accent)] rounded-xl px-3 py-1.5">
            <Search className="w-3.5 h-3.5 text-[var(--wf-text-faint)] mr-2 shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索好友或群聊"
              autoFocus
              className="w-full bg-transparent text-xs text-[var(--wf-text)] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--wf-text-muted)]">
              没有匹配的会话
            </div>
          ) : (
            filtered.map((item) => {
              const checked = selected.has(item.convId);
              return (
                <button
                  key={item.convId}
                  type="button"
                  onClick={() =>
                    toggleTarget({
                      convId: item.convId,
                      convType: item.convType,
                      targetId: item.targetId,
                      title: item.title,
                      avatarColor: item.avatarColor,
                    })
                  }
                  className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    checked ? 'bg-[var(--wf-mine-bg)]/55' : 'hover:bg-[var(--wf-sidebar)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {item.kind === 'helper' ? (
                      <FileHelperAvatar size="sm" />
                    ) : item.kind === 'group' ? (
                      <GroupAvatar members={item.members ?? []} size="sm" />
                    ) : (
                      <Avatar
                        name={item.title}
                        color={item.avatarColor}
                        avatarMediaId={item.avatarMediaId}
                        size="sm"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--wf-text)] truncate">
                        {item.title}
                      </div>
                      <div className="text-[10px] text-[var(--wf-text-faint)]">
                        {item.kind === 'helper'
                          ? '个人云端中转'
                          : item.kind === 'group'
                          ? `群聊 (${item.members?.length ?? 0})`
                          : '好友'}
                      </div>
                    </div>
                  </div>
                  <div
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      checked
                        ? 'bg-[var(--wf-accent)] border-[var(--wf-accent)] text-white'
                        : 'border-[var(--wf-border)] bg-white'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-3 border-t border-[var(--wf-border)] bg-[var(--wf-sidebar)]/50 flex items-center justify-between">
          <span className="text-xs text-[var(--wf-text-muted)]">
            已选 {selected.size} 个会话
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-full text-xs text-[var(--wf-text-muted)] bg-white border border-[var(--wf-border)] hover:bg-[var(--wf-sidebar)] cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selected.size === 0 || sending}
              onClick={() => void handleConfirm()}
              className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-45 text-[var(--wf-accent-text)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? '转发中...' : '发送'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
