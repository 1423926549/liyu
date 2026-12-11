import { getVersion } from '@tauri-apps/api/app';
import { relaunch } from '@tauri-apps/plugin-process';
import { check } from '@tauri-apps/plugin-updater';
import { isTauriRuntime } from './localDb.ts';

export const GITHUB_RELEASES_URL = 'https://github.com/1423926549/liyu/releases/latest';

export interface UpdateDownloadProgress {
  phase: 'downloading' | 'installing';
  downloaded: number;
  total: number | null;
  percent: number | null;
}

export type UpdateCheckResult =
  | { status: 'web-only' }
  | { status: 'up-to-date' }
  | {
      status: 'available';
      version: string;
      date?: string;
      body?: string;
      install: (onProgress: (progress: UpdateDownloadProgress) => void) => Promise<void>;
    };

export async function getCurrentAppVersion(): Promise<string> {
  if (!isTauriRuntime()) {
    return '0.1.0';
  }
  try {
    return await getVersion();
  } catch {
    return '0.1.0';
  }
}

export function formatUpdaterError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '检查更新失败');
  const lower = raw.toLowerCase();
  if (lower.includes('404') || lower.includes('not found') || lower.includes('could not fetch')) {
    return '暂未检测到已发布的更新包，请确认 GitHub Releases 已完成发布或稍后重试';
  }
  if (lower.includes('network') || lower.includes('timeout') || lower.includes('dns')) {
    return '连接 GitHub 更新服务器失败，请检查网络连接后重试';
  }
  if (lower.includes('signature')) {
    return '更新包签名校验失败，已取消安装';
  }
  return raw;
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    return { status: 'web-only' };
  }

  const update = await check();
  if (!update) {
    return { status: 'up-to-date' };
  }

  return {
    status: 'available',
    version: update.version,
    date: update.date,
    body: update.body,
    install: async (onProgress) => {
      let downloaded = 0;
      let total: number | null = null;

      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? null;
          downloaded = 0;
          onProgress({
            phase: 'downloading',
            downloaded,
            total,
            percent: total ? 0 : null,
          });
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          const percent =
            total && total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : null;
          onProgress({
            phase: 'downloading',
            downloaded,
            total,
            percent,
          });
        } else if (event.event === 'Finished') {
          onProgress({
            phase: 'installing',
            downloaded,
            total,
            percent: 100,
          });
        }
      });

      await relaunch();
    },
  };
}
