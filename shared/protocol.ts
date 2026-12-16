export type ConversationType = 'direct' | 'group';

export type MessageType = 'text' | 'image' | 'voice' | 'file' | 'system';

export type MessageStatus = 'sending' | 'sent' | 'read' | 'failed';

export const MESSAGE_RECALL_WINDOW_MS = 2 * 60 * 1000;

export type SyncEventType =
  | 'chat_message'
  | 'message_recalled'
  | 'read_receipt'
  | 'friend_request'
  | 'friend_accepted'
  | 'friend_removed'
  | 'group_updated'
  | 'moment_updated';

export interface UserProfile {
  id: string;
  username: string;
  wechatId: string;
  nickname: string;
  remark?: string | null;
  avatarColor: string;
  avatarMediaId?: string | null;
  handleUpdatedAt?: number | null;
  signature: string;
  createdAt: number;
}

export interface FriendRequest {
  id: string;
  fromUserId: string;
  toUserId: string;
  greeting: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: number;
  updatedAt: number;
  fromUser?: UserProfile;
  toUser?: UserProfile;
}

export interface GroupMemberInfo {
  userId: string;
  nickname: string;
  username: string;
  wechatId: string;
  avatarColor: string;
  avatarMediaId?: string | null;
  role: 'owner' | 'member';
  joinedAt: number;
}

export interface GroupInfo {
  id: string;
  name: string;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
  members: GroupMemberInfo[];
}

export interface ChatMessagePayload {
  serverMsgId: string;
  clientMsgId: string;
  convId: string;
  convType: ConversationType;
  senderId: string;
  targetId: string; // peer userId for direct, groupId for group
  msgType: MessageType;
  content: string;
  mediaId?: string;
  mediaMeta?: {
    mimeType: string;
    size: number;
    width?: number;
    height?: number;
    fileName?: string;
    durationSec?: number;
  };
  createdAt: number;
}

export interface ReadReceiptPayload {
  convId: string;
  readerId: string;
  peerId: string;
  upToTs: number;
}

export interface RecallMessageInput {
  clientMsgId: string;
  serverMsgId?: string | null;
  convId: string;
  convType: ConversationType;
  targetId: string;
}

export interface MessageRecalledPayload {
  convId: string;
  convType: ConversationType;
  targetId: string;
  clientMsgId: string;
  serverMsgId?: string | null;
  senderId: string;
  senderNickname: string;
  recalledAt: number;
}

export interface FriendRequestEventPayload {
  request: FriendRequest;
}

export interface FriendAcceptedEventPayload {
  friend: UserProfile;
  requestId: string;
}

export interface FriendRemovedEventPayload {
  friendId: string;
}

export interface GroupUpdatedEventPayload {
  group: GroupInfo;
  systemTip?: string;
}

export interface MomentLike {
  userId: string;
  nickname: string;
  createdAt: number;
}

export interface MomentComment {
  id: string;
  momentId: string;
  userId: string;
  nickname: string;
  avatarColor: string;
  replyToUserId?: string | null;
  replyToNickname?: string | null;
  content: string;
  createdAt: number;
}

export interface MomentPost {
  id: string;
  authorId: string;
  author: UserProfile;
  content: string;
  imageIds: string[];
  createdAt: number;
  likes: MomentLike[];
  comments: MomentComment[];
}

export interface MomentUpdatedEventPayload {
  momentId: string;
  actorId: string;
  action: 'post' | 'like' | 'comment';
}

export interface SyncEvent {
  seq: number;
  eventType: SyncEventType;
  createdAt: number;
  payload:
    | ChatMessagePayload
    | MessageRecalledPayload
    | ReadReceiptPayload
    | FriendRequestEventPayload
    | FriendAcceptedEventPayload
    | FriendRemovedEventPayload
    | GroupUpdatedEventPayload
    | MomentUpdatedEventPayload;
}

export interface SyncResponse {
  events: SyncEvent[];
  latestSeq: number;
  hasMore: boolean;
}

export interface SendMessageInput {
  clientMsgId: string;
  convId: string;
  convType: ConversationType;
  targetId: string;
  msgType: MessageType;
  content: string;
  mediaId?: string;
  mediaMeta?: {
    mimeType: string;
    size: number;
    width?: number;
    height?: number;
    fileName?: string;
    durationSec?: number;
  };
}

export type CallKind = 'audio' | 'video';

export type CallSignalAction =
  | 'invite'
  | 'accept'
  | 'reject'
  | 'cancel'
  | 'hangup'
  | 'busy'
  | 'offer'
  | 'answer'
  | 'ice'
  | 'toggle_video';

export interface CallSignalInput {
  callId: string;
  targetUserId: string;
  callKind: CallKind;
  action: CallSignalAction;
  sdp?: { type: string; sdp?: string };
  candidate?: {
    candidate?: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  };
  videoEnabled?: boolean;
  reason?: string;
}

export interface CallSignalPayload extends CallSignalInput {
  fromUserId: string;
  fromUser?: UserProfile;
  ts: number;
}

export type WsClientEvent =
  | { type: 'auth'; token: string }
  | { type: 'ping'; ts: number }
  | { type: 'send_message'; data: SendMessageInput }
  | { type: 'recall_message'; data: RecallMessageInput }
  | { type: 'mark_read'; data: { convId: string; peerId: string; upToTs: number } }
  | { type: 'typing'; data: { convId: string; targetId: string; isTyping: boolean } }
  | { type: 'call_signal'; data: CallSignalInput };

export type WsServerEvent =
  | { type: 'auth_ok'; userId: string }
  | { type: 'auth_error'; message: string }
  | { type: 'pong'; ts: number }
  | { type: 'sync_notify'; latestSeq: number }
  | { type: 'presence_snapshot'; data: { onlineUserIds: string[] } }
  | { type: 'presence_update'; data: { userId: string; online: boolean } }
  | { type: 'typing'; data: { convId: string; fromUserId: string; isTyping: boolean } }
  | {
      type: 'message_ack';
      data: {
        clientMsgId: string;
        serverMsgId: string;
        convId: string;
        createdAt: number;
        status: 'sent';
      };
    }
  | {
      type: 'recall_ack';
      data: {
        clientMsgId: string;
        serverMsgId?: string | null;
        convId: string;
        recalledAt: number;
      };
    }
  | { type: 'call_signal'; data: CallSignalPayload }
  | {
      type: 'call_error';
      data: {
        callId: string;
        code: 'OFFLINE' | 'NOT_FRIEND' | 'BUSY';
        message: string;
      };
    }
  | {
      type: 'error';
      code: string;
      message: string;
      clientMsgId?: string;
    };

export function makeDirectConvId(userA: string, userB: string): string {
  return userA < userB ? `dm:${userA}:${userB}` : `dm:${userB}:${userA}`;
}

export function makeGroupConvId(groupId: string): string {
  return `grp:${groupId}`;
}

export const FILE_HELPER_TITLE = '文件传输助手';

export function makeFileHelperConvId(userId: string): string {
  return makeDirectConvId(userId, userId);
}

export function isFileHelperConv(convId: string, userId: string): boolean {
  return convId === makeFileHelperConvId(userId);
}

export function makeBotConvId(botId: string): string {
  return `bot:${botId}`;
}

export function isBotConv(convId: string): boolean {
  return convId.startsWith('bot:');
}

export function extractBotId(convId: string): string | null {
  return convId.startsWith('bot:') ? convId.slice(4) : null;
}
