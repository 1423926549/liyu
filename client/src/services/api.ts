import type {
  FriendRequest,
  GroupInfo,
  MomentPost,
  SyncResponse,
  UserProfile,
} from '../../../shared/protocol.ts';

const DEFAULT_SERVER_URL = (
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ||
  'https://xiaolihua.xyz/liyu'
).replace(/\/+$/, '');

export function getServerUrl(): string {
  return DEFAULT_SERVER_URL;
}

export function getWsUrl(): string {
  const httpUrl = getServerUrl();
  if (httpUrl.startsWith('https://')) {
    return `${httpUrl.replace('https://', 'wss://')}/ws`;
  }
  return `${httpUrl.replace('http://', 'ws://')}/ws`;
}

export function getMediaUrl(mediaId: string, token: string): string {
  return `${getServerUrl()}/api/media/${encodeURIComponent(mediaId)}?token=${encodeURIComponent(token)}`;
}

export function getMediaDownloadUrl(
  mediaId: string,
  token: string,
  fileName?: string,
): string {
  const base = `${getServerUrl()}/api/media/${encodeURIComponent(mediaId)}?token=${encodeURIComponent(token)}&download=1`;
  return fileName ? `${base}&name=${encodeURIComponent(fileName)}` : base;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${getServerUrl()}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(data.error || `请求失败 (${res.status})`, res.status);
  }
  return data;
}

export const api = {
  health(): Promise<{ ok: boolean; mode: string; ts: number }> {
    return request('/api/health');
  },

  register(payload: {
    username: string;
    password: string;
  }): Promise<{ token: string; user: UserProfile }> {
    return request('/api/auth/register', { method: 'POST', body: payload });
  },

  login(payload: {
    username: string;
    password: string;
  }): Promise<{ token: string; user: UserProfile }> {
    return request('/api/auth/login', { method: 'POST', body: payload });
  },

  getMe(token: string): Promise<{ user: UserProfile }> {
    return request('/api/auth/me', { token });
  },

  updateProfile(
    token: string,
    payload: {
      nickname?: string;
      signature?: string;
      avatarColor?: string;
      avatarMediaId?: string | null;
      wechatId?: string;
    },
  ): Promise<{ user: UserProfile }> {
    return request('/api/auth/profile', { method: 'PATCH', token, body: payload });
  },

  searchUsers(
    token: string,
    query: string,
  ): Promise<{ users: Array<UserProfile & { isFriend: boolean }> }> {
    return request(`/api/users/search?q=${encodeURIComponent(query)}`, { token });
  },

  listFriends(token: string): Promise<{ friends: UserProfile[] }> {
    return request('/api/friends', { token });
  },

  updateFriendRemark(
    token: string,
    friendId: string,
    remark: string,
  ): Promise<{ ok: boolean; friendId: string; remark: string }> {
    return request(`/api/friends/${encodeURIComponent(friendId)}/remark`, {
      method: 'PATCH',
      token,
      body: { remark },
    });
  },

  deleteFriend(token: string, friendId: string): Promise<{ ok: boolean; friendId: string }> {
    return request(`/api/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
      token,
    });
  },

  listFriendRequests(token: string): Promise<{ requests: FriendRequest[] }> {
    return request('/api/friends/requests', { token });
  },

  sendFriendRequest(
    token: string,
    toUserId: string,
    greeting: string,
  ): Promise<{ request: FriendRequest }> {
    return request('/api/friends/requests', {
      method: 'POST',
      token,
      body: { toUserId, greeting },
    });
  },

  respondFriendRequest(
    token: string,
    requestId: string,
    action: 'accept' | 'reject',
  ): Promise<{ status: string; friend?: UserProfile }> {
    return request(`/api/friends/requests/${encodeURIComponent(requestId)}/respond`, {
      method: 'POST',
      token,
      body: { action },
    });
  },

  listGroups(token: string): Promise<{ groups: GroupInfo[] }> {
    return request('/api/groups', { token });
  },

  createGroup(
    token: string,
    name: string,
    memberIds: string[],
  ): Promise<{ group: GroupInfo }> {
    return request('/api/groups', { method: 'POST', token, body: { name, memberIds } });
  },

  addGroupMembers(
    token: string,
    groupId: string,
    memberIds: string[],
  ): Promise<{ group: GroupInfo }> {
    return request(`/api/groups/${encodeURIComponent(groupId)}/members`, {
      method: 'POST',
      token,
      body: { memberIds },
    });
  },

  renameGroup(token: string, groupId: string, name: string): Promise<{ group: GroupInfo }> {
    return request(`/api/groups/${encodeURIComponent(groupId)}`, {
      method: 'PATCH',
      token,
      body: { name },
    });
  },

  syncPull(token: string, since: number, limit = 100): Promise<SyncResponse> {
    return request(`/api/sync?since=${since}&limit=${limit}`, { token });
  },

  syncAck(
    token: string,
    upToSeq: number,
  ): Promise<{ ok: boolean; ackedUpToSeq: number; deletedCount: number }> {
    return request('/api/sync/ack', { method: 'POST', token, body: { upToSeq } });
  },

  uploadMedia(
    token: string,
    payload: {
      dataBase64: string;
      mimeType: string;
      fileName: string;
      kind: 'image' | 'voice' | 'file';
    },
  ): Promise<{
    mediaId: string;
    mimeType: string;
    size: number;
    fileName: string;
    deduplicated: boolean;
  }> {
    return request('/api/media/upload', { method: 'POST', token, body: payload });
  },

  uploadImage(
    token: string,
    payload: { dataBase64: string; mimeType: string; fileName: string },
  ): Promise<{
    mediaId: string;
    mimeType: string;
    size: number;
    fileName: string;
    deduplicated: boolean;
  }> {
    return request('/api/media/upload', {
      method: 'POST',
      token,
      body: { ...payload, kind: 'image' },
    });
  },

  listMoments(token: string, limit = 30, before?: number): Promise<{ moments: MomentPost[] }> {
    const qs = before ? `?limit=${limit}&before=${before}` : `?limit=${limit}`;
    return request(`/api/moments${qs}`, { token });
  },

  createMoment(
    token: string,
    payload: { content: string; imageIds: string[] },
  ): Promise<{ moment: MomentPost }> {
    return request('/api/moments', { method: 'POST', token, body: payload });
  },

  deleteMoment(token: string, momentId: string): Promise<{ ok: boolean }> {
    return request(`/api/moments/${encodeURIComponent(momentId)}`, {
      method: 'DELETE',
      token,
    });
  },

  toggleMomentLike(
    token: string,
    momentId: string,
  ): Promise<{ liked: boolean; moment: MomentPost }> {
    return request(`/api/moments/${encodeURIComponent(momentId)}/like`, {
      method: 'POST',
      token,
    });
  },

  addMomentComment(
    token: string,
    momentId: string,
    payload: { content: string; replyToUserId?: string },
  ): Promise<{ moment: MomentPost }> {
    return request(`/api/moments/${encodeURIComponent(momentId)}/comments`, {
      method: 'POST',
      token,
      body: payload,
    });
  },

  deleteMomentComment(
    token: string,
    momentId: string,
    commentId: string,
  ): Promise<{ moment: MomentPost }> {
    return request(
      `/api/moments/${encodeURIComponent(momentId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE', token },
    );
  },
};
