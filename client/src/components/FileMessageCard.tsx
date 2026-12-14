import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, FolderOpen } from 'lucide-react';
import { getMediaDownloadUrl } from '../services/api.ts';
import { isTauriRuntime, localDb } from '../services/localDb.ts';

const DOWNLOADED_FILES_KEY = 'liyu_downloaded_files';

function readDownloadedFilePath(mediaId: string): string | null {
  try {
    const raw = localStorage.getItem(DOWNLOADED_FILES_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[mediaId] || null;
  } catch {
    return null;
  }
}

function saveDownloadedFilePath(mediaId: string, filePath: string | null): void {
  try {
    const raw = localStorage.getItem(DOWNLOADED_FILES_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (filePath) {
      map[mediaId] = filePath;
    } else {
      delete map[mediaId];
    }
    localStorage.setItem(DOWNLOADED_FILES_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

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
  const isDesktop = isTauriRuntime();
  const [downloading, setDownloading] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(() =>
    isDesktop ? readDownloadedFilePath(mediaId) : null,
  );
  const badge = getExtBadge(fileName);

  useEffect(() => {
    if (!isDesktop) return;
    const cached = readDownloadedFilePath(mediaId);
    if (!cached) {
      setSavedPath(null);
      return;
    }
    let cancelled = false;
    void localDb.checkFileExists(cached).then((exists) => {
      if (cancelled) return;
      if (exists) {
        setSavedPath(cached);
      } else {
        saveDownloadedFilePath(mediaId, null);
        setSavedPath(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isDesktop, mediaId]);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const url = getMediaDownloadUrl(mediaId, token, fileName);
      const res = await fetch(url);
      if (!res.ok) throw new Error('下载文件失败');
      const blob = await res.blob();

      if (isDesktop) {
        const dataBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('读取文件失败'));
          reader.readAsDataURL(blob);
        });
        const nextPath = await localDb.saveFileToStorage(fileName, dataBase64);
        saveDownloadedFilePath(mediaId, nextPath);
        setSavedPath(nextPath);
        onNotify?.('文件已下载完成，可直接打开或查看所在文件夹');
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

  const handleOpenFile = async () => {
    if (!savedPath) return;
    try {
      await localDb.openFile(savedPath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '打开文件失败';
      if (msg.includes('不存在') || msg.includes('移动')) {
        saveDownloadedFilePath(mediaId, null);
        setSavedPath(null);
      }
      onError?.(msg);
    }
  };

  const handleRevealFolder = async () => {
    if (!savedPath) return;
    try {
      await localDb.revealFileInFolder(savedPath);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '打开所在文件夹失败');
    }
  };

  return (
    <div
      className={`w-[258px] rounded-2xl border border-[var(--wf-border)] overflow-hidden ${
        isMine ? 'bg-[#F3F8FF]' : 'bg-white'
      }`}
    >
      <div
        onClick={savedPath ? () => void handleOpenFile() : undefined}
        className={`p-3 flex items-center gap-3 ${
          savedPath ? 'cursor-pointer hover:bg-black/[0.02] transition-colors' : ''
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
          <div className="text-[11px] text-[var(--wf-text-muted)] mt-0.5 flex items-center gap-1.5">
            <span>{formatFileSize(size)}</span>
            {savedPath && (
              <span className="text-[10px] font-medium text-[#15803D]">· 已下载</span>
            )}
          </div>
        </div>

        {!savedPath && (
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            title="下载文件"
            className="w-8 h-8 rounded-xl bg-white hover:bg-[var(--wf-sidebar)] border border-[var(--wf-border)] text-[var(--wf-text-muted)] hover:text-[var(--wf-accent)] flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
          </button>
        )}
      </div>

      {savedPath && isDesktop && (
        <div className="px-3 py-2 border-t border-[var(--wf-border)] bg-white/70 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleOpenFile()}
            className="flex-1 py-1 rounded-lg hover:bg-[var(--wf-sidebar)] text-[11px] font-medium text-[var(--wf-accent)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            打开文件
          </button>
          <span className="w-px h-3.5 bg-[var(--wf-border)]" />
          <button
            type="button"
            onClick={() => void handleRevealFolder()}
            className="flex-1 py-1 rounded-lg hover:bg-[var(--wf-sidebar)] text-[11px] font-medium text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
          >
            <FolderOpen className="w-3 h-3" />
            打开文件夹
          </button>
        </div>
      )}
    </div>
  );
};
