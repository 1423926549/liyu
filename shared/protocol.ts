export type ConversationType = 'direct' | 'group';

export type MessageType = 'text' | 'image' | 'voice' | 'file' | 'system';

export type MessageStatus = 'sending' | 'sent' | 'read' | 'failed';

export type SyncEventType =
  | 'chat_message'
  | 'read_receipt'
  | 'friend_request'
  | 'friend_accepted'
  | 'group_updated'
  | 'moment_updated';

export interface UserProfile {
  id: string;
  username: string;
  wechatId: string;
  nickname: string;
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

export interface FriendRequestEventPayload {
  request: FriendRequest;
}

export interface FriendAcceptedEventPayload {
  friend: UserProfile;
  requestId: string;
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
    | ReadReceiptPayload
    | FriendRequestEventPayload
    | FriendAcceptedEventPayload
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
  | { type: 'mark_read'; data: { convId: string; peerId: string; upToTs: number } }
  | { type: 'call_signal'; data: CallSignalInput };

export type WsServerEvent =
  | { type: 'auth_ok'; userId: string }
  | { type: 'auth_error'; message: string }
  | { type: 'pong'; ts: number }
  | { type: 'sync_notify'; latestSeq: number }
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
