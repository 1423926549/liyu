import React, { useState } from 'react';
import { Bot, FolderSync } from 'lucide-react';
import type { GroupMemberInfo } from '../../../shared/protocol.ts';
import { getMediaUrl } from '../services/api.ts';
import { useApp } from '../stores/AppContext.tsx';

interface AvatarProps {
  name: string;
  color?: string;
  avatarMediaId?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASS: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[11px] rounded-[8px]',
  sm: 'w-9 h-9 text-xs rounded-[11px]',
  md: 'w-10 h-10 text-sm rounded-[13px]',
  lg: 'w-14 h-14 text-lg rounded-[18px]',
};

const SOFT_PALETTE: Array<{ bg: string; fg: string }> = [
  { bg: '#DCEBFF', fg: '#1B4985' },
  { bg: '#E3F2E8', fg: '#1D5A36' },
  { bg: '#FFF0CC', fg: '#785100' },
  { bg: '#EAE7FA', fg: '#413585' },
  { bg: '#FFE6E6', fg: '#8A2B36' },
  { bg: '#E0F4F5', fg: '#175B61' },
];

function pickSoftPair(seed: string): { bg: string; fg: string } {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return SOFT_PALETTE[hash % SOFT_PALETTE.length];
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  color,
  avatarMediaId,
  size = 'md',
  className = '',
}) => {
  const { token } = useApp();
  const [imgError, setImgError] = useState(false);

  const initial = (name || '?').trim().slice(0, 1).toUpperCase();
  const pair = pickSoftPair(`${name}:${color ?? ''}`);
  const imgUrl = avatarMediaId && token && !imgError ? getMediaUrl(avatarMediaId, token) : null;

  if (imgUrl) {
    return (
      <img
        src={imgUrl}
        alt={name}
        title={name}
        onError={() => setImgError(true)}
        className={`${SIZE_CLASS[size]} object-cover shrink-0 select-none bg-[#E7ECF3] ${className}`}
      />
    );
  }

  return (
    <div
      className={`${SIZE_CLASS[size]} flex items-center justify-center font-semibold shrink-0 select-none ${className}`}
      style={{ backgroundColor: pair.bg, color: pair.fg }}
      title={name}
    >
      {initial}
    </div>
  );
};

interface GroupAvatarProps {
  members: GroupMemberInfo[];
  size?: 'sm' | 'md' | 'lg';
}

export const GroupAvatar: React.FC<GroupAvatarProps> = ({ members, size = 'md' }) => {
  const { token } = useApp();
  const boxClass =
    size === 'lg'
      ? 'w-14 h-14 p-1.5 gap-1 rounded-[18px]'
      : size === 'sm'
      ? 'w-9 h-9 p-1 gap-0.5 rounded-[11px]'
      : 'w-10 h-10 p-1 gap-0.5 rounded-[13px]';
  const slice = members.slice(0, 4);

  return (
    <div className={`${boxClass} bg-[#E7ECF3] grid grid-cols-2 shrink-0 overflow-hidden`}>
      {slice.map((m) => {
        const pair = pickSoftPair(`${m.nickname}:${m.avatarColor}`);
        if (m.avatarMediaId && token) {
          return (
            <img
              key={m.userId}
              src={getMediaUrl(m.avatarMediaId, token)}
              alt={m.nickname}
              className="w-full h-full object-cover rounded-[5px]"
            />
          );
        }
        return (
          <div
            key={m.userId}
            className="rounded-[5px] flex items-center justify-center text-[9px] font-semibold leading-none"
            style={{ backgroundColor: pair.bg, color: pair.fg }}
          >
            {m.nickname.slice(0, 1).toUpperCase()}
          </div>
        );
      })}
    </div>
  );
};

export const FileHelperAvatar: React.FC<{ size?: 'sm' | 'md' | 'lg' }> = ({
  size = 'md',
}) => {
  const iconClass =
    size === 'lg' ? 'w-7 h-7' : size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  return (
    <div
      className={`${SIZE_CLASS[size]} bg-[#D1FAE5] text-[#059669] flex items-center justify-center shrink-0 select-none`}
      title="文件传输助手"
    >
      <FolderSync className={iconClass} />
    </div>
  );
};

export const BotAvatar: React.FC<{
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}> = ({ color = '#6366F1', size = 'md' }) => {
  const iconClass =
    size === 'lg'
      ? 'w-7 h-7'
      : size === 'sm'
      ? 'w-4 h-4'
      : size === 'xs'
      ? 'w-3.5 h-3.5'
      : 'w-5 h-5';
  return (
    <div
      className={`${SIZE_CLASS[size]} flex items-center justify-center shrink-0 select-none text-white`}
      style={{ backgroundColor: color || '#6366F1' }}
      title="AI 机器人"
    >
      <Bot className={iconClass} />
    </div>
  );
};
