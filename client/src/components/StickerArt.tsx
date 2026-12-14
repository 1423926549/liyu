import React from 'react';
import type { BuiltinSticker } from '../data/stickers.ts';

interface StickerArtProps {
  sticker: BuiltinSticker;
  size?: 'sm' | 'lg';
}

export const StickerArt: React.FC<StickerArtProps> = ({ sticker, size = 'lg' }) => {
  const isSm = size === 'sm';

  const renderFace = () => {
    switch (sticker.expression) {
      case 'haha':
        return (
          <>
            <path d="M36 47 L42 51 L36 55" stroke="#1E293B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M64 47 L58 51 L64 55" stroke="#1E293B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M41 58 Q50 70 59 58 Z" fill="#F43F5E" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
          </>
        );
      case 'love':
        return (
          <>
            <path d="M35 49 C35 46 39 46 39 49 C39 46 43 46 43 49 C43 52 39 55 39 55 C39 55 35 52 35 49 Z" fill="#F43F5E" />
            <path d="M57 49 C57 46 61 46 61 49 C61 46 65 46 65 49 C65 52 61 55 61 55 C61 55 57 52 57 49 Z" fill="#F43F5E" />
            <path d="M44 59 Q50 64 56 59" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          </>
        );
      case 'cry':
        return (
          <>
            <path d="M35 52 Q40 48 45 52" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M55 52 Q60 48 65 52" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <rect x="37" y="54" width="4.5" height="12" rx="2.2" fill="#38BDF8" />
            <rect x="58.5" y="54" width="4.5" height="12" rx="2.2" fill="#38BDF8" />
            <path d="M45 63 Q50 58 55 63" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          </>
        );
      case 'shock':
        return (
          <>
            <circle cx="39" cy="50" r="3.4" fill="#1E293B" />
            <circle cx="61" cy="50" r="3.4" fill="#1E293B" />
            <ellipse cx="50" cy="61" rx="4.2" ry="5.5" fill="#1E293B" />
          </>
        );
      case 'sleep':
        return (
          <>
            <path d="M35 51 Q40 55 45 51" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M55 51 Q60 55 65 51" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <circle cx="50" cy="60" r="2.6" fill="#1E293B" />
            <text x="68" y="34" fontSize="10" fontWeight="700" fill="#6366F1">Z</text>
            <text x="75" y="25" fontSize="8" fontWeight="700" fill="#818CF8">z</text>
          </>
        );
      case 'cool':
        return (
          <>
            <rect x="32" y="45" width="15" height="9" rx="3" fill="#0F172A" />
            <rect x="53" y="45" width="15" height="9" rx="3" fill="#0F172A" />
            <line x1="47" y1="49" x2="53" y2="49" stroke="#0F172A" strokeWidth="2.4" />
            <path d="M44 60 Q51 64 58 58" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          </>
        );
      case 'think':
        return (
          <>
            <circle cx="39" cy="50" r="2.8" fill="#1E293B" />
            <path d="M55 50 Q60 47 64 50" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M46 60 Q51 59 55 61" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <text x="69" y="35" fontSize="13" fontWeight="800" fill={sticker.accent}>?</text>
          </>
        );
      case 'fish':
        return (
          <>
            <path d="M35 50 Q40 46 44 50" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M56 50 Q60 46 65 50" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M45 59 Q50 63 55 59" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M68 62 C73 57 79 59 80 62 C79 65 73 67 68 62 Z" fill="#38BDF8" />
            <polygon points="80,62 85,58 85,66" fill="#0284C7" />
          </>
        );
      case 'coffee':
        return (
          <>
            <circle cx="39" cy="50" r="2.8" fill="#1E293B" />
            <circle cx="61" cy="50" r="2.8" fill="#1E293B" />
            <path d="M44 58 Q50 63 56 58" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <rect x="66" y="57" width="12" height="11" rx="2.5" fill="#92400E" />
            <path d="M78 59 C81 59 81 65 78 65" stroke="#92400E" strokeWidth="2" fill="none" />
          </>
        );
      case 'cheers':
        return (
          <>
            <path d="M35 50 Q39 46 43 50" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M57 50 Q61 46 65 50" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M43 58 Q50 65 57 58" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <rect x="68" y="48" width="10" height="14" rx="2" fill="#FACC15" stroke="#B45309" strokeWidth="1.5" />
          </>
        );
      case 'ok':
      case 'like':
      case 'cheer':
      case 'hi':
      case 'thanks':
      case 'hug':
      default:
        return (
          <>
            <circle cx="39" cy="50" r="2.9" fill="#1E293B" />
            <circle cx="61" cy="50" r="2.9" fill="#1E293B" />
            <circle cx="38" cy="49" r="0.9" fill="#FFFFFF" />
            <circle cx="60" cy="49" r="0.9" fill="#FFFFFF" />
            <path d="M43 58 Q50 64 57 58" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          </>
        );
    }
  };

  return (
    <div
      className={`select-none flex flex-col items-center justify-center border border-black/5 ${
        isSm
          ? 'w-full aspect-square rounded-xl p-1'
          : 'w-[116px] h-[116px] rounded-2xl p-2 shadow-[0_4px_14px_rgba(15,23,42,0.06)]'
      }`}
      style={{ backgroundColor: sticker.bg }}
      title={sticker.label}
    >
      <svg
        viewBox="0 0 100 84"
        className={isSm ? 'w-11 h-9' : 'w-[86px] h-[72px]'}
        aria-hidden="true"
      >
        {/* Stem + leaf */}
        <path d="M50 18 Q51 11 55 8" stroke="#78350F" strokeWidth="3" strokeLinecap="round" fill="none" />
        <path d="M53 13 Q64 7 68 15 Q60 20 53 13 Z" fill="#4ADE80" stroke="#16A34A" strokeWidth="1.2" />

        {/* Little pear body */}
        <path
          d="M50 18 C60 18 66 27 68 38 C71 49 74 59 68 69 C63 77 56 79 50 79 C44 79 37 77 32 69 C26 59 29 49 32 38 C34 27 40 18 50 18 Z"
          fill="#FEF08A"
          stroke="#EAB308"
          strokeWidth="2"
        />
        {/* Soft cheeks */}
        <ellipse cx="34" cy="56" rx="4.2" ry="2.6" fill="#FDA4AF" opacity="0.65" />
        <ellipse cx="66" cy="56" rx="4.2" ry="2.6" fill="#FDA4AF" opacity="0.65" />

        {renderFace()}
      </svg>

      <span
        className={`font-bold leading-none px-2 py-0.5 rounded-full truncate max-w-full ${
          isSm ? 'text-[10px] mt-0.5' : 'text-[11px] mt-1'
        }`}
        style={{
          color: sticker.accent,
          backgroundColor: 'rgba(255,255,255,0.88)',
        }}
      >
        {sticker.caption}
      </span>
    </div>
  );
};
