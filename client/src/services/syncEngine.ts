import type {
  ChatMessagePayload,
  FriendAcceptedEventPayload,
  FriendRequestEventPayload,
  GroupInfo,
  GroupUpdatedEventPayload,
  ReadReceiptPayload,
  UserProfile,
} from '../../../shared/protocol.ts';
import { makeGroupConvId } from '../../../shared/protocol.ts';
import { formatMessagePreview } from '../data/stickers.ts';
import { api } from './api.ts';
import { localDb } from './localDb.ts';

export interface NewMessageNotice {
  convId: string;
  convType: 'direct' | 'group';
  title: string;
  senderName: string;
  preview: string;
}

export interface SyncContext {
  token: string;
  currentUserId: string;
  activeConvId: string | null;
  getContactMap: () => Map<string, UserProfile>;
  getGroupMap: () => Map<string, GroupInfo>;
  isWindowActive?: () => Promise<boolean>;
  onRefreshNeeded: (opts?: { reloadDirectory?: boolean }) => Promise<void> | void;
  onPeerReadReceipt?: (convId: string, upToTs: number) => void;
  onIncomingDirectMessage?: (convId: string, senderId: string, createdAt: number) => void;
  onNewMessagesBatch?: (items: NewMessageNotice[]) => void;
  onNewFriendRequest?: (info: { fromNickname: string; greeting: string }) => void;
  onMomentUpdated?: () => void;
}

function formatMessageNoticePreview(p: ChatMessagePayload): string {
  if (p.msgType === 'image') return '[图片]';
  if (p.msgType === 'voice') return '[语音]';
  if (p.msgType === 'file') {
    return `[文件] ${p.mediaMeta?.fileName || '附件'}`;
  }
  return formatMessagePreview(p.content || '[新消息]');
}

class SyncEngine {
  private running = false;
  private rerunRequested = false;

  async pullAndAck(ctx: SyncContext): Promise<void> {
    if (this.running) {
      this.rerunRequested = true;
      return;
    }

    this.running = true;
    try {
      let needReloadDirectory = false;
      let hasChanges = false;
      const incomingNotices: NewMessageNotice[] = [];
      const incomingFriendRequests: Array<{ fromNickname: string; greeting: string }> = [];
      const windowActive = ctx.isWindowActive ? await ctx.isWindowActive() : true;

      do {
        this.rerunRequested = false;
        let hasMore = true;

        while (hasMore) {
          const since = await localDb.getSyncKey();
          const res = await api.syncPull(ctx.token, since, 100);
          hasMore = res.hasMore;

          if (res.events.length === 0) {
            break;
          }

          hasChanges = true;
          const contacts = ctx.getContactMap();
          const groups = ctx.getGroupMap();

          for (const evt of res.events) {
            if (evt.eventType === 'chat_message') {
              const p = evt.payload as ChatMessagePayload;
              const isMine = p.senderId === ctx.currentUserId;
              const isSystem = p.msgType === 'system';

              let title = p.targetId;
              let avatarColor = '#07C160';
              let senderName = '好友';

              if (p.convType === 'direct') {
                const peerId = isMine ? p.targetId : p.senderId;
                const peer = contacts.get(peerId);
                if (peer) {
                  title = peer.nickname;
                  avatarColor = peer.avatarColor;
                  senderName = peer.nickname;
                } else {
                  needReloadDirectory = true;
                }
              } else {
                const grp = groups.get(p.targetId);
                if (grp) {
                  title = grp.name;
                  avatarColor = '#07C160';
                  const member = grp.members.find((m) => m.userId === p.senderId);
                  senderName = member?.nickname || contacts.get(p.senderId)?.nickname || '群成员';
                } else {
                  needReloadDirectory = true;
                }
              }

              const isViewingConv = ctx.activeConvId === p.convId && windowActive;
              const incrementUnread = !isMine && !isSystem && !isViewingConv;

              await localDb.insertOrUpdateMessage(
                {
                  clientMsgId: p.clientMsgId,
                  serverMsgId: p.serverMsgId,
                  convId: p.convId,
                  convType: p.convType,
                  senderId: p.senderId,
                  targetId: p.targetId,
                  msgType: p.msgType,
                  content: p.content,
                  mediaId: p.mediaId ?? null,
                  mediaMetaJson: p.mediaMeta ? JSON.stringify(p.mediaMeta) : null,
                  status: 'sent',
                  createdAt: p.createdAt,
                  isMine,
                },
                title,
                avatarColor,
                incrementUnread,
              );

              if (!isMine && !isSystem) {
                incomingNotices.push({
                  convId: p.convId,
                  convType: p.convType,
                  title,
                  senderName,
                  preview: formatMessageNoticePreview(p),
                });
                if (p.convType === 'direct' && isViewingConv) {
                  ctx.onIncomingDirectMessage?.(p.convId, p.senderId, p.createdAt);
                }
              }
            } else if (evt.eventType === 'read_receipt') {
              const p = evt.payload as ReadReceiptPayload;
              await localDb.markPeerMessagesRead(p.convId, p.upToTs);
              ctx.onPeerReadReceipt?.(p.convId, p.upToTs);
            } else if (evt.eventType === 'friend_request') {
              const p = evt.payload as FriendRequestEventPayload;
              if (p.request?.toUserId === ctx.currentUserId) {
                incomingFriendRequests.push({
                  fromNickname: p.request.fromUser?.nickname || '新朋友',
                  greeting: p.request.greeting || '',
                });
              }
              needReloadDirectory = true;
            } else if (evt.eventType === 'friend_accepted') {
              const _p = evt.payload as FriendAcceptedEventPayload;
              needReloadDirectory = true;
            } else if (evt.eventType === 'group_updated') {
              const p = evt.payload as GroupUpdatedEventPayload;
              await localDb.upsertConversation({
                convId: makeGroupConvId(p.group.id),
                convType: 'group',
                targetId: p.group.id,
                title: p.group.name,
                avatarColor: '#07C160',
                lastMsgPreview: p.systemTip || '',
                lastMsgTime: p.group.updatedAt,
                unreadCount: 0,
                pinned: false,
                updatedAt: p.group.updatedAt,
              });
              needReloadDirectory = true;
            } else if (evt.eventType === 'moment_updated') {
              ctx.onMomentUpdated?.();
            }
          }

          if (res.latestSeq > since) {
            await localDb.setSyncKey(res.latestSeq);
            await api.syncAck(ctx.token, res.latestSeq);
          }
        }
      } while (this.rerunRequested);

      if (hasChanges || needReloadDirectory) {
        await ctx.onRefreshNeeded({ reloadDirectory: needReloadDirectory });
      }
      if (incomingNotices.length > 0) {
        ctx.onNewMessagesBatch?.(incomingNotices);
      }
      for (const reqInfo of incomingFriendRequests) {
        ctx.onNewFriendRequest?.(reqInfo);
      }
    } finally {
      this.running = false;
    }
  }
}

export const syncEngine = new SyncEngine();
