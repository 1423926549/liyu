import React, { useEffect, useRef, useState } from 'react';
import { Plus, Smile, Sticker, Trash2 } from 'lucide-react';
import { api, getMediaUrl } from '../services/api.ts';
import {
  BUILTIN_STICKERS,
  EMOJI_CATEGORIES,
  loadCustomStickers,
  saveCustomStickers,
  type BuiltinSticker,
  type CustomSticker,
} from '../data/stickers.ts';
import { useApp } from '../stores/AppContext.tsx';
import { StickerArt } from './StickerArt.tsx';

interface EmojiPickerProps {
  onSelectEmoji: (emoji: string) => void;
  onSelectSticker: (sticker: BuiltinSticker) => void;
  onSelectCustomSticker: (sticker: CustomSticker) => void;
  onClose: () => void;
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  onSelectEmoji,
  onSelectSticker,
  onSelectCustomSticker,
  onClose,
}) => {
  const { token, showToast } = useApp();
  const [tab, setTab] = useState<'emoji' | 'sticker'>('emoji');
  const [categoryId, setCategoryId] = useState<string>(EMOJI_CATEGORIES[0].id);
  const [customStickers, setCustomStickers] = useState<CustomSticker[]>(() =>
    loadCustomStickers(),
  );
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const activeCategory =
    EMOJI_CATEGORIES.find((c) => c.id === categoryId) ?? EMOJI_CATEGORIES[0];

  const handleUploadSticker = async (file: File) => {
    if (!token) return;
    if (!file.type.startsWith('image/')) {
      showToast('请选择图片作为表情包');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('表情包图片不能超过 5MB');
      return;
    }
    setUploading(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      const uploaded = await api.uploadImage(token, {
        dataBase64,
        mimeType: file.type,
        fileName: file.name || 'sticker.png',
      });
      const item: CustomSticker = {
        id: `cs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        mediaId: uploaded.mediaId,
        mimeType: uploaded.mimeType,
        size: uploaded.size,
        fileName: file.name || 'sticker.png',
        createdAt: Date.now(),
      };
      const next = [item, ...customStickers];
      setCustomStickers(next);
      saveCustomStickers(next);
      showToast('已添加到我的表情包');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '添加表情包失败');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteCustomSticker = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const next = customStickers.filter((s) => s.id !== id);
    setCustomStickers(next);
    saveCustomStickers(next);
  };

  return (
    <>
      <div className="fixed inset-0 z-20" onClick={onClose} />
      <div
        className="absolute bottom-11 left-0 z-30 w-[348px] bg-white border border-[var(--wf-border)] rounded-2xl shadow-[0_14px_34px_rgba(15,23,42,0.12)] overflow-hidden select-none"
        onMouseDown={(e) => e.preventDefault()}
      >
        {/* Top panel body */}
        {tab === 'emoji' ? (
          <div className="flex flex-col">
            <div className="px-3 pt-2.5 pb-1.5 flex items-center gap-1 border-b border-[var(--wf-border)] bg-[#FAFBFD]">
              {EMOJI_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setCategoryId(cat.id)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    categoryId === cat.id
                      ? 'bg-white text-[var(--wf-text)] shadow-2xs border border-[var(--wf-border)]'
                      : 'text-[var(--wf-text-muted)] hover:text-[var(--wf-text)]'
                  }`}
                >
                  <span>{cat.icon}</span>
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>

            <div className="h-[224px] overflow-y-auto p-2.5 grid grid-cols-8 gap-1 content-start">
              {activeCategory.emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onSelectEmoji(emoji);
                    onClose();
                  }}
                  className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-[var(--wf-sidebar)] text-[19px] cursor-pointer transition-transform active:scale-90"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="h-[260px] overflow-y-auto p-3 space-y-3">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold text-[var(--wf-text-muted)]">
                  我的收藏表情包
                </span>
                <button
                  type="button"
                  disabled={uploading}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[11px] font-medium text-[var(--wf-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" />
                  {uploading ? '上传中...' : '添加图片表情'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadSticker(file);
                    e.target.value = '';
                  }}
                />
              </div>

              {customStickers.length > 0 && (
                <div className="grid grid-cols-4 gap-2 mb-3">
                  {customStickers.map((cs) => (
                    <div
                      key={cs.id}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onSelectCustomSticker(cs);
                        onClose();
                      }}
                      className="group relative aspect-square rounded-xl border border-[var(--wf-border)] bg-[var(--wf-sidebar)] overflow-hidden cursor-pointer hover:border-[var(--wf-accent)]"
                    >
                      {token && (
                        <img
                          src={getMediaUrl(cs.mediaId, token)}
                          alt={cs.fileName}
                          className="w-full h-full object-cover"
                        />
                      )}
                      <button
                        type="button"
                        title="删除收藏"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => handleDeleteCustomSticker(e, cs.id)}
                        className="hidden group-hover:flex absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[var(--wf-text-muted)] mb-2">
                小梨子日常 · 梨语官方表情包
              </div>
              <div className="grid grid-cols-4 gap-2">
                {BUILTIN_STICKERS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onSelectSticker(st);
                      onClose();
                    }}
                    className="cursor-pointer rounded-xl hover:ring-2 hover:ring-[var(--wf-accent)]/60 transition-all active:scale-95"
                  >
                    <StickerArt sticker={st} size="sm" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Bottom switcher tabs */}
        <div className="px-2.5 py-1.5 bg-[#FAFBFD] border-t border-[var(--wf-border)] flex items-center gap-1.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setTab('emoji')}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'emoji'
                ? 'bg-white text-[var(--wf-accent)] shadow-2xs border border-[var(--wf-border)]'
                : 'text-[var(--wf-text-muted)] hover:text-[var(--wf-text)]'
            }`}
          >
            <Smile className="w-3.5 h-3.5" />
            表情
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setTab('sticker')}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'sticker'
                ? 'bg-white text-[var(--wf-accent)] shadow-2xs border border-[var(--wf-border)]'
                : 'text-[var(--wf-text-muted)] hover:text-[var(--wf-text)]'
            }`}
          >
            <Sticker className="w-3.5 h-3.5" />
            表情包
          </button>
        </div>
      </div>
    </>
  );
};
