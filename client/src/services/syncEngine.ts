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
import { api } from './api.ts';
import { localDb } from './localDb.ts';

export interface SyncContext {
  token: string;
  currentUserId: string;
  activeConvId: string | null;
  getContactMap: () => Map<string, UserProfile>;
  getGroupMap: () => Map<string, GroupInfo>;
  onRefreshNeeded: (opts?: { reloadDirectory?: boolean }) => Promise<void> | void;
  onPeerReadReceipt?: (convId: string, upToTs: number) => void;
  onIncomingDirectMessage?: (convId: string, senderId: string, createdAt: number) => void;
  onMomentUpdated?: () => void;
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

              if (p.convType === 'direct') {
                const peerId = isMine ? p.targetId : p.senderId;
                const peer = contacts.get(peerId);
                if (peer) {
                  title = peer.nickname;
                  avatarColor = peer.avatarColor;
                } else {
                  needReloadDirectory = true;
                }
              } else {
                const grp = groups.get(p.targetId);
                if (grp) {
                  title = grp.name;
                  avatarColor = '#07C160';
                } else {
                  needReloadDirectory = true;
                }
              }

              const incrementUnread =
                !isMine && !isSystem && ctx.activeConvId !== p.convId;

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

              if (!isMine && !isSystem && p.convType === 'direct' && ctx.activeConvId === p.convId) {
                ctx.onIncomingDirectMessage?.(p.convId, p.senderId, p.createdAt);
              }
            } else if (evt.eventType === 'read_receipt') {
              const p = evt.payload as ReadReceiptPayload;
              await localDb.markPeerMessagesRead(p.convId, p.upToTs);
              ctx.onPeerReadReceipt?.(p.convId, p.upToTs);
            } else if (evt.eventType === 'friend_request') {
              const _p = evt.payload as FriendRequestEventPayload;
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
    } finally {
      this.running = false;
    }
  }
}

export const syncEngine = new SyncEngine();
