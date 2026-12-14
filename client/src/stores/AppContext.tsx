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
  FriendRequest,
  GroupInfo,
  UserProfile,
} from '../../../shared/protocol.ts';
import {
  FILE_HELPER_TITLE,
  MESSAGE_RECALL_WINDOW_MS,
  isFileHelperConv,
  makeDirectConvId,
  makeFileHelperConvId,
  makeGroupConvId,
} from '../../../shared/protocol.ts';
import { listen } from '@tauri-apps/api/event';
import {
  encodeForwardedBundle,
  parseQuotedMessage,
  parseStickerMessage,
  type ForwardedMessageItem,
  type QuotedMessageRef,
} from '../data/stickers.ts';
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

  const tokenRef = useRef<string | null>(token);
  const currentUserRef = useRef<UserProfile | null>(currentUser);
  const activeConvIdRef = useRef<string | null>(activeConvId);
  const activeTabRef = useRef<NavTab>(activeTab);
  const friendsRef = useRef<UserProfile[]>(friends);
  const groupsRef = useRef<GroupInfo[]>(groups);
  const mutedConvIdsRef = useRef<Set<string>>(new Set());
  const typingTimersRef = useRef<Map<string, number>>(new Map());
  const toastTimerRef = useRef<number | null>(null);
  const pendingRecallDraftsRef = useRef<Map<string, RecalledDraft>>(new Map());

  tokenRef.current = token;
  currentUserRef.current = currentUser;
  activeConvIdRef.current = activeConvId;
  activeTabRef.current = activeTab;
  friendsRef.current = friends;
  groupsRef.current = groups;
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
    },
    [activeConversation, reloadLocalConversationsAndMessages, showToast],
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
