export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  emojis: string[];
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: '常用表情',
    icon: '😀',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂',
      '🙂', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘',
      '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭',
      '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😏',
      '😒', '🙄', '😬', '😮‍💨', '😌', '😔', '😪', '🤤',
      '😴', '😷', '🤒', '🤕', '🤢', '🥵', '🥶', '🥴',
      '😵', '🤯', '🤠', '🥳', '😎', '🤓', '🧐', '😕',
      '😟', '🙁', '😮', '😯', '😲', '😳', '🥺', '🥹',
      '😦', '😨', '😰', '😥', '😢', '😭', '😱', '😤',
      '😡', '😠', '🤬', '😈', '💀', '🤡', '👻', '🫠',
    ],
  },
  {
    id: 'gestures',
    label: '手势互动',
    icon: '👍',
    emojis: [
      '👍', '👎', '👌', '🤌', '🤏', '✌️', '🤞', '🤟',
      '🤘', '🤙', '👈', '👉', '👆', '👇', '☝️', '👋',
      '🤚', '🖐️', '✋', '🖖', '👏', '🙌', '🫶', '👐',
      '🤲', '🤝', '🙏', '✍️', '💪', '🫡', '🫂', '👀',
    ],
  },
  {
    id: 'hearts',
    label: '心情氛围',
    icon: '❤️',
    emojis: [
      '❤️', '🧡', '💛', '💚', '🩵', '💙', '💜', '🩷',
      '🤍', '🖤', '💔', '❤️‍🔥', '💕', '💞', '💓', '💗',
      '💖', '💘', '💝', '✨', '🌟', '💫', '⭐', '🔥',
      '💯', '💢', '💥', '💦', '💤', '🎉', '🎊', '🎈',
    ],
  },
  {
    id: 'life',
    label: '生活日常',
    icon: '🍐',
    emojis: [
      '🍐', '🍎', '🍊', '🍋', '🍉', '🍓', '🍑', '🍒',
      '☕', '🧋', '🍵', '🍺', '🍻', '🥂', '🍰', '🧁',
      '🍜', '🍣', '🍕', '🍔', '🍟', '🍿', '🌞', '🌙',
      '☁️', '🌈', '🌊', '🍀', '🌸', '🐱', '🐶', '🐼',
      '🚀', '💡', '📌', '✅', '⚡', '💬', '🎧', '🎮',
    ],
  },
];

export type StickerExpression =
  | 'hi'
  | 'ok'
  | 'haha'
  | 'love'
  | 'like'
  | 'cheer'
  | 'fish'
  | 'coffee'
  | 'cry'
  | 'shock'
  | 'think'
  | 'thanks'
  | 'hug'
  | 'sleep'
  | 'cheers'
  | 'cool';

export interface BuiltinSticker {
  id: string;
  label: string;
  caption: string;
  bg: string;
  accent: string;
  expression: StickerExpression;
}

export const BUILTIN_STICKERS: BuiltinSticker[] = [
  { id: 'liyu_hi', label: '在吗', caption: 'Hi~ 在吗', bg: '#EBF5FF', accent: '#3B82F6', expression: 'hi' },
  { id: 'liyu_ok', label: '收到', caption: '收到 OK!', bg: '#ECFDF5', accent: '#10B981', expression: 'ok' },
  { id: 'liyu_haha', label: '哈哈大笑', caption: '哈哈哈哈', bg: '#FEF9C3', accent: '#EAB308', expression: 'haha' },
  { id: 'liyu_love', label: '贴贴比心', caption: '爱你哟', bg: '#FDF2F8', accent: '#EC4899', expression: 'love' },
  { id: 'liyu_like', label: '太赞了', caption: '点赞！', bg: '#EFF6FF', accent: '#2563EB', expression: 'like' },
  { id: 'liyu_cheer', label: '冲鸭', caption: '加油冲！', bg: '#FFF7ED', accent: '#F97316', expression: 'cheer' },
  { id: 'liyu_fish', label: '摸鱼中', caption: '偷偷摸鱼', bg: '#F0F9FF', accent: '#0EA5E9', expression: 'fish' },
  { id: 'liyu_coffee', label: '喝杯咖啡', caption: '续命咖啡', bg: '#F5F3FF', accent: '#8B5CF6', expression: 'coffee' },
  { id: 'liyu_cry', label: '委屈哭哭', caption: '呜呜呜', bg: '#F1F5F9', accent: '#64748B', expression: 'cry' },
  { id: 'liyu_shock', label: '震惊', caption: '啊这?!', bg: '#FEF2F2', accent: '#EF4444', expression: 'shock' },
  { id: 'liyu_think', label: '思考中', caption: '让我想想', bg: '#F0FDF4', accent: '#16A34A', expression: 'think' },
  { id: 'liyu_thanks', label: '谢谢老板', caption: '谢谢啦~', bg: '#FFFBEB', accent: '#D97706', expression: 'thanks' },
  { id: 'liyu_hug', label: '抱抱', caption: '抱抱你', bg: '#FFF1F2', accent: '#F43F5E', expression: 'hug' },
  { id: 'liyu_sleep', label: '晚安睡了', caption: '先睡啦 Zz', bg: '#EEF2FF', accent: '#6366F1', expression: 'sleep' },
  { id: 'liyu_cheers', label: '干杯', caption: '干杯！', bg: '#FEFCE8', accent: '#CA8A04', expression: 'cheers' },
  { id: 'liyu_cool', label: '稳得很', caption: '稳！', bg: '#ECFEFF', accent: '#06B6D4', expression: 'cool' },
];

const BUILTIN_STICKER_MAP = new Map(BUILTIN_STICKERS.map((s) => [s.id, s]));

export function encodeStickerMessage(id: string): string {
  return `[liyu_sticker:${id}]`;
}

export function parseStickerMessage(content: string): BuiltinSticker | null {
  const match = /^\[liyu_sticker:([a-z0-9_]+)\]$/.exec(content.trim());
  if (!match) return null;
  return BUILTIN_STICKER_MAP.get(match[1]) ?? null;
}

export interface QuotedMessageRef {
  sender: string;
  preview: string;
  clientMsgId?: string;
}

const QUOTE_PREFIX = '[liyu_quote:';

export function encodeQuotedMessage(quote: QuotedMessageRef, body: string): string {
  return `${QUOTE_PREFIX}${JSON.stringify(quote)}]\n${body}`;
}

export function parseQuotedMessage(content: string): {
  quote: QuotedMessageRef | null;
  body: string;
} {
  if (!content.startsWith(QUOTE_PREFIX)) {
    return { quote: null, body: content };
  }
  const nlIdx = content.indexOf(']\n');
  if (nlIdx === -1) {
    return { quote: null, body: content };
  }
  const jsonPart = content.slice(QUOTE_PREFIX.length, nlIdx);
  const body = content.slice(nlIdx + 2);
  try {
    const parsed = JSON.parse(jsonPart) as Partial<QuotedMessageRef>;
    if (typeof parsed.sender === 'string' && typeof parsed.preview === 'string') {
      return {
        quote: {
          sender: parsed.sender,
          preview: parsed.preview,
          clientMsgId: typeof parsed.clientMsgId === 'string' ? parsed.clientMsgId : undefined,
        },
        body,
      };
    }
  } catch {
    // ignore malformed quote payload
  }
  return { quote: null, body: content };
}

export interface ForwardedMessageItem {
  sender: string;
  msgType: 'text' | 'image' | 'voice' | 'file';
  content: string;
  mediaId?: string | null;
  mediaMeta?: {
    mimeType?: string;
    size?: number;
    fileName?: string;
    durationSec?: number;
  };
  createdAt: number;
}

export interface ForwardedBundle {
  title: string;
  items: ForwardedMessageItem[];
}

const FORWARD_PREFIX = '[liyu_forward:';

export function encodeForwardedBundle(bundle: ForwardedBundle): string {
  return `${FORWARD_PREFIX}${JSON.stringify(bundle)}]`;
}

export function parseForwardedBundle(content: string): ForwardedBundle | null {
  const trimmed = content.trim();
  if (!trimmed.startsWith(FORWARD_PREFIX) || !trimmed.endsWith(']')) {
    return null;
  }
  const jsonPart = trimmed.slice(FORWARD_PREFIX.length, -1);
  try {
    const parsed = JSON.parse(jsonPart) as Partial<ForwardedBundle>;
    if (typeof parsed.title === 'string' && Array.isArray(parsed.items)) {
      return {
        title: parsed.title,
        items: parsed.items,
      };
    }
  } catch {
    // ignore malformed forward bundle
  }
  return null;
}

export interface BotMessageMeta {
  botId?: string;
  name: string;
  avatarColor?: string;
  chainDepth?: number;
  partial?: boolean;
  combinedText?: string;
}

const BOT_PREFIX = '[liyu_bot:';

export function encodeBotMessage(meta: BotMessageMeta, body: string): string {
  return `${BOT_PREFIX}${JSON.stringify(meta)}]\n${body}`;
}

export function parseBotMessage(content: string): {
  bot: BotMessageMeta | null;
  body: string;
} {
  if (!content.startsWith(BOT_PREFIX)) {
    return { bot: null, body: content };
  }
  const nlIdx = content.indexOf(']\n');
  if (nlIdx === -1) {
    return { bot: null, body: content };
  }
  const jsonPart = content.slice(BOT_PREFIX.length, nlIdx);
  const body = content.slice(nlIdx + 2);
  try {
    const parsed = JSON.parse(jsonPart) as Partial<BotMessageMeta>;
    if (typeof parsed.name === 'string' && parsed.name.trim()) {
      return {
        bot: {
          botId: typeof parsed.botId === 'string' ? parsed.botId : undefined,
          name: parsed.name.trim(),
          avatarColor:
            typeof parsed.avatarColor === 'string' ? parsed.avatarColor : undefined,
          chainDepth:
            typeof parsed.chainDepth === 'number' &&
            Number.isFinite(parsed.chainDepth) &&
            parsed.chainDepth >= 0
              ? parsed.chainDepth
              : undefined,
          partial: typeof parsed.partial === 'boolean' ? parsed.partial : undefined,
          combinedText:
            typeof parsed.combinedText === 'string' && parsed.combinedText.trim()
              ? parsed.combinedText
              : undefined,
        },
        body,
      };
    }
  } catch {
    // ignore malformed bot meta
  }
  return { bot: null, body: content };
}

export function formatMessagePreview(content: string): string {
  const { bot, body: unbotted } = parseBotMessage(content);
  const { body } = parseQuotedMessage(unbotted);
  const sticker = parseStickerMessage(body);
  const preview = sticker
    ? `[表情包 · ${sticker.label}]`
    : parseForwardedBundle(body)
    ? '[聊天记录]'
    : body;
  return bot ? `${bot.name}: ${preview}` : preview;
}

export interface CustomSticker {
  id: string;
  mediaId: string;
  mimeType: string;
  size: number;
  fileName: string;
  createdAt: number;
}

const CUSTOM_STICKERS_KEY = 'liyu_custom_stickers';

export function loadCustomStickers(): CustomSticker[] {
  try {
    const raw = localStorage.getItem(CUSTOM_STICKERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomSticker[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomStickers(list: CustomSticker[]): void {
  try {
    localStorage.setItem(CUSTOM_STICKERS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}
