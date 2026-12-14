import { invoke } from '@tauri-apps/api/core';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import { isTauriRuntime } from './localDb.ts';

const NOTIFY_DESKTOP_KEY = 'liyu_notify_desktop';
const NOTIFY_SOUND_KEY = 'liyu_notify_sound';

export interface NotificationPrefs {
  desktopEnabled: boolean;
  soundEnabled: boolean;
}

export function getNotificationPrefs(): NotificationPrefs {
  try {
    const desktopRaw = localStorage.getItem(NOTIFY_DESKTOP_KEY);
    const soundRaw = localStorage.getItem(NOTIFY_SOUND_KEY);
    return {
      desktopEnabled: desktopRaw === null ? true : desktopRaw === '1',
      soundEnabled: soundRaw === null ? true : soundRaw === '1',
    };
  } catch {
    return { desktopEnabled: true, soundEnabled: true };
  }
}

export function setNotificationPrefs(prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(NOTIFY_DESKTOP_KEY, prefs.desktopEnabled ? '1' : '0');
    localStorage.setItem(NOTIFY_SOUND_KEY, prefs.soundEnabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      let granted = await isPermissionGranted();
      if (!granted) {
        const perm = await requestPermission();
        granted = perm === 'granted';
      }
      return granted;
    } catch {
      return false;
    }
  }

  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const perm = await Notification.requestPermission();
    return perm === 'granted';
  } catch {
    return false;
  }
}

export async function isAppWindowActive(): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      return await invoke<boolean>('is_window_focused_and_visible');
    } catch {
      return document.visibilityState === 'visible' && document.hasFocus();
    }
  }
  return document.visibilityState === 'visible' && document.hasFocus();
}

export async function bringAppToFront(): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await invoke('show_and_focus_window');
    } catch {
      // ignore
    }
    return;
  }
  try {
    window.focus();
  } catch {
    // ignore
  }
}

export function syncTrayUnreadTooltip(totalUnread: number): void {
  const title = totalUnread > 0 ? `(${totalUnread}) 梨语` : '梨语';
  document.title = title;
  if (isTauriRuntime()) {
    const tooltip = totalUnread > 0 ? `梨语 · ${totalUnread} 条未读消息` : '梨语';
    void invoke('set_tray_tooltip', { tooltip }).catch(() => {});
  }
}

let audioCtx: AudioContext | null = null;

export function playMessageSound(): void {
  const { soundEnabled } = getNotificationPrefs();
  if (!soundEnabled) return;
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) {
      audioCtx = new AudioCtor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    const now = audioCtx.currentTime;
    const playTone = (freq: number, start: number, duration: number, peak: number) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };
    playTone(660, now, 0.11, 0.07);
    playTone(880, now + 0.09, 0.14, 0.06);
  } catch {
    // ignore WebAudio restrictions
  }
}

export async function notifyIncoming(opts: {
  title: string;
  body: string;
  force?: boolean;
  isDifferentConv?: boolean;
}): Promise<void> {
  const prefs = getNotificationPrefs();
  const active = await isAppWindowActive();

  if (!active || opts.force) {
    if (prefs.desktopEnabled) {
      const granted = await ensureNotificationPermission();
      if (granted) {
        if (isTauriRuntime()) {
          try {
            sendNotification({ title: opts.title, body: opts.body });
          } catch {
            // ignore
          }
        } else if (typeof Notification !== 'undefined') {
          try {
            const n = new Notification(opts.title, { body: opts.body });
            n.onclick = () => {
              window.focus();
              n.close();
            };
          } catch {
            // ignore
          }
        }
      }
    }
    if (isTauriRuntime()) {
      void invoke('request_window_attention', { critical: Boolean(opts.force) }).catch(() => {});
    }
    playMessageSound();
    return;
  }

  if (opts.isDifferentConv) {
    playMessageSound();
  }
}
