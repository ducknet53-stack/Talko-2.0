import React, { useEffect, useRef, useState } from 'react';
import { Smile } from 'lucide-react';

interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  emojis: string[];
}

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'popular',
    label: 'Popüler',
    icon: '😊',
    emojis: [
      '😀', '😄', '😁', '😂', '🤣', '😊', '😍', '🥰',
      '😘', '😎', '🤩', '🥳', '🤔', '🤗', '🙏', '👍',
      '👏', '🙌', '🔥', '✨', '💙', '❤️', '🎉', '✅',
    ],
  },
  {
    id: 'faces',
    label: 'Yüzler',
    icon: '😁',
    emojis: [
      '🙂', '😉', '😌', '😋', '😛', '😜', '🤪', '😇',
      '🥹', '😅', '🙃', '😐', '😑', '🙄', '😏', '😴',
      '🤤', '😷', '🤒', '🤕', '😵', '🤯', '😳', '🥺',
      '😢', '😭', '😤', '😠', '😡', '😱', '😨', '🤭',
    ],
  },
  {
    id: 'gestures',
    label: 'Jest & Kalp',
    icon: '💙',
    emojis: [
      '👋', '🤚', '✋', '👌', '✌️', '🤞', '🤟', '🤘',
      '🤙', '👈', '👉', '👆', '👇', '👍', '👎', '✊',
      '👊', '🤝', '🫶', '💪', '💙', '🩵', '💜', '💚',
      '💛', '🧡', '🖤', '🤍', '💔', '💖', '💘', '💯',
    ],
  },
  {
    id: 'objects',
    label: 'Nesneler',
    icon: '🎉',
    emojis: [
      '💬', '📷', '🎥', '🎵', '🎶', '🎧', '📱', '💻',
      '☕', '🍵', '🍕', '🍔', '🍰', '🍫', '🌟', '⭐',
      '☀️', '🌙', '🌈', '⚡', '🎁', '🎈', '🏆', '🚀',
    ],
  },
];

interface EmojiPickerProps {
  open: boolean;
  onSelectEmoji: (emoji: string) => void;
  onClose: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  open,
  onSelectEmoji,
  onClose,
  anchorRef,
}) => {
  const [activeCategoryId, setActiveCategoryId] = useState<string>('popular');
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  const activeCategory =
    EMOJI_CATEGORIES.find((cat) => cat.id === activeCategoryId) ??
    EMOJI_CATEGORIES[0];

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Emoji seçici"
      className="absolute bottom-full left-0 mb-2 z-40 w-[300px] sm:w-[328px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl overflow-hidden"
    >
      {/* Category Tabs */}
      <div className="flex items-center justify-between gap-1 px-2 py-1.5 border-b border-gray-100 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-800/60">
        <div className="flex items-center gap-1 overflow-x-auto">
          {EMOJI_CATEGORIES.map((category) => {
            const selected = category.id === activeCategory.id;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => setActiveCategoryId(category.id)}
                title={category.label}
                aria-label={category.label}
                aria-pressed={selected}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                  selected
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-blue-300'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                }`}
              >
                <span className="text-sm leading-none">{category.icon}</span>
                <span className="hidden sm:inline">{category.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category Header */}
      <div className="px-3 pt-2 pb-1 flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 dark:text-gray-400">
        <Smile className="w-3.5 h-3.5 text-[#0066FF] dark:text-blue-400" />
        <span>{activeCategory.label}</span>
      </div>

      {/* Emoji Grid */}
      <div className="px-2 pb-2.5 max-h-52 overflow-y-auto talko-scroll grid grid-cols-8 gap-0.5">
        {activeCategory.emojis.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onSelectEmoji(emoji)}
            aria-label={`Emoji ekle ${emoji}`}
            className="h-9 w-full flex items-center justify-center rounded-lg text-xl leading-none hover:bg-blue-50 dark:hover:bg-blue-950/50 active:scale-95 transition-transform cursor-pointer select-none"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
};
