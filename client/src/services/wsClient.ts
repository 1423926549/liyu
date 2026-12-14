import type {
  CallSignalInput,
  CallSignalPayload,
  RecallMessageInput,
  SendMessageInput,
  WsClientEvent,
  WsServerEvent,
} from '../../../shared/protocol.ts';
import { getWsUrl } from './api.ts';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface WsListeners {
  onStatusChange?: (status: ConnectionStatus) => void;
  onSyncNotify?: (latestSeq: number) => void;
  onMessageAck?: (data: {
    clientMsgId: string;
    serverMsgId: string;
    convId: string;
    createdAt: number;
    status: 'sent';
  }) => void;
  onRecallAck?: (data: {
    clientMsgId: string;
    serverMsgId?: string | null;
    convId: string;
    recalledAt: number;
  }) => void;
  onPresenceSnapshot?: (onlineUserIds: string[]) => void;
  onPresenceUpdate?: (data: { userId: string; online: boolean }) => void;
  onTyping?: (data: { convId: string; fromUserId: string; isTyping: boolean }) => void;
  onError?: (err: { code: string; message: string; clientMsgId?: string }) => void;
}

export interface CallSignalHandlers {
  onCallSignal?: (signal: CallSignalPayload) => void;
  onCallError?: (err: {
    callId: string;
    code: 'OFFLINE' | 'NOT_FRIEND' | 'BUSY';
    message: string;
  }) => void;
}

class WsClient {
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private listeners: WsListeners = {};
  private callHandlers: CallSignalHandlers = {};
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectAttempts = 0;
  private manuallyClosed = false;
  private status: ConnectionStatus = 'disconnected';

  setListeners(listeners: WsListeners): void {
    this.listeners = listeners;
  }

  setCallHandlers(handlers: CallSignalHandlers): void {
    this.callHandlers = handlers;
  }

  connect(token: string): void {
    this.token = token;
    this.manuallyClosed = false;
    this.clearTimers();
    this.openSocket();
  }

  disconnect(): void {
    this.manuallyClosed = true;
    this.token = null;
    this.clearTimers();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.updateStatus('disconnected');
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  sendMessage(data: SendMessageInput): boolean {
    return this.send({ type: 'send_message', data });
  }

  sendRecallMessage(data: RecallMessageInput): boolean {
    return this.send({ type: 'recall_message', data });
  }

  sendMarkRead(convId: string, peerId: string, upToTs: number): boolean {
    return this.send({ type: 'mark_read', data: { convId, peerId, upToTs } });
  }

  sendTyping(convId: string, targetId: string, isTyping: boolean): boolean {
    return this.send({ type: 'typing', data: { convId, targetId, isTyping } });
  }

  sendCallSignal(data: CallSignalInput): boolean {
    return this.send({ type: 'call_signal', data });
  }

  private send(frame: WsClientEvent): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(frame));
    return true;
  }

  private updateStatus(status: ConnectionStatus): void {
    if (this.status !== status) {
      this.status = status;
      this.listeners.onStatusChange?.(status);
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private openSocket(): void {
    if (!this.token || this.manuallyClosed) return;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.updateStatus('connecting');
    const ws = new WebSocket(getWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      if (!this.token) return;
      ws.send(JSON.stringify({ type: 'auth', token: this.token } satisfies WsClientEvent));
    };

    ws.onmessage = (evt) => {
      let msg: WsServerEvent;
      try {
        msg = JSON.parse(String(evt.data)) as WsServerEvent;
      } catch {
        return;
      }

      if (msg.type === 'auth_ok') {
        this.reconnectAttempts = 0;
        this.updateStatus('connected');
        this.startHeartbeat();
      } else if (msg.type === 'auth_error') {
        this.manuallyClosed = true;
        this.updateStatus('disconnected');
        this.listeners.onError?.({ code: 'AUTH_ERROR', message: msg.message });
      } else if (msg.type === 'sync_notify') {
        this.listeners.onSyncNotify?.(msg.latestSeq);
      } else if (msg.type === 'message_ack') {
        this.listeners.onMessageAck?.(msg.data);
      } else if (msg.type === 'recall_ack') {
        this.listeners.onRecallAck?.(msg.data);
      } else if (msg.type === 'presence_snapshot') {
        this.listeners.onPresenceSnapshot?.(msg.data.onlineUserIds);
      } else if (msg.type === 'presence_update') {
        this.listeners.onPresenceUpdate?.(msg.data);
      } else if (msg.type === 'typing') {
        this.listeners.onTyping?.(msg.data);
      } else if (msg.type === 'call_signal') {
        this.callHandlers.onCallSignal?.(msg.data);
      } else if (msg.type === 'call_error') {
        this.callHandlers.onCallError?.(msg.data);
      } else if (msg.type === 'error') {
        this.listeners.onError?.({
          code: msg.code,
          message: msg.message,
          clientMsgId: msg.clientMsgId,
        });
      }
    };

    ws.onclose = () => {
      this.clearTimers();
      this.ws = null;
      if (this.manuallyClosed || !this.token) {
        this.updateStatus('disconnected');
        return;
      }
      this.updateStatus('connecting');
      const delay = Math.min(15_000, 800 * Math.pow(1.6, this.reconnectAttempts));
      this.reconnectAttempts += 1;
      this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = window.setInterval(() => {
      this.send({ type: 'ping', ts: Date.now() });
    }, 30_000);
  }
}

export const wsClient = new WsClient();
