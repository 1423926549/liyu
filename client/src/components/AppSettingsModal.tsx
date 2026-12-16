import React, { useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  LogOut,
  RefreshCw,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react';
import { isTauriRuntime, localDb } from '../services/localDb.ts';
import {
  getNotificationPrefs,
  setNotificationPrefs,
  type NotificationPrefs,
} from '../services/notifier.ts';
import {
  checkForAppUpdate,
  formatUpdaterError,
  getCurrentAppVersion,
  GITHUB_RELEASES_URL,
  type UpdateDownloadProgress,
} from '../services/updater.ts';
import { useApp } from '../stores/AppContext.tsx';
import { BrandLogo } from './BrandLogo.tsx';

type UpdateUiState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'up-to-date' }
  | {
      status: 'available';
      version: string;
      body?: string;
      install: (onProgress: (progress: UpdateDownloadProgress) => void) => Promise<void>;
    }
  | { status: 'downloading'; version: string; progress: UpdateDownloadProgress }
  | { status: 'web-only' }
  | { status: 'error'; message: string };

interface AppSettingsModalProps {
  onClose: () => void;
}

export const AppSettingsModal: React.FC<AppSettingsModalProps> = ({ onClose }) => {
  const { currentUser, aiBots, openAiSettings, logout, showToast } = useApp();

  const [chatDataDir, setChatDataDir] = useState('');
  const [fileStorageDir, setFileStorageDir] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [appVersion, setAppVersion] = useState('0.1.4');
  const [updateState, setUpdateState] = useState<UpdateUiState>({ status: 'idle' });
  const [notifyPrefs, setNotifyPrefs] = useState<NotificationPrefs>(() => getNotificationPrefs());

  const isDesktop = isTauriRuntime();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    localDb
      .getAppSettings()
      .then((s) => {
        setChatDataDir(s.chatDataDir);
        setFileStorageDir(s.fileStorageDir);
      })
      .finally(() => setLoading(false));

    void getCurrentAppVersion().then((v) => setAppVersion(v));
  }, []);

  const handleSaveStorage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      setNotificationPrefs(notifyPrefs);
      const updated = await localDb.updateAppSettings(
        chatDataDir,
        fileStorageDir,
        currentUser?.id,
      );
      setChatDataDir(updated.chatDataDir);
      setFileStorageDir(updated.fileStorageDir);
      showToast('应用设置已保存');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存设置失败');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTrayFlash = (nextVal: boolean) => {
    const next = { ...notifyPrefs, trayFlashEnabled: nextVal };
    setNotifyPrefs(next);
    setNotificationPrefs(next);
  };

  const handleToggleSoundNotify = (nextVal: boolean) => {
    const next = { ...notifyPrefs, soundEnabled: nextVal };
    setNotifyPrefs(next);
    setNotificationPrefs(next);
  };

  const handleResetPaths = async () => {
    try {
      const defaults = await localDb.resetAppSettings(currentUser?.id);
      setChatDataDir(defaults.chatDataDir);
      setFileStorageDir(defaults.fileStorageDir);
      showToast('已恢复默认存储位置');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '重置失败');
    }
  };

  const handleOpenFolder = async (dirPath: string) => {
    try {
      await localDb.openDirectory(dirPath);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开目录失败');
    }
  };

  const handleCheckUpdate = async () => {
    if (updateState.status === 'checking' || updateState.status === 'downloading') {
      return;
    }
    setUpdateState({ status: 'checking' });
    try {
      const res = await checkForAppUpdate();
      if (res.status === 'web-only') {
        setUpdateState({ status: 'web-only' });
      } else if (res.status === 'up-to-date') {
        setUpdateState({ status: 'up-to-date' });
      } else {
        setUpdateState({
          status: 'available',
          version: res.version,
          body: res.body,
          install: res.install,
        });
      }
    } catch (err) {
      setUpdateState({ status: 'error', message: formatUpdaterError(err) });
    }
  };

  const handleInstallUpdate = async () => {
    if (updateState.status !== 'available') return;
    const { version, install } = updateState;
    setUpdateState({
      status: 'downloading',
      version,
      progress: { phase: 'downloading', downloaded: 0, total: null, percent: null },
    });
    try {
      await install((progress) => {
        setUpdateState({ status: 'downloading', version, progress });
      });
    } catch (err) {
      setUpdateState({ status: 'error', message: formatUpdaterError(err) });
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#0F172A]/25 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] bg-white rounded-2xl shadow-[0_20px_48px_rgba(15,23,42,0.14)] border border-[var(--wf-border)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[var(--wf-sidebar)] border-b border-[var(--wf-border)] px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <div>
              <h3 className="text-sm font-bold text-[var(--wf-text)]">梨语设置</h3>
              <div className="text-[11px] text-[var(--wf-text-muted)]">v{appVersion}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="w-7 h-7 rounded-lg text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveStorage}>
          <div className="px-6 py-5 space-y-5 max-h-[70vh] overflow-y-auto">
            {/* Storage locations */}
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--wf-text)] inline-flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                  存储位置
                </span>
                {isDesktop && (
                  <button
                    type="button"
                    onClick={() => void handleResetPaths()}
                    className="text-[11px] text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    恢复默认
                  </button>
                )}
              </div>

              <div>
                <label className="block text-xs text-[var(--wf-text-muted)] mb-1.5">
                  聊天记录存储位置
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={!isDesktop || loading}
                    value={chatDataDir}
                    onChange={(e) => setChatDataDir(e.target.value)}
                    className="flex-1 h-9 px-3 text-xs text-[var(--wf-text)] bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl focus:outline-none focus:bg-white focus:border-[var(--wf-accent)] disabled:opacity-70"
                  />
                  {isDesktop && (
                    <button
                      type="button"
                      onClick={() => void handleOpenFolder(chatDataDir)}
                      title="打开文件夹"
                      className="h-9 px-3 rounded-xl border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] text-xs inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      打开
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs text-[var(--wf-text-muted)] mb-1.5">
                  接收文件存储位置
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={!isDesktop || loading}
                    value={fileStorageDir}
                    onChange={(e) => setFileStorageDir(e.target.value)}
                    className="flex-1 h-9 px-3 text-xs text-[var(--wf-text)] bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl focus:outline-none focus:bg-white focus:border-[var(--wf-accent)] disabled:opacity-70"
                  />
                  {isDesktop && (
                    <button
                      type="button"
                      onClick={() => void handleOpenFolder(fileStorageDir)}
                      title="打开文件夹"
                      className="h-9 px-3 rounded-xl border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] text-xs inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      打开
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[var(--wf-text-faint)] mt-1.5">
                  {isDesktop
                    ? '修改路径后将自动迁移当前账号的本地聊天记录并生效。'
                    : '网页预览模式下由浏览器管理本地缓存；在桌面客户端中可自定义本地文件夹路径。'}
                </p>
              </div>
            </div>

            {/* Notifications & Tray */}
            <div className="pt-4 border-t border-[var(--wf-border)] space-y-3">
              <div className="text-xs font-semibold text-[var(--wf-text)] inline-flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                消息提醒与托盘
              </div>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs text-[var(--wf-text)]">托盘与任务栏闪烁提醒</div>
                  <div className="text-[11px] text-[var(--wf-text-muted)]">
                    最小化或后台收到消息时像微信一样闪烁托盘图标与任务栏，不弹系统通知
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notifyPrefs.trayFlashEnabled}
                  onChange={(e) => handleToggleTrayFlash(e.target.checked)}
                  className="w-4 h-4 accent-[var(--wf-accent)] cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div className="inline-flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
                  <span className="text-xs text-[var(--wf-text)]">新消息提示音</span>
                </div>
                <input
                  type="checkbox"
                  checked={notifyPrefs.soundEnabled}
                  onChange={(e) => handleToggleSoundNotify(e.target.checked)}
                  className="w-4 h-4 accent-[var(--wf-accent)] cursor-pointer shrink-0"
                />
              </label>

              {isDesktop && (
                <p className="text-[11px] text-[var(--wf-text-faint)]">
                  点击右上角关闭按钮将最小化到系统托盘并保持后台在线；右键点击托盘图标可彻底退出。
                </p>
              )}
            </div>

            {/* AI Bots */}
            <div className="pt-4 border-t border-[var(--wf-border)] flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[var(--wf-text)] inline-flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5 text-[#6366F1]" />
                  AI 机器人与本地模型（Magpie / OpenAI）
                </div>
                <div className="text-[11px] text-[var(--wf-text-muted)] mt-0.5">
                  {aiBots.length > 0
                    ? `已配置 ${aiBots.length} 个机器人，支持文本对话、生图与接入群聊`
                    : '自定义接口地址、模型、生图参数及群聊自动回复'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openAiSettings();
                }}
                className="h-8 px-3 rounded-xl border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] text-xs font-medium cursor-pointer shrink-0"
              >
                管理配置
              </button>
            </div>

            {/* Software update */}
            <div className="pt-4 border-t border-[var(--wf-border)] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[var(--wf-text)] inline-flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                    软件更新
                  </div>
                  <div className="text-[11px] text-[var(--wf-text-muted)] mt-0.5">
                    当前版本 v{appVersion}
                  </div>
                </div>

                {isDesktop ? (
                  <button
                    type="button"
                    disabled={
                      updateState.status === 'checking' || updateState.status === 'downloading'
                    }
                    onClick={() => void handleCheckUpdate()}
                    className="h-8 px-3 rounded-xl border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] disabled:opacity-50 text-[var(--wf-text)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${updateState.status === 'checking' ? 'animate-spin' : ''}`}
                    />
                    {updateState.status === 'checking' ? '检查中...' : '检查更新'}
                  </button>
                ) : (
                  <a
                    href={GITHUB_RELEASES_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="h-8 px-3 rounded-xl border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                  >
                    下载桌面端
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {updateState.status === 'up-to-date' && (
                <div className="text-xs text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] px-3 py-2 rounded-xl flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>当前已是最新版本</span>
                </div>
              )}

              {updateState.status === 'available' && (
                <div className="bg-[var(--wf-sidebar)] border border-[var(--wf-border)] rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--wf-text)]">
                      发现新版本 v{updateState.version}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleInstallUpdate()}
                      className="h-7 px-3 rounded-lg bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-[var(--wf-accent-text)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Download className="w-3 h-3" />
                      立即更新
                    </button>
                  </div>
                  {updateState.body && (
                    <p className="text-[11px] text-[var(--wf-text-muted)] whitespace-pre-wrap leading-relaxed">
                      {updateState.body}
                    </p>
                  )}
                </div>
              )}

              {updateState.status === 'downloading' && (
                <div className="bg-[var(--wf-sidebar)] border border-[var(--wf-border)] rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--wf-text)]">
                    <span>
                      {updateState.progress.phase === 'installing'
                        ? `正在安装 v${updateState.version} 并重启...`
                        : `正在下载 v${updateState.version}...`}
                    </span>
                    {updateState.progress.percent !== null && (
                      <span className="font-semibold">{updateState.progress.percent}%</span>
                    )}
                  </div>
                  <div className="w-full h-1.5 bg-[var(--wf-border)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[var(--wf-accent)] transition-all duration-200"
                      style={{
                        width:
                          updateState.progress.percent !== null
                            ? `${updateState.progress.percent}%`
                            : '45%',
                      }}
                    />
                  </div>
                </div>
              )}

              {updateState.status === 'error' && (
                <div className="text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 rounded-xl">
                  {updateState.message}
                </div>
              )}

              {!isDesktop && (
                <p className="text-[11px] text-[var(--wf-text-faint)]">
                  桌面客户端支持直接从 GitHub Releases 检查并自动安装更新。
                </p>
              )}
            </div>
          </div>

          <div className="px-6 py-3.5 border-t border-[var(--wf-border)] bg-[#FAFBFD] flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                onClose();
                void logout();
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-[var(--wf-text-muted)] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              退出登录
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs font-medium text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-[var(--wf-sidebar)] rounded-xl cursor-pointer"
              >
                关闭
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-45 text-[var(--wf-accent-text)] text-xs font-semibold rounded-xl cursor-pointer"
              >
                {saving ? '保存中...' : '保存设置'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
