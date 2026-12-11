import React, { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { getMediaDownloadUrl } from '../services/api.ts';
import { isTauriRuntime, localDb } from '../services/localDb.ts';

interface FileMessageCardProps {
  mediaId: string;
  token: string;
  fileName: string;
  size?: number;
  isMine: boolean;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '未知大小';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getExtBadge(fileName: string): { label: string; bg: string; fg: string } {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return { label: 'PDF', bg: '#FEE2E2', fg: '#B91C1C' };
  if (['doc', 'docx'].includes(ext)) return { label: 'DOC', bg: '#DBEAFE', fg: '#1D4ED8' };
  if (['xls', 'xlsx', 'csv'].includes(ext)) return { label: 'XLS', bg: '#DCFCE7', fg: '#15803D' };
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext))
    return { label: 'ZIP', bg: '#FEF3C7', fg: '#B45309' };
  if (['txt', 'md', 'json', 'log'].includes(ext))
    return { label: ext.toUpperCase(), bg: '#E0E7FF', fg: '#3730A3' };
  return { label: ext ? ext.slice(0, 4).toUpperCase() : 'FILE', bg: '#E2E8F0', fg: '#334155' };
}

export const FileMessageCard: React.FC<FileMessageCardProps> = ({
  mediaId,
  token,
  fileName,
  size,
  isMine,
  onNotify,
  onError,
}) => {
  const [downloading, setDownloading] = useState(false);
  const badge = getExtBadge(fileName);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const url = getMediaDownloadUrl(mediaId, token, fileName);
      const res = await fetch(url);
      if (!res.ok) throw new Error('下载文件失败');
      const blob = await res.blob();

      if (isTauriRuntime()) {
        const dataBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('读取文件失败'));
          reader.readAsDataURL(blob);
        });
        const savedPath = await localDb.saveFileToStorage(fileName, dataBase64);
        onNotify?.(`文件已保存至 ${savedPath}`);
      } else {
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(objUrl);
      }
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '下载失败');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className={`w-[252px] rounded-2xl border border-[var(--wf-border)] p-3 flex items-center gap-3 ${
        isMine ? 'bg-[#F3F8FF]' : 'bg-white'
      }`}
    >
      <div
        className="w-10 h-10 rounded-xl flex flex-col items-center justify-center shrink-0 font-bold text-[10px]"
        style={{ backgroundColor: badge.bg, color: badge.fg }}
      >
        <FileText className="w-3.5 h-3.5 mb-0.5" />
        <span>{badge.label}</span>
      </div>

      <div className="min-w-0 flex-1">
        <div
          className="text-xs font-semibold text-[var(--wf-text)] truncate"
          title={fileName}
        >
          {fileName}
        </div>
        <div className="text-[11px] text-[var(--wf-text-muted)] mt-0.5">
          {formatFileSize(size)}
        </div>
      </div>

      <button
        type="button"
        disabled={downloading}
        onClick={() => void handleDownload()}
        title="下载文件"
        className="w-8 h-8 rounded-xl bg-white hover:bg-[var(--wf-sidebar)] border border-[var(--wf-border)] text-[var(--wf-text-muted)] hover:text-[var(--wf-accent)] flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-50"
      >
        <Download className="w-4 h-4" />
      </button>
    </div>
  );
};
