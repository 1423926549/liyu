import crypto from 'node:crypto';
import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from './auth.ts';
import { enqueueRelayEvent, getUserById } from './seed.ts';
import {
  MESSAGE_RECALL_WINDOW_MS,
  makeDirectConvId,
  makeGroupConvId,
  type CallKind,
  type CallSignalInput,
  type CallSignalPayload,
  type ChatMessagePayload,
  type MessageRecalledPayload,
  type ReadReceiptPayload,
  type RecallMessageInput,
  type SendMessageInput,
  type WsClientEvent,
  type WsServerEvent,
} from '../../shared/protocol.ts';

interface ActiveCallSession {
  callId: string;
  callerId: string;
  calleeId: string;
  callKind: CallKind;
  createdAt: number;
  acceptedAt: number | null;
}

interface AuthedSocket extends WebSocket {
  userId?: string;
}

export interface WsHub {
  notifyUser: (userId: string, latestSeq: number) => void;
  syncPresenceForPair: (userA: string, userB: string) => void;
  close: () => Promise<void>;
}

function sendJson(ws: WebSocket, event: WsServerEvent): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(event));
  }
}

export function attachWsServer(
  httpServer: http.Server,
  db: DatabaseSync,
): WsHub {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const connections = new Map<string, Set<AuthedSocket>>();
  const activeCalls = new Map<string, ActiveCallSession>();

  function findUserActiveCall(userId: string): ActiveCallSession | undefined {
    for (const session of activeCalls.values()) {
      if (session.callerId === userId || session.calleeId === userId) {
        return session;
      }
    }
    return undefined;
  }

  function pushToUserSockets(userId: string, event: WsServerEvent): boolean {
    const set = connections.get(userId);
    if (!set || set.size === 0) return false;
    let delivered = false;
    for (const sock of set) {
      if (sock.readyState === WebSocket.OPEN) {
        sendJson(sock, event);
        delivered = true;
      }
    }
    return delivered;
  }

  function formatDurationMMSS(ms: number): string {
    const totalSec = Math.max(1, Math.round(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function recordCallHistory(
    session: ActiveCallSession,
    endedBy: string,
    endAction: 'reject' | 'cancel' | 'hangup' | 'busy' | 'disconnect',
  ): void {
    const kindLabel = session.callKind === 'video' ? '视频通话' : '语音通话';
    let tip = '';
    if (session.acceptedAt) {
      tip = `${kindLabel}时长 ${formatDurationMMSS(Date.now() - session.acceptedAt)}`;
    } else if (endAction === 'cancel') {
      tip = `已取消${kindLabel}`;
    } else if (endAction === 'reject') {
      tip = `未接通 · 对方已拒绝${kindLabel}`;
    } else if (endAction === 'busy') {
      tip = `对方正忙，${kindLabel}未接通`;
    } else {
      tip = `${kindLabel}已结束`;
    }

    const now = Date.now();
    const convId = makeDirectConvId(session.callerId, session.calleeId);
    const serverMsgId = `srv_${crypto.randomUUID()}`;
    const clientMsgId = `call_${session.callId}_${now}`;

    const callerMsg: ChatMessagePayload = {
      serverMsgId,
      clientMsgId,
      convId,
      convType: 'direct',
      senderId: endedBy,
      targetId: session.calleeId,
      msgType: 'system',
      content: tip,
      createdAt: now,
    };

    const calleeMsg: ChatMessagePayload = {
      ...callerMsg,
      targetId: session.callerId,
    };

    const seq1 = enqueueRelayEvent(db, session.callerId, 'chat_message', callerMsg, now);
    const seq2 = enqueueRelayEvent(db, session.calleeId, 'chat_message', calleeMsg, now);
    notifyUser(session.callerId, seq1);
    notifyUser(session.calleeId, seq2);
  }

  function registerSocket(userId: string, ws: AuthedSocket): void {
    let set = connections.get(userId);
    if (!set) {
      set = new Set();
      connections.set(userId, set);
    }
    set.add(ws);
  }

  function unregisterSocket(ws: AuthedSocket): void {
    if (!ws.userId) return;
    const set = connections.get(ws.userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      connections.delete(ws.userId);
    }
  }

  function notifyUser(userId: string, latestSeq: number): void {
    const set = connections.get(userId);
    if (!set) return;
    for (const sock of set) {
      sendJson(sock, { type: 'sync_notify', latestSeq });
    }
  }

  function getFriendIds(userId: string): string[] {
    const rows = db
      .prepare(`SELECT friend_id FROM friendships WHERE user_id = ?`)
      .all(userId) as Array<{ friend_id: string }>;
    return rows.map((r) => r.friend_id);
  }

  function broadcastPresence(userId: string, online: boolean): void {
    const friendIds = getFriendIds(userId);
    for (const fid of friendIds) {
      pushToUserSockets(fid, {
        type: 'presence_update',
        data: { userId, online },
      });
    }
  }

  function syncPresenceForPair(userA: string, userB: string): void {
    if (connections.has(userB)) {
      pushToUserSockets(userA, {
        type: 'presence_update',
        data: { userId: userB, online: true },
      });
    }
    if (connections.has(userA)) {
      pushToUserSockets(userB, {
        type: 'presence_update',
        data: { userId: userA, online: true },
      });
    }
  }

  function handleSendMessage(ws: AuthedSocket, data: SendMessageInput): void {
    const senderId = ws.userId;
    if (!senderId) {
      sendJson(ws, { type: 'error', code: 'UNAUTHORIZED', message: 'Not authenticated' });
      return;
    }

    if (!data || !data.clientMsgId || !data.targetId || !data.convType) {
      sendJson(ws, {
        type: 'error',
        code: 'INVALID_PAYLOAD',
        message: 'Missing message fields',
        clientMsgId: data?.clientMsgId,
      });
      return;
    }

    if (data.msgType === 'text' && (!data.content || !data.content.trim())) {
      sendJson(ws, {
        type: 'error',
        code: 'EMPTY_MESSAGE',
        message: 'Message content cannot be empty',
        clientMsgId: data.clientMsgId,
      });
      return;
    }

    if (
      (data.msgType === 'image' || data.msgType === 'voice' || data.msgType === 'file') &&
      !data.mediaId
    ) {
      sendJson(ws, {
        type: 'error',
        code: 'MISSING_MEDIA',
        message: 'Media message requires mediaId',
        clientMsgId: data.clientMsgId,
      });
      return;
    }

    // Idempotency check by (sender_id, client_msg_id)
    const existing = db
      .prepare(
        `SELECT server_msg_id, created_at FROM msg_dedup WHERE sender_id = ? AND client_msg_id = ?`,
      )
      .get(senderId, data.clientMsgId) as
      | { server_msg_id: string; created_at: number }
      | undefined;

    if (existing) {
      const convId =
        data.convType === 'direct'
          ? makeDirectConvId(senderId, data.targetId)
          : makeGroupConvId(data.targetId);
      sendJson(ws, {
        type: 'message_ack',
        data: {
          clientMsgId: data.clientMsgId,
          serverMsgId: existing.server_msg_id,
          convId,
          createdAt: Number(existing.created_at),
          status: 'sent',
        },
      });
      return;
    }

    const now = Date.now();
    const serverMsgId = `srv_${crypto.randomUUID()}`;
    let convId = '';
    const recipients: string[] = [];

    if (data.convType === 'direct') {
      const isFriend = db
        .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
        .get(senderId, data.targetId);
      if (!isFriend && senderId !== data.targetId) {
        sendJson(ws, {
          type: 'error',
          code: 'NOT_FRIEND',
          message: '对方还不是你的好友，无法发送消息',
          clientMsgId: data.clientMsgId,
        });
        return;
      }
      convId = makeDirectConvId(senderId, data.targetId);
      if (data.targetId !== senderId) {
        recipients.push(data.targetId);
      }
    } else if (data.convType === 'group') {
      const isMember = db
        .prepare(`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`)
        .get(data.targetId, senderId);
      if (!isMember) {
        sendJson(ws, {
          type: 'error',
          code: 'NOT_GROUP_MEMBER',
          message: '你不在该群聊中',
          clientMsgId: data.clientMsgId,
        });
        return;
      }
      convId = makeGroupConvId(data.targetId);
      const memberRows = db
        .prepare(`SELECT user_id FROM group_members WHERE group_id = ?`)
        .all(data.targetId) as Array<{ user_id: string }>;
      for (const row of memberRows) {
        if (row.user_id !== senderId) {
          recipients.push(row.user_id);
        }
      }
    } else {
      sendJson(ws, {
        type: 'error',
        code: 'UNSUPPORTED_CONV_TYPE',
        message: 'Unsupported conversation type',
        clientMsgId: data.clientMsgId,
      });
      return;
    }

    const msgPayload: ChatMessagePayload = {
      serverMsgId,
      clientMsgId: data.clientMsgId,
      convId,
      convType: data.convType,
      senderId,
      targetId: data.targetId,
      msgType: data.msgType,
      content: data.content,
      mediaId: data.mediaId,
      mediaMeta: data.mediaMeta,
      createdAt: now,
    };

    const recipientSeqs: Array<{ userId: string; seq: number }> = [];

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO msg_dedup (sender_id, client_msg_id, server_msg_id, created_at)
         VALUES (?, ?, ?, ?)`,
      ).run(senderId, data.clientMsgId, serverMsgId, now);

      for (const recipientId of recipients) {
        const seq = enqueueRelayEvent(db, recipientId, 'chat_message', msgPayload, now);
        recipientSeqs.push({ userId: recipientId, seq });
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      sendJson(ws, {
        type: 'error',
        code: 'RELAY_FAILED',
        message: err instanceof Error ? err.message : 'Failed to relay message',
        clientMsgId: data.clientMsgId,
      });
      return;
    }

    // Ack sender immediately
    sendJson(ws, {
      type: 'message_ack',
      data: {
        clientMsgId: data.clientMsgId,
        serverMsgId,
        convId,
        createdAt: now,
        status: 'sent',
      },
    });

    // Notify sender's other online devices/windows if any
    const senderSockets = connections.get(senderId);
    if (senderSockets && senderSockets.size > 1) {
      const seq = enqueueRelayEvent(db, senderId, 'chat_message', msgPayload, now);
      notifyUser(senderId, seq);
    }

    // Push lightweight sync_notify to online recipients
    for (const item of recipientSeqs) {
      notifyUser(item.userId, item.seq);
    }
  }

  function handleRecallMessage(ws: AuthedSocket, data: RecallMessageInput): void {
    const senderId = ws.userId;
    if (!senderId) {
      sendJson(ws, { type: 'error', code: 'UNAUTHORIZED', message: 'Not authenticated' });
      return;
    }

    if (!data || !data.clientMsgId || !data.targetId || !data.convType) {
      sendJson(ws, {
        type: 'error',
        code: 'RECALL_INVALID',
        message: '缺少撤回消息必要参数',
        clientMsgId: data?.clientMsgId,
      });
      return;
    }

    const existing = db
      .prepare(
        `SELECT server_msg_id, created_at FROM msg_dedup WHERE sender_id = ? AND client_msg_id = ?`,
      )
      .get(senderId, data.clientMsgId) as
      | { server_msg_id: string; created_at: number }
      | undefined;

    if (!existing) {
      sendJson(ws, {
        type: 'error',
        code: 'RECALL_NOT_FOUND',
        message: '消息不存在或无权撤回',
        clientMsgId: data.clientMsgId,
      });
      return;
    }

    const now = Date.now();
    if (now - Number(existing.created_at) > MESSAGE_RECALL_WINDOW_MS + 5_000) {
      sendJson(ws, {
        type: 'error',
        code: 'RECALL_EXPIRED',
        message: '发送超过 2 分钟的消息无法撤回',
        clientMsgId: data.clientMsgId,
      });
      return;
    }

    let convId = '';
    const recipients: string[] = [];

    if (data.convType === 'direct') {
      const isFriend = db
        .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
        .get(senderId, data.targetId);
      if (!isFriend && senderId !== data.targetId) {
        sendJson(ws, {
          type: 'error',
          code: 'RECALL_FORBIDDEN',
          message: '对方已不是好友，无法撤回该会话消息',
          clientMsgId: data.clientMsgId,
        });
        return;
      }
      convId = makeDirectConvId(senderId, data.targetId);
      if (data.targetId !== senderId) {
        recipients.push(data.targetId);
      }
    } else if (data.convType === 'group') {
      const isMember = db
        .prepare(`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`)
        .get(data.targetId, senderId);
      if (!isMember) {
        sendJson(ws, {
          type: 'error',
          code: 'RECALL_FORBIDDEN',
          message: '你已不在该群聊中，无法撤回消息',
          clientMsgId: data.clientMsgId,
        });
        return;
      }
      convId = makeGroupConvId(data.targetId);
      const memberRows = db
        .prepare(`SELECT user_id FROM group_members WHERE group_id = ?`)
        .all(data.targetId) as Array<{ user_id: string }>;
      for (const row of memberRows) {
        if (row.user_id !== senderId) {
          recipients.push(row.user_id);
        }
      }
    } else {
      sendJson(ws, {
        type: 'error',
        code: 'RECALL_INVALID',
        message: 'Unsupported conversation type',
        clientMsgId: data.clientMsgId,
      });
      return;
    }

    const senderProfile = getUserById(db, senderId);
    const payload: MessageRecalledPayload = {
      convId,
      convType: data.convType,
      targetId: data.targetId,
      clientMsgId: data.clientMsgId,
      serverMsgId: existing.server_msg_id,
      senderId,
      senderNickname: senderProfile?.nickname || '对方',
      recalledAt: now,
    };

    const recipientSeqs: Array<{ userId: string; seq: number }> = [];
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const recipientId of recipients) {
        const seq = enqueueRelayEvent(db, recipientId, 'message_recalled', payload, now);
        recipientSeqs.push({ userId: recipientId, seq });
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      sendJson(ws, {
        type: 'error',
        code: 'RECALL_FAILED',
        message: err instanceof Error ? err.message : '撤回同步失败',
        clientMsgId: data.clientMsgId,
      });
      return;
    }

    sendJson(ws, {
      type: 'recall_ack',
      data: {
        clientMsgId: data.clientMsgId,
        serverMsgId: existing.server_msg_id,
        convId,
        recalledAt: now,
      },
    });

    const senderSockets = connections.get(senderId);
    if (senderSockets && senderSockets.size > 1) {
      const seq = enqueueRelayEvent(db, senderId, 'message_recalled', payload, now);
      notifyUser(senderId, seq);
    }

    for (const item of recipientSeqs) {
      notifyUser(item.userId, item.seq);
    }
  }

  function handleMarkRead(
    ws: AuthedSocket,
    data: { convId: string; peerId: string; upToTs: number },
  ): void {
    const readerId = ws.userId;
    if (!readerId || !data?.convId || !data?.peerId) return;
    if (readerId === data.peerId) return;

    const isFriend = db
      .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
      .get(readerId, data.peerId);
    if (!isFriend) return;

    const payload: ReadReceiptPayload = {
      convId: data.convId,
      readerId,
      peerId: data.peerId,
      upToTs: Number(data.upToTs) || Date.now(),
    };
    const seq = enqueueRelayEvent(db, data.peerId, 'read_receipt', payload);
    notifyUser(data.peerId, seq);
  }

  function handleTyping(
    ws: AuthedSocket,
    data: { convId: string; targetId: string; isTyping: boolean },
  ): void {
    const fromUserId = ws.userId;
    if (!fromUserId || !data?.targetId || data.targetId === fromUserId) return;

    const isFriend = db
      .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
      .get(fromUserId, data.targetId);
    if (!isFriend) return;

    pushToUserSockets(data.targetId, {
      type: 'typing',
      data: {
        convId: makeDirectConvId(fromUserId, data.targetId),
        fromUserId,
        isTyping: Boolean(data.isTyping),
      },
    });
  }

  function handleCallSignal(ws: AuthedSocket, data: CallSignalInput): void {
    const fromUserId = ws.userId;
    if (!fromUserId || !data?.callId || !data?.targetUserId || !data?.action) {
      return;
    }

    if (data.action === 'invite') {
      if (data.targetUserId === fromUserId) return;

      const isFriend = db
        .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
        .get(fromUserId, data.targetUserId);
      if (!isFriend) {
        sendJson(ws, {
          type: 'call_error',
          data: {
            callId: data.callId,
            code: 'NOT_FRIEND',
            message: '对方还不是你的好友，无法发起通话',
          },
        });
        return;
      }

      if (!connections.has(data.targetUserId)) {
        sendJson(ws, {
          type: 'call_error',
          data: {
            callId: data.callId,
            code: 'OFFLINE',
            message: '对方当前不在线',
          },
        });
        return;
      }

      if (findUserActiveCall(fromUserId) || findUserActiveCall(data.targetUserId)) {
        sendJson(ws, {
          type: 'call_error',
          data: {
            callId: data.callId,
            code: 'BUSY',
            message: '对方正在通话中',
          },
        });
        return;
      }

      const session: ActiveCallSession = {
        callId: data.callId,
        callerId: fromUserId,
        calleeId: data.targetUserId,
        callKind: data.callKind,
        createdAt: Date.now(),
        acceptedAt: null,
      };
      activeCalls.set(data.callId, session);

      const callerProfile = getUserById(db, fromUserId) ?? undefined;
      const payload: CallSignalPayload = {
        ...data,
        fromUserId,
        fromUser: callerProfile,
        ts: Date.now(),
      };
      pushToUserSockets(data.targetUserId, { type: 'call_signal', data: payload });
      return;
    }

    const session = activeCalls.get(data.callId);
    if (!session) {
      return;
    }
    if (session.callerId !== fromUserId && session.calleeId !== fromUserId) {
      return;
    }

    const peerId = session.callerId === fromUserId ? session.calleeId : session.callerId;
    const payload: CallSignalPayload = {
      ...data,
      targetUserId: peerId,
      fromUserId,
      ts: Date.now(),
    };

    if (data.action === 'accept') {
      session.acceptedAt = Date.now();
      pushToUserSockets(peerId, { type: 'call_signal', data: payload });
      return;
    }

    if (
      data.action === 'offer' ||
      data.action === 'answer' ||
      data.action === 'ice' ||
      data.action === 'toggle_video'
    ) {
      pushToUserSockets(peerId, { type: 'call_signal', data: payload });
      return;
    }

    if (
      data.action === 'reject' ||
      data.action === 'cancel' ||
      data.action === 'hangup' ||
      data.action === 'busy'
    ) {
      activeCalls.delete(data.callId);
      pushToUserSockets(peerId, { type: 'call_signal', data: payload });
      recordCallHistory(session, fromUserId, data.action);
    }
  }

  wss.on('connection', (socket: AuthedSocket) => {
    socket.on('message', (raw) => {
      let msg: WsClientEvent;
      try {
        msg = JSON.parse(raw.toString('utf8')) as WsClientEvent;
      } catch {
        sendJson(socket, { type: 'error', code: 'BAD_JSON', message: 'Invalid JSON frame' });
        return;
      }

      if (msg.type === 'auth') {
        const verified = verifyToken(msg.token);
        if (!verified) {
          sendJson(socket, { type: 'auth_error', message: 'Invalid or expired token' });
          return;
        }
        unregisterSocket(socket);
        const wasOnline = connections.has(verified.sub);
        socket.userId = verified.sub;
        registerSocket(verified.sub, socket);
        sendJson(socket, { type: 'auth_ok', userId: verified.sub });

        const onlineUserIds = getFriendIds(verified.sub).filter((id) => connections.has(id));
        sendJson(socket, { type: 'presence_snapshot', data: { onlineUserIds } });
        if (!wasOnline) {
          broadcastPresence(verified.sub, true);
        }
        return;
      }

      if (msg.type === 'ping') {
        sendJson(socket, { type: 'pong', ts: msg.ts });
        return;
      }

      if (!socket.userId) {
        sendJson(socket, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Please send auth frame first',
        });
        return;
      }

      if (msg.type === 'send_message') {
        handleSendMessage(socket, msg.data);
      } else if (msg.type === 'recall_message') {
        handleRecallMessage(socket, msg.data);
      } else if (msg.type === 'mark_read') {
        handleMarkRead(socket, msg.data);
      } else if (msg.type === 'typing') {
        handleTyping(socket, msg.data);
      } else if (msg.type === 'call_signal') {
        handleCallSignal(socket, msg.data);
      }
    });

    socket.on('close', () => {
      const uid = socket.userId;
      unregisterSocket(socket);
      if (uid && !connections.has(uid)) {
        broadcastPresence(uid, false);
        const session = findUserActiveCall(uid);
        if (session) {
          activeCalls.delete(session.callId);
          const peerId = session.callerId === uid ? session.calleeId : session.callerId;
          pushToUserSockets(peerId, {
            type: 'call_signal',
            data: {
              callId: session.callId,
              callKind: session.callKind,
              action: 'hangup',
              fromUserId: uid,
              targetUserId: peerId,
              reason: 'disconnect',
              ts: Date.now(),
            },
          });
          recordCallHistory(session, uid, 'disconnect');
        }
      }
    });
  });

  return {
    notifyUser,
    syncPresenceForPair,
    close: () =>
      new Promise<void>((resolve) => {
        for (const client of wss.clients) {
          client.terminate();
        }
        wss.close(() => resolve());
      }),
  };
}
