import React from 'react';

const EMOJIS = [
  '😀', '😄', '😁', '😂', '🤣', '😊', '🥰', '🤔',
  '😎', '🥳', '😭', '😅', '👍', '👏', '🙏', '🤝',
  '🎉', '🔥', '❤️', '💯', '🚀', '✨', '☕', '🍀',
  '🌊', '☁️', '🫧', '💡', '📌', '✅', '⚡', '💬',
];

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({ onSelect, onClose }) => {
  return (
    <>
      <div className="fixed inset-0 z-20" onClick={onClose} />
      <div className="absolute bottom-11 left-0 z-30 w-64 bg-white border border-[var(--wf-border)] rounded-2xl shadow-[0_10px_28px_rgba(15,23,42,0.08)] p-2.5 grid grid-cols-8 gap-1">
        {EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => {
              onSelect(emoji);
              onClose();
            }}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[var(--wf-sidebar)] text-base cursor-pointer"
          >
            {emoji}
          </button>
        ))}
      </div>
    </>
  );
};
