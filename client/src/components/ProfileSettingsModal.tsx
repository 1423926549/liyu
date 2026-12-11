import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, Copy, Lock, X } from 'lucide-react';
import { api } from '../services/api.ts';
import { useApp } from '../stores/AppContext.tsx';
import { Avatar } from './Avatar.tsx';

interface ProfileSettingsModalProps {
  onClose: () => void;
}

const MAX_NICKNAME_LEN = 32;
const MAX_SIGNATURE_LEN = 60;
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  onClose,
}) => {
  const { token, currentUser, updateCurrentUser, showToast } = useApp();

  const [nickname, setNickname] = useState(currentUser?.nickname || '');
  const [liyuId, setLiyuId] = useState(currentUser?.wechatId || '');
  const [signature, setSignature] = useState(currentUser?.signature || '');
  const [avatarMediaId, setAvatarMediaId] = useState<string | null>(
    currentUser?.avatarMediaId ?? null,
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!currentUser || !token) return null;

  const handleUpdatedAt = currentUser.handleUpdatedAt ?? null;
  const handleLocked = Boolean(
    handleUpdatedAt && Date.now() - handleUpdatedAt < ONE_YEAR_MS,
  );
  const nextEditableDate = handleUpdatedAt
    ? new Date(handleUpdatedAt + ONE_YEAR_MS).toISOString().slice(0, 10)
    : null;

  const trimmedNick = nickname.trim();
  const trimmedLiyuId = liyuId.trim();
  const trimmedSig = signature.trim();
  const isDirty =
    trimmedNick !== currentUser.nickname ||
    trimmedLiyuId !== currentUser.wechatId ||
    trimmedSig !== currentUser.signature ||
    avatarMediaId !== (currentUser.avatarMediaId ?? null);

  const canSave = Boolean(trimmedNick) && Boolean(trimmedLiyuId) && isDirty && !saving && !uploadingAvatar;

  const handleCopyLiyuId = async () => {
    try {
      await navigator.clipboard.writeText(currentUser.wechatId);
      setCopied(true);
      showToast('已复制梨语号');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('复制失败');
    }
  };

  const handleAvatarSelected = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      showToast('请选择图片文件（PNG / JPG / GIF / WEBP）');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('头像图片不能超过 5MB');
      return;
    }
    setUploadingAvatar(true);
    try {
      const dataBase64 = await fileToBase64(file);
      const uploaded = await api.uploadMedia(token, {
        dataBase64,
        mimeType: file.type,
        fileName: file.name || 'avatar.png',
        kind: 'image',
      });
      setAvatarMediaId(uploaded.mediaId);
      showToast('头像已上传，点击「保存资料」生效');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '头像上传失败');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    try {
      const payload: {
        nickname: string;
        signature: string;
        avatarMediaId: string | null;
        wechatId?: string;
      } = {
        nickname: trimmedNick,
        signature: trimmedSig,
        avatarMediaId,
      };
      if (trimmedLiyuId !== currentUser.wechatId) {
        payload.wechatId = trimmedLiyuId;
      }
      const res = await api.updateProfile(token, payload);
      updateCurrentUser(res.user);
      showToast('个人资料已更新');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#0F172A]/25 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] bg-white rounded-2xl shadow-[0_20px_48px_rgba(15,23,42,0.14)] border border-[var(--wf-border)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Personal Info Header with Avatar Upload */}
        <div className="bg-[var(--wf-sidebar)] border-b border-[var(--wf-border)] px-6 pt-5 pb-5 relative">
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="absolute top-3.5 right-3.5 w-7 h-7 rounded-lg text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-4 pr-6">
            <div className="relative group shrink-0">
              <Avatar
                name={trimmedNick || currentUser.nickname}
                color={currentUser.avatarColor}
                avatarMediaId={avatarMediaId}
                size="lg"
              />
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileRef.current?.click()}
                title="更换头像"
                className="absolute inset-0 rounded-[18px] bg-black/40 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleAvatarSelected(file);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-[16px] font-semibold text-[var(--wf-text)] truncate">
                {currentUser.nickname}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-xs text-[var(--wf-text-muted)]">
                <span className="truncate">梨语号：{currentUser.wechatId}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyLiyuId()}
                  title="复制梨语号"
                  className="p-1 rounded-md hover:bg-black/5 text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] transition-colors cursor-pointer shrink-0"
                >
                  {copied ? (
                    <Check className="w-3 h-3 text-[#22C55E]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="mt-1 text-[11px] font-medium text-[var(--wf-accent)] hover:underline cursor-pointer"
              >
                {uploadingAvatar ? '正在上传头像...' : '点击更换头像'}
              </button>
            </div>
          </div>
        </div>

        {/* Profile Form */}
        <form onSubmit={handleSave}>
          <div className="px-6 py-5 space-y-4">
            <div>
              <label
                htmlFor="profile-nickname"
                className="block text-xs font-medium text-[var(--wf-text-muted)] mb-1.5"
              >
                昵称
              </label>
              <input
                id="profile-nickname"
                type="text"
                maxLength={MAX_NICKNAME_LEN}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="输入你的昵称"
                className="w-full h-10 px-3.5 text-[13.5px] text-[var(--wf-text)] bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl focus:outline-none focus:bg-white focus:border-[var(--wf-accent)] focus:ring-2 focus:ring-[#3B82F6]/15 transition-all"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="profile-liyuid"
                  className="text-xs font-medium text-[var(--wf-text-muted)] inline-flex items-center gap-1"
                >
                  梨语号
                  {handleLocked && <Lock className="w-3 h-3 text-[var(--wf-text-faint)]" />}
                </label>
                <span className="text-[11px] text-[var(--wf-text-faint)]">
                  {handleLocked
                    ? `下次可修改：${nextEditableDate}`
                    : '每年仅可修改一次'}
                </span>
              </div>
              <input
                id="profile-liyuid"
                type="text"
                maxLength={24}
                disabled={handleLocked}
                value={liyuId}
                onChange={(e) => setLiyuId(e.target.value)}
                placeholder="字母开头，4-24位字母数字下划线"
                className="w-full h-10 px-3.5 text-[13.5px] text-[var(--wf-text)] bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl focus:outline-none focus:bg-white focus:border-[var(--wf-accent)] focus:ring-2 focus:ring-[#3B82F6]/15 disabled:opacity-65 disabled:cursor-not-allowed transition-all"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="profile-signature"
                  className="text-xs font-medium text-[var(--wf-text-muted)]"
                >
                  个性签名
                </label>
                <span className="text-[11px] text-[var(--wf-text-faint)] tabular-nums">
                  {signature.length} / {MAX_SIGNATURE_LEN}
                </span>
              </div>
              <textarea
                id="profile-signature"
                rows={2}
                maxLength={MAX_SIGNATURE_LEN}
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
                placeholder="写一句简短的个人介绍..."
                className="w-full px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[var(--wf-text)] bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl resize-none focus:outline-none focus:bg-white focus:border-[var(--wf-accent)] focus:ring-2 focus:ring-[#3B82F6]/15 transition-all"
              />
            </div>
          </div>

          <div className="px-6 py-3.5 border-t border-[var(--wf-border)] bg-[#FAFBFD] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-[var(--wf-sidebar)] rounded-xl transition-colors cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="px-4 py-1.5 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-45 text-[var(--wf-accent-text)] text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {saving ? '保存中...' : '保存资料'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
