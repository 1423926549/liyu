import { invoke } from '@tauri-apps/api/core';

export interface LocalConversation {
  convId: string;
  convType: 'direct' | 'group';
  targetId: string;
  title: string;
  avatarColor: string;
  lastMsgPreview: string;
  lastMsgTime: number;
  unreadCount: number;
  pinned: boolean;
  muted?: boolean;
  hasMention?: boolean;
  updatedAt: number;
}

export interface LocalMessage {
  localId?: number | null;
  clientMsgId: string;
  serverMsgId?: string | null;
  convId: string;
  convType: 'direct' | 'group';
  senderId: string;
  targetId: string;
  msgType: 'text' | 'image' | 'voice' | 'file' | 'system';
  content: string;
  mediaId?: string | null;
  mediaMetaJson?: string | null;
  status: 'sending' | 'sent' | 'read' | 'failed';
  createdAt: number;
  isMine: boolean;
}

export interface LocalContact {
  userId: string;
  username: string;
  wechatId: string;
  nickname: string;
  remark?: string | null;
  avatarColor: string;
  avatarMediaId?: string | null;
  signature: string;
  createdAt: number;
}

export interface AppSettings {
  chatDataDir: string;
  fileStorageDir: string;
}

export interface LocalGroup {
  groupId: string;
  name: string;
  ownerId: string;
  membersJson: string;
  updatedAt: number;
}

export interface StorageStats {
  dbPath: string;
  fileSizeBytes: number;
  messageCount: number;
  conversationCount: number;
  contactCount: number;
  syncKey: number;
}

export interface SearchMessageHit {
  convId: string;
  convTitle: string;
  clientMsgId: string;
  content: string;
  createdAt: number;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// Browser fallback store (used only when running pure Vite web preview without Tauri)
interface BrowserUserStore {
  syncKey: number;
  conversations: Record<string, LocalConversation>;
  messages: LocalMessage[];
  contacts: LocalContact[];
  groups: LocalGroup[];
}

let activeBrowserUserId: string | null = null;

function browserKey(userId: string): string {
  return `weflow_browser_localdb_${userId}`;
}

function readBrowserStore(): BrowserUserStore {
  if (!activeBrowserUserId) {
    return { syncKey: 0, conversations: {}, messages: [], contacts: [], groups: [] };
  }
  try {
    const raw = localStorage.getItem(browserKey(activeBrowserUserId));
    if (raw) return JSON.parse(raw) as BrowserUserStore;
  } catch {
    // ignore
  }
  return { syncKey: 0, conversations: {}, messages: [], contacts: [], groups: [] };
}

function writeBrowserStore(store: BrowserUserStore): void {
  if (!activeBrowserUserId) return;
  localStorage.setItem(browserKey(activeBrowserUserId), JSON.stringify(store));
}

export const localDb = {
  async openUserDb(userId: string): Promise<string> {
    if (isTauriRuntime()) {
      return invoke<string>('open_user_db', { userId });
    }
    activeBrowserUserId = userId;
    return `browser-localStorage://${browserKey(userId)}`;
  },

  async closeUserDb(): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('close_user_db');
    }
    activeBrowserUserId = null;
  },

  async getSyncKey(): Promise<number> {
    if (isTauriRuntime()) {
      return invoke<number>('get_sync_key');
    }
    return readBrowserStore().syncKey;
  },

  async setSyncKey(syncKey: number): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('set_sync_key', { syncKey });
    }
    const store = readBrowserStore();
    store.syncKey = syncKey;
    writeBrowserStore(store);
  },

  async upsertConversation(conv: LocalConversation): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('upsert_conversation', { conv });
    }
    const store = readBrowserStore();
    const prev = store.conversations[conv.convId];
    if (!prev) {
      store.conversations[conv.convId] = conv;
    } else {
      store.conversations[conv.convId] = {
        ...prev,
        title: conv.title,
        avatarColor: conv.avatarColor,
        lastMsgPreview:
          conv.lastMsgTime >= prev.lastMsgTime && conv.lastMsgPreview
            ? conv.lastMsgPreview
            : prev.lastMsgPreview,
        lastMsgTime: Math.max(prev.lastMsgTime, conv.lastMsgTime),
        pinned: prev.pinned,
        muted: prev.muted ?? false,
        hasMention: prev.hasMention ?? false,
        updatedAt: Math.max(prev.updatedAt, conv.updatedAt),
      };
    }
    writeBrowserStore(store);
  },

  async listConversations(): Promise<LocalConversation[]> {
    if (isTauriRuntime()) {
      return invoke<LocalConversation[]>('list_conversations');
    }
    const convs = Object.values(readBrowserStore().conversations);
    return convs.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (b.lastMsgTime !== a.lastMsgTime) return b.lastMsgTime - a.lastMsgTime;
      return b.updatedAt - a.updatedAt;
    });
  },

  async clearUnread(convId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('clear_unread', { convId });
    }
    const store = readBrowserStore();
    if (store.conversations[convId]) {
      store.conversations[convId].unreadCount = 0;
      store.conversations[convId].hasMention = false;
      writeBrowserStore(store);
    }
  },

  async setConversationPinned(convId: string, pinned: boolean): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('set_conversation_pinned', { convId, pinned });
    }
    const store = readBrowserStore();
    if (store.conversations[convId]) {
      store.conversations[convId].pinned = pinned;
      writeBrowserStore(store);
    }
  },

  async setConversationMuted(convId: string, muted: boolean): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('set_conversation_muted', { convId, muted });
    }
    const store = readBrowserStore();
    if (store.conversations[convId]) {
      store.conversations[convId].muted = muted;
      writeBrowserStore(store);
    }
  },

  async setConversationMention(convId: string, hasMention: boolean): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('set_conversation_mention', { convId, hasMention });
    }
    const store = readBrowserStore();
    if (store.conversations[convId]) {
      store.conversations[convId].hasMention = hasMention;
      writeBrowserStore(store);
    }
  },

  async deleteConversation(convId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('delete_conversation', { convId });
    }
    const store = readBrowserStore();
    delete store.conversations[convId];
    store.messages = store.messages.filter((m) => m.convId !== convId);
    writeBrowserStore(store);
  },

  async insertOrUpdateMessage(
    msg: LocalMessage,
    convTitle?: string,
    convAvatarColor?: string,
    incrementUnread = false,
  ): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('insert_or_update_message', {
        msg,
        convTitle: convTitle ?? null,
        convAvatarColor: convAvatarColor ?? null,
        incrementUnread,
      });
    }
    const store = readBrowserStore();
    const idx = store.messages.findIndex((m) => m.clientMsgId === msg.clientMsgId);
    const insertedNew = idx === -1;
    if (insertedNew) {
      store.messages.push({ ...msg, localId: store.messages.length + 1 });
    } else {
      const existing = store.messages[idx];
      store.messages[idx] = {
        ...existing,
        serverMsgId: msg.serverMsgId ?? existing.serverMsgId,
        status: existing.status === 'read' ? 'read' : msg.status,
        createdAt: msg.createdAt,
      };
    }

    const preview =
      msg.msgType === 'image'
        ? '[图片]'
        : msg.msgType === 'voice'
        ? '[语音]'
        : msg.msgType === 'file'
        ? `[文件] ${msg.content}`
        : msg.content;
    const prevConv = store.conversations[msg.convId];
    const convTarget =
      msg.convType === 'direct' && !msg.isMine ? msg.senderId : msg.targetId;
    store.conversations[msg.convId] = {
      convId: msg.convId,
      convType: msg.convType,
      targetId: convTarget,
      title: prevConv?.title || convTitle || msg.targetId,
      avatarColor: prevConv?.avatarColor || convAvatarColor || '#07C160',
      lastMsgPreview:
        !prevConv || msg.createdAt >= prevConv.lastMsgTime ? preview : prevConv.lastMsgPreview,
      lastMsgTime: Math.max(prevConv?.lastMsgTime ?? 0, msg.createdAt),
      unreadCount: (prevConv?.unreadCount ?? 0) + (insertedNew && incrementUnread ? 1 : 0),
      pinned: prevConv?.pinned ?? false,
      updatedAt: Math.max(prevConv?.updatedAt ?? 0, msg.createdAt),
    };
    writeBrowserStore(store);
    return insertedNew;
  },

  async getMessages(
    convId: string,
    beforeTs?: number | null,
    limit = 100,
  ): Promise<LocalMessage[]> {
    if (isTauriRuntime()) {
      return invoke<LocalMessage[]>('get_messages', {
        convId,
        beforeTs: beforeTs ?? null,
        limit,
      });
    }
    const list = readBrowserStore()
      .messages.filter((m) => m.convId === convId && (beforeTs ? m.createdAt < beforeTs : true))
      .sort((a, b) => a.createdAt - b.createdAt);
    return list.slice(-limit);
  },

  async updateMessageAck(
    clientMsgId: string,
    serverMsgId: string | null,
    status: 'sending' | 'sent' | 'read' | 'failed',
    createdAt?: number | null,
  ): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('update_message_ack', {
        clientMsgId,
        serverMsgId,
        status,
        createdAt: createdAt ?? null,
      });
    }
    const store = readBrowserStore();
    const target = store.messages.find((m) => m.clientMsgId === clientMsgId);
    if (target) {
      if (serverMsgId) target.serverMsgId = serverMsgId;
      if (target.status !== 'read') target.status = status;
      if (createdAt) target.createdAt = createdAt;
      writeBrowserStore(store);
    }
  },

  async markPeerMessagesRead(convId: string, upToTs: number): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('mark_peer_messages_read', { convId, upToTs });
    }
    const store = readBrowserStore();
    for (const m of store.messages) {
      if (m.convId === convId && m.isMine && m.createdAt <= upToTs && m.status === 'sent') {
        m.status = 'read';
      }
    }
    writeBrowserStore(store);
  },

  async deleteMessage(clientMsgId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('delete_message', { clientMsgId });
    }
    await this.deleteMessages([clientMsgId]);
  },

  async deleteMessages(clientMsgIds: string[]): Promise<void> {
    if (clientMsgIds.length === 0) return;
    if (isTauriRuntime()) {
      return invoke('delete_messages', { clientMsgIds });
    }
    const store = readBrowserStore();
    const idSet = new Set(clientMsgIds);
    const affectedConvIds = new Set<string>();
    for (const m of store.messages) {
      if (idSet.has(m.clientMsgId)) affectedConvIds.add(m.convId);
    }
    store.messages = store.messages.filter((m) => !idSet.has(m.clientMsgId));
    for (const convId of affectedConvIds) {
      if (!store.conversations[convId]) continue;
      const remaining = store.messages
        .filter((m) => m.convId === convId)
        .sort((a, b) => a.createdAt - b.createdAt);
      const last = remaining[remaining.length - 1];
      store.conversations[convId].lastMsgPreview = last
        ? last.msgType === 'image'
          ? '[图片]'
          : last.msgType === 'voice'
          ? '[语音]'
          : last.msgType === 'file'
          ? `[文件] ${last.content}`
          : last.content
        : '';
      store.conversations[convId].lastMsgTime = last ? last.createdAt : 0;
    }
    writeBrowserStore(store);
  },

  async recallMessage(
    clientMsgId: string,
    serverMsgId: string | null | undefined,
    noticeText: string,
  ): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('recall_message', {
        clientMsgId,
        serverMsgId: serverMsgId ?? null,
        noticeText,
      });
    }
    const store = readBrowserStore();
    const target = store.messages.find(
      (m) => m.clientMsgId === clientMsgId || (serverMsgId && m.serverMsgId === serverMsgId),
    );
    if (!target) return false;
    target.msgType = 'system';
    target.content = noticeText;
    target.mediaId = null;
    target.mediaMetaJson = null;
    target.status = 'sent';

    const conv = store.conversations[target.convId];
    if (conv) {
      const remaining = store.messages
        .filter((m) => m.convId === target.convId)
        .sort((a, b) => a.createdAt - b.createdAt);
      const last = remaining[remaining.length - 1];
      conv.lastMsgPreview = last
        ? last.msgType === 'image'
          ? '[图片]'
          : last.msgType === 'voice'
          ? '[语音]'
          : last.msgType === 'file'
          ? `[文件] ${last.content}`
          : last.content
        : '';
      conv.lastMsgTime = last ? last.createdAt : 0;
    }
    writeBrowserStore(store);
    return true;
  },

  async replaceContacts(contacts: LocalContact[]): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('replace_contacts', { contacts });
    }
    const store = readBrowserStore();
    store.contacts = contacts;
    writeBrowserStore(store);
  },

  async listContacts(): Promise<LocalContact[]> {
    if (isTauriRuntime()) {
      return invoke<LocalContact[]>('list_contacts');
    }
    return readBrowserStore().contacts;
  },

  async replaceGroups(groups: LocalGroup[]): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('replace_groups', { groups });
    }
    const store = readBrowserStore();
    store.groups = groups;
    writeBrowserStore(store);
  },

  async listGroups(): Promise<LocalGroup[]> {
    if (isTauriRuntime()) {
      return invoke<LocalGroup[]>('list_groups');
    }
    return readBrowserStore().groups;
  },

  async searchMessages(query: string, limit = 30): Promise<SearchMessageHit[]> {
    if (isTauriRuntime()) {
      return invoke<SearchMessageHit[]>('search_messages', { query, limit });
    }
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const store = readBrowserStore();
    return store.messages
      .filter((m) => m.msgType === 'text' && m.content.toLowerCase().includes(q))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((m) => ({
        convId: m.convId,
        convTitle: store.conversations[m.convId]?.title || m.convId,
        clientMsgId: m.clientMsgId,
        content: m.content,
        createdAt: m.createdAt,
      }));
  },

  async getStorageStats(): Promise<StorageStats> {
    if (isTauriRuntime()) {
      return invoke<StorageStats>('get_storage_stats');
    }
    const store = readBrowserStore();
    const raw = JSON.stringify(store);
    return {
      dbPath: activeBrowserUserId ? `browser-localStorage://${browserKey(activeBrowserUserId)}` : 'N/A',
      fileSizeBytes: new Blob([raw]).size,
      messageCount: store.messages.length,
      conversationCount: Object.keys(store.conversations).length,
      contactCount: store.contacts.length,
      syncKey: store.syncKey,
    };
  },

  async getAppSettings(): Promise<AppSettings> {
    if (isTauriRuntime()) {
      return invoke<AppSettings>('get_app_settings');
    }
    const raw = localStorage.getItem('liyu_browser_app_settings');
    if (raw) {
      try {
        return JSON.parse(raw) as AppSettings;
      } catch {
        // ignore
      }
    }
    return {
      chatDataDir: '浏览器本地存储 (LocalStorage)',
      fileStorageDir: '浏览器默认下载目录',
    };
  },

  async updateAppSettings(
    chatDataDir: string,
    fileStorageDir: string,
    currentUserId?: string | null,
  ): Promise<AppSettings> {
    if (isTauriRuntime()) {
      return invoke<AppSettings>('update_app_settings', {
        chatDataDir,
        fileStorageDir,
        currentUserId: currentUserId ?? null,
      });
    }
    const next: AppSettings = { chatDataDir, fileStorageDir };
    localStorage.setItem('liyu_browser_app_settings', JSON.stringify(next));
    return next;
  },

  async resetAppSettings(currentUserId?: string | null): Promise<AppSettings> {
    if (isTauriRuntime()) {
      return invoke<AppSettings>('reset_app_settings', {
        currentUserId: currentUserId ?? null,
      });
    }
    const defaults: AppSettings = {
      chatDataDir: '浏览器本地存储 (LocalStorage)',
      fileStorageDir: '浏览器默认下载目录',
    };
    localStorage.setItem('liyu_browser_app_settings', JSON.stringify(defaults));
    return defaults;
  },

  async openDirectory(dirPath: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('open_directory', { dirPath });
    }
    throw new Error('仅桌面客户端支持直接打开本地文件夹');
  },

  async saveFileToStorage(fileName: string, dataBase64: string): Promise<string> {
    if (isTauriRuntime()) {
      return invoke<string>('save_file_to_storage', { fileName, dataBase64 });
    }
    throw new Error('Not in Tauri runtime');
  },

  async checkFileExists(filePath: string): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('check_file_exists', { filePath });
    }
    return false;
  },

  async openFile(filePath: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('open_file', { filePath });
    }
    throw new Error('仅桌面客户端支持直接打开本地文件');
  },

  async revealFileInFolder(filePath: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke('reveal_file_in_folder', { filePath });
    }
    throw new Error('仅桌面客户端支持打开所在文件夹');
  },
};
