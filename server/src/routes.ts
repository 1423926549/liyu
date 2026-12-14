import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword, pickAvatarColor, signToken, verifyPassword, verifyToken } from './auth.ts';
import type { DbPaths } from './db.ts';
import {
  enqueueRelayEvent,
  getGroupById,
  getUserById,
  listGroupsForUser,
  mapUserRow,
} from './seed.ts';
import type { WsHub } from './ws.ts';
import {
  makeGroupConvId,
  type ChatMessagePayload,
  type FriendRequest,
  type MomentComment,
  type MomentLike,
  type MomentPost,
  type SyncEvent,
  type UserProfile,
} from '../../shared/protocol.ts';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
const MAX_VOICE_BYTES = 10 * 1024 * 1024; // 10MB
const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25MB

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

const ALLOWED_VOICE_MIME: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
};

const BLOCKED_FILE_EXTS = new Set(['.exe', '.bat', '.cmd', '.msi', '.ps1', '.vbs']);

function normalizeMimeType(rawMime: string): string {
  return rawMime.split(';')[0].trim().toLowerCase();
}

function buildContentDisposition(fileName: string): string {
  const cleaned = fileName.replace(/[\r\n"]/g, '_').trim() || 'download';
  const asciiFallback = cleaned.replace(/[^\x20-\x7E]/g, '_') || 'download';
  const encoded = encodeURIComponent(cleaned);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function canViewMoment(db: DatabaseSync, viewerId: string, authorId: string): boolean {
  if (viewerId === authorId) return true;
  const row = db
    .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
    .get(viewerId, authorId);
  return Boolean(row);
}

function listFriendIds(db: DatabaseSync, userId: string): string[] {
  const rows = db
    .prepare(`SELECT friend_id FROM friendships WHERE user_id = ?`)
    .all(userId) as Array<{ friend_id: string }>;
  return rows.map((r) => r.friend_id);
}

function getMomentPostById(db: DatabaseSync, momentId: string): MomentPost | null {
  const row = db
    .prepare(`SELECT id, author_id, content, image_ids_json, created_at FROM moments WHERE id = ?`)
    .get(momentId) as
    | {
        id: string;
        author_id: string;
        content: string;
        image_ids_json: string;
        created_at: number;
      }
    | undefined;
  if (!row) return null;

  const author = getUserById(db, row.author_id);
  if (!author) return null;

  let imageIds: string[] = [];
  try {
    const parsed = JSON.parse(row.image_ids_json);
    if (Array.isArray(parsed)) imageIds = parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    imageIds = [];
  }

  const likeRows = db
    .prepare(
      `SELECT ml.user_id, u.nickname, ml.created_at
       FROM moment_likes ml
       JOIN users u ON u.id = ml.user_id
       WHERE ml.moment_id = ?
       ORDER BY ml.created_at ASC`,
    )
    .all(momentId) as Array<{ user_id: string; nickname: string; created_at: number }>;

  const likes: MomentLike[] = likeRows.map((l) => ({
    userId: l.user_id,
    nickname: l.nickname,
    createdAt: Number(l.created_at),
  }));

  const commentRows = db
    .prepare(
      `SELECT mc.id, mc.moment_id, mc.user_id, mc.reply_to_user_id, mc.content, mc.created_at,
              u.nickname AS user_nickname, u.avatar_color AS user_avatar_color,
              ru.nickname AS reply_to_nickname
       FROM moment_comments mc
       JOIN users u ON u.id = mc.user_id
       LEFT JOIN users ru ON ru.id = mc.reply_to_user_id
       WHERE mc.moment_id = ?
       ORDER BY mc.created_at ASC`,
    )
    .all(momentId) as Array<{
    id: string;
    moment_id: string;
    user_id: string;
    reply_to_user_id: string | null;
    content: string;
    created_at: number;
    user_nickname: string;
    user_avatar_color: string;
    reply_to_nickname: string | null;
  }>;

  const comments: MomentComment[] = commentRows.map((c) => ({
    id: c.id,
    momentId: c.moment_id,
    userId: c.user_id,
    nickname: c.user_nickname,
    avatarColor: c.user_avatar_color,
    replyToUserId: c.reply_to_user_id,
    replyToNickname: c.reply_to_nickname,
    content: c.content,
    createdAt: Number(c.created_at),
  }));

  return {
    id: row.id,
    authorId: row.author_id,
    author,
    content: row.content,
    imageIds,
    createdAt: Number(row.created_at),
    likes,
    comments,
  };
}

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  setCorsHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function sendError(res: http.ServerResponse, status: number, message: string): void {
  sendJson(res, status, { error: message });
}

async function readJsonBody<T = Record<string, unknown>>(
  req: http.IncomingMessage,
  maxBytes = 15 * 1024 * 1024,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve((raw ? JSON.parse(raw) : {}) as T);
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function authenticateRequest(
  req: http.IncomingMessage,
  url: URL,
  allowQueryToken = false,
): { userId: string; username: string } | null {
  const authHeader = req.headers.authorization;
  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (allowQueryToken) {
    token = url.searchParams.get('token') ?? '';
  }
  const verified = verifyToken(token);
  if (!verified) return null;
  return { userId: verified.sub, username: verified.username };
}

export function createRequestHandler(
  db: DatabaseSync,
  paths: DbPaths,
  wsHub: WsHub,
) {
  return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;

    try {
      // Health check
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { ok: true, mode: 'local-first-relay', ts: Date.now() });
        return;
      }

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function generateDefaultLiyuId(db: DatabaseSync): string {
  for (let i = 0; i < 12; i += 1) {
    const suffix = crypto.randomBytes(5).toString('hex').slice(0, 8);
    const candidate = `ly_${suffix}`;
    const exists = db
      .prepare(`SELECT 1 FROM users WHERE LOWER(wechat_id) = LOWER(?)`)
      .get(candidate);
    if (!exists) return candidate;
  }
  return `ly_${Date.now().toString(36)}`;
}

      // Register (only username + password; nickname defaults to username and Liyu ID auto-generated)
      if (method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody<{
          username?: string;
          password?: string;
        }>(req);

        const username = (body.username ?? '').trim().toLowerCase();
        const password = body.password ?? '';

        if (!/^[a-z0-9_]{3,24}$/.test(username)) {
          sendError(res, 400, '用户名需为 3-24 位小写字母、数字或下划线');
          return;
        }
        if (password.length < 4) {
          sendError(res, 400, '密码长度至少为 4 位');
          return;
        }

        const exists = db
          .prepare(`SELECT 1 FROM users WHERE username = ?`)
          .get(username);
        if (exists) {
          sendError(res, 409, '该用户名已被注册');
          return;
        }

        const id = `u_${crypto.randomUUID().slice(0, 12)}`;
        const now = Date.now();
        const avatarColor = pickAvatarColor(username);
        const passwordHash = hashPassword(password);
        const liyuId = generateDefaultLiyuId(db);

        db.prepare(
          `INSERT INTO users (id, username, wechat_id, nickname, password_hash, avatar_color, avatar_media_id, handle_updated_at, signature, created_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, '', ?)`,
        ).run(id, username, liyuId, username, passwordHash, avatarColor, now);

        const user = getUserById(db, id)!;
        const token = signToken(user.id, user.username);
        sendJson(res, 201, { token, user });
        return;
      }

      // Login
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody<{ username?: string; password?: string }>(req);
        const identifier = (body.username ?? '').trim().toLowerCase();
        const password = body.password ?? '';

        const row = db
          .prepare(
            `SELECT id, username, wechat_id, nickname, password_hash, avatar_color, avatar_media_id, handle_updated_at, signature, created_at
             FROM users WHERE LOWER(username) = ? OR LOWER(wechat_id) = ?`,
          )
          .get(identifier, identifier) as
          | {
              id: string;
              username: string;
              wechat_id: string;
              nickname: string;
              password_hash: string;
              avatar_color: string;
              avatar_media_id: string | null;
              handle_updated_at: number | null;
              signature: string;
              created_at: number;
            }
          | undefined;

        if (!row || !verifyPassword(password, row.password_hash)) {
          sendError(res, 401, '账号或密码错误');
          return;
        }

        const user = mapUserRow(row);
        const token = signToken(user.id, user.username);
        sendJson(res, 200, { token, user });
        return;
      }

      // Media download / streaming (supports ?token= for <img>/<audio>, Range 206 for audio seeking, and ?download=1 for attachments)
      const mediaDownloadMatch = pathname.match(/^\/api\/media\/([a-zA-Z0-9_-]+)$/);
      if (method === 'GET' && mediaDownloadMatch) {
        const auth = authenticateRequest(req, url, true);
        if (!auth) {
          sendError(res, 401, 'Unauthorized');
          return;
        }
        const mediaId = mediaDownloadMatch[1];
        const row = db
          .prepare(`SELECT mime_type, size, storage_path, file_name FROM media_files WHERE id = ?`)
          .get(mediaId) as
          | { mime_type: string; size: number; storage_path: string; file_name: string }
          | undefined;

        if (!row || !fs.existsSync(row.storage_path)) {
          sendError(res, 404, 'Media not found');
          return;
        }

        const totalSize = fs.statSync(row.storage_path).size;
        const isDownload = url.searchParams.get('download') === '1';
        const downloadName = url.searchParams.get('name') || row.file_name;

        const baseHeaders: Record<string, string | number> = {
          'Content-Type': row.mime_type,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, max-age=31536000, immutable',
        };
        if (isDownload) {
          baseHeaders['Content-Disposition'] = buildContentDisposition(downloadName);
        }

        const rangeHeader = req.headers.range;
        if (rangeHeader && !isDownload) {
          const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
          if (!match) {
            res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
            res.end();
            return;
          }
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(totalSize - 1, Number(match[2])) : totalSize - 1;
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
            res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
            res.end();
            return;
          }
          res.writeHead(206, {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Content-Length': end - start + 1,
          });
          fs.createReadStream(row.storage_path, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          ...baseHeaders,
          'Content-Length': totalSize,
        });
        fs.createReadStream(row.storage_path).pipe(res);
        return;
      }

      // All remaining endpoints require Authorization Bearer token
      const auth = authenticateRequest(req, url, false);
      if (!auth) {
        sendError(res, 401, 'Unauthorized');
        return;
      }

      // Current profile
      if (method === 'GET' && pathname === '/api/auth/me') {
        const user = getUserById(db, auth.userId);
        if (!user) {
          sendError(res, 404, 'User not found');
          return;
        }
        sendJson(res, 200, { user });
        return;
      }

      // Update profile (supports nickname, signature, avatarColor, avatarMediaId, and once-per-year wechatId/Liyu ID)
      if (method === 'PATCH' && pathname === '/api/auth/profile') {
        const body = await readJsonBody<{
          nickname?: string;
          signature?: string;
          avatarColor?: string;
          avatarMediaId?: string | null;
          wechatId?: string;
        }>(req);

        const existing = getUserById(db, auth.userId);
        if (!existing) {
          sendError(res, 404, 'User not found');
          return;
        }

        const nickname = body.nickname !== undefined ? body.nickname.trim() : existing.nickname;
        const signature = body.signature !== undefined ? body.signature.trim() : existing.signature;
        const avatarColor = body.avatarColor !== undefined ? body.avatarColor.trim() : existing.avatarColor;
        const avatarMediaId =
          body.avatarMediaId !== undefined ? body.avatarMediaId : (existing.avatarMediaId ?? null);

        if (!nickname) {
          sendError(res, 400, '昵称不能为空');
          return;
        }

        let nextWechatId = existing.wechatId;
        let nextHandleUpdatedAt = existing.handleUpdatedAt ?? null;

        if (body.wechatId !== undefined) {
          const candidate = body.wechatId.trim();
          if (candidate.toLowerCase() !== existing.wechatId.toLowerCase()) {
            if (!/^[a-zA-Z][a-zA-Z0-9_-]{3,23}$/.test(candidate)) {
              sendError(res, 400, '梨语号需以字母开头，4-24位字母、数字、下划线或短横线');
              return;
            }
            const now = Date.now();
            if (existing.handleUpdatedAt && now - existing.handleUpdatedAt < ONE_YEAR_MS) {
              const nextDate = new Date(existing.handleUpdatedAt + ONE_YEAR_MS)
                .toISOString()
                .slice(0, 10);
              sendError(res, 400, `梨语号每年仅可修改一次，下次可修改日期：${nextDate}`);
              return;
            }
            const dup = db
              .prepare(`SELECT 1 FROM users WHERE LOWER(wechat_id) = LOWER(?) AND id != ?`)
              .get(candidate, auth.userId);
            if (dup) {
              sendError(res, 409, '该梨语号已被其他用户使用');
              return;
            }
            nextWechatId = candidate;
            nextHandleUpdatedAt = now;
          }
        }

        db.prepare(
          `UPDATE users
           SET nickname = ?, signature = ?, avatar_color = ?, avatar_media_id = ?, wechat_id = ?, handle_updated_at = ?
           WHERE id = ?`,
        ).run(
          nickname.slice(0, 32),
          signature.slice(0, 60),
          avatarColor || existing.avatarColor,
          avatarMediaId,
          nextWechatId,
          nextHandleUpdatedAt,
          auth.userId,
        );

        const updated = getUserById(db, auth.userId)!;
        sendJson(res, 200, { user: updated });
        return;
      }

      // Search users
      if (method === 'GET' && pathname === '/api/users/search') {
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
        if (!q) {
          sendJson(res, 200, { users: [] });
          return;
        }
        const likePattern = `%${q}%`;
        const rows = db
          .prepare(
            `SELECT id, username, wechat_id, nickname, avatar_color, avatar_media_id, handle_updated_at, signature, created_at
             FROM users
             WHERE id != ? AND (LOWER(username) LIKE ? OR LOWER(wechat_id) LIKE ? OR LOWER(nickname) LIKE ?)
             LIMIT 20`,
          )
          .all(auth.userId, likePattern, likePattern, likePattern) as Array<{
          id: string;
          username: string;
          wechat_id: string;
          nickname: string;
          avatar_color: string;
          avatar_media_id: string | null;
          handle_updated_at: number | null;
          signature: string;
          created_at: number;
        }>;

        const friendIds = new Set(
          (
            db
              .prepare(`SELECT friend_id FROM friendships WHERE user_id = ?`)
              .all(auth.userId) as Array<{ friend_id: string }>
          ).map((r) => r.friend_id),
        );

        const users = rows.map((r) => ({
          ...mapUserRow(r),
          isFriend: friendIds.has(r.id),
        }));
        sendJson(res, 200, { users });
        return;
      }

      // List friends
      if (method === 'GET' && pathname === '/api/friends') {
        const rows = db
          .prepare(
            `SELECT u.id, u.username, u.wechat_id, u.nickname, u.avatar_color, u.avatar_media_id, u.handle_updated_at, u.signature, u.created_at, f.remark
             FROM friendships f
             JOIN users u ON u.id = f.friend_id
             WHERE f.user_id = ?
             ORDER BY u.nickname ASC`,
          )
          .all(auth.userId) as Array<{
          id: string;
          username: string;
          wechat_id: string;
          nickname: string;
          avatar_color: string;
          avatar_media_id: string | null;
          handle_updated_at: number | null;
          signature: string;
          created_at: number;
          remark: string | null;
        }>;
        const friends: UserProfile[] = rows.map((r) => ({
          ...mapUserRow(r),
          remark: r.remark || '',
        }));
        sendJson(res, 200, { friends });
        return;
      }

      // Update friend remark
      const friendRemarkMatch = pathname.match(/^\/api\/friends\/([a-zA-Z0-9_-]+)\/remark$/);
      if (method === 'PATCH' && friendRemarkMatch) {
        const friendId = friendRemarkMatch[1];
        const exists = db
          .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
          .get(auth.userId, friendId);
        if (!exists) {
          sendError(res, 404, '对方不是你的好友');
          return;
        }
        const body = await readJsonBody<{ remark?: string }>(req);
        const remark = (body.remark ?? '').trim().slice(0, 32);
        db.prepare(`UPDATE friendships SET remark = ? WHERE user_id = ? AND friend_id = ?`).run(
          remark,
          auth.userId,
          friendId,
        );
        sendJson(res, 200, { ok: true, friendId, remark });
        return;
      }

      // Remove friend
      const deleteFriendMatch = pathname.match(/^\/api\/friends\/([a-zA-Z0-9_-]+)$/);
      if (method === 'DELETE' && deleteFriendMatch && deleteFriendMatch[1] !== 'requests') {
        const friendId = deleteFriendMatch[1];
        const exists = db
          .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
          .get(auth.userId, friendId);
        if (!exists) {
          sendError(res, 404, '对方不是你的好友');
          return;
        }
        const now = Date.now();
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(`DELETE FROM friendships WHERE user_id = ? AND friend_id = ?`).run(
            auth.userId,
            friendId,
          );
          db.prepare(`DELETE FROM friendships WHERE user_id = ? AND friend_id = ?`).run(
            friendId,
            auth.userId,
          );
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        const seq = enqueueRelayEvent(
          db,
          friendId,
          'friend_removed',
          { friendId: auth.userId },
          now,
        );
        wsHub.notifyUser(friendId, seq);
        sendJson(res, 200, { ok: true, friendId });
        return;
      }

      // List friend requests (both incoming and outgoing)
      if (method === 'GET' && pathname === '/api/friends/requests') {
        const rows = db
          .prepare(
            `SELECT id, from_user_id, to_user_id, greeting, status, created_at, updated_at
             FROM friend_requests
             WHERE to_user_id = ? OR from_user_id = ?
             ORDER BY updated_at DESC`,
          )
          .all(auth.userId, auth.userId) as Array<{
          id: string;
          from_user_id: string;
          to_user_id: string;
          greeting: string;
          status: 'pending' | 'accepted' | 'rejected';
          created_at: number;
          updated_at: number;
        }>;

        const requests: FriendRequest[] = rows.map((r) => ({
          id: r.id,
          fromUserId: r.from_user_id,
          toUserId: r.to_user_id,
          greeting: r.greeting,
          status: r.status,
          createdAt: Number(r.created_at),
          updatedAt: Number(r.updated_at),
          fromUser: getUserById(db, r.from_user_id) ?? undefined,
          toUser: getUserById(db, r.to_user_id) ?? undefined,
        }));

        sendJson(res, 200, { requests });
        return;
      }

      // Send friend request
      if (method === 'POST' && pathname === '/api/friends/requests') {
        const body = await readJsonBody<{ toUserId?: string; greeting?: string }>(req);
        const toUserId = (body.toUserId ?? '').trim();
        const greeting = (body.greeting ?? '你好，请求添加你为好友').trim().slice(0, 80);

        if (!toUserId || toUserId === auth.userId) {
          sendError(res, 400, '目标用户无效');
          return;
        }

        const targetUser = getUserById(db, toUserId);
        if (!targetUser) {
          sendError(res, 404, '用户不存在');
          return;
        }

        const alreadyFriend = db
          .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
          .get(auth.userId, toUserId);
        if (alreadyFriend) {
          sendError(res, 409, '你们已经是好友了');
          return;
        }

        const now = Date.now();
        const existingReq = db
          .prepare(`SELECT id FROM friend_requests WHERE from_user_id = ? AND to_user_id = ?`)
          .get(auth.userId, toUserId) as { id: string } | undefined;

        let reqId: string;
        if (existingReq) {
          reqId = existingReq.id;
          db.prepare(
            `UPDATE friend_requests SET greeting = ?, status = 'pending', updated_at = ? WHERE id = ?`,
          ).run(greeting, now, reqId);
        } else {
          reqId = `fr_${crypto.randomUUID().slice(0, 12)}`;
          db.prepare(
            `INSERT INTO friend_requests (id, from_user_id, to_user_id, greeting, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
          ).run(reqId, auth.userId, toUserId, greeting, now, now);
        }

        const requestObj: FriendRequest = {
          id: reqId,
          fromUserId: auth.userId,
          toUserId,
          greeting,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
          fromUser: getUserById(db, auth.userId) ?? undefined,
          toUser: targetUser,
        };

        const seq = enqueueRelayEvent(db, toUserId, 'friend_request', { request: requestObj }, now);
        wsHub.notifyUser(toUserId, seq);

        sendJson(res, 201, { request: requestObj });
        return;
      }

      // Respond to friend request
      const respondMatch = pathname.match(/^\/api\/friends\/requests\/([a-zA-Z0-9_-]+)\/respond$/);
      if (method === 'POST' && respondMatch) {
        const reqId = respondMatch[1];
        const body = await readJsonBody<{ action?: 'accept' | 'reject' }>(req);
        if (body.action !== 'accept' && body.action !== 'reject') {
          sendError(res, 400, 'Invalid action');
          return;
        }

        const row = db
          .prepare(
            `SELECT id, from_user_id, to_user_id, greeting, status, created_at, updated_at
             FROM friend_requests WHERE id = ?`,
          )
          .get(reqId) as
          | {
              id: string;
              from_user_id: string;
              to_user_id: string;
              greeting: string;
              status: string;
              created_at: number;
              updated_at: number;
            }
          | undefined;

        if (!row || row.to_user_id !== auth.userId) {
          sendError(res, 404, '好友申请不存在');
          return;
        }

        const now = Date.now();
        const nextStatus = body.action === 'accept' ? 'accepted' : 'rejected';

        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(`UPDATE friend_requests SET status = ?, updated_at = ? WHERE id = ?`).run(
            nextStatus,
            now,
            reqId,
          );
          if (nextStatus === 'accepted') {
            db.prepare(
              `INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
            ).run(row.from_user_id, row.to_user_id, now);
            db.prepare(
              `INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
            ).run(row.to_user_id, row.from_user_id, now);
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        if (nextStatus === 'accepted') {
          const me = getUserById(db, auth.userId)!;
          const requester = getUserById(db, row.from_user_id)!;

          const seqToRequester = enqueueRelayEvent(
            db,
            row.from_user_id,
            'friend_accepted',
            { friend: me, requestId: reqId },
            now,
          );
          wsHub.notifyUser(row.from_user_id, seqToRequester);
          wsHub.syncPresenceForPair(row.from_user_id, row.to_user_id);

          sendJson(res, 200, { status: 'accepted', friend: requester });
          return;
        }

        sendJson(res, 200, { status: 'rejected' });
        return;
      }

      // List groups
      if (method === 'GET' && pathname === '/api/groups') {
        const groups = listGroupsForUser(db, auth.userId);
        sendJson(res, 200, { groups });
        return;
      }

      // Create group
      if (method === 'POST' && pathname === '/api/groups') {
        const body = await readJsonBody<{ name?: string; memberIds?: string[] }>(req);
        const name = (body.name ?? '').trim();
        const inputMembers = Array.isArray(body.memberIds) ? body.memberIds : [];
        const uniqueMembers = Array.from(new Set([auth.userId, ...inputMembers])).filter(Boolean);

        if (!name) {
          sendError(res, 400, '群名称不能为空');
          return;
        }
        if (uniqueMembers.length < 2) {
          sendError(res, 400, '请至少选择一位好友加入群聊');
          return;
        }

        // Verify all invited members are friends of creator
        for (const uid of uniqueMembers) {
          if (uid === auth.userId) continue;
          const isFriend = db
            .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
            .get(auth.userId, uid);
          if (!isFriend) {
            sendError(res, 400, '只能邀请好友加入群聊');
            return;
          }
        }

        const groupId = `grp_${crypto.randomUUID().slice(0, 12)}`;
        const now = Date.now();

        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(
            `INSERT INTO groups (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
          ).run(groupId, name.slice(0, 40), auth.userId, now, now);

          const insertMember = db.prepare(
            `INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)`,
          );
          for (const uid of uniqueMembers) {
            insertMember.run(groupId, uid, uid === auth.userId ? 'owner' : 'member', now);
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        const group = getGroupById(db, groupId)!;
        const creator = getUserById(db, auth.userId)!;
        const systemTip = `${creator.nickname} 创建了群聊「${group.name}」`;

        const sysMsg: ChatMessagePayload = {
          serverMsgId: `srv_${crypto.randomUUID()}`,
          clientMsgId: `sys_${crypto.randomUUID()}`,
          convId: makeGroupConvId(groupId),
          convType: 'group',
          senderId: auth.userId,
          targetId: groupId,
          msgType: 'system',
          content: systemTip,
          createdAt: now,
        };

        for (const m of group.members) {
          const seq1 = enqueueRelayEvent(db, m.userId, 'group_updated', { group, systemTip }, now);
          const seq2 = enqueueRelayEvent(db, m.userId, 'chat_message', sysMsg, now);
          wsHub.notifyUser(m.userId, Math.max(seq1, seq2));
        }

        sendJson(res, 201, { group });
        return;
      }

      // Add group members
      const addMembersMatch = pathname.match(/^\/api\/groups\/([a-zA-Z0-9_-]+)\/members$/);
      if (method === 'POST' && addMembersMatch) {
        const groupId = addMembersMatch[1];
        const body = await readJsonBody<{ memberIds?: string[] }>(req);
        const memberIds = Array.isArray(body.memberIds) ? body.memberIds : [];

        const isMember = db
          .prepare(`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`)
          .get(groupId, auth.userId);
        if (!isMember) {
          sendError(res, 403, '只有群成员才能邀请新成员');
          return;
        }

        const now = Date.now();
        const addedNames: string[] = [];
        for (const uid of memberIds) {
          const isFriend = db
            .prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?`)
            .get(auth.userId, uid);
          if (!isFriend) continue;
          const exists = db
            .prepare(`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`)
            .get(groupId, uid);
          if (exists) continue;
          db.prepare(
            `INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
          ).run(groupId, uid, now);
          const u = getUserById(db, uid);
          if (u) addedNames.push(u.nickname);
        }

        if (addedNames.length > 0) {
          db.prepare(`UPDATE groups SET updated_at = ? WHERE id = ?`).run(now, groupId);
        }

        const group = getGroupById(db, groupId)!;
        if (addedNames.length > 0) {
          const inviter = getUserById(db, auth.userId)!;
          const systemTip = `${inviter.nickname} 邀请 ${addedNames.join('、')} 加入了群聊`;
          const sysMsg: ChatMessagePayload = {
            serverMsgId: `srv_${crypto.randomUUID()}`,
            clientMsgId: `sys_${crypto.randomUUID()}`,
            convId: makeGroupConvId(groupId),
            convType: 'group',
            senderId: auth.userId,
            targetId: groupId,
            msgType: 'system',
            content: systemTip,
            createdAt: now,
          };
          for (const m of group.members) {
            const seq1 = enqueueRelayEvent(db, m.userId, 'group_updated', { group, systemTip }, now);
            const seq2 = enqueueRelayEvent(db, m.userId, 'chat_message', sysMsg, now);
            wsHub.notifyUser(m.userId, Math.max(seq1, seq2));
          }
        }

        sendJson(res, 200, { group });
        return;
      }

      // Rename group
      const renameGroupMatch = pathname.match(/^\/api\/groups\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && renameGroupMatch) {
        const groupId = renameGroupMatch[1];
        const body = await readJsonBody<{ name?: string }>(req);
        const name = (body.name ?? '').trim();
        if (!name) {
          sendError(res, 400, '群名称不能为空');
          return;
        }

        const isMember = db
          .prepare(`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`)
          .get(groupId, auth.userId);
        if (!isMember) {
          sendError(res, 403, '你不是该群成员');
          return;
        }

        const now = Date.now();
        db.prepare(`UPDATE groups SET name = ?, updated_at = ? WHERE id = ?`).run(
          name.slice(0, 40),
          now,
          groupId,
        );
        const group = getGroupById(db, groupId)!;
        const editor = getUserById(db, auth.userId)!;
        const systemTip = `${editor.nickname} 修改群名为「${group.name}」`;

        const sysMsg: ChatMessagePayload = {
          serverMsgId: `srv_${crypto.randomUUID()}`,
          clientMsgId: `sys_${crypto.randomUUID()}`,
          convId: makeGroupConvId(groupId),
          convType: 'group',
          senderId: auth.userId,
          targetId: groupId,
          msgType: 'system',
          content: systemTip,
          createdAt: now,
        };

        for (const m of group.members) {
          const seq1 = enqueueRelayEvent(db, m.userId, 'group_updated', { group, systemTip }, now);
          const seq2 = enqueueRelayEvent(db, m.userId, 'chat_message', sysMsg, now);
          wsHub.notifyUser(m.userId, Math.max(seq1, seq2));
        }

        sendJson(res, 200, { group });
        return;
      }

      // SyncKey incremental pull
      if (method === 'GET' && pathname === '/api/sync') {
        const since = Math.max(0, Number(url.searchParams.get('since') ?? '0') || 0);
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? '100') || 100));
        const now = Date.now();

        const rows = db
          .prepare(
            `SELECT seq, event_type, payload, created_at
             FROM relay_events
             WHERE recipient_id = ? AND seq > ? AND expires_at > ?
             ORDER BY seq ASC
             LIMIT ?`,
          )
          .all(auth.userId, since, now, limit + 1) as Array<{
          seq: number;
          event_type: string;
          payload: string;
          created_at: number;
        }>;

        const hasMore = rows.length > limit;
        const slice = hasMore ? rows.slice(0, limit) : rows;
        const events: SyncEvent[] = slice.map((r) => ({
          seq: Number(r.seq),
          eventType: r.event_type as SyncEvent['eventType'],
          createdAt: Number(r.created_at),
          payload: JSON.parse(r.payload) as SyncEvent['payload'],
        }));

        const latestSeq =
          events.length > 0 ? events[events.length - 1].seq : since;

        sendJson(res, 200, { events, latestSeq, hasMore });
        return;
      }

      // SyncKey ack — deletes confirmed relay events from server (WeChat Local-First!)
      if (method === 'POST' && pathname === '/api/sync/ack') {
        const body = await readJsonBody<{ upToSeq?: number }>(req);
        const upToSeq = Number(body.upToSeq);
        if (!Number.isFinite(upToSeq) || upToSeq < 0) {
          sendError(res, 400, 'Invalid upToSeq');
          return;
        }

        const delResult = db
          .prepare(`DELETE FROM relay_events WHERE recipient_id = ? AND seq <= ?`)
          .run(auth.userId, upToSeq);

        // Opportunistically purge expired relay events
        db.prepare(`DELETE FROM relay_events WHERE expires_at <= ?`).run(Date.now());

        sendJson(res, 200, {
          ok: true,
          ackedUpToSeq: upToSeq,
          deletedCount: Number(delResult.changes),
        });
        return;
      }

      // Moments (server-persisted social feed, visible to self + mutual friends)
      if (method === 'GET' && pathname === '/api/moments') {
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? '30') || 30));
        const before = Number(url.searchParams.get('before') ?? '0') || Number.MAX_SAFE_INTEGER;
        const visibleIds = [auth.userId, ...listFriendIds(db, auth.userId)];
        const placeholders = visibleIds.map(() => '?').join(',');

        const rows = db
          .prepare(
            `SELECT id FROM moments
             WHERE author_id IN (${placeholders}) AND created_at < ?
             ORDER BY created_at DESC
             LIMIT ?`,
          )
          .all(...visibleIds, before, limit) as Array<{ id: string }>;

        const posts: MomentPost[] = [];
        for (const r of rows) {
          const post = getMomentPostById(db, r.id);
          if (post) posts.push(post);
        }
        sendJson(res, 200, { moments: posts });
        return;
      }

      if (method === 'POST' && pathname === '/api/moments') {
        const body = await readJsonBody<{ content?: string; imageIds?: string[] }>(req);
        const content = (body.content ?? '').trim().slice(0, 1000);
        const imageIds = Array.isArray(body.imageIds)
          ? body.imageIds.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 9)
          : [];

        if (!content && imageIds.length === 0) {
          sendError(res, 400, '请输入文字或至少添加一张图片');
          return;
        }

        const momentId = `mom_${crypto.randomUUID().slice(0, 12)}`;
        const now = Date.now();
        db.prepare(
          `INSERT INTO moments (id, author_id, content, image_ids_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(momentId, auth.userId, content, JSON.stringify(imageIds), now);

        const moment = getMomentPostById(db, momentId)!;
        const friendIds = listFriendIds(db, auth.userId);
        for (const fid of friendIds) {
          const seq = enqueueRelayEvent(
            db,
            fid,
            'moment_updated',
            { momentId, actorId: auth.userId, action: 'post' },
            now,
          );
          wsHub.notifyUser(fid, seq);
        }

        sendJson(res, 201, { moment });
        return;
      }

      const deleteMomentMatch = pathname.match(/^\/api\/moments\/([a-zA-Z0-9_-]+)$/);
      if (method === 'DELETE' && deleteMomentMatch) {
        const momentId = deleteMomentMatch[1];
        const row = db
          .prepare(`SELECT author_id FROM moments WHERE id = ?`)
          .get(momentId) as { author_id: string } | undefined;
        if (!row) {
          sendError(res, 404, '动态不存在');
          return;
        }
        if (row.author_id !== auth.userId) {
          sendError(res, 403, '只能删除自己发布的动态');
          return;
        }
        db.prepare(`DELETE FROM moments WHERE id = ?`).run(momentId);
        sendJson(res, 200, { ok: true });
        return;
      }

      const likeMomentMatch = pathname.match(/^\/api\/moments\/([a-zA-Z0-9_-]+)\/like$/);
      if (method === 'POST' && likeMomentMatch) {
        const momentId = likeMomentMatch[1];
        const row = db
          .prepare(`SELECT author_id FROM moments WHERE id = ?`)
          .get(momentId) as { author_id: string } | undefined;
        if (!row) {
          sendError(res, 404, '动态不存在');
          return;
        }
        if (!canViewMoment(db, auth.userId, row.author_id)) {
          sendError(res, 403, '无权操作该动态');
          return;
        }

        const existingLike = db
          .prepare(`SELECT 1 FROM moment_likes WHERE moment_id = ? AND user_id = ?`)
          .get(momentId, auth.userId);

        let liked = false;
        const now = Date.now();
        if (existingLike) {
          db.prepare(`DELETE FROM moment_likes WHERE moment_id = ? AND user_id = ?`).run(
            momentId,
            auth.userId,
          );
          liked = false;
        } else {
          db.prepare(
            `INSERT INTO moment_likes (moment_id, user_id, created_at) VALUES (?, ?, ?)`,
          ).run(momentId, auth.userId, now);
          liked = true;
          if (row.author_id !== auth.userId) {
            const seq = enqueueRelayEvent(
              db,
              row.author_id,
              'moment_updated',
              { momentId, actorId: auth.userId, action: 'like' },
              now,
            );
            wsHub.notifyUser(row.author_id, seq);
          }
        }

        const moment = getMomentPostById(db, momentId)!;
        sendJson(res, 200, { liked, moment });
        return;
      }

      const commentMomentMatch = pathname.match(/^\/api\/moments\/([a-zA-Z0-9_-]+)\/comments$/);
      if (method === 'POST' && commentMomentMatch) {
        const momentId = commentMomentMatch[1];
        const row = db
          .prepare(`SELECT author_id FROM moments WHERE id = ?`)
          .get(momentId) as { author_id: string } | undefined;
        if (!row) {
          sendError(res, 404, '动态不存在');
          return;
        }
        if (!canViewMoment(db, auth.userId, row.author_id)) {
          sendError(res, 403, '无权评论该动态');
          return;
        }

        const body = await readJsonBody<{ content?: string; replyToUserId?: string }>(req);
        const content = (body.content ?? '').trim().slice(0, 500);
        const replyToUserId = body.replyToUserId ? body.replyToUserId.trim() : null;
        if (!content) {
          sendError(res, 400, '评论内容不能为空');
          return;
        }

        const commentId = `mc_${crypto.randomUUID().slice(0, 12)}`;
        const now = Date.now();
        db.prepare(
          `INSERT INTO moment_comments (id, moment_id, user_id, reply_to_user_id, content, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(commentId, momentId, auth.userId, replyToUserId || null, content, now);

        const notifyTargets = new Set<string>();
        if (row.author_id !== auth.userId) notifyTargets.add(row.author_id);
        if (replyToUserId && replyToUserId !== auth.userId) notifyTargets.add(replyToUserId);
        for (const uid of notifyTargets) {
          const seq = enqueueRelayEvent(
            db,
            uid,
            'moment_updated',
            { momentId, actorId: auth.userId, action: 'comment' },
            now,
          );
          wsHub.notifyUser(uid, seq);
        }

        const moment = getMomentPostById(db, momentId)!;
        sendJson(res, 201, { moment });
        return;
      }

      const deleteCommentMatch = pathname.match(
        /^\/api\/moments\/([a-zA-Z0-9_-]+)\/comments\/([a-zA-Z0-9_-]+)$/,
      );
      if (method === 'DELETE' && deleteCommentMatch) {
        const [, momentId, commentId] = deleteCommentMatch;
        const commentRow = db
          .prepare(
            `SELECT mc.user_id, m.author_id AS moment_author_id
             FROM moment_comments mc
             JOIN moments m ON m.id = mc.moment_id
             WHERE mc.id = ? AND mc.moment_id = ?`,
          )
          .get(commentId, momentId) as
          | { user_id: string; moment_author_id: string }
          | undefined;

        if (!commentRow) {
          sendError(res, 404, '评论不存在');
          return;
        }
        if (
          commentRow.user_id !== auth.userId &&
          commentRow.moment_author_id !== auth.userId
        ) {
          sendError(res, 403, '无权删除该评论');
          return;
        }
        db.prepare(`DELETE FROM moment_comments WHERE id = ?`).run(commentId);
        const moment = getMomentPostById(db, momentId)!;
        sendJson(res, 200, { moment });
        return;
      }

      // Media upload (image / voice / file, JSON base64 with SHA-256 deduplication)
      if (method === 'POST' && pathname === '/api/media/upload') {
        const body = await readJsonBody<{
          dataBase64?: string;
          mimeType?: string;
          fileName?: string;
          kind?: 'image' | 'voice' | 'file';
        }>(req, 38 * 1024 * 1024);

        const kind = body.kind ?? 'image';
        const mimeType = normalizeMimeType(body.mimeType ?? '') || 'application/octet-stream';
        const rawBase64 = (body.dataBase64 ?? '').replace(/^data:[^;]+;base64,/, '');
        if (!rawBase64) {
          sendError(res, 400, '上传内容不能为空');
          return;
        }

        const buffer = Buffer.from(rawBase64, 'base64');
        let ext = '';

        if (kind === 'image') {
          ext = ALLOWED_IMAGE_MIME[mimeType] ?? '';
          if (!ext) {
            sendError(res, 400, '仅支持 PNG / JPG / GIF / WEBP 图片');
            return;
          }
          if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
            sendError(res, 400, '图片大小必须在 1B 到 10MB 之间');
            return;
          }
        } else if (kind === 'voice') {
          ext = ALLOWED_VOICE_MIME[mimeType] ?? '';
          if (!ext) {
            sendError(res, 400, '不支持的语音格式');
            return;
          }
          if (buffer.length === 0 || buffer.length > MAX_VOICE_BYTES) {
            sendError(res, 400, '语音大小必须在 1B 到 10MB 之间');
            return;
          }
        } else if (kind === 'file') {
          const origName = (body.fileName ?? 'file.bin').trim();
          const parsedExt = path.extname(origName).toLowerCase();
          if (BLOCKED_FILE_EXTS.has(parsedExt)) {
            sendError(res, 400, '出于安全考虑，不支持发送可执行脚本或安装包');
            return;
          }
          if (buffer.length === 0 || buffer.length > MAX_FILE_BYTES) {
            sendError(res, 400, '文件大小必须在 1B 到 25MB 之间');
            return;
          }
          ext = parsedExt.replace(/^\./, '').replace(/[^a-z0-9]/g, '') || 'bin';
        } else {
          sendError(res, 400, 'Invalid upload kind');
          return;
        }

        const requestedFileName =
          (body.fileName ?? `${kind}.${ext}`).replace(/[^\w.\-\u4e00-\u9fa5 ]/g, '_').trim() ||
          `${kind}.${ext}`;

        const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
        const existing = db
          .prepare(`SELECT id, mime_type, size FROM media_files WHERE sha256 = ?`)
          .get(sha256) as
          | { id: string; mime_type: string; size: number }
          | undefined;

        if (existing) {
          sendJson(res, 200, {
            mediaId: existing.id,
            mimeType: existing.mime_type,
            size: Number(existing.size),
            fileName: requestedFileName,
            deduplicated: true,
          });
          return;
        }

        const mediaId = `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const storagePath = path.join(paths.mediaDir, `${sha256}.${ext}`);
        fs.writeFileSync(storagePath, buffer);

        db.prepare(
          `INSERT INTO media_files (id, sha256, mime_type, size, file_name, storage_path, uploader_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          mediaId,
          sha256,
          mimeType,
          buffer.length,
          requestedFileName,
          storagePath,
          auth.userId,
          Date.now(),
        );

        sendJson(res, 201, {
          mediaId,
          mimeType,
          size: buffer.length,
          fileName: requestedFileName,
          deduplicated: false,
        });
        return;
      }

      sendError(res, 404, 'Not Found');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal server error';
      sendError(res, 500, message);
    }
  };
}
