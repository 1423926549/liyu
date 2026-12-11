import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import type { MomentPost } from '../../../shared/protocol.ts';
import { api, getMediaUrl } from '../services/api.ts';
import { useApp } from '../stores/AppContext.tsx';

interface CreateMomentModalProps {
  onClose: () => void;
  onCreated: (moment: MomentPost) => void;
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export const CreateMomentModal: React.FC<CreateMomentModalProps> = ({
  onClose,
  onCreated,
}) => {
  const { token, showToast } = useApp();
  const [content, setContent] = useState('');
  const [imageIds, setImageIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!token) return null;

  const uploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;
    const remain = 9 - imageIds.length;
    if (remain <= 0) {
      showToast('最多只能上传 9 张图片');
      return;
    }

    setUploading(true);
    try {
      const added: string[] = [];
      for (const file of list.slice(0, remain)) {
        if (file.size > 10 * 1024 * 1024) {
          showToast(`${file.name} 超过 10MB，已跳过`);
          continue;
        }
        const dataBase64 = await fileToBase64(file);
        const res = await api.uploadMedia(token, {
          dataBase64,
          mimeType: file.type,
          fileName: file.name || 'moment.png',
          kind: 'image',
        });
        added.push(res.mediaId);
      }
      setImageIds((prev) => [...prev, ...added]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '图片上传失败');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!content.trim() && imageIds.length === 0) || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.createMoment(token, {
        content: content.trim(),
        imageIds,
      });
      onCreated(res.moment);
      showToast('已发布动态');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发布失败');
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = (Boolean(content.trim()) || imageIds.length > 0) && !uploading && !submitting;

  return (
    <div
      className="fixed inset-0 z-40 bg-[#0F172A]/25 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] bg-white rounded-2xl shadow-[0_20px_48px_rgba(15,23,42,0.14)] border border-[var(--wf-border)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--wf-border)] flex items-center justify-between bg-[var(--wf-sidebar)]">
          <h3 className="text-sm font-bold text-[var(--wf-text)]">发动态</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="p-5 space-y-4">
            <textarea
              rows={4}
              maxLength={1000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onPaste={(e) => {
                const items = e.clipboardData?.items;
                if (!items) return;
                const imgs: File[] = [];
                for (const item of items) {
                  if (item.type.startsWith('image/')) {
                    const f = item.getAsFile();
                    if (f) imgs.push(f);
                  }
                }
                if (imgs.length > 0) {
                  e.preventDefault();
                  void uploadFiles(imgs);
                }
              }}
              placeholder="分享这一刻的想法..."
              className="w-full px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[var(--wf-text)] bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl resize-none focus:outline-none focus:bg-white focus:border-[var(--wf-accent)]"
            />

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-[var(--wf-text-muted)]">
                  图片 ({imageIds.length}/9)
                </span>
                {uploading && (
                  <span className="text-xs text-[var(--wf-accent)]">正在上传...</span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {imageIds.map((id, idx) => (
                  <div
                    key={`${id}_${idx}`}
                    className="relative aspect-square rounded-xl overflow-hidden border border-[var(--wf-border)] bg-[var(--wf-sidebar)] group"
                  >
                    <img
                      src={getMediaUrl(id, token)}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setImageIds((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/55 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}

                {imageIds.length < 9 && (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="aspect-square rounded-xl border border-dashed border-[var(--wf-text-faint)] hover:border-[var(--wf-accent)] bg-[var(--wf-input-bg)] hover:bg-white text-[var(--wf-text-muted)] hover:text-[var(--wf-accent)] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <ImagePlus className="w-5 h-5" />
                    <span className="text-[11px]">添加图片</span>
                  </button>
                )}
              </div>

              <input
                ref={fileRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void uploadFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="px-5 py-3.5 border-t border-[var(--wf-border)] bg-[#FAFBFD] flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-[var(--wf-sidebar)] rounded-xl cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-5 py-1.5 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-45 text-[var(--wf-accent-text)] text-xs font-semibold rounded-xl cursor-pointer"
            >
              {submitting ? '发布中...' : '发布'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
