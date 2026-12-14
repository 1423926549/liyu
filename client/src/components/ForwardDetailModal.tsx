import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { parseStickerMessage, type ForwardedBundle } from '../data/stickers.ts';
import { getMediaUrl } from '../services/api.ts';
import { useApp } from '../stores/AppContext.tsx';
import { FileMessageCard } from './FileMessageCard.tsx';
import { StickerArt } from './StickerArt.tsx';
import { VoiceMessageBubble } from './VoiceMessageBubble.tsx';

interface ForwardDetailModalProps {
  bundle: ForwardedBundle;
  onOpenImage: (url: string) => void;
  onClose: () => void;
}

function formatItemTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const ForwardDetailModal: React.FC<ForwardDetailModalProps> = ({
  bundle,
  onOpenImage,
  onClose,
}) => {
  const { token, showToast } = useApp();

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

  return (
    <div
      className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-[460px] max-w-full bg-white rounded-2xl border border-[var(--wf-border)] shadow-[0_20px_50px_rgba(15,23,42,0.18)] overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--wf-border)] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[var(--wf-text)]">{bundle.title}</h3>
            <p className="text-[11px] text-[var(--wf-text-muted)] mt-0.5">
              共 {bundle.items.length} 条聊天记录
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

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5 bg-[var(--wf-canvas)]">
          {bundle.items.map((item, idx) => {
            const imgUrl =
              item.msgType === 'image' && item.mediaId && token
                ? getMediaUrl(item.mediaId, token)
                : null;
            const sticker =
              item.msgType === 'text' ? parseStickerMessage(item.content) : null;

            return (
              <div
                key={`${item.createdAt}_${idx}`}
                className="bg-white rounded-2xl border border-[var(--wf-border)] p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[var(--wf-text)] truncate">
                    {item.sender}
                  </span>
                  <span className="text-[var(--wf-text-faint)] shrink-0">
                    {formatItemTime(item.createdAt)}
                  </span>
                </div>

                {item.msgType === 'image' && imgUrl ? (
                  <img
                    src={imgUrl}
                    alt="转发图片"
                    onClick={() => onOpenImage(imgUrl)}
                    className="max-w-[220px] max-h-[200px] rounded-xl border border-[var(--wf-border)] object-cover cursor-zoom-in"
                  />
                ) : item.msgType === 'voice' && item.mediaId && token ? (
                  <VoiceMessageBubble
                    mediaId={item.mediaId}
                    token={token}
                    durationSec={item.mediaMeta?.durationSec}
                    isMine={false}
                  />
                ) : item.msgType === 'file' && item.mediaId && token ? (
                  <FileMessageCard
                    mediaId={item.mediaId}
                    token={token}
                    fileName={item.mediaMeta?.fileName || item.content || '附件'}
                    size={item.mediaMeta?.size}
                    isMine={false}
                    onNotify={showToast}
                    onError={showToast}
                  />
                ) : sticker ? (
                  <StickerArt sticker={sticker} size="sm" />
                ) : (
                  <div className="text-xs text-[var(--wf-text)] whitespace-pre-wrap break-words leading-relaxed select-text">
                    {item.content}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
