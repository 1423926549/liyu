import type {
  ChatMessagePayload,
  FriendAcceptedEventPayload,
  FriendRequestEventPayload,
  GroupInfo,
  GroupUpdatedEventPayload,
  MessageRecalledPayload,
  ReadReceiptPayload,
  UserProfile,
} from '../../../shared/protocol.ts';
import { FILE_HELPER_TITLE, isFileHelperConv, makeGroupConvId } from '../../../shared/protocol.ts';
import { formatMessagePreview, parseBotMessage, parseQuotedMessage } from '../data/stickers.ts';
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
  currentUserNickname: string;
  activeConvId: string | null;
  getContactMap: () => Map<string, UserProfile>;
  getGroupMap: () => Map<string, GroupInfo>;
  isConvMuted?: (convId: string) => boolean;
  isWindowActive?: () => Promise<boolean>;
  onRefreshNeeded: (opts?: { reloadDirectory?: boolean }) => Promise<void> | void;
  onPeerReadReceipt?: (convId: string, upToTs: number) => void;
  onIncomingDirectMessage?: (convId: string, senderId: string, createdAt: number) => void;
  onConvMessageArrived?: (convId: string) => void;
  onGroupTextMessageArrived?: (msg: ChatMessagePayload) => void;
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
      const incomingNotices: Array<NewMessageNotice & { clientMsgId: string }> = [];
      const recalledClientIds = new Set<string>();
      const groupTextTriggers: ChatMessagePayload[] = [];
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
                if (isFileHelperConv(p.convId, ctx.currentUserId)) {
                  title = FILE_HELPER_TITLE;
                  avatarColor = '#10B981';
                  senderName = FILE_HELPER_TITLE;
                } else {
                  const peerId = isMine ? p.targetId : p.senderId;
                  const peer = contacts.get(peerId);
                  if (peer) {
                    const display = peer.remark?.trim() || peer.nickname;
                    title = display;
                    avatarColor = peer.avatarColor;
                    senderName = display;
                  } else {
                    needReloadDirectory = true;
                  }
                }
              } else {
                const grp = groups.get(p.targetId);
                if (grp) {
                  title = grp.name;
                  avatarColor = '#07C160';
                  const member = grp.members.find((m) => m.userId === p.senderId);
                  const peer = contacts.get(p.senderId);
                  senderName =
                    peer?.remark?.trim() || member?.nickname || peer?.nickname || '群成员';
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
                ctx.onConvMessageArrived?.(p.convId);
                if (p.convType === 'group' && p.msgType === 'text') {
                  const { bot, body: unbotted } = parseBotMessage(p.content);
                  if (!isViewingConv) {
                    const { body } = parseQuotedMessage(unbotted);
                    const nick = ctx.currentUserNickname.trim();
                    if (
                      body.includes('@所有人') ||
                      (nick && (body.includes(`@${nick}`) || body.includes(`@${nick} `)))
                    ) {
                      await localDb.setConversationMention(p.convId, true);
                    }
                  }
                  if ((!bot || !bot.partial) && Date.now() - p.createdAt < 120_000) {
                    groupTextTriggers.push(p);
                  }
                }
                if (!ctx.isConvMuted?.(p.convId)) {
                  incomingNotices.push({
                    clientMsgId: p.clientMsgId,
                    convId: p.convId,
                    convType: p.convType,
                    title,
                    senderName,
                    preview: formatMessageNoticePreview(p),
                  });
                }
                if (
                  p.convType === 'direct' &&
                  isViewingConv &&
                  !isFileHelperConv(p.convId, ctx.currentUserId)
                ) {
                  ctx.onIncomingDirectMessage?.(p.convId, p.senderId, p.createdAt);
                }
              }
            } else if (evt.eventType === 'message_recalled') {
              const p = evt.payload as MessageRecalledPayload;
              const isMine = p.senderId === ctx.currentUserId;
              let noticeText = '你撤回了一条消息';
              if (!isMine) {
                const peer = contacts.get(p.senderId);
                let displayName = peer?.remark?.trim() || peer?.nickname;
                if (!displayName && p.convType === 'group') {
                  displayName = groups
                    .get(p.targetId)
                    ?.members.find((m) => m.userId === p.senderId)?.nickname;
                }
                noticeText = `${displayName || p.senderNickname || '对方'} 撤回了一条消息`;
              }
              await localDb.recallMessage(p.clientMsgId, p.serverMsgId, noticeText);
              recalledClientIds.add(p.clientMsgId);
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
            } else if (evt.eventType === 'friend_removed') {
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
      const activeNotices: NewMessageNotice[] = incomingNotices
        .filter((n) => !recalledClientIds.has(n.clientMsgId))
        .map(({ clientMsgId: _cid, ...rest }) => rest);
      if (activeNotices.length > 0) {
        ctx.onNewMessagesBatch?.(activeNotices);
      }
      for (const reqInfo of incomingFriendRequests) {
        ctx.onNewFriendRequest?.(reqInfo);
      }
      for (const grpMsg of groupTextTriggers) {
        if (!recalledClientIds.has(grpMsg.clientMsgId)) {
          ctx.onGroupTextMessageArrived?.(grpMsg);
        }
      }
    } finally {
      this.running = false;
    }
  }
}

export const syncEngine = new SyncEngine();
