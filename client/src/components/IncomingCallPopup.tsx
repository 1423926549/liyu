import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Phone, PhoneOff, Video } from 'lucide-react';

interface IncomingCallPopupPayload {
  callId: string;
  peerName: string;
  callKind: 'audio' | 'video' | string;
  avatarColor: string;
  avatarUrl?: string | null;
}

export const IncomingCallPopup: React.FC = () => {
  const [payload, setPayload] = useState<IncomingCallPopupPayload | null>(null);
  const [responding, setResponding] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    void invoke<IncomingCallPopupPayload | null>('get_incoming_call_popup_data')
      .then((data) => {
        if (data) {
          setPayload(data);
          setResponding(false);
        }
      })
      .catch(() => {});

    void listen<IncomingCallPopupPayload>('incoming-call-data', (ev) => {
      if (ev.payload) {
        setPayload(ev.payload);
        setResponding(false);
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, []);

  const handleRespond = async (action: 'accept' | 'reject') => {
    if (!payload || responding) return;
    setResponding(true);
    try {
      await invoke('respond_incoming_call_popup', {
        callId: payload.callId,
        action,
      });
    } catch {
      setResponding(false);
    }
  };

  if (!payload) {
    return (
      <div className="w-screen h-screen bg-white flex items-center justify-center text-xs text-slate-400 select-none">
        正在准备通话提醒...
      </div>
    );
  }

  const isVideo = payload.callKind === 'video';
  const initial = (payload.peerName.trim()[0] || '?').toUpperCase();

  return (
    <div className="w-screen h-screen bg-white border border-slate-200 flex flex-col justify-between p-3.5 select-none overflow-hidden shadow-lg">
      <div className="flex items-center gap-3 min-w-0">
        {payload.avatarUrl ? (
          <img
            src={payload.avatarUrl}
            alt={payload.peerName}
            className="w-11 h-11 rounded-2xl object-cover shrink-0 border border-slate-200"
          />
        ) : (
          <div
            className="w-11 h-11 rounded-2xl text-white font-bold text-base flex items-center justify-center shrink-0"
            style={{ backgroundColor: payload.avatarColor || '#3B82F6' }}
          >
            {initial}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[14px] font-bold text-slate-900 truncate">
              {payload.peerName}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-600 shrink-0">
              {isVideo ? <Video className="w-2.5 h-2.5" /> : <Phone className="w-2.5 h-2.5" />}
              {isVideo ? '视频' : '语音'}
            </span>
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {isVideo ? '邀请你进行视频通话...' : '邀请你进行语音通话...'}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2.5">
        <button
          type="button"
          disabled={responding}
          onClick={() => void handleRespond('reject')}
          className="flex-1 h-9 rounded-xl bg-red-500 hover:bg-red-600 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <PhoneOff className="w-3.5 h-3.5" />
          拒绝
        </button>
        <button
          type="button"
          disabled={responding}
          onClick={() => void handleRespond('accept')}
          className="flex-1 h-9 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          {isVideo ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
          接听
        </button>
      </div>
    </div>
  );
};
