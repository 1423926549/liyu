import React, { useEffect, useRef } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { useCall } from '../stores/CallContext.tsx';
import { Avatar } from './Avatar.tsx';

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CallOverlay: React.FC = () => {
  const {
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
    acceptCall,
    rejectCall,
    hangupCall,
    toggleMute,
    toggleCamera,
    setMinimized,
  } = useCall();

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, minimized, callState, callKind]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, minimized, callState, callKind, cameraOff]);

  if (callState === 'idle' || !peerInfo) {
    return <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />;
  }

  const hasRemoteVideo =
    callKind === 'video' &&
    peerVideoEnabled &&
    Boolean(remoteStream?.getVideoTracks().some((t) => t.readyState === 'live'));
  const hasLocalVideo =
    callKind === 'video' &&
    !cameraOff &&
    Boolean(localStream?.getVideoTracks().some((t) => t.readyState === 'live'));

  const statusText =
    callState === 'outgoing'
      ? '正在呼叫对方...'
      : callState === 'incoming'
      ? callKind === 'video'
        ? '邀请你视频通话'
        : '邀请你语音通话'
      : callState === 'connecting'
      ? '正在建立通话连接...'
      : formatElapsed(elapsedSec);

  return (
    <>
      {/* Always keep audio element mounted so minimized & audio calls keep playing */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Incoming Call Toast Card (top-right) */}
      {callState === 'incoming' && (
        <div className="fixed top-5 right-5 z-50 w-[320px] bg-white rounded-2xl border border-[var(--wf-border)] shadow-[0_18px_44px_rgba(15,23,42,0.16)] p-4">
          <div className="flex items-center gap-3.5">
            <Avatar name={peerInfo.nickname} color={peerInfo.avatarColor} avatarMediaId={peerInfo.avatarMediaId} size="md" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-[var(--wf-text)] truncate">
                {peerInfo.nickname}
              </div>
              <div className="text-xs text-[var(--wf-text-muted)] mt-0.5 flex items-center gap-1">
                {callKind === 'video' ? (
                  <Video className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                ) : (
                  <Phone className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                )}
                <span>{statusText}</span>
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={rejectCall}
              className="px-4 py-1.5 rounded-full bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              拒绝
            </button>
            <button
              type="button"
              onClick={() => void acceptCall()}
              className="px-4 py-1.5 rounded-full bg-[#22C55E] hover:bg-[#16A34A] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Phone className="w-3.5 h-3.5" />
              接听
            </button>
          </div>
        </div>
      )}

      {/* Minimized Floating Capsule */}
      {callState !== 'incoming' && minimized && (
        <div className="fixed top-5 right-5 z-50 bg-[#1E2633] text-white rounded-full shadow-[0_12px_32px_rgba(15,23,42,0.22)] px-3.5 py-2 flex items-center gap-3">
          <span className="w-2 h-2 rounded-full bg-[#22C55E] animate-pulse" />
          <div className="text-xs font-medium flex items-center gap-2">
            <span className="max-w-[100px] truncate">{peerInfo.nickname}</span>
            <span className="text-white/70 tabular-nums">{statusText}</span>
          </div>
          <button
            type="button"
            onClick={() => setMinimized(false)}
            title="展开通话窗口"
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={hangupCall}
            title="挂断"
            className="w-7 h-7 rounded-full bg-[#EF4444] hover:bg-[#DC2626] flex items-center justify-center cursor-pointer transition-colors"
          >
            <PhoneOff className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Audio Call Floating Card */}
      {callState !== 'incoming' && !minimized && callKind === 'audio' && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/25 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-[340px] bg-white rounded-2xl border border-[var(--wf-border)] shadow-[0_20px_50px_rgba(15,23,42,0.18)] overflow-hidden">
            <div className="px-4 pt-3.5 flex justify-end">
              <button
                type="button"
                onClick={() => setMinimized(true)}
                title="最小化"
                className="w-7 h-7 rounded-lg text-[var(--wf-text-muted)] hover:bg-[var(--wf-sidebar)] flex items-center justify-center cursor-pointer"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 pt-2 pb-6 flex flex-col items-center text-center">
              <Avatar name={peerInfo.nickname} color={peerInfo.avatarColor} avatarMediaId={peerInfo.avatarMediaId} size="lg" />
              <h3 className="mt-3.5 text-base font-bold text-[var(--wf-text)]">
                {peerInfo.nickname}
              </h3>
              <p className="mt-1 text-xs text-[var(--wf-text-muted)] tabular-nums">
                {statusText}
              </p>

              <div className="mt-7 flex items-center justify-center gap-5">
                <button
                  type="button"
                  onClick={toggleMute}
                  title={muted ? '取消静音' : '静音'}
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    muted
                      ? 'bg-[#1E2633] text-white'
                      : 'bg-[var(--wf-sidebar)] text-[var(--wf-text)] hover:bg-[#E2E8F0]'
                  }`}
                >
                  {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>

                <button
                  type="button"
                  onClick={hangupCall}
                  title="挂断"
                  className="w-12 h-12 rounded-full bg-[#EF4444] hover:bg-[#DC2626] text-white flex items-center justify-center shadow-md cursor-pointer transition-colors"
                >
                  <PhoneOff className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Video Call Floating Window */}
      {callState !== 'incoming' && !minimized && callKind === 'video' && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="relative w-[720px] max-w-[94vw] h-[500px] max-h-[84vh] bg-[#141923] rounded-2xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.45)] border border-white/10 flex flex-col">
            {/* Top floating info bar */}
            <div className="absolute top-0 inset-x-0 z-10 px-4 py-3 flex items-center justify-between bg-gradient-to-b from-black/55 to-transparent text-white">
              <div className="flex items-center gap-2.5">
                <span className="text-sm font-semibold">{peerInfo.nickname}</span>
                <span className="text-xs text-white/75 tabular-nums">{statusText}</span>
              </div>
              <button
                type="button"
                onClick={() => setMinimized(true)}
                title="最小化"
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            </div>

            {/* Remote Video or Placeholder */}
            <div className="flex-1 relative flex items-center justify-center bg-[#141923]">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className={`w-full h-full object-cover ${hasRemoteVideo ? 'block' : 'hidden'}`}
              />
              {!hasRemoteVideo && (
                <div className="flex flex-col items-center gap-3 text-white">
                  <Avatar name={peerInfo.nickname} color={peerInfo.avatarColor} avatarMediaId={peerInfo.avatarMediaId} size="lg" />
                  <div className="text-xs text-white/75">{statusText}</div>
                </div>
              )}

              {/* Local Picture-in-Picture */}
              <div className="absolute bottom-20 right-4 w-[148px] h-[108px] rounded-xl overflow-hidden bg-[#1E2633] border border-white/20 shadow-lg flex items-center justify-center">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${hasLocalVideo ? 'block' : 'hidden'}`}
                />
                {!hasLocalVideo && (
                  <span className="text-[11px] text-white/60">摄像头已关闭</span>
                )}
              </div>
            </div>

            {/* Bottom Controls */}
            <div className="absolute bottom-4 inset-x-0 flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={toggleMute}
                title={muted ? '取消静音' : '静音'}
                className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  muted
                    ? 'bg-white text-[#1E2633]'
                    : 'bg-black/55 hover:bg-black/75 text-white border border-white/15'
                }`}
              >
                {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={toggleCamera}
                title={cameraOff ? '开启摄像头' : '关闭摄像头'}
                className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  cameraOff
                    ? 'bg-white text-[#1E2633]'
                    : 'bg-black/55 hover:bg-black/75 text-white border border-white/15'
                }`}
              >
                {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={hangupCall}
                title="挂断"
                className="w-12 h-12 rounded-full bg-[#EF4444] hover:bg-[#DC2626] text-white flex items-center justify-center shadow-lg cursor-pointer transition-colors"
              >
                <PhoneOff className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
