import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { listen } from '@tauri-apps/api/event';
import type {
  CallKind,
  CallSignalPayload,
  UserProfile,
} from '../../../shared/protocol.ts';
import { getMediaUrl } from '../services/api.ts';
import { isTauriRuntime } from '../services/localDb.ts';
import {
  hideIncomingCallPopup,
  isAppWindowActive,
  notifyIncomingMessage,
  playMessageSound,
  showIncomingCallPopup,
} from '../services/notifier.ts';
import { wsClient } from '../services/wsClient.ts';
import { useApp } from './AppContext.tsx';

export type CallState = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'connected';

export interface CallPeerInfo {
  id: string;
  nickname: string;
  avatarColor: string;
  avatarMediaId?: string | null;
}

interface CallContextValue {
  callState: CallState;
  callKind: CallKind;
  peerInfo: CallPeerInfo | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraOff: boolean;
  peerVideoEnabled: boolean;
  minimized: boolean;
  elapsedSec: number;
  startCall: (peer: CallPeerInfo, kind: CallKind) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  hangupCall: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  setMinimized: (minimized: boolean) => void;
}

const CallContext = createContext<CallContextValue | null>(null);

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const CALL_TIMEOUT_MS = 45_000;

function makeCallId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `call_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, currentUser, friends, showToast } = useApp();

  const [callState, setCallState] = useState<CallState>('idle');
  const [callKind, setCallKind] = useState<CallKind>('audio');
  const [peerInfo, setPeerInfo] = useState<CallPeerInfo | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [peerVideoEnabled, setPeerVideoEnabled] = useState(true);
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const callIdRef = useRef<string | null>(null);
  const callStateRef = useRef<CallState>('idle');
  const callKindRef = useRef<CallKind>('audio');
  const peerInfoRef = useRef<CallPeerInfo | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const timeoutTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const friendsRef = useRef<UserProfile[]>(friends);
  const tokenRef = useRef<string | null>(token);

  friendsRef.current = friends;
  tokenRef.current = token;
  callStateRef.current = callState;
  callKindRef.current = callKind;
  peerInfoRef.current = peerInfo;

  const clearTimers = useCallback(() => {
    if (timeoutTimerRef.current !== null) {
      window.clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (elapsedTimerRef.current !== null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  const cleanupCall = useCallback(() => {
    clearTimers();
    void hideIncomingCallPopup();
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    pendingIceRef.current = [];
    callIdRef.current = null;
    callStateRef.current = 'idle';
    setCallState('idle');
    setPeerInfo(null);
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraOff(false);
    setPeerVideoEnabled(true);
    setMinimized(false);
    setElapsedSec(0);
  }, [clearTimers]);

  const startElapsedClock = useCallback(() => {
    if (elapsedTimerRef.current !== null) return;
    setElapsedSec(0);
    elapsedTimerRef.current = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
  }, []);

  const acquireMedia = useCallback(
    async (kind: CallKind): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        showToast('当前环境不支持媒体设备访问，将以仅收听模式接入');
        return null;
      }

      if (kind === 'video') {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          });
          setCameraOff(false);
          return stream;
        } catch {
          // Graceful fallback to audio-only if camera is busy (e.g. dual window on same PC)
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
            setCameraOff(true);
            showToast('摄像头被占用或不可用，已自动切换为语音接入');
            return audioOnly;
          } catch {
            setCameraOff(true);
            showToast('未检测到可用麦克风/摄像头，将以仅收听模式接入');
            return null;
          }
        }
      }

      try {
        return await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        showToast('未检测到可用麦克风，将以仅收听模式接入');
        return null;
      }
    },
    [showToast],
  );

  const createPeerConnection = useCallback(
    (callId: string, targetUserId: string, kind: CallKind, stream: MediaStream | null) => {
      const pc = new RTCPeerConnection(ICE_CONFIG);
      pcRef.current = pc;

      const rStream = new MediaStream();
      remoteStreamRef.current = rStream;
      setRemoteStream(rStream);

      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      } else {
        // Ensure SDP still negotiates recvonly when local device has no mic/camera
        pc.addTransceiver('audio', { direction: 'recvonly' });
        if (kind === 'video') {
          pc.addTransceiver('video', { direction: 'recvonly' });
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          wsClient.sendCallSignal({
            callId,
            targetUserId,
            callKind: kind,
            action: 'ice',
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (ev) => {
        const target = remoteStreamRef.current ?? new MediaStream();
        for (const track of ev.streams[0]?.getTracks() ?? [ev.track]) {
          if (!target.getTracks().some((t) => t.id === track.id)) {
            target.addTrack(track);
          }
        }
        remoteStreamRef.current = target;
        // Clone reference to trigger React re-render when new video/audio track arrives
        setRemoteStream(new MediaStream(target.getTracks()));
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (st === 'connected') {
          if (timeoutTimerRef.current !== null) {
            window.clearTimeout(timeoutTimerRef.current);
            timeoutTimerRef.current = null;
          }
          setCallState('connected');
          startElapsedClock();
        } else if (st === 'failed') {
          showToast('音视频连接中断');
          if (callIdRef.current && peerInfoRef.current) {
            wsClient.sendCallSignal({
              callId: callIdRef.current,
              targetUserId: peerInfoRef.current.id,
              callKind: callKindRef.current,
              action: 'hangup',
            });
          }
          cleanupCall();
        }
      };

      return pc;
    },
    [cleanupCall, showToast, startElapsedClock],
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current;
    pendingIceRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }, []);

  const startCall = useCallback(
    async (peer: CallPeerInfo, kind: CallKind) => {
      if (callStateRef.current !== 'idle') {
        showToast('当前正在通话中');
        return;
      }
      if (wsClient.getStatus() !== 'connected') {
        showToast('网络未连接，无法发起通话');
        return;
      }

      const callId = makeCallId();
      callIdRef.current = callId;
      callKindRef.current = kind;
      peerInfoRef.current = peer;
      setCallKind(kind);
      setPeerInfo(peer);
      setPeerVideoEnabled(kind === 'video');
      setMinimized(false);
      setCallState('outgoing');

      const stream = await acquireMedia(kind);
      // Verify call wasn't cancelled while acquiring permissions
      if (callIdRef.current !== callId) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      setLocalStream(stream);

      const sent = wsClient.sendCallSignal({
        callId,
        targetUserId: peer.id,
        callKind: kind,
        action: 'invite',
      });
      if (!sent) {
        showToast('网络未连接，呼叫失败');
        cleanupCall();
        return;
      }

      timeoutTimerRef.current = window.setTimeout(() => {
        if (callIdRef.current === callId && callStateRef.current === 'outgoing') {
          wsClient.sendCallSignal({
            callId,
            targetUserId: peer.id,
            callKind: kind,
            action: 'cancel',
            reason: 'timeout',
          });
          showToast('对方无应答');
          cleanupCall();
        }
      }, CALL_TIMEOUT_MS);
    },
    [acquireMedia, cleanupCall, showToast],
  );

  const acceptCall = useCallback(async () => {
    const callId = callIdRef.current;
    const peer = peerInfoRef.current;
    const kind = callKindRef.current;
    if (!callId || !peer || callStateRef.current !== 'incoming') return;

    void hideIncomingCallPopup();
    setCallState('connecting');
    const stream = await acquireMedia(kind);
    if (callIdRef.current !== callId) {
      stream?.getTracks().forEach((t) => t.stop());
      return;
    }

    localStreamRef.current = stream;
    setLocalStream(stream);
    createPeerConnection(callId, peer.id, kind, stream);

    wsClient.sendCallSignal({
      callId,
      targetUserId: peer.id,
      callKind: kind,
      action: 'accept',
    });
  }, [acquireMedia, createPeerConnection]);

  const rejectCall = useCallback(() => {
    const callId = callIdRef.current;
    const peer = peerInfoRef.current;
    const kind = callKindRef.current;
    if (callId && peer) {
      wsClient.sendCallSignal({
        callId,
        targetUserId: peer.id,
        callKind: kind,
        action: 'reject',
      });
    }
    cleanupCall();
  }, [cleanupCall]);

  const hangupCall = useCallback(() => {
    const callId = callIdRef.current;
    const peer = peerInfoRef.current;
    const kind = callKindRef.current;
    if (callId && peer) {
      const action = callStateRef.current === 'outgoing' ? 'cancel' : 'hangup';
      wsClient.sendCallSignal({
        callId,
        targetUserId: peer.id,
        callKind: kind,
        action,
      });
    }
    cleanupCall();
  }, [cleanupCall]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return;
    const nextMuted = !muted;
    for (const track of audioTracks) {
      track.enabled = !nextMuted;
    }
    setMuted(nextMuted);
  }, [muted]);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    const videoTracks = stream?.getVideoTracks() ?? [];
    if (videoTracks.length === 0) {
      showToast('当前未启用本地摄像头');
      return;
    }
    const nextOff = !cameraOff;
    for (const track of videoTracks) {
      track.enabled = !nextOff;
    }
    setCameraOff(nextOff);
    if (callIdRef.current && peerInfoRef.current) {
      wsClient.sendCallSignal({
        callId: callIdRef.current,
        targetUserId: peerInfoRef.current.id,
        callKind: callKindRef.current,
        action: 'toggle_video',
        videoEnabled: !nextOff,
      });
    }
  }, [cameraOff, showToast]);

  // Register WebSocket call signaling handlers
  useEffect(() => {
    if (!currentUser) {
      cleanupCall();
      return;
    }

    wsClient.setCallHandlers({
      onCallError: (err) => {
        if (err.callId === callIdRef.current) {
          showToast(err.message);
          cleanupCall();
        }
      },
      onCallSignal: async (sig: CallSignalPayload) => {
        if (sig.action === 'invite') {
          if (callStateRef.current !== 'idle') {
            wsClient.sendCallSignal({
              callId: sig.callId,
              targetUserId: sig.fromUserId,
              callKind: sig.callKind,
              action: 'busy',
            });
            return;
          }
          const friend = friendsRef.current.find((f) => f.id === sig.fromUserId);
          const resolvedPeer: CallPeerInfo = {
            id: sig.fromUserId,
            nickname: sig.fromUser?.nickname || friend?.nickname || '好友',
            avatarColor: sig.fromUser?.avatarColor || friend?.avatarColor || '#3B82F6',
            avatarMediaId: sig.fromUser?.avatarMediaId ?? friend?.avatarMediaId ?? null,
          };
          callIdRef.current = sig.callId;
          callKindRef.current = sig.callKind;
          peerInfoRef.current = resolvedPeer;
          pendingIceRef.current = [];
          setCallKind(sig.callKind);
          setPeerInfo(resolvedPeer);
          setPeerVideoEnabled(sig.callKind === 'video');
          setMinimized(false);
          setCallState('incoming');

          const active = await isAppWindowActive();
          if (!active && isTauriRuntime()) {
            const avatarUrl =
              resolvedPeer.avatarMediaId && tokenRef.current
                ? getMediaUrl(resolvedPeer.avatarMediaId, tokenRef.current)
                : null;
            void showIncomingCallPopup({
              callId: sig.callId,
              peerName: resolvedPeer.nickname,
              callKind: sig.callKind,
              avatarColor: resolvedPeer.avatarColor,
              avatarUrl,
            });
            void notifyIncomingMessage({ critical: true });
          } else {
            playMessageSound();
          }
          return;
        }

        if (sig.callId !== callIdRef.current) {
          return;
        }

        if (sig.action === 'accept') {
          if (timeoutTimerRef.current !== null) {
            window.clearTimeout(timeoutTimerRef.current);
            timeoutTimerRef.current = null;
          }
          setCallState('connecting');
          const pc = createPeerConnection(
            sig.callId,
            sig.fromUserId,
            callKindRef.current,
            localStreamRef.current,
          );
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          wsClient.sendCallSignal({
            callId: sig.callId,
            targetUserId: sig.fromUserId,
            callKind: callKindRef.current,
            action: 'offer',
            sdp: { type: offer.type, sdp: offer.sdp },
          });
          return;
        }

        if (sig.action === 'offer' && sig.sdp) {
          const pc =
            pcRef.current ??
            createPeerConnection(
              sig.callId,
              sig.fromUserId,
              callKindRef.current,
              localStreamRef.current,
            );
          await pc.setRemoteDescription(
            new RTCSessionDescription(sig.sdp as RTCSessionDescriptionInit),
          );
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          wsClient.sendCallSignal({
            callId: sig.callId,
            targetUserId: sig.fromUserId,
            callKind: callKindRef.current,
            action: 'answer',
            sdp: { type: answer.type, sdp: answer.sdp },
          });
          return;
        }

        if (sig.action === 'answer' && sig.sdp && pcRef.current) {
          await pcRef.current.setRemoteDescription(
            new RTCSessionDescription(sig.sdp as RTCSessionDescriptionInit),
          );
          await flushPendingIce(pcRef.current);
          return;
        }

        if (sig.action === 'ice' && sig.candidate) {
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(sig.candidate));
            } catch {
              // ignore
            }
          } else {
            pendingIceRef.current.push(sig.candidate);
          }
          return;
        }

        if (sig.action === 'toggle_video') {
          setPeerVideoEnabled(sig.videoEnabled !== false);
          return;
        }

        if (
          sig.action === 'reject' ||
          sig.action === 'cancel' ||
          sig.action === 'hangup' ||
          sig.action === 'busy'
        ) {
          if (sig.action === 'reject') showToast('对方已拒绝通话');
          else if (sig.action === 'busy') showToast('对方正忙');
          else if (sig.action === 'cancel') showToast('对方已取消通话');
          else if (sig.reason === 'disconnect') showToast('对方网络断开，通话结束');
          else showToast('通话已结束');
          cleanupCall();
        }
      },
    });

    return () => {
      wsClient.setCallHandlers({});
    };
  }, [cleanupCall, createPeerConnection, currentUser, flushPendingIce, showToast]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<{ callId: string; action: 'accept' | 'reject' }>(
      'call-popup-action',
      (ev) => {
        if (!ev.payload || ev.payload.callId !== callIdRef.current) return;
        if (ev.payload.action === 'accept') {
          void acceptCall();
        } else if (ev.payload.action === 'reject') {
          rejectCall();
        }
      },
    ).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [acceptCall, rejectCall]);

  return (
    <CallContext.Provider
      value={{
        callState,
        callKind,
        peerInfo,
        localStream,
        remoteStream,
        muted,
        cameraOff,
        peerVideoEnabled,
        minimized,
        elapsedSec,
        startCall,
        acceptCall,
        rejectCall,
        hangupCall,
        toggleMute,
        toggleCamera,
        setMinimized,
      }}
    >
      {children}
    </CallContext.Provider>
  );
};

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside CallProvider');
  return ctx;
}
