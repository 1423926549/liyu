import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { getMediaUrl } from '../services/api.ts';

// Ensure only one voice message plays at a time across the app
let activeAudioInstance: HTMLAudioElement | null = null;
let stopActiveCallback: (() => void) | null = null;

interface VoiceMessageBubbleProps {
  mediaId: string;
  token: string;
  durationSec?: number;
  isMine: boolean;
}

export const VoiceMessageBubble: React.FC<VoiceMessageBubbleProps> = ({
  mediaId,
  token,
  durationSec = 3,
  isMine,
}) => {
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        if (activeAudioInstance === audioRef.current) {
          activeAudioInstance = null;
          stopActiveCallback = null;
        }
      }
    };
  }, []);

  const togglePlay = async () => {
    if (playing && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setPlaying(false);
      activeAudioInstance = null;
      stopActiveCallback = null;
      return;
    }

    if (activeAudioInstance && stopActiveCallback) {
      activeAudioInstance.pause();
      activeAudioInstance.currentTime = 0;
      stopActiveCallback();
    }

    const audio = audioRef.current ?? new Audio(getMediaUrl(mediaId, token));
    audioRef.current = audio;

    audio.onended = () => {
      setPlaying(false);
      if (activeAudioInstance === audio) {
        activeAudioInstance = null;
        stopActiveCallback = null;
      }
    };
    audio.onerror = () => {
      setPlaying(false);
      if (activeAudioInstance === audio) {
        activeAudioInstance = null;
        stopActiveCallback = null;
      }
    };

    try {
      activeAudioInstance = audio;
      stopActiveCallback = () => setPlaying(false);
      audio.currentTime = 0;
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  };

  const sec = Math.max(1, Math.min(60, Math.round(durationSec || 1)));
  const widthPx = Math.min(210, 96 + sec * 3);

  return (
    <button
      type="button"
      onClick={() => void togglePlay()}
      style={{ width: `${widthPx}px` }}
      className={`px-3.5 py-2.5 rounded-[18px] flex items-center justify-between gap-2.5 cursor-pointer transition-opacity hover:opacity-95 ${
        isMine
          ? 'bg-[var(--wf-mine-bg)] text-[var(--wf-mine-text)] flex-row-reverse'
          : 'bg-[var(--wf-peer-bg)] text-[var(--wf-peer-text)]'
      }`}
    >
      <span
        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
          isMine ? 'bg-[#143252]/10' : 'bg-[#1E2633]/10'
        }`}
      >
        {playing ? (
          <Pause className="w-3 h-3 fill-current" />
        ) : (
          <Play className="w-3 h-3 fill-current ml-0.5" />
        )}
      </span>

      {/* Minimalist waveform bars */}
      <div className="flex items-center gap-[3px] flex-1 justify-center">
        {[10, 16, 12, 18, 11, 15, 9].map((h, idx) => (
          <span
            key={idx}
            style={{ height: `${playing ? (idx % 2 === 0 ? h : Math.max(6, h - 5)) : h * 0.72}px` }}
            className={`w-[2.5px] rounded-full transition-all duration-150 ${
              playing ? 'animate-pulse bg-current' : 'bg-current opacity-55'
            }`}
          />
        ))}
      </div>

      <span className="text-xs font-medium tabular-nums shrink-0">{sec}&Prime;</span>
    </button>
  );
};
