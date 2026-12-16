import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCheck,
  CheckSquare,
  Copy,
  CornerUpLeft,
  Download,
  FolderOpen,
  Forward,
  Image as ImageIcon,
  Layers,
  ListChecks,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Phone,
  Send,
  Smile,
  Square,
  Sticker,
  Trash2,
  Undo2,
  UploadCloud,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import {
  MESSAGE_RECALL_WINDOW_MS,
  extractBotId,
  isBotConv,
  isFileHelperConv,
} from '../../../shared/protocol.ts';
import {
  encodeQuotedMessage,
  encodeStickerMessage,
  formatMessagePreview,
  loadCustomStickers,
  parseBotMessage,
  parseForwardedBundle,
  parseQuotedMessage,
  parseStickerMessage,
  saveCustomStickers,
  type BuiltinSticker,
  type CustomSticker,
  type ForwardedBundle,
  type QuotedMessageRef,
} from '../data/stickers.ts';
import { getMediaUrl } from '../services/api.ts';
import { isTauriRuntime, localDb, type LocalMessage } from '../services/localDb.ts';
import { getFriendDisplayName, useApp } from '../stores/AppContext.tsx';
import { useCall } from '../stores/CallContext.tsx';
import { Avatar, BotAvatar, FileHelperAvatar, GroupAvatar } from './Avatar.tsx';
import { EmojiPicker } from './EmojiPicker.tsx';
import { FileMessageCard } from './FileMessageCard.tsx';
import { ForwardDetailModal } from './ForwardDetailModal.tsx';
import { ForwardModal } from './ForwardModal.tsx';
import { GroupInfoDrawer } from './GroupInfoDrawer.tsx';
import { ImageLightbox } from './ImageLightbox.tsx';
import { MarkdownMessage } from './MarkdownMessage.tsx';
import { StickerArt } from './StickerArt.tsx';
import { VoiceMessageBubble } from './VoiceMessageBubble.tsx';

function formatMsgTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDayDivider(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) return `今天 ${formatMsgTime(ts)}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${formatMsgTime(ts)}`;
}

function renderTextWithMentions(text: string, highlightMentions: boolean, isMine: boolean) {
  if (!highlightMentions || !text.includes('@')) return text;
  const parts = text.split(/(@(?:所有人|[^\s@]{1,24}))/g);
  return parts.map((part, idx) =>
    part.startsWith('@') && part.length > 1 ? (
      <span
        key={idx}
        className={`font-semibold ${
          isMine ? 'text-[var(--wf-accent)]' : 'text-[var(--wf-accent)]'
        }`}
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export const ChatWindow: React.FC = () => {
  const {
    token,
    currentUser,
    activeConversation,
    messages,
    friends,
    groups,
    sendTextMessage,
    sendImageMessage,
    sendExistingImageMessage,
    sendVoiceMessage,
    sendFileMessage,
    retryFailedMessage,
    recallMessage,
    recalledDrafts,
    clearRecalledDraft,
    deleteLocalMessage,
    deleteLocalMessages,
    forwardMessages,
    onlineUserIds,
    typingConvIds,
    sendTypingStatus,
    aiBots,
    botBusyConvIds,
    openAiSettings,
    clearBotChatHistory,
    sendBotImageMessage,
    showToast,
  } = useApp();
  const { startCall } = useCall();

  const [draft, setDraft] = useState('');
  const [pendingImages, setPendingImages] = useState<
    Array<{ id: string; file: File; previewUrl: string }>
  >([]);
  const [quotedMsg, setQuotedMsg] = useState<QuotedMessageRef | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    msg: LocalMessage;
    senderName: string;
    imgUrl: string | null;
    mediaMeta: { mimeType?: string; durationSec?: number; size?: number; fileName?: string };
  } | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [uploadingHint, setUploadingHint] = useState<string | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<Set<string>>(new Set());
  const [forwardDialog, setForwardDialog] = useState<{
    mode: 'single' | 'merged';
    msgs: LocalMessage[];
    summary: string;
  } | null>(null);
  const [forwardDetailBundle, setForwardDetailBundle] = useState<ForwardedBundle | null>(null);
  const [mentionState, setMentionState] = useState<{
    query: string;
    startIdx: number;
    endIdx: number;
  } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [botImageMode, setBotImageMode] = useState(false);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [pendingNewMsgCount, setPendingNewMsgCount] = useState(0);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevConvIdRef = useRef<string | null>(null);
  const prevMsgCountRef = useRef(0);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartTsRef = useRef<number>(0);
  const discardRecordingRef = useRef<boolean>(false);
  const pendingImagesRef = useRef(pendingImages);
  pendingImagesRef.current = pendingImages;
  const lastTypingSentTsRef = useRef<number>(0);
  const typingIdleTimerRef = useRef<number | null>(null);
  const activeTypingTargetRef = useRef<{ convId: string; targetId: string } | null>(null);

  const focusTextarea = (caretPos?: number) => {
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      if (typeof caretPos === 'number') {
        el.setSelectionRange(caretPos, caretPos);
      }
    });
  };

  const stopRecordingCleanup = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setRecording(false);
    setRecordSeconds(0);
  };

  const emitTypingStop = () => {
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    if (activeTypingTargetRef.current) {
      const { convId, targetId } = activeTypingTargetRef.current;
      activeTypingTargetRef.current = null;
      lastTypingSentTsRef.current = 0;
      sendTypingStatus(convId, targetId, false);
    }
  };

  useEffect(() => {
    emitTypingStop();
    setDrawerOpen(false);
    setQuotedMsg(null);
    setContextMenu(null);
    setMultiSelectMode(false);
    setSelectedMsgIds(new Set());
    setForwardDialog(null);
    setForwardDetailBundle(null);
    setMentionState(null);
    setBotImageMode(false);
    setPendingImages((prev) => {
      for (const item of prev) URL.revokeObjectURL(item.previewUrl);
      return [];
    });
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardRecordingRef.current = true;
      mediaRecorderRef.current.stop();
    }
    stopRecordingCleanup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversation?.convId]);

  useEffect(() => {
    if (!multiSelectMode || forwardDialog || contextMenu || lightboxUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMultiSelectMode(false);
        setSelectedMsgIds(new Set());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [multiSelectMode, forwardDialog, contextMenu, lightboxUrl]);

  useEffect(() => {
    if (!contextMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setContextMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [contextMenu]);

  useEffect(() => {
    return () => {
      emitTypingStop();
      for (const item of pendingImagesRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        discardRecordingRef.current = true;
        mediaRecorderRef.current.stop();
      }
      stopRecordingCleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scrollFeedToBottom = useCallback((smooth = false) => {
    const el = messageListRef.current;
    if (el && !smooth) {
      el.scrollTop = el.scrollHeight;
    }
    listEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  useEffect(() => {
    const convId = activeConversation?.convId ?? null;
    const lastMsg = messages[messages.length - 1] ?? null;
    const lastMsgId = lastMsg?.clientMsgId ?? null;

    if (prevConvIdRef.current !== convId) {
      prevConvIdRef.current = convId;
      prevMsgCountRef.current = messages.length;
      prevLastMsgIdRef.current = lastMsgId;
      isNearBottomRef.current = true;
      setPendingNewMsgCount(0);
      scrollFeedToBottom(false);
      window.requestAnimationFrame(() => scrollFeedToBottom(false));
      return;
    }

    if (lastMsgId && lastMsgId !== prevLastMsgIdRef.current) {
      const prevIdx = prevLastMsgIdRef.current
        ? messages.findIndex((m) => m.clientMsgId === prevLastMsgIdRef.current)
        : -1;
      const addedCount =
        prevIdx >= 0
          ? messages.length - 1 - prevIdx
          : Math.max(1, messages.length - prevMsgCountRef.current);
      const isMyHumanSend = Boolean(
        lastMsg && lastMsg.isMine && !parseBotMessage(lastMsg.content).bot,
      );
      if (isMyHumanSend || isNearBottomRef.current) {
        isNearBottomRef.current = true;
        setPendingNewMsgCount(0);
        scrollFeedToBottom(false);
        window.requestAnimationFrame(() => scrollFeedToBottom(false));
      } else if (addedCount > 0) {
        setPendingNewMsgCount((c) => c + addedCount);
      }
    }
    prevMsgCountRef.current = messages.length;
    prevLastMsgIdRef.current = lastMsgId;
  }, [messages, activeConversation?.convId, scrollFeedToBottom]);

  useEffect(() => {
    if (!quotedMsg?.clientMsgId) return;
    const refMsg = messages.find((m) => m.clientMsgId === quotedMsg.clientMsgId);
    if (refMsg && refMsg.msgType === 'system') {
      setQuotedMsg(null);
    }
  }, [messages, quotedMsg?.clientMsgId]);

  const friendAvatarMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const f of friends) {
      map.set(f.id, f.avatarMediaId ?? null);
    }
    return map;
  }, [friends]);

  const userDirectory = useMemo(() => {
    const map = new Map<
      string,
      { nickname: string; avatarColor: string; avatarMediaId?: string | null }
    >();
    if (currentUser) {
      map.set(currentUser.id, {
        nickname: currentUser.nickname,
        avatarColor: currentUser.avatarColor,
        avatarMediaId: currentUser.avatarMediaId ?? null,
      });
    }
    for (const f of friends) {
      map.set(f.id, {
        nickname: getFriendDisplayName(f),
        avatarColor: f.avatarColor,
        avatarMediaId: f.avatarMediaId ?? null,
      });
    }
    for (const g of groups) {
      for (const m of g.members) {
        if (!map.has(m.userId)) {
          map.set(m.userId, {
            nickname: m.nickname,
            avatarColor: m.avatarColor,
            avatarMediaId: m.avatarMediaId ?? null,
          });
        }
      }
    }
    return map;
  }, [currentUser, friends, groups]);

  const activeGroup = useMemo(() => {
    if (!activeConversation || activeConversation.convType !== 'group') return null;
    return groups.find((g) => g.id === activeConversation.targetId) ?? null;
  }, [activeConversation, groups]);

  const activeBot = useMemo(() => {
    if (!activeConversation || !isBotConv(activeConversation.convId)) return null;
    const bid = extractBotId(activeConversation.convId);
    return bid ? aiBots.find((b) => b.id === bid) ?? null : null;
  }, [activeConversation, aiBots]);

  const mentionOptions = useMemo(() => {
    if (!activeGroup || !mentionState || !currentUser) return [];
    const q = mentionState.query.trim().toLowerCase();
    const botCandidates: Array<{
      id: string;
      nickname: string;
      avatarColor: string;
      avatarMediaId?: string | null;
      isAll?: boolean;
      isBot?: boolean;
    }> = [];
    const seenBotNames = new Set<string>();
    for (const bot of aiBots) {
      if (bot.enabled && bot.enabledGroupIds.includes(activeGroup.id) && bot.name.trim()) {
        const key = bot.name.trim().toLowerCase();
        if (!seenBotNames.has(key)) {
          seenBotNames.add(key);
          botCandidates.push({
            id: `bot_${bot.id}`,
            nickname: bot.name.trim(),
            avatarColor: bot.avatarColor,
            isBot: true,
          });
        }
      }
    }
    for (const m of messages) {
      const { bot: msgBot } = parseBotMessage(m.content);
      if (msgBot && msgBot.name.trim()) {
        const key = msgBot.name.trim().toLowerCase();
        if (!seenBotNames.has(key)) {
          seenBotNames.add(key);
          botCandidates.push({
            id: `bot_seen_${key}`,
            nickname: msgBot.name.trim(),
            avatarColor: msgBot.avatarColor || '#6366F1',
            isBot: true,
          });
        }
      }
    }

    const candidates: Array<{
      id: string;
      nickname: string;
      avatarColor: string;
      avatarMediaId?: string | null;
      isAll?: boolean;
      isBot?: boolean;
    }> = [
      {
        id: '__all__',
        nickname: '所有人',
        avatarColor: '#EF4444',
        isAll: true,
      },
      ...botCandidates,
      ...activeGroup.members
        .filter((m) => m.userId !== currentUser.id)
        .map((m) => ({
          id: m.userId,
          nickname: m.nickname,
          avatarColor: m.avatarColor,
          avatarMediaId: m.avatarMediaId,
        })),
    ];
    if (!q) return candidates;
    return candidates.filter((c) => c.nickname.toLowerCase().includes(q));
  }, [activeGroup, mentionState, currentUser, aiBots, messages]);

  const selectedMessagesList = useMemo(
    () =>
      messages.filter(
        (m) => m.msgType !== 'system' && selectedMsgIds.has(m.clientMsgId),
      ),
    [messages, selectedMsgIds],
  );

  if (!activeConversation || !currentUser || !token) {
    return (
      <div className="flex-1 h-full bg-[var(--wf-canvas)] flex flex-col items-center justify-center text-[var(--wf-text-muted)] select-none p-8">
        <div className="w-12 h-12 rounded-2xl bg-[var(--wf-sidebar)] border border-[var(--wf-border)] flex items-center justify-center mb-3">
          <MessageCircle className="w-6 h-6 text-[var(--wf-text-faint)]" />
        </div>
        <div className="text-sm font-semibold text-[var(--wf-text)]">
          选择一个会话开始聊天
        </div>
        <div className="text-xs text-[var(--wf-text-muted)] mt-1">
          从左侧列表选择联系人或群聊
        </div>
      </div>
    );
  }

  const removePendingImage = (id: string) => {
    setPendingImages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
    focusTextarea();
  };

  const handleSend = async () => {
    if (uploadingHint) return;
    const text = draft;
    const imagesToSend = pendingImages;
    const quoteToSend = quotedMsg;
    if (!text.trim() && imagesToSend.length === 0) return;

    setDraft('');
    setPendingImages([]);
    setQuotedMsg(null);
    setMentionState(null);
    emitTypingStop();

    if (text.trim()) {
      if (isBotConv(activeConversation.convId) && botImageMode) {
        await sendBotImageMessage(text.trim());
      } else {
        const payloadText = quoteToSend
          ? encodeQuotedMessage(quoteToSend, text.trim())
          : text;
        await sendTextMessage(payloadText);
      }
    }

    if (imagesToSend.length > 0) {
      setUploadingHint(
        imagesToSend.length > 1
          ? `正在发送图片 (0/${imagesToSend.length})...`
          : '正在发送图片...',
      );
      try {
        for (let i = 0; i < imagesToSend.length; i += 1) {
          if (imagesToSend.length > 1) {
            setUploadingHint(`正在发送图片 (${i + 1}/${imagesToSend.length})...`);
          }
          await sendImageMessage(imagesToSend[i].file);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '图片发送失败');
      } finally {
        for (const item of imagesToSend) {
          URL.revokeObjectURL(item.previewUrl);
        }
        setUploadingHint(null);
      }
    }

    focusTextarea();
  };

  const updateMentionFromCursor = (textVal: string, caretPos: number) => {
    if (!activeGroup) {
      if (mentionState) setMentionState(null);
      return;
    }
    const before = textVal.slice(0, caretPos);
    const match = /(^|\s)@([^\s@]{0,20})$/.exec(before);
    if (match) {
      const atIdx = before.length - match[2].length - 1;
      setMentionState({
        query: match[2],
        startIdx: atIdx,
        endIdx: caretPos,
      });
      setMentionIndex(0);
    } else if (mentionState) {
      setMentionState(null);
    }
  };

  const insertMentionOption = (nickname: string) => {
    if (!mentionState) return;
    const inserted = `@${nickname} `;
    const next = `${draft.slice(0, mentionState.startIdx)}${inserted}${draft.slice(mentionState.endIdx)}`;
    const nextCaret = mentionState.startIdx + inserted.length;
    setDraft(next);
    setMentionState(null);
    focusTextarea(nextCaret);
  };

  const handleDraftChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setDraft(val);
    updateMentionFromCursor(val, e.target.selectionStart ?? val.length);

    if (
      activeConversation.convType === 'direct' &&
      !isFileHelperConv(activeConversation.convId, currentUser.id)
    ) {
      if (val.trim()) {
        const now = Date.now();
        if (now - lastTypingSentTsRef.current >= 2500) {
          lastTypingSentTsRef.current = now;
          activeTypingTargetRef.current = {
            convId: activeConversation.convId,
            targetId: activeConversation.targetId,
          };
          sendTypingStatus(activeConversation.convId, activeConversation.targetId, true);
        }
        if (typingIdleTimerRef.current !== null) {
          window.clearTimeout(typingIdleTimerRef.current);
        }
        typingIdleTimerRef.current = window.setTimeout(() => {
          emitTypingStop();
        }, 3000);
      } else {
        emitTypingStop();
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionState && mentionOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % mentionOptions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + mentionOptions.length) % mentionOptions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked = mentionOptions[mentionIndex] ?? mentionOptions[0];
        if (picked) insertMentionOption(picked.nickname);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionState(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
      return;
    }
    if (e.key === 'Escape' && quotedMsg && !emojiOpen && !contextMenu) {
      e.preventDefault();
      setQuotedMsg(null);
      return;
    }
    if (e.key === 'Backspace' && draft === '' && pendingImages.length > 0) {
      e.preventDefault();
      const last = pendingImages[pendingImages.length - 1];
      if (last) removePendingImage(last.id);
    }
  };

  const scrollToMessage = (clientMsgId?: string) => {
    if (!clientMsgId) return;
    const el = document.querySelector(`[data-msg-id="${CSS.escape(clientMsgId)}"]`);
    if (!el) {
      showToast('原消息不在当前加载范围内');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(clientMsgId);
    window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === clientMsgId ? null : cur));
    }, 1500);
  };

  const handleCopyMenuAction = async () => {
    if (!contextMenu) return;
    const { msg, imgUrl, mediaMeta } = contextMenu;
    setContextMenu(null);

    if (msg.msgType === 'image' && imgUrl) {
      try {
        const res = await fetch(imgUrl);
        const blob = await res.blob();
        const bmp = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法读取图片画布');
        ctx.drawImage(bmp, 0, 0);
        const pngBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/png'),
        );
        if (!pngBlob || typeof ClipboardItem === 'undefined') {
          throw new Error('当前环境不支持复制图片');
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        showToast('图片已复制到剪贴板');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '复制图片失败，可尝试保存图片');
      }
      return;
    }

    const textToCopy =
      msg.msgType === 'file'
        ? mediaMeta.fileName || msg.content
        : parseQuotedMessage(parseBotMessage(msg.content).body).body;
    try {
      await navigator.clipboard.writeText(textToCopy);
      showToast('已复制');
    } catch {
      showToast('复制失败');
    }
  };

  const handleQuoteMenuAction = () => {
    if (!contextMenu) return;
    const { msg, senderName, mediaMeta } = contextMenu;
    setContextMenu(null);

    let preview = '';
    if (msg.msgType === 'image') {
      preview = '[图片]';
    } else if (msg.msgType === 'voice') {
      preview = '[语音]';
    } else if (msg.msgType === 'file') {
      preview = `[文件] ${mediaMeta.fileName || msg.content || '附件'}`;
    } else {
      preview = formatMessagePreview(msg.content).replace(/\s+/g, ' ').trim();
      if (preview.length > 80) preview = `${preview.slice(0, 80)}...`;
    }

    setQuotedMsg({
      sender: senderName,
      preview: preview || '[消息]',
      clientMsgId: msg.clientMsgId,
    });
    focusTextarea();
  };

  const handleSaveImageMenuAction = async () => {
    if (!contextMenu || !contextMenu.imgUrl) return;
    const { imgUrl, mediaMeta } = contextMenu;
    setContextMenu(null);
    const fileName = mediaMeta.fileName || `liyu_image_${Date.now()}.png`;
    try {
      const res = await fetch(imgUrl);
      if (!res.ok) throw new Error('保存图片失败');
      const blob = await res.blob();
      if (isTauriRuntime()) {
        const dataBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('读取图片失败'));
          reader.readAsDataURL(blob);
        });
        const savedPath = await localDb.saveFileToStorage(fileName, dataBase64);
        showToast(`图片已保存至 ${savedPath}`);
      } else {
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(objUrl);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存图片失败');
    }
  };

  const handleAddStickerMenuAction = () => {
    if (!contextMenu || !contextMenu.msg.mediaId) return;
    const { msg, mediaMeta } = contextMenu;
    setContextMenu(null);
    const existing = loadCustomStickers();
    if (existing.some((s) => s.mediaId === msg.mediaId)) {
      showToast('已在我的表情包中');
      return;
    }
    const item: CustomSticker = {
      id: `cs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      mediaId: msg.mediaId!,
      mimeType: mediaMeta.mimeType || 'image/png',
      size: mediaMeta.size || 0,
      fileName: mediaMeta.fileName || 'sticker.png',
      createdAt: Date.now(),
    };
    saveCustomStickers([item, ...existing]);
    showToast('已添加到我的表情包');
  };

  const handleDeleteMenuAction = async () => {
    if (!contextMenu) return;
    const targetId = contextMenu.msg.clientMsgId;
    setContextMenu(null);
    await deleteLocalMessage(targetId);
  };

  const canRecallMessage = (msg: LocalMessage): boolean =>
    msg.isMine &&
    msg.msgType !== 'system' &&
    msg.status !== 'failed' &&
    msg.status !== 'sending' &&
    Date.now() - msg.createdAt <= MESSAGE_RECALL_WINDOW_MS;

  const handleRecallMenuAction = async () => {
    if (!contextMenu) return;
    const targetMsg = contextMenu.msg;
    setContextMenu(null);
    await recallMessage(targetMsg);
  };

  const handleReeditRecalled = (clientMsgId: string) => {
    const entry = recalledDrafts[clientMsgId];
    if (!entry) return;
    setDraft(entry.text);
    if (entry.quote) {
      setQuotedMsg(entry.quote);
    }
    clearRecalledDraft(clientMsgId);
    focusTextarea(entry.text.length);
  };

  const describeForwardSummary = (msgs: LocalMessage[], mode: 'single' | 'merged'): string => {
    if (msgs.length === 1) {
      const m = msgs[0];
      if (m.msgType === 'image') return '[图片]';
      if (m.msgType === 'voice') return '[语音]';
      if (m.msgType === 'file') return `[文件] ${m.content}`;
      const p = formatMessagePreview(m.content);
      return p.length > 36 ? `${p.slice(0, 36)}...` : p;
    }
    return mode === 'merged'
      ? `[合并转发] ${msgs.length} 条聊天记录`
      : `[逐条转发] 共 ${msgs.length} 条消息`;
  };

  const handleForwardMenuAction = () => {
    if (!contextMenu) return;
    const targetMsg = contextMenu.msg;
    setContextMenu(null);
    setForwardDialog({
      mode: 'single',
      msgs: [targetMsg],
      summary: describeForwardSummary([targetMsg], 'single'),
    });
  };

  const handleEnterMultiSelectAction = () => {
    if (!contextMenu) return;
    const targetId = contextMenu.msg.clientMsgId;
    setContextMenu(null);
    setMultiSelectMode(true);
    setSelectedMsgIds(new Set([targetId]));
  };

  const toggleSelectMessage = (clientMsgId: string) => {
    setSelectedMsgIds((prev) => {
      const next = new Set(prev);
      if (next.has(clientMsgId)) next.delete(clientMsgId);
      else next.add(clientMsgId);
      return next;
    });
  };

  const handleUploadImage = async (file: File) => {
    if (isBotConv(activeConversation.convId)) {
      showToast('AI 对话暂仅支持文字或 /画 生成图片');
      return;
    }
    setUploadingHint('正在发送图片...');
    try {
      await sendImageMessage(file);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '图片发送失败');
    } finally {
      setUploadingHint(null);
    }
  };

  const handleUploadAnyFile = async (file: File) => {
    if (isBotConv(activeConversation.convId)) {
      showToast('AI 对话暂仅支持文字或 /画 生成图片');
      return;
    }
    if (file.type.startsWith('image/')) {
      await handleUploadImage(file);
      return;
    }
    setUploadingHint(`正在发送文件 ${file.name}...`);
    try {
      await sendFileMessage(file);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '文件发送失败');
    } finally {
      setUploadingHint(null);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length === 0) return;

    e.preventDefault();
    if (isBotConv(activeConversation.convId)) {
      showToast('AI 对话暂仅支持文字或 /画 生成图片');
      return;
    }
    const staged = imageFiles.map((file) => ({
      id: `pimg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setPendingImages((prev) => [...prev, ...staged]);
    focusTextarea();
  };

  const handleInsertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      setDraft((d) => `${d}${emoji}`);
      focusTextarea();
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const next = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
    setDraft(next);
    focusTextarea(start + emoji.length);
  };

  const handleSendBuiltinSticker = async (sticker: BuiltinSticker) => {
    const rawSticker = encodeStickerMessage(sticker.id);
    const quoteToSend = quotedMsg;
    if (quoteToSend) setQuotedMsg(null);
    await sendTextMessage(
      quoteToSend ? encodeQuotedMessage(quoteToSend, rawSticker) : rawSticker,
    );
    focusTextarea();
  };

  const handleSendCustomSticker = async (sticker: CustomSticker) => {
    await sendExistingImageMessage(sticker.mediaId, {
      mimeType: sticker.mimeType,
      size: sticker.size,
      fileName: sticker.fileName,
    });
    focusTextarea();
  };

  const startVoiceRecording = async () => {
    if (recording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('当前环境不支持麦克风录音');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;
      recordStartTsRef.current = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const shouldDiscard = discardRecordingRef.current;
        const chunks = audioChunksRef.current;
        const elapsedSec = Math.max(
          1,
          Math.round((Date.now() - recordStartTsRef.current) / 1000),
        );
        const mime = recorder.mimeType || 'audio/webm';
        stopRecordingCleanup();

        if (shouldDiscard || chunks.length === 0) return;
        const blob = new Blob(chunks, { type: mime });
        setUploadingHint('正在发送语音...');
        void sendVoiceMessage(blob, elapsedSec)
          .catch((err) => {
            showToast(err instanceof Error ? err.message : '语音发送失败');
          })
          .finally(() => setUploadingHint(null));
      };

      recorder.start();
      setRecording(true);
      setRecordSeconds(0);

      recordTimerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - recordStartTsRef.current) / 1000);
        setRecordSeconds(sec);
        if (sec >= 60 && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 250);
    } catch {
      stopRecordingCleanup();
      showToast('无法访问麦克风，请检查系统录音权限');
    }
  };

  const cancelVoiceRecording = () => {
    discardRecordingRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      stopRecordingCleanup();
    }
  };

  const finishAndSendVoice = () => {
    discardRecordingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const renderMessageItem = (msg: LocalMessage, index: number) => {
    const prev = index > 0 ? messages[index - 1] : null;
    const showTimeDivider = !prev || msg.createdAt - prev.createdAt > 5 * 60 * 1000;

    if (msg.msgType === 'system') {
      const reeditEntry = recalledDrafts[msg.clientMsgId];
      return (
        <React.Fragment key={msg.clientMsgId}>
          {showTimeDivider && (
            <div className="text-center my-4">
              <span className="text-[11px] text-[var(--wf-text-faint)]">
                {formatDayDivider(msg.createdAt)}
              </span>
            </div>
          )}
          <div
            data-msg-id={msg.clientMsgId}
            className={`text-center my-2.5 rounded-xl transition-colors ${
              highlightedMsgId === msg.clientMsgId ? 'bg-[var(--wf-accent)]/10 py-1' : ''
            }`}
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--wf-text-muted)] bg-[var(--wf-sidebar)] px-3 py-1 rounded-full">
              <span>{msg.content}</span>
              {reeditEntry && (
                <button
                  type="button"
                  onClick={() => handleReeditRecalled(msg.clientMsgId)}
                  className="text-[var(--wf-accent)] hover:underline font-medium cursor-pointer"
                >
                  重新编辑
                </button>
              )}
            </span>
          </div>
        </React.Fragment>
      );
    }

    const { bot: msgBot, body: unbottedContent } = parseBotMessage(msg.content);
    const isBotBubble = Boolean(msgBot) || isBotConv(activeConversation.convId);
    const isLeftSide = !msg.isMine || Boolean(msgBot);

    const senderInfo = msgBot
      ? {
          nickname: msgBot.name,
          avatarColor: msgBot.avatarColor || '#6366F1',
          avatarMediaId: null as string | null,
        }
      : isBotConv(activeConversation.convId) && !msg.isMine
      ? {
          nickname: activeBot?.name || activeConversation.title,
          avatarColor: activeBot?.avatarColor || activeConversation.avatarColor,
          avatarMediaId: null as string | null,
        }
      : userDirectory.get(msg.senderId) ?? {
          nickname: msg.isMine ? currentUser.nickname : activeConversation.title,
          avatarColor: msg.isMine ? currentUser.avatarColor : activeConversation.avatarColor,
        };

    let mediaMeta: {
      mimeType?: string;
      durationSec?: number;
      size?: number;
      fileName?: string;
      localDataUrl?: string;
    } = {};
    if (msg.mediaMetaJson) {
      try {
        mediaMeta = JSON.parse(msg.mediaMetaJson) as typeof mediaMeta;
      } catch {
        mediaMeta = {};
      }
    }

    const imgUrl =
      msg.msgType === 'image'
        ? msg.mediaId
          ? getMediaUrl(msg.mediaId, token)
          : mediaMeta.localDataUrl || null
        : null;

    const openMsgContextMenu = (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        msg,
        senderName: senderInfo.nickname,
        imgUrl,
        mediaMeta,
      });
    };

    const { quote: parsedQuote, body: textBody } =
      msg.msgType === 'text'
        ? parseQuotedMessage(unbottedContent)
        : { quote: null, body: unbottedContent };

    const isSelected = multiSelectMode && selectedMsgIds.has(msg.clientMsgId);

    return (
      <React.Fragment key={msg.clientMsgId}>
        {showTimeDivider && (
          <div className="text-center my-4">
            <span className="text-[11px] text-[var(--wf-text-faint)]">
              {formatDayDivider(msg.createdAt)}
            </span>
          </div>
        )}

        <div
          data-msg-id={msg.clientMsgId}
          onClick={multiSelectMode ? () => toggleSelectMessage(msg.clientMsgId) : undefined}
          className={`flex items-start gap-2.5 my-3 rounded-2xl transition-colors ${
            multiSelectMode ? 'cursor-pointer px-2 py-1 hover:bg-[var(--wf-sidebar)]/60' : ''
          } ${isSelected ? 'bg-[var(--wf-mine-bg)]/45' : ''} ${
            highlightedMsgId === msg.clientMsgId ? 'bg-[var(--wf-accent)]/10 p-1 -m-1' : ''
          }`}
        >
          {multiSelectMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSelectMessage(msg.clientMsgId);
              }}
              className={`mt-2 w-4.5 h-4.5 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                isSelected
                  ? 'bg-[var(--wf-accent)] border-[var(--wf-accent)] text-white'
                  : 'border-[var(--wf-text-faint)] bg-white'
              }`}
            >
              {isSelected && <CheckSquare className="w-3 h-3" />}
            </button>
          )}

          <div
            className={`flex-1 flex items-start gap-2.5 min-w-0 ${
              isLeftSide ? 'flex-row' : 'flex-row-reverse'
            }`}
          >
            {isLeftSide &&
              (isBotBubble ? (
                <BotAvatar color={senderInfo.avatarColor} size="sm" />
              ) : (
                <Avatar
                  name={senderInfo.nickname}
                  color={senderInfo.avatarColor}
                  avatarMediaId={senderInfo.avatarMediaId}
                  size="sm"
                />
              ))}

            <div
              className={`${isBotBubble && isLeftSide ? 'max-w-[78%]' : 'max-w-[70%]'} flex flex-col ${
                isLeftSide ? 'items-start' : 'items-end'
              }`}
            >
              {activeConversation.convType === 'group' && isLeftSide && (
                <span className="text-[11px] text-[var(--wf-text-muted)] mb-1 px-0.5 inline-flex items-center gap-1">
                  <span>{senderInfo.nickname}</span>
                  {msgBot && (
                    <span className="px-1 rounded bg-[#EEF2FF] text-[#4F46E5] text-[9px] font-bold">
                      AI
                    </span>
                  )}
                </span>
              )}

              <div className={`flex items-end gap-2 ${isLeftSide ? '' : 'flex-row-reverse'}`}>
                <div
                  onContextMenu={multiSelectMode ? undefined : openMsgContextMenu}
                  className={multiSelectMode ? 'pointer-events-none' : undefined}
                >
                  {msg.msgType === 'image' && imgUrl ? (
                    <div
                      onClick={() => setLightboxUrl(imgUrl)}
                      className="rounded-2xl overflow-hidden border border-[var(--wf-border)] cursor-zoom-in"
                    >
                      <img
                        src={imgUrl}
                        alt="图片消息"
                        onLoad={() => {
                          if (isNearBottomRef.current) {
                            scrollFeedToBottom(false);
                          }
                        }}
                        className="max-w-[240px] max-h-[240px] object-cover block"
                      />
                    </div>
                  ) : msg.msgType === 'voice' && msg.mediaId ? (
                    <VoiceMessageBubble
                      mediaId={msg.mediaId}
                      token={token}
                      durationSec={mediaMeta.durationSec}
                      isMine={!isLeftSide}
                    />
                  ) : msg.msgType === 'file' && msg.mediaId ? (
                    <FileMessageCard
                      mediaId={msg.mediaId}
                      token={token}
                      fileName={mediaMeta.fileName || msg.content || '未命名文件'}
                      size={mediaMeta.size}
                      isMine={!isLeftSide}
                      onNotify={showToast}
                      onError={showToast}
                    />
                  ) : (() => {
                      const sticker = parseStickerMessage(textBody);
                      if (sticker) {
                        return <StickerArt sticker={sticker} size="lg" />;
                      }
                      const forwardBundle = parseForwardedBundle(textBody);
                      if (forwardBundle) {
                        return (
                          <button
                            type="button"
                            onClick={() => setForwardDetailBundle(forwardBundle)}
                            className="w-[248px] max-w-full bg-white border border-[var(--wf-border)] hover:border-[var(--wf-accent)] rounded-2xl p-3 text-left shadow-[0_2px_8px_rgba(15,23,42,0.04)] transition-colors cursor-pointer"
                          >
                            <div className="text-[13px] font-semibold text-[var(--wf-text)] truncate mb-1.5">
                              {forwardBundle.title}
                            </div>
                            <div className="space-y-0.5 text-[11px] text-[var(--wf-text-muted)]">
                              {forwardBundle.items.slice(0, 3).map((it, i) => {
                                const prevText =
                                  it.msgType === 'image'
                                    ? '[图片]'
                                    : it.msgType === 'voice'
                                    ? '[语音]'
                                    : it.msgType === 'file'
                                    ? `[文件] ${it.mediaMeta?.fileName || it.content}`
                                    : formatMessagePreview(it.content);
                                return (
                                  <div key={i} className="truncate">
                                    {it.sender}：{prevText}
                                  </div>
                                );
                              })}
                              {forwardBundle.items.length > 3 && (
                                <div className="text-[10px] text-[var(--wf-text-faint)]">
                                  ...等共 {forwardBundle.items.length} 条记录
                                </div>
                              )}
                            </div>
                            <div className="mt-2 pt-1.5 border-t border-[var(--wf-border)] text-[10px] text-[var(--wf-text-faint)] flex items-center gap-1">
                              <Layers className="w-3 h-3" />
                              聊天记录
                            </div>
                          </button>
                        );
                      }
                      if (isBotBubble && isLeftSide) {
                        return (
                          <div className="px-4 py-3 rounded-[18px] bg-[var(--wf-peer-bg)] text-[var(--wf-peer-text)]">
                            <MarkdownMessage
                              content={textBody}
                              highlightMentions={activeConversation.convType === 'group'}
                            />
                          </div>
                        );
                      }
                      return (
                        <div
                          className={`px-3.5 py-2.5 rounded-[18px] text-[13.5px] leading-[1.55] whitespace-pre-wrap break-words select-text ${
                            !isLeftSide
                              ? 'bg-[var(--wf-mine-bg)] text-[var(--wf-mine-text)]'
                              : 'bg-[var(--wf-peer-bg)] text-[var(--wf-peer-text)]'
                          }`}
                        >
                          {renderTextWithMentions(
                            textBody,
                            activeConversation.convType === 'group',
                            !isLeftSide,
                          )}
                        </div>
                      );
                    })()}
                </div>

                {/* Subtle timestamp + status beside bubble */}
                <div className="shrink-0 mb-0.5 flex items-center gap-1 text-[10px] text-[var(--wf-text-faint)]">
                  {msg.isMine && msg.status === 'failed' ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void retryFailedMessage(msg);
                      }}
                      title="发送失败，点击重发"
                      className="text-[#EF4444] hover:opacity-80 cursor-pointer flex items-center gap-0.5 font-medium"
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      重发
                    </button>
                  ) : (
                    <>
                      <span>{formatMsgTime(msg.createdAt)}</span>
                      {msg.isMine && !msgBot && msg.status === 'sending' && <span>发送中</span>}
                      {msg.isMine &&
                        !isBotConv(activeConversation.convId) &&
                        !isFileHelperConv(activeConversation.convId, currentUser.id) &&
                        activeConversation.convType === 'direct' &&
                        msg.status === 'sent' && <span>未读</span>}
                      {msg.isMine &&
                        !isBotConv(activeConversation.convId) &&
                        !isFileHelperConv(activeConversation.convId, currentUser.id) &&
                        activeConversation.convType === 'direct' &&
                        msg.status === 'read' && (
                          <span
                            className="text-[var(--wf-accent)] inline-flex items-center gap-0.5"
                            title="对方已读"
                          >
                            <CheckCheck className="w-3 h-3" />
                          </span>
                        )}
                    </>
                  )}
                </div>
              </div>

              {parsedQuote && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    scrollToMessage(parsedQuote.clientMsgId);
                  }}
                  className="mt-1 px-2.5 py-1.5 rounded-xl bg-[#EEF2F6] hover:bg-[#E2E8F0] text-[11px] text-[#475569] text-left max-w-full line-clamp-2 cursor-pointer transition-colors"
                  title="点击定位原消息"
                >
                  <span className="font-medium text-[#334155]">{parsedQuote.sender}：</span>
                  <span>{parsedQuote.preview}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </React.Fragment>
    );
  };

  return (
    <div
      className="flex-1 h-full bg-[var(--wf-canvas)] flex relative overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
          setDraggingOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDraggingOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingOver(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) void handleUploadAnyFile(file);
      }}
    >
      <div className="flex-1 h-full flex flex-col min-w-0">
        {/* Clean Header */}
        <header className="h-[64px] px-6 border-b border-[var(--wf-border)] flex items-center justify-between shrink-0 bg-[var(--wf-canvas)]">
          <div className="flex items-center gap-3 min-w-0">
            {activeGroup ? (
              <GroupAvatar members={activeGroup.members} size="sm" />
            ) : isFileHelperConv(activeConversation.convId, currentUser.id) ? (
              <FileHelperAvatar size="sm" />
            ) : isBotConv(activeConversation.convId) ? (
              <BotAvatar color={activeBot?.avatarColor || activeConversation.avatarColor} size="sm" />
            ) : (
              <Avatar
                name={activeConversation.title}
                color={activeConversation.avatarColor}
                avatarMediaId={friendAvatarMap.get(activeConversation.targetId)}
                size="sm"
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-bold text-[var(--wf-text)] truncate">
                  {activeBot?.name || activeConversation.title}
                </h2>
                {isBotConv(activeConversation.convId) && (
                  <span className="px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#4F46E5] text-[10px] font-bold">
                    AI
                  </span>
                )}
                {activeGroup && (
                  <span className="text-[11px] text-[var(--wf-text-muted)]">
                    ({activeGroup.members.length})
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[var(--wf-text-muted)] flex items-center gap-1.5">
                {activeGroup ? (
                  botBusyConvIds.has(activeConversation.convId) ? (
                    <span className="text-[var(--wf-accent)] font-medium">AI 正在输入...</span>
                  ) : (
                    <span>群聊</span>
                  )
                ) : isBotConv(activeConversation.convId) ? (
                  botBusyConvIds.has(activeConversation.convId) ? (
                    activeBot?.humanStyleEnabled !== false ? (
                      <span className="text-[var(--wf-accent)] font-medium">对方正在输入...</span>
                    ) : (
                      <span className="text-[#4F46E5] font-medium">正在思考或生成中...</span>
                    )
                  ) : (
                    <span>
                      模型：{activeBot?.model || '未配置'} · 支持文本对话与 /画 生图
                    </span>
                  )
                ) : isFileHelperConv(activeConversation.convId, currentUser.id) ? (
                  <span>可在多设备间互传文字、图片与文件</span>
                ) : typingConvIds.has(activeConversation.convId) ? (
                  <span className="text-[var(--wf-accent)] font-medium">对方正在输入...</span>
                ) : onlineUserIds.has(activeConversation.targetId) ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                    <span className="text-[#16A34A]">在线</span>
                  </>
                ) : (
                  <span>离线</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {isBotConv(activeConversation.convId) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const bid = extractBotId(activeConversation.convId);
                    if (bid) void clearBotChatHistory(bid);
                  }}
                  className="px-2.5 py-1 rounded-full hover:bg-[var(--wf-sidebar)] text-[11px] text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer"
                >
                  清空上下文
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openAiSettings(extractBotId(activeConversation.convId))
                  }
                  className="px-2.5 py-1 rounded-full hover:bg-[var(--wf-sidebar)] text-[11px] text-[var(--wf-accent)] font-medium cursor-pointer"
                >
                  配置
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              title="聊天详情"
              className="w-8 h-8 rounded-full hover:bg-[var(--wf-sidebar)] flex items-center justify-center text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Message Feed */}
        <div
          ref={messageListRef}
          className="flex-1 overflow-y-auto px-7 py-4"
          onScroll={(e) => {
            if (contextMenu) setContextMenu(null);
            const el = e.currentTarget;
            const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 140;
            isNearBottomRef.current = nearBottom;
            if (nearBottom && pendingNewMsgCount > 0) {
              setPendingNewMsgCount(0);
            }
          }}
        >
          {messages.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-[var(--wf-text-faint)]">
              暂无聊天记录，打个招呼吧
            </div>
          ) : (
            messages.map((m, idx) => renderMessageItem(m, idx))
          )}
          <div ref={listEndRef} />
        </div>

        {/* Minimal Pill Composer or Multi-Select Action Bar */}
        <div className="px-6 pb-5 pt-2 shrink-0 bg-[var(--wf-canvas)] relative">
          {pendingNewMsgCount > 0 && (
            <button
              type="button"
              onClick={() => {
                isNearBottomRef.current = true;
                setPendingNewMsgCount(0);
                scrollFeedToBottom(true);
              }}
              className="absolute right-7 bottom-full mb-2.5 z-20 px-3 py-1.5 rounded-full bg-white border border-[var(--wf-border)] shadow-[0_6px_20px_rgba(15,23,42,0.12)] text-xs font-medium text-[var(--wf-accent)] hover:bg-[var(--wf-sidebar)] flex items-center gap-1 cursor-pointer"
            >
              <span>↓ {pendingNewMsgCount} 条新消息</span>
            </button>
          )}
          {mentionState && mentionOptions.length > 0 && !multiSelectMode && !recording && (
            <div className="absolute left-6 bottom-full mb-1.5 z-30 w-56 max-h-52 overflow-y-auto bg-white border border-[var(--wf-border)] rounded-2xl shadow-[0_14px_34px_rgba(15,23,42,0.12)] p-1.5 space-y-0.5">
              <div className="px-2.5 py-1 text-[10px] font-medium text-[var(--wf-text-faint)]">
                选择要 @ 的成员
              </div>
              {mentionOptions.map((opt, idx) => (
                <button
                  key={opt.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertMentionOption(opt.nickname);
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-left text-xs cursor-pointer ${
                    idx === mentionIndex
                      ? 'bg-[var(--wf-mine-bg)] text-[var(--wf-mine-text)] font-semibold'
                      : 'hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)]'
                  }`}
                >
                  {opt.isBot ? (
                    <BotAvatar color={opt.avatarColor} size="xs" />
                  ) : (
                    <Avatar
                      name={opt.isAll ? '@' : opt.nickname}
                      color={opt.avatarColor}
                      avatarMediaId={opt.avatarMediaId}
                      size="xs"
                    />
                  )}
                  <span className="truncate flex-1">
                    {opt.isAll ? '@所有人' : opt.nickname}
                  </span>
                  {opt.isBot && (
                    <span className="px-1 rounded bg-[#EEF2FF] text-[#4F46E5] text-[9px] font-bold shrink-0">
                      AI
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {multiSelectMode ? (
            <div className="bg-[var(--wf-sidebar)] border border-[var(--wf-border)] rounded-[24px] px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[var(--wf-text-muted)]">
                已选 <span className="font-bold text-[var(--wf-text)]">{selectedMessagesList.length}</span> 条消息
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={selectedMessagesList.length === 0}
                  onClick={() =>
                    setForwardDialog({
                      mode: 'single',
                      msgs: selectedMessagesList,
                      summary: describeForwardSummary(selectedMessagesList, 'single'),
                    })
                  }
                  className="px-3 py-1.5 rounded-full bg-white border border-[var(--wf-border)] hover:bg-[var(--wf-canvas)] disabled:opacity-45 text-xs font-medium text-[var(--wf-text)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Forward className="w-3.5 h-3.5" />
                  逐条转发
                </button>
                <button
                  type="button"
                  disabled={selectedMessagesList.length === 0}
                  onClick={() =>
                    setForwardDialog({
                      mode: 'merged',
                      msgs: selectedMessagesList,
                      summary: describeForwardSummary(selectedMessagesList, 'merged'),
                    })
                  }
                  className="px-3 py-1.5 rounded-full bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-45 text-xs font-semibold text-[var(--wf-accent-text)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" />
                  合并转发
                </button>
                <button
                  type="button"
                  disabled={selectedMessagesList.length === 0}
                  onClick={() => {
                    const ids = selectedMessagesList.map((m) => m.clientMsgId);
                    setMultiSelectMode(false);
                    setSelectedMsgIds(new Set());
                    void deleteLocalMessages(ids);
                  }}
                  className="px-3 py-1.5 rounded-full bg-white border border-[#FECACA] hover:bg-[#FEF2F2] disabled:opacity-45 text-xs font-medium text-[#DC2626] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  删除
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMultiSelectMode(false);
                    setSelectedMsgIds(new Set());
                  }}
                  className="px-3 py-1.5 rounded-full text-xs text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] cursor-pointer"
                >
                  取消
                </button>
              </div>
            </div>
          ) : recording ? (
            <div className="bg-[var(--wf-mine-bg)] border border-[#B8DCFF] rounded-[24px] px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] animate-pulse" />
                <span className="text-xs font-semibold text-[var(--wf-mine-text)] tabular-nums">
                  正在录音 {recordSeconds}&Prime; / 60&Prime;
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cancelVoiceRecording}
                  className="px-3 py-1.5 rounded-full bg-white/80 hover:bg-white text-[var(--wf-text-muted)] hover:text-[#DC2626] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  取消
                </button>
                <button
                  type="button"
                  onClick={finishAndSendVoice}
                  className="px-4 py-1.5 rounded-full bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  发送语音
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-[var(--wf-input-bg)] focus-within:bg-white border border-[var(--wf-border)] focus-within:border-[var(--wf-accent)] rounded-[24px] px-3.5 py-2 flex flex-col gap-1 transition-colors">
              {pendingImages.length > 0 && (
                <div className="flex flex-wrap gap-2 px-1 pt-1 pb-1.5 border-b border-[var(--wf-border)]/70">
                  {pendingImages.map((item) => (
                    <div
                      key={item.id}
                      className="relative group w-16 h-16 rounded-xl border border-[var(--wf-border)] bg-white overflow-hidden shrink-0"
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.file.name || '待发送图片'}
                        onClick={() => setLightboxUrl(item.previewUrl)}
                        className="w-full h-full object-cover cursor-zoom-in"
                      />
                      <button
                        type="button"
                        onClick={() => removePendingImage(item.id)}
                        title="移除图片"
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                ref={textareaRef}
                value={draft}
                onChange={handleDraftChange}
                onClick={(e) =>
                  updateMentionFromCursor(
                    e.currentTarget.value,
                    e.currentTarget.selectionStart ?? e.currentTarget.value.length,
                  )
                }
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                rows={2}
                placeholder={
                  uploadingHint ||
                  (isBotConv(activeConversation.convId) && botImageMode
                    ? '输入生图描述，Enter 立即调用 AI 生成图片...'
                    : isBotConv(activeConversation.convId)
                    ? '输入对话内容，或发送 /画 描述词 生成图片...'
                    : pendingImages.length > 0
                    ? '可继续输入文字，Enter 一并发送图片...'
                    : '输入消息，Enter 发送，Shift+Enter 换行，支持粘贴图片预览后发送')
                }
                className="w-full px-1.5 pt-1 bg-transparent resize-none text-[13.5px] text-[var(--wf-text)] placeholder:text-[var(--wf-text-faint)] focus:outline-none select-text"
              />

              {quotedMsg && (
                <div className="mx-1 mb-0.5 px-2.5 py-1.5 rounded-xl bg-[var(--wf-sidebar)] border border-[var(--wf-border)] flex items-center justify-between gap-2 text-[11px] text-[var(--wf-text-muted)]">
                  <div className="min-w-0 flex items-center gap-1 truncate">
                    <CornerUpLeft className="w-3 h-3 shrink-0 text-[var(--wf-accent)]" />
                    <span className="truncate">
                      <span className="font-medium text-[var(--wf-text)]">{quotedMsg.sender}：</span>
                      {quotedMsg.preview}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuotedMsg(null);
                      focusTextarea();
                    }}
                    title="取消引用"
                    className="w-4 h-4 rounded-full hover:bg-black/10 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-1 relative">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setEmojiOpen((v) => !v)}
                      title="表情与表情包"
                      className="w-8 h-8 rounded-full text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 flex items-center justify-center cursor-pointer"
                    >
                      <Smile className="w-[18px] h-[18px]" />
                    </button>
                    {emojiOpen && (
                      <EmojiPicker
                        onSelectEmoji={handleInsertEmoji}
                        onSelectSticker={(st) => void handleSendBuiltinSticker(st)}
                        onSelectCustomSticker={(cs) => void handleSendCustomSticker(cs)}
                        onClose={() => {
                          setEmojiOpen(false);
                          focusTextarea();
                        }}
                      />
                    )}
                  </div>

                  {isBotConv(activeConversation.convId) && activeBot?.imageEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setBotImageMode((v) => !v);
                        focusTextarea();
                      }}
                      title="切换 AI 生图模式"
                      className={`h-7 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        botImageMode
                          ? 'bg-[#EEF2FF] text-[#4F46E5] border border-[#C7D2FE]'
                          : 'text-[var(--wf-text-muted)] hover:bg-black/5'
                      }`}
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      生图
                    </button>
                  )}

                  {!isBotConv(activeConversation.convId) && (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(uploadingHint)}
                        onClick={() => imageInputRef.current?.click()}
                        title="发送图片（支持 Ctrl+V 粘贴）"
                        className="w-8 h-8 rounded-full text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 disabled:opacity-50 flex items-center justify-center cursor-pointer"
                      >
                        <ImageIcon className="w-[18px] h-[18px]" />
                      </button>
                      <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadImage(file);
                          e.target.value = '';
                        }}
                      />

                      <button
                        type="button"
                        disabled={Boolean(uploadingHint)}
                        onClick={() => fileInputRef.current?.click()}
                        title="发送文件（最大 25MB）"
                        className="w-8 h-8 rounded-full text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 disabled:opacity-50 flex items-center justify-center cursor-pointer"
                      >
                        <FolderOpen className="w-[17px] h-[17px]" />
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadAnyFile(file);
                          e.target.value = '';
                        }}
                      />

                      <button
                        type="button"
                        onClick={() => void startVoiceRecording()}
                        title="按点击录制语音消息"
                        className="w-8 h-8 rounded-full text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 flex items-center justify-center cursor-pointer"
                      >
                        <Mic className="w-[17px] h-[17px]" />
                      </button>
                    </>
                  )}

                  {!isBotConv(activeConversation.convId) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            activeConversation.convType !== 'direct' ||
                            isFileHelperConv(activeConversation.convId, currentUser.id)
                          ) {
                            showToast('暂仅支持好友一对一语音通话');
                            return;
                          }
                          void startCall(
                            {
                              id: activeConversation.targetId,
                              nickname: activeConversation.title,
                              avatarColor: activeConversation.avatarColor,
                              avatarMediaId: friendAvatarMap.get(activeConversation.targetId),
                            },
                            'audio',
                          );
                        }}
                        title="语音通话"
                        className={`w-8 h-8 rounded-full flex items-center justify-center ${
                          activeConversation.convType === 'direct' &&
                          !isFileHelperConv(activeConversation.convId, currentUser.id)
                            ? 'text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 cursor-pointer'
                            : 'text-[var(--wf-text-faint)] hover:bg-black/5 cursor-not-allowed'
                        }`}
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            activeConversation.convType !== 'direct' ||
                            isFileHelperConv(activeConversation.convId, currentUser.id)
                          ) {
                            showToast('暂仅支持好友一对一视频通话');
                            return;
                          }
                          void startCall(
                            {
                              id: activeConversation.targetId,
                              nickname: activeConversation.title,
                              avatarColor: activeConversation.avatarColor,
                              avatarMediaId: friendAvatarMap.get(activeConversation.targetId),
                            },
                            'video',
                          );
                        }}
                        title="视频通话"
                        className={`w-8 h-8 rounded-full flex items-center justify-center ${
                          activeConversation.convType === 'direct' &&
                          !isFileHelperConv(activeConversation.convId, currentUser.id)
                            ? 'text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 cursor-pointer'
                            : 'text-[var(--wf-text-faint)] hover:bg-black/5 cursor-not-allowed'
                        }`}
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  disabled={(!draft.trim() && pendingImages.length === 0) || Boolean(uploadingHint)}
                  onClick={() => void handleSend()}
                  className="px-4 py-1.5 rounded-full bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-40 text-[var(--wf-accent-text)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  发送
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Drag & drop file overlay */}
      {draggingOver && (
        <div className="pointer-events-none absolute inset-4 z-30 rounded-2xl border-2 border-dashed border-[var(--wf-accent)] bg-[#F0F7FF]/90 flex flex-col items-center justify-center gap-2 text-[var(--wf-mine-text)]">
          <UploadCloud className="w-9 h-9 text-[var(--wf-accent)]" />
          <div className="text-sm font-semibold">松开立即发送图片或文件</div>
        </div>
      )}

      {drawerOpen && (
        <GroupInfoDrawer
          conversation={activeConversation}
          group={activeGroup}
          onClose={() => setDrawerOpen(false)}
        />
      )}

      {lightboxUrl && (
        <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />
      )}

      {forwardDialog && (
        <ForwardModal
          summary={forwardDialog.summary}
          onConfirm={async (targets) => {
            const sourceTitle =
              activeConversation.convType === 'group'
                ? `${activeConversation.title} 的聊天记录`
                : isFileHelperConv(activeConversation.convId, currentUser.id)
                ? '文件传输助手的聊天记录'
                : `${currentUser.nickname} 与 ${activeConversation.title} 的聊天记录`;
            await forwardMessages(
              targets,
              forwardDialog.msgs,
              forwardDialog.mode,
              sourceTitle,
            );
            setMultiSelectMode(false);
            setSelectedMsgIds(new Set());
          }}
          onClose={() => setForwardDialog(null)}
        />
      )}

      {forwardDetailBundle && (
        <ForwardDetailModal
          bundle={forwardDetailBundle}
          onOpenImage={(url) => setLightboxUrl(url)}
          onClose={() => setForwardDetailBundle(null)}
        />
      )}

      {contextMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            className="fixed z-50 w-40 bg-white border border-[var(--wf-border)] rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5 text-xs select-none"
            style={{
              left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 172)),
              top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - 310)),
            }}
          >
            {(contextMenu.msg.msgType === 'text' ||
              contextMenu.msg.msgType === 'file' ||
              contextMenu.msg.msgType === 'image') &&
              !parseStickerMessage(parseQuotedMessage(contextMenu.msg.content).body) && (
                <button
                  type="button"
                  onClick={() => void handleCopyMenuAction()}
                  className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
                  <span>{contextMenu.msg.msgType === 'image' ? '复制图片' : '复制'}</span>
                </button>
              )}

            <button
              type="button"
              onClick={handleQuoteMenuAction}
              className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
            >
              <CornerUpLeft className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              <span>引用</span>
            </button>

            <button
              type="button"
              onClick={handleForwardMenuAction}
              className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
            >
              <Forward className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              <span>转发</span>
            </button>

            <button
              type="button"
              onClick={handleEnterMultiSelectAction}
              className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
            >
              <ListChecks className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
              <span>多选</span>
            </button>

            {contextMenu.msg.msgType === 'image' && contextMenu.imgUrl && (
              <>
                <button
                  type="button"
                  onClick={() => void handleSaveImageMenuAction()}
                  className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
                  <span>保存图片</span>
                </button>
                {contextMenu.msg.mediaId && (
                  <button
                    type="button"
                    onClick={handleAddStickerMenuAction}
                    className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
                  >
                    <Sticker className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
                    <span>添加到表情包</span>
                  </button>
                )}
              </>
            )}

            {canRecallMessage(contextMenu.msg) && (
              <button
                type="button"
                onClick={() => void handleRecallMenuAction()}
                className="w-full px-3 py-1.5 hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] flex items-center gap-2 text-left cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5 text-[var(--wf-text-muted)]" />
                <span>撤回</span>
              </button>
            )}

            <div className="my-1 border-t border-[var(--wf-border)]" />
            <button
              type="button"
              onClick={() => void handleDeleteMenuAction()}
              className="w-full px-3 py-1.5 hover:bg-[#FEF2F2] text-[#DC2626] flex items-center gap-2 text-left cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
