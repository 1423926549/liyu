import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './localDb.ts';

const NOTIFY_TRAY_FLASH_KEY = 'liyu_notify_tray_flash';
const NOTIFY_SOUND_KEY = 'liyu_notify_sound';

export interface NotificationPrefs {
  trayFlashEnabled: boolean;
  soundEnabled: boolean;
}

export interface IncomingCallPopupPayload {
  callId: string;
  peerName: string;
  callKind: 'audio' | 'video';
  avatarColor: string;
  avatarUrl?: string | null;
}

export function getNotificationPrefs(): NotificationPrefs {
  try {
    const flashRaw = localStorage.getItem(NOTIFY_TRAY_FLASH_KEY);
    const soundRaw = localStorage.getItem(NOTIFY_SOUND_KEY);
    return {
      trayFlashEnabled: flashRaw === null ? true : flashRaw === '1',
      soundEnabled: soundRaw === null ? true : soundRaw === '1',
    };
  } catch {
    return { trayFlashEnabled: true, soundEnabled: true };
  }
}

export function setNotificationPrefs(prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(NOTIFY_TRAY_FLASH_KEY, prefs.trayFlashEnabled ? '1' : '0');
    localStorage.setItem(NOTIFY_SOUND_KEY, prefs.soundEnabled ? '1' : '0');
  } catch {
    // ignore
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

export function syncTrayUnreadState(totalUnread: number): void {
  document.title = totalUnread > 0 ? `(${totalUnread}) 梨语` : '梨语';
  if (isTauriRuntime()) {
    const tooltip = totalUnread > 0 ? `梨语 · ${totalUnread} 条未读消息` : '梨语';
    void invoke('set_tray_unread_state', {
      unreadCount: Math.max(0, totalUnread),
      tooltip,
    }).catch(() => {});
  }
}

export function stopTrayAlert(): void {
  if (isTauriRuntime()) {
    void invoke('stop_tray_flash').catch(() => {});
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

export async function notifyIncomingMessage(opts?: {
  isDifferentConv?: boolean;
  critical?: boolean;
}): Promise<void> {
  const prefs = getNotificationPrefs();
  const active = await isAppWindowActive();

  if (!active) {
    if (prefs.trayFlashEnabled && isTauriRuntime()) {
      void invoke('start_tray_flash').catch(() => {});
      void invoke('request_window_attention', { critical: Boolean(opts?.critical) }).catch(
        () => {},
      );
    }
    playMessageSound();
    return;
  }

  if (opts?.isDifferentConv) {
    playMessageSound();
  }
}

export async function showIncomingCallPopup(payload: IncomingCallPopupPayload): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('show_incoming_call_popup', { payload });
  } catch {
    // ignore
  }
}

export async function hideIncomingCallPopup(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('hide_incoming_call_popup');
  } catch {
    // ignore
  }
}
