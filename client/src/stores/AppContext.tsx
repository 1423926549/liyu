import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ChatMessagePayload,
  FriendRequest,
  GroupInfo,
  UserProfile,
} from '../../../shared/protocol.ts';
import {
  FILE_HELPER_TITLE,
  MESSAGE_RECALL_WINDOW_MS,
  extractBotId,
  isBotConv,
  isFileHelperConv,
  makeBotConvId,
  makeDirectConvId,
  makeFileHelperConvId,
  makeGroupConvId,
} from '../../../shared/protocol.ts';
import { listen } from '@tauri-apps/api/event';
import {
  encodeBotMessage,
  encodeForwardedBundle,
  parseBotMessage,
  parseQuotedMessage,
  parseStickerMessage,
  type BotMessageMeta,
  type ForwardedMessageItem,
  type QuotedMessageRef,
} from '../data/stickers.ts';
import {
  HUMAN_STYLE_PROMPT_HINT,
  buildMemorySystemBlock,
  extractImageCommand,
  formatCurrentTimeLabel,
  isWithinActiveHours,
  loadAiBots,
  requestAiChat,
  requestAiImage,
  requestMemoryConsolidation,
  resolveGroupBotTrigger,
  saveAiBots,
  splitHumanBubbles,
  type AiBotConfig,
  type AiChatTurn,
  type GroupReplyMode,
} from '../services/aiBots.ts';
import { api, ApiError } from '../services/api.ts';
import {
  isTauriRuntime,
  localDb,
  type LocalConversation,
  type LocalMessage,
  type StorageStats,
} from '../services/localDb.ts';
import {
  isAppWindowActive,
  notifyIncomingMessage,
  syncTrayUnreadState,
} from '../services/notifier.ts';
import { syncEngine } from '../services/syncEngine.ts';
import { wsClient, type ConnectionStatus } from '../services/wsClient.ts';

const AUTH_TOKEN_KEY = 'liyu_auth_token';
const AUTH_USER_KEY = 'liyu_auth_user';
const LEGACY_SESSION_TOKEN_KEY = 'weflow_session_token';
const LEGACY_SESSION_USER_KEY = 'weflow_session_user';

export type NavTab = 'chats' | 'contacts' | 'moments';

export interface RecalledDraft {
  text: string;
  quote: QuotedMessageRef | null;
}

export interface ForwardTarget {
  convId: string;
  convType: 'direct' | 'group';
  targetId: string;
  title: string;
  avatarColor: string;
}

export function getFriendDisplayName(friend: {
  nickname: string;
  remark?: string | null;
}): string {
  return friend.remark?.trim() || friend.nickname;
}

interface AppContextValue {
  token: string | null;
  currentUser: UserProfile | null;
  connectionStatus: ConnectionStatus;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  conversations: LocalConversation[];
  activeConvId: string | null;
  activeConversation: LocalConversation | null;
  messages: LocalMessage[];
  friends: UserProfile[];
  friendRequests: FriendRequest[];
  groups: GroupInfo[];
  storageStats: StorageStats | null;
  totalUnread: number;
  pendingRequestCount: number;
  hasMomentUpdates: boolean;
  momentRefreshTick: number;
  clearMomentUpdates: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
  loginWithAuthResult: (token: string, user: UserProfile) => Promise<void>;
  logout: () => Promise<void>;
  selectConversation: (convId: string) => Promise<void>;
  openDirectChat: (friend: UserProfile) => Promise<void>;
  openGroupChat: (group: GroupInfo) => Promise<void>;
  sendTextMessage: (content: string) => Promise<void>;
  sendImageMessage: (file: File) => Promise<void>;
  sendExistingImageMessage: (
    mediaId: string,
    meta: { mimeType: string; size: number; fileName?: string },
  ) => Promise<void>;
  sendVoiceMessage: (blob: Blob, durationSec: number) => Promise<void>;
  sendFileMessage: (file: File) => Promise<void>;
  retryFailedMessage: (msg: LocalMessage) => Promise<void>;
  recallMessage: (msg: LocalMessage) => Promise<void>;
  recalledDrafts: Record<string, RecalledDraft>;
  clearRecalledDraft: (clientMsgId: string) => void;
  deleteLocalMessage: (clientMsgId: string) => Promise<void>;
  deleteLocalMessages: (clientMsgIds: string[]) => Promise<void>;
  forwardMessages: (
    targets: ForwardTarget[],
    msgs: LocalMessage[],
    mode: 'single' | 'merged',
    sourceTitle: string,
  ) => Promise<void>;
  onlineUserIds: Set<string>;
  typingConvIds: Set<string>;
  sendTypingStatus: (convId: string, targetId: string, isTyping: boolean) => void;
  togglePinConversation: (convId: string, pinned: boolean) => Promise<void>;
  toggleMuteConversation: (convId: string, muted: boolean) => Promise<void>;
  markConversationRead: (convId: string) => Promise<void>;
  deleteConversation: (convId: string) => Promise<void>;
  updateFriendRemark: (friendId: string, remark: string) => Promise<void>;
  deleteFriend: (friendId: string) => Promise<void>;
  openFileHelper: () => Promise<void>;
  aiBots: AiBotConfig[];
  botBusyConvIds: Set<string>;
  aiSettingsOpen: boolean;
  aiSettingsBotId: string | null;
  openAiSettings: (botId?: string | null) => void;
  closeAiSettings: () => void;
  saveAiBot: (bot: AiBotConfig) => Promise<void>;
  deleteAiBot: (botId: string) => Promise<void>;
  toggleBotInGroup: (botId: string, groupId: string, enabled: boolean) => Promise<void>;
  setBotGroupReplyMode: (botId: string, mode: GroupReplyMode) => Promise<void>;
  openBotChat: (botId: string) => Promise<void>;
  clearBotChatHistory: (botId: string) => Promise<void>;
  sendBotImageMessage: (prompt: string) => Promise<void>;
  triggerProactiveNow: (botId: string) => Promise<boolean>;
  consolidateBotMemoryNow: (botId: string) => Promise<string | null>;
  refreshDirectory: () => Promise<void>;
  refreshStorageStats: () => Promise<void>;
  respondFriendRequest: (reqId: string, action: 'accept' | 'reject') => Promise<void>;
  updateCurrentUser: (user: UserProfile) => void;
  triggerSync: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function makeClientMsgId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `c_${crypto.randomUUID()}`;
  }
  return `c_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(blob);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return (
        localStorage.getItem(AUTH_TOKEN_KEY) ||
        sessionStorage.getItem(LEGACY_SESSION_TOKEN_KEY)
      );
    } catch {
      return null;
    }
  });
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const raw =
        localStorage.getItem(AUTH_USER_KEY) ||
        sessionStorage.getItem(LEGACY_SESSION_USER_KEY);
      return raw ? (JSON.parse(raw) as UserProfile) : null;
    } catch {
      return null;
    }
  });

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [activeTab, setActiveTab] = useState<NavTab>('chats');
  const [conversations, setConversations] = useState<LocalConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [hasMomentUpdates, setHasMomentUpdates] = useState(false);
  const [momentRefreshTick, setMomentRefreshTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [recalledDrafts, setRecalledDrafts] = useState<Record<string, RecalledDraft>>({});
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [typingConvIds, setTypingConvIds] = useState<Set<string>>(new Set());
  const [aiBots, setAiBots] = useState<AiBotConfig[]>([]);
  const [botBusyConvIds, setBotBusyConvIds] = useState<Set<string>>(new Set());
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [aiSettingsBotId, setAiSettingsBotId] = useState<string | null>(null);

  const tokenRef = useRef<string | null>(token);
  const currentUserRef = useRef<UserProfile | null>(currentUser);
  const activeConvIdRef = useRef<string | null>(activeConvId);
  const activeTabRef = useRef<NavTab>(activeTab);
  const friendsRef = useRef<UserProfile[]>(friends);
  const groupsRef = useRef<GroupInfo[]>(groups);
  const aiBotsRef = useRef<AiBotConfig[]>(aiBots);
  const mutedConvIdsRef = useRef<Set<string>>(new Set());
  const typingTimersRef = useRef<Map<string, number>>(new Map());
  const toastTimerRef = useRef<number | null>(null);
  const pendingRecallDraftsRef = useRef<Map<string, RecalledDraft>>(new Map());
  const processedBotTriggerIdsRef = useRef<Set<string>>(new Set());
  const runGroupBotReplyRef = useRef<
    | ((
        groupId: string,
        triggerMsgId: string,
        triggerText: string,
        triggerSenderName: string,
        triggerSenderId?: string,
      ) => Promise<void>)
    | null
  >(null);
  const nextProactiveAtRef = useRef<Map<string, number>>(new Map());
  const proactiveBusyBotsRef = useRef<Set<string>>(new Set());
  const botMemoryTurnCountRef = useRef<Map<string, number>>(new Map());
  const memoryUpdatingBotsRef = useRef<Set<string>>(new Set());

  tokenRef.current = token;
  currentUserRef.current = currentUser;
  activeConvIdRef.current = activeConvId;
  activeTabRef.current = activeTab;
  friendsRef.current = friends;
  groupsRef.current = groups;
  aiBotsRef.current = aiBots;
  mutedConvIdsRef.current = useMemo(
    () => new Set(conversations.filter((c) => c.muted).map((c) => c.convId)),
    [conversations],
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  const refreshStorageStats = useCallback(async () => {
    if (!currentUserRef.current) return;
    try {
      const stats = await localDb.getStorageStats();
      setStorageStats(stats);
    } catch {
      // ignore if db closed
    }
  }, []);

  const reloadLocalConversationsAndMessages = useCallback(async () => {
    if (!currentUserRef.current) return;
    const convs = await localDb.listConversations();
    setConversations(convs);

    const curConvId = activeConvIdRef.current;
    if (curConvId) {
      const msgs = await localDb.getMessages(curConvId, null, 200);
      setMessages(msgs);
    }
    await refreshStorageStats();
  }, [refreshStorageStats]);

  const refreshDirectory = useCallback(async () => {
    const tk = tokenRef.current;
    if (!tk) return;
    const [friendsRes, reqRes, groupsRes] = await Promise.all([
      api.listFriends(tk),
      api.listFriendRequests(tk),
      api.listGroups(tk),
    ]);
    setFriends(friendsRes.friends);
    setFriendRequests(reqRes.requests);
    setGroups(groupsRes.groups);

    await localDb.replaceContacts(
      friendsRes.friends.map((f) => ({
        userId: f.id,
        username: f.username,
        wechatId: f.wechatId,
        nickname: f.nickname,
        remark: f.remark ?? null,
        avatarColor: f.avatarColor,
        avatarMediaId: f.avatarMediaId ?? null,
        signature: f.signature,
        createdAt: f.createdAt,
      })),
    );
    await localDb.replaceGroups(
      groupsRes.groups.map((g) => ({
        groupId: g.id,
        name: g.name,
        ownerId: g.ownerId,
        membersJson: JSON.stringify(g.members),
        updatedAt: g.updatedAt,
      })),
    );

    // Ensure File Transfer Assistant, direct chats, and group chats stay up to date in local SQLite
    const me = currentUserRef.current;
    if (me) {
      await localDb.upsertConversation({
        convId: makeFileHelperConvId(me.id),
        convType: 'direct',
        targetId: me.id,
        title: FILE_HELPER_TITLE,
        avatarColor: '#10B981',
        lastMsgPreview: '',
        lastMsgTime: 0,
        unreadCount: 0,
        pinned: false,
        updatedAt: 1,
      });
      for (const f of friendsRes.friends) {
        const dmId = makeDirectConvId(me.id, f.id);
        await localDb.upsertConversation({
          convId: dmId,
          convType: 'direct',
          targetId: f.id,
          title: getFriendDisplayName(f),
          avatarColor: f.avatarColor,
          lastMsgPreview: '',
          lastMsgTime: 0,
          unreadCount: 0,
          pinned: false,
          updatedAt: f.createdAt,
        });
      }
      for (const g of groupsRes.groups) {
        const grpConvId = makeGroupConvId(g.id);
        await localDb.upsertConversation({
          convId: grpConvId,
          convType: 'group',
          targetId: g.id,
          title: g.name,
          avatarColor: '#07C160',
          lastMsgPreview: '',
          lastMsgTime: 0,
          unreadCount: 0,
          pinned: false,
          updatedAt: g.updatedAt,
        });
      }
      for (const bot of aiBotsRef.current) {
        if (!bot.enabled) continue;
        await localDb.upsertConversation({
          convId: makeBotConvId(bot.id),
          convType: 'direct',
          targetId: bot.id,
          title: bot.name,
          avatarColor: bot.avatarColor,
          lastMsgPreview: '',
          lastMsgTime: 0,
          unreadCount: 0,
          pinned: false,
          updatedAt: 2,
        });
      }
    }

    await reloadLocalConversationsAndMessages();
  }, [reloadLocalConversationsAndMessages]);

  const clearTypingForConv = useCallback((convId: string) => {
    const existingTimer = typingTimersRef.current.get(convId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      typingTimersRef.current.delete(convId);
    }
    setTypingConvIds((prev) => {
      if (!prev.has(convId)) return prev;
      const next = new Set(prev);
      next.delete(convId);
      return next;
    });
  }, []);

  const setConvBotBusy = useCallback((convId: string, busy: boolean) => {
    setBotBusyConvIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(convId);
      else next.delete(convId);
      return next;
    });
  }, []);

  const buildBotHistory = useCallback(
    async (convId: string, limitCount: number, excludeClientMsgId?: string): Promise<AiChatTurn[]> => {
      const recent = await localDb.getMessages(convId, null, Math.max(4, limitCount * 2));
      const turns: AiChatTurn[] = [];
      for (const m of recent) {
        if (m.msgType === 'system' || m.clientMsgId === excludeClientMsgId) continue;
        const { bot: msgBot, body: unbotted } = parseBotMessage(m.content);
        const { body } = parseQuotedMessage(unbotted);
        const text =
          m.msgType === 'image'
            ? '[图片]'
            : m.msgType === 'voice'
            ? '[语音]'
            : m.msgType === 'file'
            ? `[文件] ${m.content}`
            : body.trim();
        if (!text) continue;
        turns.push({
          role: msgBot || (!m.isMine && isBotConv(convId)) ? 'assistant' : 'user',
          content: text,
        });
      }
      return turns.slice(-Math.max(1, limitCount));
    },
    [],
  );

  const buildGroupBotContext = useCallback(
    async (
      convId: string,
      currentBot: AiBotConfig,
      groupInfo: GroupInfo | undefined,
      triggerMsgId: string,
      triggerSenderName: string,
      triggerPrompt: string,
    ): Promise<{ history: AiChatTurn[]; groupSystemPrompt: string }> => {
      const me = currentUserRef.current;
      const recent = await localDb.getMessages(
        convId,
        null,
        Math.max(8, currentBot.contextMessages * 2),
      );
      const friendMap = new Map(
        friendsRef.current.map((f) => [f.id, getFriendDisplayName(f)]),
      );
      const memberMap = new Map(
        (groupInfo?.members || []).map((m) => [m.userId, m.nickname]),
      );
      const otherBotNames = new Set<string>();
      const rawTurns: AiChatTurn[] = [];

      for (const m of recent) {
        if (m.msgType === 'system' || m.clientMsgId === triggerMsgId) continue;
        const { bot: msgBot, body: unbotted } = parseBotMessage(m.content);
        const { body } = parseQuotedMessage(unbotted);
        const text =
          m.msgType === 'image'
            ? '[图片]'
            : m.msgType === 'voice'
            ? '[语音]'
            : m.msgType === 'file'
            ? `[文件] ${m.content}`
            : body.trim();
        if (!text) continue;

        if (msgBot) {
          const isSelfBot = msgBot.botId
            ? msgBot.botId === currentBot.id
            : m.isMine && msgBot.name === currentBot.name;
          if (isSelfBot) {
            rawTurns.push({ role: 'assistant', content: text });
          } else {
            otherBotNames.add(msgBot.name);
            rawTurns.push({
              role: 'user',
              content: `[AI机器人 ${msgBot.name}]: ${text}`,
            });
          }
        } else {
          const senderName =
            (me && m.senderId === me.id ? me.nickname : undefined) ||
            friendMap.get(m.senderId) ||
            memberMap.get(m.senderId) ||
            '群成员';
          rawTurns.push({ role: 'user', content: `[${senderName}]: ${text}` });
        }
      }

      const trimmedTurns = rawTurns.slice(-Math.max(1, currentBot.contextMessages));
      trimmedTurns.push({
        role: 'user',
        content: `[${triggerSenderName}]: ${triggerPrompt}`,
      });

      const merged: AiChatTurn[] = [];
      for (const turn of trimmedTurns) {
        const last = merged[merged.length - 1];
        if (last && last.role === turn.role) {
          last.content = `${last.content}\n${turn.content}`;
        } else {
          merged.push({ ...turn });
        }
      }
      while (merged.length > 1 && merged[0].role === 'assistant') {
        merged.shift();
      }

      const botName = currentBot.name.trim() || 'AI助手';
      const groupName = groupInfo?.name || '群聊';
      const humanNames = Array.from(
        new Set(
          (groupInfo?.members || [])
            .map((m) => friendMap.get(m.userId) || m.nickname)
            .filter(Boolean),
        ),
      );
      const otherBots = Array.from(otherBotNames).filter((n) => n && n !== botName);

      const identityLines = [
        `你现在身处「梨语」的群聊「${groupName}」中，你的名字是「${botName}」。`,
        `当前时间：${formatCurrentTimeLabel()}。`,
        humanNames.length > 0 ? `群内真人成员包括：${humanNames.join('、')}。` : '',
        otherBots.length > 0
          ? `群内还有其他独立的 AI 机器人：${otherBots.join('、')}（他们不是你，他们的历史发言在对话中标记为 [AI机器人 名字]: ...）。`
          : '',
        `对话记录每条消息开头的 [昵称]: 或 [AI机器人 名字]: 是聊天软件自动标注的发言人标签，不是用户手动输入的内容，也不是“另一个实例的前缀”。`,
        `请始终只以「${botName}」自己的身份回答当前群成员的提问，不要把其他成员或其他 AI 机器人的发言当成你自己的回复；输出正文时不要在开头自己加上 [${botName}]: 前缀。`,
        buildMemorySystemBlock(currentBot.memoryNotes),
        currentBot.humanStyleEnabled ? HUMAN_STYLE_PROMPT_HINT : '',
      ].filter(Boolean);

      return { history: merged, groupSystemPrompt: identityLines.join('\n') };
    },
    [],
  );

  const updateBotMemoryNotes = useCallback((botId: string, notes: string) => {
    const me = currentUserRef.current;
    if (!me) return;
    const next = aiBotsRef.current.map((b) =>
      b.id === botId ? { ...b, memoryNotes: notes } : b,
    );
    aiBotsRef.current = next;
    setAiBots(next);
    saveAiBots(me.id, next);
  }, []);

  const consolidateBotMemoryForConv = useCallback(
    async (botId: string, convId: string, silent: boolean): Promise<string | null> => {
      const me = currentUserRef.current;
      const bot = aiBotsRef.current.find((b) => b.id === botId);
      if (!me || !bot || !bot.baseUrl.trim() || !bot.model.trim()) return null;
      if (memoryUpdatingBotsRef.current.has(bot.id)) return null;

      memoryUpdatingBotsRef.current.add(bot.id);
      try {
        const recent = await localDb.getMessages(convId, null, 24);
        const targetGroupId = convId.startsWith('grp_') ? convId.slice(4) : null;
        const targetGroup = targetGroupId
          ? groupsRef.current.find((g) => g.id === targetGroupId)
          : undefined;
        const friendMap = new Map(
          friendsRef.current.map((f) => [f.id, getFriendDisplayName(f)]),
        );
        const memberMap = new Map(
          (targetGroup?.members || []).map((m) => [m.userId, m.nickname]),
        );

        const formatDialogueLines = (msgs: LocalMessage[], isGroup: boolean) => {
          const lines: string[] = [];
          for (const m of msgs) {
            if (m.msgType === 'system') continue;
            const { bot: msgBot, body: unbotted } = parseBotMessage(m.content);
            const { body } = parseQuotedMessage(unbotted);
            const clean =
              m.msgType === 'image'
                ? '[图片]'
                : m.msgType === 'voice'
                ? '[语音]'
                : m.msgType === 'file'
                ? `[文件] ${m.content}`
                : body.trim();
            if (!clean) continue;
            if (isGroup) {
              const speaker = msgBot
                ? msgBot.name
                : (m.senderId === me.id ? me.nickname : undefined) ||
                  friendMap.get(m.senderId) ||
                  memberMap.get(m.senderId) ||
                  '群成员';
              lines.push(`${speaker}: ${clean}`);
            } else {
              const speaker = m.isMine ? me.nickname : bot.name;
              lines.push(`${speaker}: ${clean}`);
            }
          }
          return lines;
        };

        let dialogueLines = formatDialogueLines(recent, Boolean(targetGroupId));
        if (!silent && !targetGroupId && dialogueLines.length < 2) {
          for (const gid of bot.enabledGroupIds) {
            const gMsgs = await localDb.getMessages(makeGroupConvId(gid), null, 24);
            const gInfo = groupsRef.current.find((g) => g.id === gid);
            if (gMsgs.length >= 2) {
              const gMembers = new Map(
                (gInfo?.members || []).map((m) => [m.userId, m.nickname]),
              );
              const gLines: string[] = [];
              for (const m of gMsgs) {
                if (m.msgType === 'system') continue;
                const { bot: msgBot, body: unbotted } = parseBotMessage(m.content);
                const { body } = parseQuotedMessage(unbotted);
                const clean = body.trim();
                if (!clean || m.msgType !== 'text') continue;
                const speaker = msgBot
                  ? msgBot.name
                  : (m.senderId === me.id ? me.nickname : undefined) ||
                    friendMap.get(m.senderId) ||
                    gMembers.get(m.senderId) ||
                    '群成员';
                gLines.push(`${speaker}: ${clean}`);
              }
              if (gLines.length >= 2) {
                dialogueLines = gLines;
                break;
              }
            }
          }
        }

        if (dialogueLines.length < 2) {
          if (!silent) showToast('近期对话过少，暂无需整理记忆');
          return null;
        }

        const updated = await requestMemoryConsolidation(bot, dialogueLines.join('\n'));
        if (!updated) {
          if (!silent) showToast('暂未发现需要新增的长期记忆');
          return null;
        }
        if (updated !== bot.memoryNotes.trim()) {
          updateBotMemoryNotes(bot.id, updated);
          if (!silent) showToast(`已为「${bot.name}」整理长期记忆`);
          return updated;
        }
        return null;
      } catch (err) {
        if (!silent) {
          showToast(err instanceof Error ? err.message : '整理记忆失败');
        }
        return null;
      } finally {
        memoryUpdatingBotsRef.current.delete(bot.id);
      }
    },
    [showToast, updateBotMemoryNotes],
  );

  const consolidateBotMemoryNow = useCallback(
    async (botId: string): Promise<string | null> => {
      return consolidateBotMemoryForConv(botId, makeBotConvId(botId), false);
    },
    [consolidateBotMemoryForConv],
  );

  const runPrivateBotReply = useCallback(
    async (bot: AiBotConfig, promptText: string, forceImage: boolean) => {
      const me = currentUserRef.current;
      const tk = tokenRef.current;
      if (!me) return;
      const convId = makeBotConvId(bot.id);
      setConvBotBusy(convId, true);
      try {
        const imgCmd = forceImage ? promptText : extractImageCommand(promptText);
        if (imgCmd) {
          const gen = await requestAiImage(bot, imgCmd);
          let uploadedMediaId: string | null = null;
          let mediaMeta: Record<string, unknown> = {
            mimeType: gen.mimeType,
            size: gen.dataBase64.length,
            fileName: gen.fileName,
          };
          if (tk) {
            try {
              const up = await api.uploadMedia(tk, {
                dataBase64: gen.dataBase64,
                mimeType: gen.mimeType,
                fileName: gen.fileName,
                kind: 'image',
              });
              uploadedMediaId = up.mediaId;
              mediaMeta = {
                mimeType: up.mimeType,
                size: up.size,
                fileName: up.fileName,
              };
            } catch {
              mediaMeta = { ...mediaMeta, localDataUrl: gen.dataBase64 };
            }
          } else {
            mediaMeta = { ...mediaMeta, localDataUrl: gen.dataBase64 };
          }
          await localDb.insertOrUpdateMessage(
            {
              clientMsgId: makeClientMsgId(),
              serverMsgId: null,
              convId,
              convType: 'direct',
              senderId: bot.id,
              targetId: me.id,
              msgType: 'image',
              content: '[图片]',
              mediaId: uploadedMediaId,
              mediaMetaJson: JSON.stringify(mediaMeta),
              status: 'sent',
              createdAt: Date.now(),
              isMine: false,
            },
            bot.name,
            bot.avatarColor,
            activeConvIdRef.current !== convId,
          );
          if (gen.revisedPrompt) {
            await localDb.insertOrUpdateMessage(
              {
                clientMsgId: makeClientMsgId(),
                serverMsgId: null,
                convId,
                convType: 'direct',
                senderId: bot.id,
                targetId: me.id,
                msgType: 'text',
                content: `提示词优化：${gen.revisedPrompt}`,
                mediaId: null,
                mediaMetaJson: null,
                status: 'sent',
                createdAt: Date.now() + 1,
                isMine: false,
              },
              bot.name,
              bot.avatarColor,
              false,
            );
          }
        } else {
          const history = await buildBotHistory(convId, bot.contextMessages);
          const extraSystemPrompt = [
            `当前时间：${formatCurrentTimeLabel()}。你的名字是「${bot.name}」，正在与「${me.nickname}」私聊。`,
            buildMemorySystemBlock(bot.memoryNotes),
            bot.humanStyleEnabled ? HUMAN_STYLE_PROMPT_HINT : '',
          ]
            .filter(Boolean)
            .join('\n\n');

          const startedAt = Date.now();
          const reply = await requestAiChat(bot, history, extraSystemPrompt);
          const parsedBubbles = splitHumanBubbles(reply, bot.humanStyleEnabled);
          const bubbles = parsedBubbles.length > 0 ? parsedBubbles : [reply.trim()];

          if (bot.humanStyleEnabled && Date.now() - startedAt < 650) {
            await sleep(500 + Math.random() * 350);
          }

          const baseTs = Date.now();
          for (let i = 0; i < bubbles.length; i++) {
            const bubble = bubbles[i];
            if (!bubble) continue;
            if (i > 0) {
              const pauseMs = Math.min(
                1800,
                Math.max(550, bubble.length * 42 + Math.random() * 400),
              );
              await sleep(pauseMs);
            }
            const winActive = await isAppWindowActive();
            const incrementUnread = !(activeConvIdRef.current === convId && winActive);
            await localDb.insertOrUpdateMessage(
              {
                clientMsgId: makeClientMsgId(),
                serverMsgId: null,
                convId,
                convType: 'direct',
                senderId: bot.id,
                targetId: me.id,
                msgType: 'text',
                content: bubble,
                mediaId: null,
                mediaMetaJson: null,
                status: 'sent',
                createdAt: baseTs + i,
                isMine: false,
              },
              bot.name,
              bot.avatarColor,
              incrementUnread,
            );
            await reloadLocalConversationsAndMessages();
          }

          if (bot.memoryAutoUpdate) {
            const count = (botMemoryTurnCountRef.current.get(bot.id) ?? 0) + 1;
            botMemoryTurnCountRef.current.set(bot.id, count);
            if (count % 6 === 0) {
              void consolidateBotMemoryForConv(bot.id, convId, true).catch(() => {});
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'AI 响应失败';
        await localDb.insertOrUpdateMessage(
          {
            clientMsgId: makeClientMsgId(),
            serverMsgId: null,
            convId,
            convType: 'direct',
            senderId: bot.id,
            targetId: me.id,
            msgType: 'text',
            content: `调用失败：${msg}`,
            mediaId: null,
            mediaMetaJson: null,
            status: 'sent',
            createdAt: Date.now(),
            isMine: false,
          },
          bot.name,
          bot.avatarColor,
          false,
        );
      } finally {
        setConvBotBusy(convId, false);
        await reloadLocalConversationsAndMessages();
      }
    },
    [
      buildBotHistory,
      consolidateBotMemoryForConv,
      reloadLocalConversationsAndMessages,
      setConvBotBusy,
    ],
  );

  const runGroupBotReply = useCallback(
    async (
      groupId: string,
      triggerMsgId: string,
      triggerText: string,
      triggerSenderName: string,
      triggerSenderId?: string,
    ) => {
      const me = currentUserRef.current;
      const tk = tokenRef.current;
      if (!me) return;
      if (processedBotTriggerIdsRef.current.has(triggerMsgId)) return;

      const { bot: incomingBot, body: unbottedTrigger } = parseBotMessage(triggerText);
      if (incomingBot?.partial) return;

      const groupBots = aiBotsRef.current.filter(
        (b) => b.enabled && b.enabledGroupIds.includes(groupId),
      );
      if (groupBots.length === 0) return;

      const candidateBots = incomingBot
        ? groupBots.filter(
            (b) =>
              b.id !== incomingBot.botId &&
              (incomingBot.chainDepth ?? 1) <= Math.max(0, b.botToBotMaxRounds ?? 0),
          )
        : groupBots;
      if (candidateBots.length === 0) return;

      const { body: plainText } = parseQuotedMessage(unbottedTrigger);
      const matchText = incomingBot?.combinedText || plainText;
      const groupInfo = groupsRef.current.find((g) => g.id === groupId);
      const otherMemberNames = groupInfo ? groupInfo.members.map((m) => m.nickname) : [];
      const matched = resolveGroupBotTrigger(matchText, candidateBots, otherMemberNames);
      if (!matched) return;

      processedBotTriggerIdsRef.current.add(triggerMsgId);

      const isOwnerMessage = !incomingBot && triggerSenderId === me.id;
      if (matched.triggerKind === 'auto') {
        const chance = Math.max(
          0,
          Math.min(100, matched.bot.groupOtherReplyChance ?? 100),
        );
        if (incomingBot) {
          if (Math.random() * 100 >= chance) return;
        } else if (isOwnerMessage) {
          if (matched.bot.groupOwnerAlwaysReply === false) {
            if (Math.random() * 100 >= chance) return;
          }
        } else {
          if (Math.random() * 100 >= chance) return;
        }
      }

      const convId = makeGroupConvId(groupId);
      const groupTitle = groupInfo?.name || '群聊';
      const nextChainDepth = incomingBot ? (incomingBot.chainDepth ?? 1) + 1 : 1;
      const botMeta: BotMessageMeta = {
        botId: matched.bot.id,
        name: matched.bot.name,
        avatarColor: matched.bot.avatarColor,
        chainDepth: nextChainDepth,
      };
      const resolvedSenderName = incomingBot
        ? `AI机器人 ${incomingBot.name}`
        : triggerSenderName;

      setConvBotBusy(convId, true);
      try {
        const cleanPrompt = matched.prompt || '你好';
        const imgCmd = extractImageCommand(cleanPrompt);
        if (imgCmd) {
          if (!tk) throw new Error('未登录，无法上传生成的图片到群聊');
          const gen = await requestAiImage(matched.bot, imgCmd);
          const up = await api.uploadMedia(tk, {
            dataBase64: gen.dataBase64,
            mimeType: gen.mimeType,
            fileName: gen.fileName,
            kind: 'image',
          });
          const replyMsgId = makeClientMsgId();
          const now = Date.now();
          const content = encodeBotMessage(botMeta, '[图片]');
          const mediaMeta = {
            mimeType: up.mimeType,
            size: up.size,
            fileName: up.fileName,
          };
          const sentOk = wsClient.sendMessage({
            clientMsgId: replyMsgId,
            convId,
            convType: 'group',
            targetId: groupId,
            msgType: 'image',
            content,
            mediaId: up.mediaId,
            mediaMeta,
          });
          await localDb.insertOrUpdateMessage(
            {
              clientMsgId: replyMsgId,
              serverMsgId: null,
              convId,
              convType: 'group',
              senderId: me.id,
              targetId: groupId,
              msgType: 'image',
              content,
              mediaId: up.mediaId,
              mediaMetaJson: JSON.stringify(mediaMeta),
              status: sentOk ? 'sending' : 'failed',
              createdAt: now,
              isMine: true,
            },
            groupTitle,
            '#07C160',
            false,
          );
        } else {
          const { history, groupSystemPrompt } = await buildGroupBotContext(
            convId,
            matched.bot,
            groupInfo,
            triggerMsgId,
            resolvedSenderName,
            cleanPrompt,
          );
          const startedAt = Date.now();
          const rawReply = await requestAiChat(matched.bot, history, groupSystemPrompt);
          const escapedBotName = matched.bot.name
            .trim()
            .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const selfPrefixRe = escapedBotName
            ? new RegExp(
                `^\\s*(?:\\[(?:AI机器人\\s*)?${escapedBotName}\\]|${escapedBotName})\\s*[:：]\\s*`,
                'i',
              )
            : null;
          const reply =
            (selfPrefixRe ? rawReply.replace(selfPrefixRe, '') : rawReply).trim() ||
            rawReply;

          const parsedBubbles = splitHumanBubbles(reply, matched.bot.humanStyleEnabled);
          const bubbles = parsedBubbles.length > 0 ? parsedBubbles : [reply];

          if (matched.bot.humanStyleEnabled && Date.now() - startedAt < 650) {
            await sleep(450 + Math.random() * 350);
          }

          const baseTs = Date.now();
          let lastSentMsgId: string | null = null;
          let lastSentContent: string | null = null;
          for (let i = 0; i < bubbles.length; i++) {
            const bubble = bubbles[i];
            if (!bubble) continue;
            if (i > 0) {
              const pauseMs = Math.min(
                1700,
                Math.max(550, bubble.length * 40 + Math.random() * 350),
              );
              await sleep(pauseMs);
            }
            const replyMsgId = makeClientMsgId();
            const isLastBubble = i === bubbles.length - 1;
            const bubbleMeta: BotMessageMeta = {
              ...botMeta,
              ...(isLastBubble
                ? bubbles.length > 1
                  ? { combinedText: bubbles.join('\n') }
                  : {}
                : { partial: true }),
            };
            const content = encodeBotMessage(bubbleMeta, bubble);
            const sentOk = wsClient.sendMessage({
              clientMsgId: replyMsgId,
              convId,
              convType: 'group',
              targetId: groupId,
              msgType: 'text',
              content,
            });
            await localDb.insertOrUpdateMessage(
              {
                clientMsgId: replyMsgId,
                serverMsgId: null,
                convId,
                convType: 'group',
                senderId: me.id,
                targetId: groupId,
                msgType: 'text',
                content,
                mediaId: null,
                mediaMetaJson: null,
                status: sentOk ? 'sending' : 'failed',
                createdAt: baseTs + i,
                isMine: true,
              },
              groupTitle,
              '#07C160',
              false,
            );
            lastSentMsgId = replyMsgId;
            lastSentContent = content;
            await reloadLocalConversationsAndMessages();
          }

          if (lastSentMsgId && lastSentContent) {
            const hasLocalPeerBot = groupBots.some(
              (b) =>
                b.id !== matched.bot.id &&
                nextChainDepth <= Math.max(0, b.botToBotMaxRounds ?? 0),
            );
            if (hasLocalPeerBot) {
              const relayId = lastSentMsgId;
              const relayContent = lastSentContent;
              const relayName = matched.bot.name;
              window.setTimeout(() => {
                void runGroupBotReplyRef.current?.(
                  groupId,
                  relayId,
                  relayContent,
                  relayName,
                  me.id,
                );
              }, 450);
            }
          }

          if (isOwnerMessage && matched.bot.memoryAutoUpdate) {
            const count = (botMemoryTurnCountRef.current.get(matched.bot.id) ?? 0) + 1;
            botMemoryTurnCountRef.current.set(matched.bot.id, count);
            if (count % 8 === 0) {
              void consolidateBotMemoryForConv(matched.bot.id, convId, true).catch(
                () => {},
              );
            }
          }
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'AI 回复失败';
        const replyMsgId = makeClientMsgId();
        const content = encodeBotMessage(botMeta, `调用失败：${errMsg}`);
        const sentOk = wsClient.sendMessage({
          clientMsgId: replyMsgId,
          convId,
          convType: 'group',
          targetId: groupId,
          msgType: 'text',
          content,
        });
        await localDb.insertOrUpdateMessage(
          {
            clientMsgId: replyMsgId,
            serverMsgId: null,
            convId,
            convType: 'group',
            senderId: me.id,
            targetId: groupId,
            msgType: 'text',
            content,
            mediaId: null,
            mediaMetaJson: null,
            status: sentOk ? 'sending' : 'failed',
            createdAt: Date.now(),
            isMine: true,
          },
          groupTitle,
          '#07C160',
          false,
        );
      } finally {
        setConvBotBusy(convId, false);
        await reloadLocalConversationsAndMessages();
      }
    },
    [
      buildGroupBotContext,
      consolidateBotMemoryForConv,
      reloadLocalConversationsAndMessages,
      setConvBotBusy,
    ],
  );
  runGroupBotReplyRef.current = runGroupBotReply;

  const scheduleNextProactive = useCallback((bot: AiBotConfig) => {
    const minM = Math.max(5, Number(bot.proactiveMinMinutes) || 45);
    const maxM = Math.max(minM, Number(bot.proactiveMaxMinutes) || 150);
    const delayMins = minM + Math.random() * (maxM - minM);
    nextProactiveAtRef.current.set(bot.id, Date.now() + delayMins * 60_000);
  }, []);

  const runProactiveForBot = useCallback(
    async (bot: AiBotConfig, forceNow: boolean): Promise<boolean> => {
      const me = currentUserRef.current;
      if (!me || !bot.enabled || !bot.baseUrl.trim() || !bot.model.trim()) {
        return false;
      }
      if (proactiveBusyBotsRef.current.has(bot.id)) {
        return false;
      }
      if (
        !forceNow &&
        !isWithinActiveHours(
          new Date().getHours(),
          bot.proactiveStartHour,
          bot.proactiveEndHour,
        )
      ) {
        return false;
      }

      type ProactiveTarget =
        | { kind: 'private'; convId: string }
        | { kind: 'group'; convId: string; groupId: string; groupInfo?: GroupInfo };

      const targets: ProactiveTarget[] = [];
      if (bot.proactivePrivate || (forceNow && !bot.proactiveGroup)) {
        targets.push({ kind: 'private', convId: makeBotConvId(bot.id) });
      }
      if (bot.proactiveGroup) {
        for (const gid of bot.enabledGroupIds) {
          const gInfo = groupsRef.current.find((g) => g.id === gid);
          targets.push({
            kind: 'group',
            groupId: gid,
            convId: makeGroupConvId(gid),
            groupInfo: gInfo,
          });
        }
      }
      if (targets.length === 0) return false;

      const target = forceNow
        ? targets.find((t) => t.kind === 'private') || targets[0]
        : targets[Math.floor(Math.random() * targets.length)];

      proactiveBusyBotsRef.current.add(bot.id);
      try {
        const recent = await localDb.getMessages(target.convId, null, 12);
        const nonSystem = recent.filter((m) => m.msgType !== 'system');
        const latestMsg = nonSystem[nonSystem.length - 1];

        if (!forceNow) {
          const tail2 = nonSystem.slice(-2);
          if (
            tail2.length === 2 &&
            tail2.every((m) =>
              target.kind === 'private'
                ? !m.isMine
                : parseBotMessage(m.content).bot?.botId === bot.id,
            )
          ) {
            return false;
          }
          if (latestMsg) {
            const minIdleMins = Math.min(
              10,
              Math.max(3, Math.floor((bot.proactiveMinMinutes || 45) / 3)),
            );
            if (Date.now() - latestMsg.createdAt < minIdleMins * 60_000) {
              return false;
            }
          }
        }

        const idleMins = latestMsg
          ? Math.max(1, Math.round((Date.now() - latestMsg.createdAt) / 60_000))
          : null;
        const idleText =
          idleMins === null
            ? '之前还没有过对话'
            : idleMins < 60
            ? `距离上一条消息约 ${idleMins} 分钟`
            : `距离上一条消息约 ${Math.round(idleMins / 60)} 小时`;

        const proactiveRule = forceNow
          ? [
              `现在是 ${formatCurrentTimeLabel()}，${idleText}。`,
              '你想主动找对方搭句话：请像真人朋友在微信上突然想到一件事、关心对方近况、或延续之前话题一样自然发 1~2 句短消息（直接发消息，不要输出 [SKIP]）。',
            ].join('\n')
          : [
              `现在是 ${formatCurrentTimeLabel()}，${idleText}。`,
              '你在后台刷到手机，考虑要不要主动发条消息：要有自然由头（比如接前面的话题、根据当前时间随口一问、或符合人设的小日常），禁止机械“早安/晚安打卡”。如果觉得此刻没啥好说或没必要打扰，请只回复 [SKIP]。',
            ].join('\n');

        let rawReply = '';
        if (target.kind === 'private') {
          const history = await buildBotHistory(target.convId, bot.contextMessages);
          const extraSys = [
            `你的名字是「${bot.name}」，正在与「${me.nickname}」私聊。`,
            buildMemorySystemBlock(bot.memoryNotes),
            bot.humanStyleEnabled ? HUMAN_STYLE_PROMPT_HINT : '',
            proactiveRule,
          ]
            .filter(Boolean)
            .join('\n\n');
          const promptHistory: AiChatTurn[] =
            history.length > 0 && history[history.length - 1].role === 'user'
              ? history
              : [
                  ...history,
                  { role: 'user', content: '（系统提示：请决定是否主动发起聊天）' },
                ];
          rawReply = await requestAiChat(bot, promptHistory, extraSys);
        } else {
          const { history, groupSystemPrompt } = await buildGroupBotContext(
            target.convId,
            bot,
            target.groupInfo,
            '__proactive__',
            '系统',
            '（考虑是否在群里自然说句话）',
          );
          rawReply = await requestAiChat(
            bot,
            history,
            `${groupSystemPrompt}\n\n${proactiveRule}`,
          );
        }

        if (!forceNow && rawReply.trim().toUpperCase().includes('[SKIP]')) {
          return false;
        }
        const cleanedReply = rawReply.replace(/\[SKIP\]/gi, '').trim();
        if (!cleanedReply) return false;

        const parsedBubbles = splitHumanBubbles(cleanedReply, bot.humanStyleEnabled);
        const bubbles = parsedBubbles.length > 0 ? parsedBubbles : [cleanedReply];

        if (target.kind === 'private') {
          await localDb.upsertConversation({
            convId: target.convId,
            convType: 'direct',
            targetId: bot.id,
            title: bot.name,
            avatarColor: bot.avatarColor,
            lastMsgPreview: '',
            lastMsgTime: 0,
            unreadCount: 0,
            pinned: false,
            updatedAt: Date.now(),
          });
          setConvBotBusy(target.convId, true);
          try {
            const baseTs = Date.now();
            for (let i = 0; i < bubbles.length; i++) {
              const bubble = bubbles[i];
              if (!bubble) continue;
              if (i > 0) {
                await sleep(
                  Math.min(1600, Math.max(550, bubble.length * 40 + Math.random() * 350)),
                );
              }
              const winActive = await isAppWindowActive();
              const incrementUnread = !(
                activeConvIdRef.current === target.convId && winActive
              );
              await localDb.insertOrUpdateMessage(
                {
                  clientMsgId: makeClientMsgId(),
                  serverMsgId: null,
                  convId: target.convId,
                  convType: 'direct',
                  senderId: bot.id,
                  targetId: me.id,
                  msgType: 'text',
                  content: bubble,
                  mediaId: null,
                  mediaMetaJson: null,
                  status: 'sent',
                  createdAt: baseTs + i,
                  isMine: false,
                },
                bot.name,
                bot.avatarColor,
                incrementUnread,
              );
              await reloadLocalConversationsAndMessages();
            }
            void notifyIncomingMessage({
              isDifferentConv: activeConvIdRef.current !== target.convId,
            });
          } finally {
            setConvBotBusy(target.convId, false);
          }
        } else {
          const groupTitle = target.groupInfo?.name || '群聊';
          const baseTs = Date.now();
          for (let i = 0; i < bubbles.length; i++) {
            const bubble = bubbles[i];
            if (!bubble) continue;
            if (i > 0) {
              await sleep(
                Math.min(1600, Math.max(550, bubble.length * 40 + Math.random() * 350)),
              );
            }
            const replyMsgId = makeClientMsgId();
            const isLastBubble = i === bubbles.length - 1;
            const meta: BotMessageMeta = {
              botId: bot.id,
              name: bot.name,
              avatarColor: bot.avatarColor,
              chainDepth: 1,
              ...(isLastBubble
                ? bubbles.length > 1
                  ? { combinedText: bubbles.join('\n') }
                  : {}
                : { partial: true }),
            };
            const content = encodeBotMessage(meta, bubble);
            const sentOk = wsClient.sendMessage({
              clientMsgId: replyMsgId,
              convId: target.convId,
              convType: 'group',
              targetId: target.groupId,
              msgType: 'text',
              content,
            });
            await localDb.insertOrUpdateMessage(
              {
                clientMsgId: replyMsgId,
                serverMsgId: null,
                convId: target.convId,
                convType: 'group',
                senderId: me.id,
                targetId: target.groupId,
                msgType: 'text',
                content,
                mediaId: null,
                mediaMetaJson: null,
                status: sentOk ? 'sending' : 'failed',
                createdAt: baseTs + i,
                isMine: true,
              },
              groupTitle,
              '#07C160',
              false,
            );
            await reloadLocalConversationsAndMessages();
          }
        }

        return true;
      } catch (err) {
        if (forceNow) {
          showToast(err instanceof Error ? err.message : '主动发送测试失败');
        }
        return false;
      } finally {
        proactiveBusyBotsRef.current.delete(bot.id);
        scheduleNextProactive(bot);
      }
    },
    [
      buildBotHistory,
      buildGroupBotContext,
      reloadLocalConversationsAndMessages,
      scheduleNextProactive,
      setConvBotBusy,
      showToast,
    ],
  );

  const triggerProactiveNow = useCallback(
    async (botId: string): Promise<boolean> => {
      const bot = aiBotsRef.current.find((b) => b.id === botId);
      if (!bot) {
        showToast('未找到该机器人，请先保存设置');
        return false;
      }
      return runProactiveForBot(bot, true);
    },
    [runProactiveForBot, showToast],
  );

  useEffect(() => {
    if (!currentUser?.id) return;
    const timer = window.setInterval(() => {
      if (!currentUserRef.current) return;
      const now = Date.now();
      for (const bot of aiBotsRef.current) {
        if (!bot.enabled || !bot.proactiveEnabled) continue;
        const due = nextProactiveAtRef.current.get(bot.id);
        if (due === undefined) {
          scheduleNextProactive(bot);
          continue;
        }
        if (now >= due) {
          void runProactiveForBot(bot, false);
        }
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [currentUser?.id, runProactiveForBot, scheduleNextProactive]);

  const triggerSync = useCallback(async () => {
    const tk = tokenRef.current;
    const me = currentUserRef.current;
    if (!tk || !me) return;

    await syncEngine.pullAndAck({
      token: tk,
      currentUserId: me.id,
      currentUserNickname: me.nickname,
      activeConvId: activeConvIdRef.current,
      getContactMap: () => new Map(friendsRef.current.map((f) => [f.id, f])),
      getGroupMap: () => new Map(groupsRef.current.map((g) => [g.id, g])),
      isConvMuted: (convId) => mutedConvIdsRef.current.has(convId),
      isWindowActive: isAppWindowActive,
      onRefreshNeeded: async (opts) => {
        if (opts?.reloadDirectory) {
          await refreshDirectory();
        } else {
          await reloadLocalConversationsAndMessages();
        }
      },
      onPeerReadReceipt: async () => {
        await reloadLocalConversationsAndMessages();
      },
      onConvMessageArrived: (convId) => {
        clearTypingForConv(convId);
      },
      onGroupTextMessageArrived: (grpMsg) => {
        const grp = groupsRef.current.find((g) => g.id === grpMsg.targetId);
        const friend = friendsRef.current.find((f) => f.id === grpMsg.senderId);
        const member = grp?.members.find((m) => m.userId === grpMsg.senderId);
        const senderName =
          (friend ? getFriendDisplayName(friend) : undefined) ||
          member?.nickname ||
          '群成员';
        void runGroupBotReply(
          grpMsg.targetId,
          grpMsg.clientMsgId,
          grpMsg.content,
          senderName,
          grpMsg.senderId,
        );
      },
      onIncomingDirectMessage: (convId, senderId, createdAt) => {
        wsClient.sendMarkRead(convId, senderId, createdAt);
      },
      onNewMessagesBatch: (items) => {
        if (items.length === 0) return;
        const last = items[items.length - 1];
        void notifyIncomingMessage({
          isDifferentConv: last.convId !== activeConvIdRef.current,
        });
      },
      onNewFriendRequest: () => {
        void notifyIncomingMessage({ isDifferentConv: true });
      },
      onMomentUpdated: () => {
        setMomentRefreshTick((t) => t + 1);
        if (activeTabRef.current !== 'moments') {
          setHasMomentUpdates(true);
        }
      },
    });
  }, [refreshDirectory, reloadLocalConversationsAndMessages]);

  const bootstrapSession = useCallback(
    async (tk: string, user: UserProfile) => {
      await localDb.openUserDb(user.id);
      const loadedBots = loadAiBots(user.id);
      aiBotsRef.current = loadedBots;
      setAiBots(loadedBots);
      try {
        await refreshDirectory();
      } catch {
        // Offline startup fallback: show cached SQLite conversations/contacts immediately
        const [cachedContacts, cachedGroups] = await Promise.all([
          localDb.listContacts().catch(() => []),
          localDb.listGroups().catch(() => []),
        ]);
        if (cachedContacts.length > 0) {
          setFriends(
            cachedContacts.map((c) => ({
              id: c.userId,
              username: c.username,
              wechatId: c.wechatId,
              nickname: c.nickname,
              remark: c.remark ?? null,
              avatarColor: c.avatarColor,
              avatarMediaId: c.avatarMediaId ?? null,
              signature: c.signature,
              createdAt: c.createdAt,
            })),
          );
        }
        await localDb.upsertConversation({
          convId: makeFileHelperConvId(user.id),
          convType: 'direct',
          targetId: user.id,
          title: FILE_HELPER_TITLE,
          avatarColor: '#10B981',
          lastMsgPreview: '',
          lastMsgTime: 0,
          unreadCount: 0,
          pinned: false,
          updatedAt: 1,
        });
        if (cachedGroups.length > 0) {
          setGroups(
            cachedGroups.map((g) => ({
              id: g.groupId,
              name: g.name,
              ownerId: g.ownerId,
              members: JSON.parse(g.membersJson || '[]'),
              createdAt: g.updatedAt,
              updatedAt: g.updatedAt,
            })),
          );
        }
        for (const bot of loadedBots) {
          if (!bot.enabled) continue;
          await localDb.upsertConversation({
            convId: makeBotConvId(bot.id),
            convType: 'direct',
            targetId: bot.id,
            title: bot.name,
            avatarColor: bot.avatarColor,
            lastMsgPreview: '',
            lastMsgTime: 0,
            unreadCount: 0,
            pinned: false,
            updatedAt: 2,
          });
        }
        await reloadLocalConversationsAndMessages();
      }
      wsClient.setListeners({
        onStatusChange: (status) => {
          setConnectionStatus(status);
          if (status === 'connected') {
            void refreshDirectory().catch(() => {});
            void triggerSync();
          } else if (status === 'disconnected') {
            setOnlineUserIds(new Set());
            setTypingConvIds(new Set());
          }
        },
        onSyncNotify: () => {
          void triggerSync();
        },
        onPresenceSnapshot: (ids) => {
          setOnlineUserIds(new Set(ids));
        },
        onPresenceUpdate: ({ userId, online }) => {
          setOnlineUserIds((prev) => {
            const next = new Set(prev);
            if (online) next.add(userId);
            else next.delete(userId);
            return next;
          });
        },
        onTyping: ({ convId, isTyping }) => {
          if (!isTyping) {
            clearTypingForConv(convId);
            return;
          }
          const prevTimer = typingTimersRef.current.get(convId);
          if (prevTimer !== undefined) {
            window.clearTimeout(prevTimer);
          }
          setTypingConvIds((prev) => {
            if (prev.has(convId)) return prev;
            const next = new Set(prev);
            next.add(convId);
            return next;
          });
          const tid = window.setTimeout(() => {
            clearTypingForConv(convId);
          }, 4500);
          typingTimersRef.current.set(convId, tid);
        },
        onMessageAck: async (ack) => {
          await localDb.updateMessageAck(
            ack.clientMsgId,
            ack.serverMsgId,
            ack.status,
            ack.createdAt,
          );
          await reloadLocalConversationsAndMessages();
        },
        onRecallAck: async (ack) => {
          await localDb.recallMessage(
            ack.clientMsgId,
            ack.serverMsgId,
            '你撤回了一条消息',
          );
          const pendingDraft = pendingRecallDraftsRef.current.get(ack.clientMsgId);
          if (pendingDraft) {
            pendingRecallDraftsRef.current.delete(ack.clientMsgId);
            setRecalledDrafts((prev) => ({ ...prev, [ack.clientMsgId]: pendingDraft }));
          }
          await reloadLocalConversationsAndMessages();
        },
        onError: async (err) => {
          if (err.clientMsgId) {
            if (err.code.startsWith('RECALL_')) {
              pendingRecallDraftsRef.current.delete(err.clientMsgId);
            } else {
              await localDb.updateMessageAck(err.clientMsgId, null, 'failed', null);
              await reloadLocalConversationsAndMessages();
            }
          }
          showToast(err.message);
        },
      });
      wsClient.connect(tk);
      void triggerSync().catch(() => {});
    },
    [refreshDirectory, reloadLocalConversationsAndMessages, showToast, triggerSync],
  );

  // Restore persisted session on mount
  useEffect(() => {
    if (token && currentUser) {
      api
        .getMe(token)
        .then((res) => {
          setCurrentUser(res.user);
          localStorage.setItem(AUTH_TOKEN_KEY, token);
          localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
          return bootstrapSession(token, res.user);
        })
        .catch((err) => {
          if (err instanceof ApiError && err.status === 401) {
            localStorage.removeItem(AUTH_TOKEN_KEY);
            localStorage.removeItem(AUTH_USER_KEY);
            sessionStorage.removeItem(LEGACY_SESSION_TOKEN_KEY);
            sessionStorage.removeItem(LEGACY_SESSION_USER_KEY);
            setToken(null);
            setCurrentUser(null);
          } else {
            // Keep persisted credentials on transient network/server errors
            void bootstrapSession(token, currentUser);
          }
        });
    }
    return () => {
      wsClient.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loginWithAuthResult = useCallback(
    async (tk: string, user: UserProfile) => {
      localStorage.setItem(AUTH_TOKEN_KEY, tk);
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
      tokenRef.current = tk;
      currentUserRef.current = user;
      setToken(tk);
      setCurrentUser(user);
      setActiveConvId(null);
      setMessages([]);
      await bootstrapSession(tk, user);
    },
    [bootstrapSession],
  );

  const logout = useCallback(async () => {
    wsClient.disconnect();
    await localDb.closeUserDb();
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    sessionStorage.removeItem(LEGACY_SESSION_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_SESSION_USER_KEY);
    setToken(null);
    setCurrentUser(null);
    setConversations([]);
    setActiveConvId(null);
    setMessages([]);
    setFriends([]);
    setFriendRequests([]);
    setGroups([]);
    setStorageStats(null);
    pendingRecallDraftsRef.current.clear();
    setRecalledDrafts({});
    setOnlineUserIds(new Set());
    for (const tid of typingTimersRef.current.values()) {
      window.clearTimeout(tid);
    }
    typingTimersRef.current.clear();
    setTypingConvIds(new Set());
    aiBotsRef.current = [];
    setAiBots([]);
    setBotBusyConvIds(new Set());
    setAiSettingsOpen(false);
    setAiSettingsBotId(null);
    processedBotTriggerIdsRef.current.clear();
    nextProactiveAtRef.current.clear();
    proactiveBusyBotsRef.current.clear();
    botMemoryTurnCountRef.current.clear();
    memoryUpdatingBotsRef.current.clear();
  }, []);

  const selectConversation = useCallback(
    async (convId: string) => {
      setActiveConvId(convId);
      activeConvIdRef.current = convId;
      await localDb.clearUnread(convId);
      const msgs = await localDb.getMessages(convId, null, 200);
      setMessages(msgs);
      const convs = await localDb.listConversations();
      setConversations(convs);

      const conv = convs.find((c) => c.convId === convId);
      if (
        conv &&
        conv.convType === 'direct' &&
        !isBotConv(convId) &&
        !isFileHelperConv(convId, currentUserRef.current?.id || '') &&
        msgs.length > 0
      ) {
        const latestIncoming = [...msgs].reverse().find((m) => !m.isMine);
        if (latestIncoming) {
          wsClient.sendMarkRead(convId, conv.targetId, latestIncoming.createdAt);
        }
      }
      await refreshStorageStats();
    },
    [refreshStorageStats],
  );

  const openDirectChat = useCallback(
    async (friend: UserProfile) => {
      const me = currentUserRef.current;
      if (!me) return;
      const convId = makeDirectConvId(me.id, friend.id);
      await localDb.upsertConversation({
        convId,
        convType: 'direct',
        targetId: friend.id,
        title: getFriendDisplayName(friend),
        avatarColor: friend.avatarColor,
        lastMsgPreview: '',
        lastMsgTime: 0,
        unreadCount: 0,
        pinned: false,
        updatedAt: Date.now(),
      });
      setActiveTab('chats');
      await selectConversation(convId);
    },
    [selectConversation],
  );

  const openGroupChat = useCallback(
    async (group: GroupInfo) => {
      const convId = makeGroupConvId(group.id);
      await localDb.upsertConversation({
        convId,
        convType: 'group',
        targetId: group.id,
        title: group.name,
        avatarColor: '#07C160',
        lastMsgPreview: '',
        lastMsgTime: 0,
        unreadCount: 0,
        pinned: false,
        updatedAt: Date.now(),
      });
      setActiveTab('chats');
      await selectConversation(convId);
    },
    [selectConversation],
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.convId === activeConvId) ?? null,
    [conversations, activeConvId],
  );

  const sendTextMessage = useCallback(
    async (content: string) => {
      const me = currentUserRef.current;
      const conv = activeConversation;
      if (!me || !conv) return;
      const trimmed = content.trim();
      if (!trimmed) return;

      const clientMsgId = makeClientMsgId();
      const now = Date.now();

      if (isBotConv(conv.convId)) {
        const botId = extractBotId(conv.convId);
        const bot = aiBotsRef.current.find((b) => b.id === botId);
        await localDb.insertOrUpdateMessage(
          {
            clientMsgId,
            serverMsgId: null,
            convId: conv.convId,
            convType: 'direct',
            senderId: me.id,
            targetId: conv.targetId,
            msgType: 'text',
            content: trimmed,
            mediaId: null,
            mediaMetaJson: null,
            status: 'sent',
            createdAt: now,
            isMine: true,
          },
          conv.title,
          conv.avatarColor,
          false,
        );
        await reloadLocalConversationsAndMessages();
        if (!bot) {
          showToast('该 AI 机器人未配置或已被删除');
          return;
        }
        const { body } = parseQuotedMessage(trimmed);
        void runPrivateBotReply(bot, body, false);
        return;
      }

      const sentOk = wsClient.sendMessage({
        clientMsgId,
        convId: conv.convId,
        convType: conv.convType,
        targetId: conv.targetId,
        msgType: 'text',
        content: trimmed,
      });

      await localDb.insertOrUpdateMessage(
        {
          clientMsgId,
          serverMsgId: null,
          convId: conv.convId,
          convType: conv.convType,
          senderId: me.id,
          targetId: conv.targetId,
          msgType: 'text',
          content: trimmed,
          mediaId: null,
          mediaMetaJson: null,
          status: sentOk ? 'sending' : 'failed',
          createdAt: now,
          isMine: true,
        },
        conv.title,
        conv.avatarColor,
        false,
      );

      if (!sentOk) {
        showToast('网络未连接，消息发送失败，可点击重发');
      }
      await reloadLocalConversationsAndMessages();

      if (conv.convType === 'group') {
        void runGroupBotReply(conv.targetId, clientMsgId, trimmed, me.nickname, me.id);
      }
    },
    [
      activeConversation,
      reloadLocalConversationsAndMessages,
      runGroupBotReply,
      runPrivateBotReply,
      showToast,
    ],
  );

  const sendImageMessage = useCallback(
    async (file: File) => {
      const me = currentUserRef.current;
      const tk = tokenRef.current;
      const conv = activeConversation;
      if (!me || !tk || !conv) return;

      if (!file.type.startsWith('image/')) {
        showToast('请选择图片文件（PNG / JPG / GIF / WEBP）');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        showToast('图片不能超过 10MB');
        return;
      }

      const dataUrl = await blobToBase64(file);
      const uploaded = await api.uploadMedia(tk, {
        dataBase64: dataUrl,
        mimeType: file.type,
        fileName: file.name || 'image.png',
        kind: 'image',
      });

      const clientMsgId = makeClientMsgId();
      const now = Date.now();
      const mediaMeta = {
        mimeType: uploaded.mimeType,
        size: uploaded.size,
        fileName: uploaded.fileName,
      };

      const sentOk = wsClient.sendMessage({
        clientMsgId,
        convId: conv.convId,
        convType: conv.convType,
        targetId: conv.targetId,
        msgType: 'image',
        content: '[图片]',
        mediaId: uploaded.mediaId,
        mediaMeta,
      });

      await localDb.insertOrUpdateMessage(
        {
          clientMsgId,
          serverMsgId: null,
          convId: conv.convId,
          convType: conv.convType,
          senderId: me.id,
          targetId: conv.targetId,
          msgType: 'image',
          content: '[图片]',
          mediaId: uploaded.mediaId,
          mediaMetaJson: JSON.stringify(mediaMeta),
          status: sentOk ? 'sending' : 'failed',
          createdAt: now,
          isMine: true,
        },
        conv.title,
        conv.avatarColor,
        false,
      );

      if (!sentOk) {
        showToast('网络未连接，图片发送失败，可点击重发');
      }
      await reloadLocalConversationsAndMessages();
    },
    [activeConversation, reloadLocalConversationsAndMessages, showToast],
  );

  const sendExistingImageMessage = useCallback(
    async (
      mediaId: string,
      meta: { mimeType: string; size: number; fileName?: string },
    ) => {
      const me = currentUserRef.current;
      const conv = activeConversation;
      if (!me || !conv) return;

      const clientMsgId = makeClientMsgId();
      const now = Date.now();
      const sentOk = wsClient.sendMessage({
        clientMsgId,
        convId: conv.convId,
        convType: conv.convType,
        targetId: conv.targetId,
        msgType: 'image',
        content: '[图片]',
        mediaId,
        mediaMeta: meta,
      });

      await localDb.insertOrUpdateMessage(
        {
          clientMsgId,
          serverMsgId: null,
          convId: conv.convId,
          convType: conv.convType,
          senderId: me.id,
          targetId: conv.targetId,
          msgType: 'image',
          content: '[图片]',
          mediaId,
          mediaMetaJson: JSON.stringify(meta),
          status: sentOk ? 'sending' : 'failed',
          createdAt: now,
          isMine: true,
        },
        conv.title,
        conv.avatarColor,
        false,
      );

      if (!sentOk) {
        showToast('网络未连接，表情包发送失败，可点击重发');
      }
      await reloadLocalConversationsAndMessages();
    },
    [activeConversation, reloadLocalConversationsAndMessages, showToast],
  );

  const sendVoiceMessage = useCallback(
    async (blob: Blob, durationSec: number) => {
      const me = currentUserRef.current;
      const tk = tokenRef.current;
      const conv = activeConversation;
      if (!me || !tk || !conv) return;

      const safeDuration = Math.max(1, Math.min(60, Math.round(durationSec)));
      const dataUrl = await blobToBase64(blob);
      const uploaded = await api.uploadMedia(tk, {
        dataBase64: dataUrl,
        mimeType: blob.type || 'audio/webm',
        fileName: `voice_${Date.now()}.webm`,
        kind: 'voice',
      });

      const clientMsgId = makeClientMsgId();
      const now = Date.now();
      const mediaMeta = {
        mimeType: uploaded.mimeType,
        size: uploaded.size,
        fileName: uploaded.fileName,
        durationSec: safeDuration,
      };
      const content = `[语音] ${safeDuration}"`;

      const sentOk = wsClient.sendMessage({
        clientMsgId,
        convId: conv.convId,
        convType: conv.convType,
        targetId: conv.targetId,
        msgType: 'voice',
        content,
        mediaId: uploaded.mediaId,
        mediaMeta,
      });

      await localDb.insertOrUpdateMessage(
        {
          clientMsgId,
          serverMsgId: null,
          convId: conv.convId,
          convType: conv.convType,
          senderId: me.id,
          targetId: conv.targetId,
          msgType: 'voice',
          content,
          mediaId: uploaded.mediaId,
          mediaMetaJson: JSON.stringify(mediaMeta),
          status: sentOk ? 'sending' : 'failed',
          createdAt: now,
          isMine: true,
        },
        conv.title,
        conv.avatarColor,
        false,
      );

      if (!sentOk) {
        showToast('网络未连接，语音发送失败，可点击重发');
      }
      await reloadLocalConversationsAndMessages();
    },
    [activeConversation, reloadLocalConversationsAndMessages, showToast],
  );

  const sendFileMessage = useCallback(
    async (file: File) => {
      const me = currentUserRef.current;
      const tk = tokenRef.current;
      const conv = activeConversation;
      if (!me || !tk || !conv) return;

      if (file.size === 0 || file.size > 25 * 1024 * 1024) {
        showToast('文件大小需在 1B 到 25MB 之间');
        return;
      }

      const dataUrl = await blobToBase64(file);
      const uploaded = await api.uploadMedia(tk, {
        dataBase64: dataUrl,
        mimeType: file.type || 'application/octet-stream',
        fileName: file.name || 'file.bin',
        kind: 'file',
      });

      const clientMsgId = makeClientMsgId();
      const now = Date.now();
      const mediaMeta = {
        mimeType: uploaded.mimeType,
        size: uploaded.size,
        fileName: uploaded.fileName,
      };
      const content = uploaded.fileName;

      const sentOk = wsClient.sendMessage({
        clientMsgId,
        convId: conv.convId,
        convType: conv.convType,
        targetId: conv.targetId,
        msgType: 'file',
        content,
        mediaId: uploaded.mediaId,
        mediaMeta,
      });

      await localDb.insertOrUpdateMessage(
        {
          clientMsgId,
          serverMsgId: null,
          convId: conv.convId,
          convType: conv.convType,
          senderId: me.id,
          targetId: conv.targetId,
          msgType: 'file',
          content,
          mediaId: uploaded.mediaId,
          mediaMetaJson: JSON.stringify(mediaMeta),
          status: sentOk ? 'sending' : 'failed',
          createdAt: now,
          isMine: true,
        },
        conv.title,
        conv.avatarColor,
        false,
      );

      if (!sentOk) {
        showToast('网络未连接，文件发送失败，可点击重发');
      }
      await reloadLocalConversationsAndMessages();
    },
    [activeConversation, reloadLocalConversationsAndMessages, showToast],
  );

  const retryFailedMessage = useCallback(
    async (msg: LocalMessage) => {
      const sentOk = wsClient.sendMessage({
        clientMsgId: msg.clientMsgId,
        convId: msg.convId,
        convType: msg.convType,
        targetId: msg.targetId,
        msgType: msg.msgType,
        content: msg.content,
        mediaId: msg.mediaId ?? undefined,
        mediaMeta: msg.mediaMetaJson ? JSON.parse(msg.mediaMetaJson) : undefined,
      });
      await localDb.updateMessageAck(
        msg.clientMsgId,
        null,
        sentOk ? 'sending' : 'failed',
        Date.now(),
      );
      if (!sentOk) {
        showToast('仍未连接服务端，请检查网络');
      }
      await reloadLocalConversationsAndMessages();
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const respondFriendRequest = useCallback(
    async (reqId: string, action: 'accept' | 'reject') => {
      const tk = tokenRef.current;
      if (!tk) return;
      await api.respondFriendRequest(tk, reqId, action);
      await refreshDirectory();
      showToast(action === 'accept' ? '已同意好友申请' : '已拒绝好友申请');
    },
    [refreshDirectory, showToast],
  );

  const updateCurrentUser = useCallback((user: UserProfile) => {
    setCurrentUser(user);
    currentUserRef.current = user;
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  }, []);

  const totalUnread = useMemo(
    () =>
      conversations.reduce(
        (sum, c) => sum + (c.muted ? 0 : c.unreadCount || 0),
        0,
      ),
    [conversations],
  );

  const pendingRequestCount = useMemo(
    () =>
      friendRequests.filter(
        (r) => r.status === 'pending' && r.toUserId === currentUser?.id,
      ).length,
    [friendRequests, currentUser?.id],
  );

  useEffect(() => {
    syncTrayUnreadState(currentUser ? totalUnread + pendingRequestCount : 0);
  }, [currentUser, totalUnread, pendingRequestCount]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen('tray-activated', () => {
      void localDb.listConversations().then((convs) => {
        const latestUnread = convs
          .filter((c) => c.unreadCount > 0)
          .sort((a, b) => b.lastMsgTime - a.lastMsgTime)[0];
        if (latestUnread) {
          setActiveTab('chats');
          void selectConversation(latestUnread.convId);
        }
      });
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [selectConversation]);

  useEffect(() => {
    const handleReturnToForeground = () => {
      if (document.visibilityState === 'hidden') return;
      const curConvId = activeConvIdRef.current;
      if (!curConvId || !currentUserRef.current) return;
      void isAppWindowActive().then(async (active) => {
        if (!active) return;
        const convs = await localDb.listConversations();
        const cur = convs.find((c) => c.convId === curConvId);
        if (cur && cur.unreadCount > 0) {
          await localDb.clearUnread(curConvId);
          const refreshed = await localDb.listConversations();
          setConversations(refreshed);
          if (
            cur.convType === 'direct' &&
            !isFileHelperConv(curConvId, currentUserRef.current?.id || '')
          ) {
            const msgs = await localDb.getMessages(curConvId, null, 50);
            const latestIncoming = [...msgs].reverse().find((m) => !m.isMine);
            if (latestIncoming) {
              wsClient.sendMarkRead(curConvId, cur.targetId, latestIncoming.createdAt);
            }
          }
          await refreshStorageStats();
        }
      });
    };

    window.addEventListener('focus', handleReturnToForeground);
    document.addEventListener('visibilitychange', handleReturnToForeground);
    return () => {
      window.removeEventListener('focus', handleReturnToForeground);
      document.removeEventListener('visibilitychange', handleReturnToForeground);
    };
  }, [refreshStorageStats]);

  const clearMomentUpdates = useCallback(() => {
    setHasMomentUpdates(false);
  }, []);

  const clearRecalledDraft = useCallback((clientMsgId: string) => {
    setRecalledDrafts((prev) => {
      if (!(clientMsgId in prev)) return prev;
      const next = { ...prev };
      delete next[clientMsgId];
      return next;
    });
  }, []);

  const recallMessage = useCallback(
    async (msg: LocalMessage) => {
      if (!msg.isMine || msg.msgType === 'system' || msg.status === 'failed' || msg.status === 'sending') {
        return;
      }
      if (Date.now() - msg.createdAt > MESSAGE_RECALL_WINDOW_MS) {
        showToast('发送超过 2 分钟的消息无法撤回');
        return;
      }

      if (msg.msgType === 'text') {
        const { quote, body } = parseQuotedMessage(msg.content);
        if (!parseStickerMessage(body) && body.trim()) {
          pendingRecallDraftsRef.current.set(msg.clientMsgId, { text: body, quote });
        }
      }

      const sentOk = wsClient.sendRecallMessage({
        clientMsgId: msg.clientMsgId,
        serverMsgId: msg.serverMsgId,
        convId: msg.convId,
        convType: msg.convType,
        targetId: msg.targetId,
      });
      if (!sentOk) {
        pendingRecallDraftsRef.current.delete(msg.clientMsgId);
        showToast('网络未连接，撤回失败');
      }
    },
    [showToast],
  );

  const deleteLocalMessage = useCallback(
    async (clientMsgId: string) => {
      await localDb.deleteMessage(clientMsgId);
      await reloadLocalConversationsAndMessages();
      showToast('消息已删除');
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const deleteLocalMessages = useCallback(
    async (clientMsgIds: string[]) => {
      if (clientMsgIds.length === 0) return;
      await localDb.deleteMessages(clientMsgIds);
      await reloadLocalConversationsAndMessages();
      showToast(`已删除 ${clientMsgIds.length} 条消息`);
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const forwardMessages = useCallback(
    async (
      targets: ForwardTarget[],
      msgs: LocalMessage[],
      mode: 'single' | 'merged',
      sourceTitle: string,
    ) => {
      const me = currentUserRef.current;
      if (!me || targets.length === 0 || msgs.length === 0) return;

      const sorted = [...msgs]
        .filter((m) => m.msgType !== 'system')
        .sort((a, b) => a.createdAt - b.createdAt);
      if (sorted.length === 0) return;

      const senderMap = new Map<string, string>();
      senderMap.set(me.id, me.nickname);
      for (const f of friendsRef.current) {
        senderMap.set(f.id, getFriendDisplayName(f));
      }
      for (const g of groupsRef.current) {
        for (const m of g.members) {
          if (!senderMap.has(m.userId)) senderMap.set(m.userId, m.nickname);
        }
      }

      if (mode === 'merged') {
        const items: ForwardedMessageItem[] = sorted.map((m) => {
          let parsedMeta: ForwardedMessageItem['mediaMeta'] = undefined;
          if (m.mediaMetaJson) {
            try {
              parsedMeta = JSON.parse(m.mediaMetaJson) as ForwardedMessageItem['mediaMeta'];
            } catch {
              parsedMeta = undefined;
            }
          }
          const cleanContent =
            m.msgType === 'text' ? parseQuotedMessage(m.content).body : m.content;
          return {
            sender: m.isMine ? me.nickname : senderMap.get(m.senderId) || '好友',
            msgType: m.msgType as ForwardedMessageItem['msgType'],
            content: cleanContent,
            mediaId: m.mediaId ?? null,
            mediaMeta: parsedMeta,
            createdAt: m.createdAt,
          };
        });
        const bundleText = encodeForwardedBundle({ title: sourceTitle, items });

        for (const target of targets) {
          const clientMsgId = makeClientMsgId();
          const now = Date.now();
          const sentOk = wsClient.sendMessage({
            clientMsgId,
            convId: target.convId,
            convType: target.convType,
            targetId: target.targetId,
            msgType: 'text',
            content: bundleText,
          });
          await localDb.insertOrUpdateMessage(
            {
              clientMsgId,
              serverMsgId: null,
              convId: target.convId,
              convType: target.convType,
              senderId: me.id,
              targetId: target.targetId,
              msgType: 'text',
              content: bundleText,
              mediaId: null,
              mediaMetaJson: null,
              status: sentOk ? 'sending' : 'failed',
              createdAt: now,
              isMine: true,
            },
            target.title,
            target.avatarColor,
            false,
          );
        }
      } else {
        for (const target of targets) {
          for (const m of sorted) {
            const clientMsgId = makeClientMsgId();
            const now = Date.now();
            const cleanContent =
              m.msgType === 'text' ? parseQuotedMessage(m.content).body : m.content;
            const parsedMeta = m.mediaMetaJson
              ? (JSON.parse(m.mediaMetaJson) as {
                  mimeType: string;
                  size: number;
                  fileName?: string;
                  durationSec?: number;
                })
              : undefined;
            const sentOk = wsClient.sendMessage({
              clientMsgId,
              convId: target.convId,
              convType: target.convType,
              targetId: target.targetId,
              msgType: m.msgType,
              content: cleanContent,
              mediaId: m.mediaId ?? undefined,
              mediaMeta: parsedMeta,
            });
            await localDb.insertOrUpdateMessage(
              {
                clientMsgId,
                serverMsgId: null,
                convId: target.convId,
                convType: target.convType,
                senderId: me.id,
                targetId: target.targetId,
                msgType: m.msgType,
                content: cleanContent,
                mediaId: m.mediaId ?? null,
                mediaMetaJson: m.mediaMetaJson ?? null,
                status: sentOk ? 'sending' : 'failed',
                createdAt: now,
                isMine: true,
              },
              target.title,
              target.avatarColor,
              false,
            );
          }
        }
      }

      await reloadLocalConversationsAndMessages();
      showToast(
        targets.length > 1
          ? `已转发至 ${targets.length} 个会话`
          : `已转发至 ${targets[0].title}`,
      );
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const sendTypingStatus = useCallback(
    (convId: string, targetId: string, isTyping: boolean) => {
      const me = currentUserRef.current;
      if (!me || targetId === me.id) return;
      wsClient.sendTyping(convId, targetId, isTyping);
    },
    [],
  );

  const togglePinConversation = useCallback(
    async (convId: string, pinned: boolean) => {
      await localDb.setConversationPinned(convId, pinned);
      await reloadLocalConversationsAndMessages();
      showToast(pinned ? '已置顶会话' : '已取消置顶');
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const toggleMuteConversation = useCallback(
    async (convId: string, muted: boolean) => {
      await localDb.setConversationMuted(convId, muted);
      await reloadLocalConversationsAndMessages();
      showToast(muted ? '已开启消息免打扰' : '已恢复消息提醒');
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const markConversationRead = useCallback(
    async (convId: string) => {
      await localDb.clearUnread(convId);
      await reloadLocalConversationsAndMessages();
    },
    [reloadLocalConversationsAndMessages],
  );

  const deleteConversation = useCallback(
    async (convId: string) => {
      const me = currentUserRef.current;
      if (me && isFileHelperConv(convId, me.id)) {
        showToast('文件传输助手不支持删除');
        return;
      }
      await localDb.deleteConversation(convId);
      if (activeConvIdRef.current === convId) {
        setActiveConvId(null);
        activeConvIdRef.current = null;
        setMessages([]);
      }
      await reloadLocalConversationsAndMessages();
      showToast('已删除会话');
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const updateFriendRemark = useCallback(
    async (friendId: string, remark: string) => {
      const tk = tokenRef.current;
      if (!tk) return;
      await api.updateFriendRemark(tk, friendId, remark);
      await refreshDirectory();
      showToast('备注已保存');
    },
    [refreshDirectory, showToast],
  );

  const deleteFriend = useCallback(
    async (friendId: string) => {
      const tk = tokenRef.current;
      const me = currentUserRef.current;
      if (!tk || !me) return;
      await api.deleteFriend(tk, friendId);
      const dmConvId = makeDirectConvId(me.id, friendId);
      await localDb.deleteConversation(dmConvId);
      if (activeConvIdRef.current === dmConvId) {
        setActiveConvId(null);
        activeConvIdRef.current = null;
        setMessages([]);
      }
      await refreshDirectory();
      showToast('已删除好友');
    },
    [refreshDirectory, showToast],
  );

  const openFileHelper = useCallback(async () => {
    const me = currentUserRef.current;
    if (!me) return;
    const convId = makeFileHelperConvId(me.id);
    await localDb.upsertConversation({
      convId,
      convType: 'direct',
      targetId: me.id,
      title: FILE_HELPER_TITLE,
      avatarColor: '#10B981',
      lastMsgPreview: '',
      lastMsgTime: 0,
      unreadCount: 0,
      pinned: false,
      updatedAt: Date.now(),
    });
    setActiveTab('chats');
    await selectConversation(convId);
  }, [selectConversation]);

  const openAiSettings = useCallback((botId?: string | null) => {
    setAiSettingsBotId(botId ?? null);
    setAiSettingsOpen(true);
  }, []);

  const closeAiSettings = useCallback(() => {
    setAiSettingsOpen(false);
    setAiSettingsBotId(null);
  }, []);

  const saveAiBot = useCallback(
    async (bot: AiBotConfig) => {
      const me = currentUserRef.current;
      if (!me) return;
      const prev = aiBotsRef.current;
      const idx = prev.findIndex((b) => b.id === bot.id);
      const next =
        idx >= 0 ? prev.map((b, i) => (i === idx ? bot : b)) : [...prev, bot];
      aiBotsRef.current = next;
      setAiBots(next);
      saveAiBots(me.id, next);

      if (bot.enabled) {
        await localDb.upsertConversation({
          convId: makeBotConvId(bot.id),
          convType: 'direct',
          targetId: bot.id,
          title: bot.name,
          avatarColor: bot.avatarColor,
          lastMsgPreview: '',
          lastMsgTime: 0,
          unreadCount: 0,
          pinned: false,
          updatedAt: Date.now(),
        });
      }
      if (bot.enabled && bot.proactiveEnabled) {
        scheduleNextProactive(bot);
      } else {
        nextProactiveAtRef.current.delete(bot.id);
      }
      await reloadLocalConversationsAndMessages();
    },
    [reloadLocalConversationsAndMessages, scheduleNextProactive],
  );

  const deleteAiBot = useCallback(
    async (botId: string) => {
      const me = currentUserRef.current;
      if (!me) return;
      const next = aiBotsRef.current.filter((b) => b.id !== botId);
      aiBotsRef.current = next;
      setAiBots(next);
      saveAiBots(me.id, next);
      nextProactiveAtRef.current.delete(botId);

      const convId = makeBotConvId(botId);
      await localDb.deleteConversation(convId);
      if (activeConvIdRef.current === convId) {
        setActiveConvId(null);
        activeConvIdRef.current = null;
        setMessages([]);
      }
      await reloadLocalConversationsAndMessages();
      showToast('已删除 AI 机器人');
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const toggleBotInGroup = useCallback(
    async (botId: string, groupId: string, enabled: boolean) => {
      const target = aiBotsRef.current.find((b) => b.id === botId);
      if (!target) return;
      const groupSet = new Set(target.enabledGroupIds);
      if (enabled) groupSet.add(groupId);
      else groupSet.delete(groupId);
      await saveAiBot({ ...target, enabledGroupIds: Array.from(groupSet) });
      showToast(
        enabled ? `已将「${target.name}」接入本群` : `已从本群移除「${target.name}」`,
      );
    },
    [saveAiBot, showToast],
  );

  const setBotGroupReplyMode = useCallback(
    async (botId: string, mode: GroupReplyMode) => {
      const target = aiBotsRef.current.find((b) => b.id === botId);
      if (!target) return;
      await saveAiBot({ ...target, groupReplyMode: mode });
      showToast(
        mode === 'auto'
          ? `「${target.name}」已切换为群内自动回复`
          : `「${target.name}」已切换为仅 @ 时回复`,
      );
    },
    [saveAiBot, showToast],
  );

  const openBotChat = useCallback(
    async (botId: string) => {
      const bot = aiBotsRef.current.find((b) => b.id === botId);
      if (!bot) return;
      const convId = makeBotConvId(bot.id);
      await localDb.upsertConversation({
        convId,
        convType: 'direct',
        targetId: bot.id,
        title: bot.name,
        avatarColor: bot.avatarColor,
        lastMsgPreview: '',
        lastMsgTime: 0,
        unreadCount: 0,
        pinned: false,
        updatedAt: Date.now(),
      });
      setActiveTab('chats');
      await selectConversation(convId);
    },
    [selectConversation],
  );

  const clearBotChatHistory = useCallback(
    async (botId: string) => {
      const bot = aiBotsRef.current.find((b) => b.id === botId);
      const convId = makeBotConvId(botId);
      await localDb.deleteConversation(convId);
      if (bot && bot.enabled) {
        await localDb.upsertConversation({
          convId,
          convType: 'direct',
          targetId: bot.id,
          title: bot.name,
          avatarColor: bot.avatarColor,
          lastMsgPreview: '',
          lastMsgTime: 0,
          unreadCount: 0,
          pinned: false,
          updatedAt: Date.now(),
        });
      }
      await reloadLocalConversationsAndMessages();
      showToast('已清空 AI 对话记录');
    },
    [reloadLocalConversationsAndMessages, showToast],
  );

  const sendBotImageMessage = useCallback(
    async (prompt: string) => {
      const me = currentUserRef.current;
      const conv = activeConversation;
      const trimmed = prompt.trim();
      if (!me || !conv || !trimmed || !isBotConv(conv.convId)) return;
      const botId = extractBotId(conv.convId);
      const bot = aiBotsRef.current.find((b) => b.id === botId);
      if (!bot) {
        showToast('该 AI 机器人未配置或已被删除');
        return;
      }
      await localDb.insertOrUpdateMessage(
        {
          clientMsgId: makeClientMsgId(),
          serverMsgId: null,
          convId: conv.convId,
          convType: 'direct',
          senderId: me.id,
          targetId: conv.targetId,
          msgType: 'text',
          content: `/画 ${trimmed}`,
          mediaId: null,
          mediaMetaJson: null,
          status: 'sent',
          createdAt: Date.now(),
          isMine: true,
        },
        conv.title,
        conv.avatarColor,
        false,
      );
      await reloadLocalConversationsAndMessages();
      void runPrivateBotReply(bot, trimmed, true);
    },
    [activeConversation, reloadLocalConversationsAndMessages, runPrivateBotReply, showToast],
  );

  const value: AppContextValue = {
    token,
    currentUser,
    connectionStatus,
    activeTab,
    setActiveTab,
    conversations,
    activeConvId,
    activeConversation,
    messages,
    friends,
    friendRequests,
    groups,
    storageStats,
    totalUnread,
    pendingRequestCount,
    hasMomentUpdates,
    momentRefreshTick,
    clearMomentUpdates,
    toast,
    showToast,
    loginWithAuthResult,
    logout,
    selectConversation,
    openDirectChat,
    openGroupChat,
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
    togglePinConversation,
    toggleMuteConversation,
    markConversationRead,
    deleteConversation,
    updateFriendRemark,
    deleteFriend,
    openFileHelper,
    aiBots,
    botBusyConvIds,
    aiSettingsOpen,
    aiSettingsBotId,
    openAiSettings,
    closeAiSettings,
    saveAiBot,
    deleteAiBot,
    toggleBotInGroup,
    setBotGroupReplyMode,
    openBotChat,
    clearBotChatHistory,
    sendBotImageMessage,
    triggerProactiveNow,
    consolidateBotMemoryNow,
    refreshDirectory,
    refreshStorageStats,
    respondFriendRequest,
    updateCurrentUser,
    triggerSync,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
