import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';
import type { GroupInfo, GroupMemberInfo, UserProfile } from '../../shared/protocol.ts';
import { makeDirectConvId, makeGroupConvId } from '../../shared/protocol.ts';

export const RELAY_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days offline queue

interface UserRow {
  id: string;
  username: string;
  wechat_id: string;
  nickname: string;
  avatar_color: string;
  avatar_media_id?: string | null;
  handle_updated_at?: number | null;
  signature: string;
  created_at: number;
}

export function mapUserRow(row: UserRow): UserProfile {
  return {
    id: row.id,
    username: row.username,
    wechatId: row.wechat_id,
    nickname: row.nickname,
    avatarColor: row.avatar_color,
    avatarMediaId: row.avatar_media_id ?? null,
    handleUpdatedAt:
      row.handle_updated_at !== null && row.handle_updated_at !== undefined
        ? Number(row.handle_updated_at)
        : null,
    signature: row.signature,
    createdAt: Number(row.created_at),
  };
}

export function getUserById(db: DatabaseSync, userId: string): UserProfile | null {
  const row = db
    .prepare(
      `SELECT id, username, wechat_id, nickname, avatar_color, avatar_media_id, handle_updated_at, signature, created_at
       FROM users WHERE id = ?`,
    )
    .get(userId) as UserRow | undefined;
  return row ? mapUserRow(row) : null;
}

export function getGroupById(db: DatabaseSync, groupId: string): GroupInfo | null {
  const groupRow = db
    .prepare(`SELECT id, name, owner_id, created_at, updated_at FROM groups WHERE id = ?`)
    .get(groupId) as
    | {
        id: string;
        name: string;
        owner_id: string;
        created_at: number;
        updated_at: number;
      }
    | undefined;
  if (!groupRow) return null;

  const memberRows = db
    .prepare(
      `SELECT gm.user_id, gm.role, gm.joined_at, u.nickname, u.username, u.wechat_id, u.avatar_color, u.avatar_media_id
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY CASE WHEN gm.role = 'owner' THEN 0 ELSE 1 END, gm.joined_at ASC`,
    )
    .all(groupId) as Array<{
    user_id: string;
    role: 'owner' | 'member';
    joined_at: number;
    nickname: string;
    username: string;
    wechat_id: string;
    avatar_color: string;
    avatar_media_id: string | null;
  }>;

  const members: GroupMemberInfo[] = memberRows.map((m) => ({
    userId: m.user_id,
    role: m.role,
    joinedAt: Number(m.joined_at),
    nickname: m.nickname,
    username: m.username,
    wechatId: m.wechat_id,
    avatarColor: m.avatar_color,
    avatarMediaId: m.avatar_media_id ?? null,
  }));

  return {
    id: groupRow.id,
    name: groupRow.name,
    ownerId: groupRow.owner_id,
    createdAt: Number(groupRow.created_at),
    updatedAt: Number(groupRow.updated_at),
    members,
  };
}

export function listGroupsForUser(db: DatabaseSync, userId: string): GroupInfo[] {
  const rows = db
    .prepare(
      `SELECT g.id FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = ?
       ORDER BY g.updated_at DESC`,
    )
    .all(userId) as Array<{ id: string }>;

  const result: GroupInfo[] = [];
  for (const row of rows) {
    const info = getGroupById(db, row.id);
    if (info) result.push(info);
  }
  return result;
}

export function enqueueRelayEvent(
  db: DatabaseSync,
  recipientId: string,
  eventType: string,
  payload: unknown,
  createdAt = Date.now(),
): number {
  const expiresAt = createdAt + RELAY_TTL_MS;
  const res = db
    .prepare(
      `INSERT INTO relay_events (recipient_id, event_type, payload, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(recipientId, eventType, JSON.stringify(payload), createdAt, expiresAt);
  return Number(res.lastInsertRowid);
}

export function seedInitialData(db: DatabaseSync): void {
  const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as {
    cnt: number;
  };
  if (Number(countRow.cnt) > 0) return;

  const now = Date.now();
  const demoPasswordHash = hashPassword('123456');

  const users = [
    {
      id: 'u_alice',
      username: 'alice',
      wechatId: 'wx_alice',
      nickname: 'Alice 林汐',
      avatarColor: '#07C160',
      signature: 'Local-First 架构探索中',
    },
    {
      id: 'u_bob',
      username: 'bob',
      wechatId: 'wx_bob',
      nickname: 'Bob 陈默',
      avatarColor: '#2782D7',
      signature: '随时保持联系',
    },
    {
      id: 'u_charlie',
      username: 'charlie',
      wechatId: 'wx_charlie',
      nickname: 'Charlie 苏哲',
      avatarColor: '#FA9D3B',
      signature: '搜 wx_charlie 加我好友',
    },
  ];

  const insertUser = db.prepare(
    `INSERT INTO users (id, username, wechat_id, nickname, password_hash, avatar_color, signature, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  for (const u of users) {
    insertUser.run(
      u.id,
      u.username,
      u.wechatId,
      u.nickname,
      demoPasswordHash,
      u.avatarColor,
      u.signature,
      now,
    );
  }

  // Alice and Bob are mutual friends; Charlie is searchable for friend request flow.
  const insertFriend = db.prepare(
    `INSERT INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
  );
  insertFriend.run('u_alice', 'u_bob', now);
  insertFriend.run('u_bob', 'u_alice', now);

  const groupId = 'grp_demo_team';
  db.prepare(
    `INSERT INTO groups (id, name, owner_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(groupId, '产品研发群', 'u_alice', now, now);

  const insertMember = db.prepare(
    `INSERT INTO group_members (group_id, user_id, role, joined_at)
     VALUES (?, ?, ?, ?)`,
  );
  insertMember.run(groupId, 'u_alice', 'owner', now);
  insertMember.run(groupId, 'u_bob', 'member', now);

  // Enqueue welcome relay messages for Alice & Bob so first login sync demonstrates SyncKey pull & ack.
  const dmConvId = makeDirectConvId('u_alice', 'u_bob');
  const dmMsgId = `srv_${crypto.randomUUID()}`;
  enqueueRelayEvent(
    db,
    'u_alice',
    'chat_message',
    {
      serverMsgId: dmMsgId,
      clientMsgId: 'seed_dm_welcome_1',
      convId: dmConvId,
      convType: 'direct',
      senderId: 'u_bob',
      targetId: 'u_alice',
      msgType: 'text',
      content: '嗨 Alice，我已经连上 WeFlow 啦！这条消息是通过 SyncKey 增量拉取并保存到你本地 SQLite 的。',
      createdAt: now - 30_000,
    },
    now - 30_000,
  );

  const grpConvId = makeGroupConvId(groupId);
  const grpMsgId = `srv_${crypto.randomUUID()}`;
  const grpPayload = {
    serverMsgId: grpMsgId,
    clientMsgId: 'seed_grp_welcome_1',
    convId: grpConvId,
    convType: 'group',
    senderId: 'u_bob',
    targetId: groupId,
    msgType: 'text',
    content: '欢迎来到「产品研发群」，可以试试发送文字、Emoji 或粘贴图片！',
    createdAt: now - 15_000,
  };
  enqueueRelayEvent(db, 'u_alice', 'chat_message', grpPayload, now - 15_000);
  enqueueRelayEvent(db, 'u_bob', 'chat_message', grpPayload, now - 15_000);
}

export function seedInitialMoments(db: DatabaseSync): void {
  const cntRow = db.prepare(`SELECT COUNT(*) AS cnt FROM moments`).get() as { cnt: number };
  if (Number(cntRow.cnt) > 0) return;

  const alice = db.prepare(`SELECT id FROM users WHERE id = 'u_alice'`).get();
  const bob = db.prepare(`SELECT id FROM users WHERE id = 'u_bob'`).get();
  if (!alice || !bob) return;

  const now = Date.now();
  const m1 = 'mom_seed_1';
  const m2 = 'mom_seed_2';

  db.prepare(
    `INSERT INTO moments (id, author_id, content, image_ids_json, created_at)
     VALUES (?, ?, ?, '[]', ?)`,
  ).run(m1, 'u_alice', '今天把桌面的聊天界面打磨完了，清爽的海盐蓝看着真舒服。', now - 3_600_000);

  db.prepare(
    `INSERT INTO moments (id, author_id, content, image_ids_json, created_at)
     VALUES (?, ?, ?, '[]', ?)`,
  ).run(m2, 'u_bob', '下午茶时间到，大家今天忙得怎么样？', now - 1_800_000);

  db.prepare(
    `INSERT OR IGNORE INTO moment_likes (moment_id, user_id, created_at) VALUES (?, ?, ?)`,
  ).run(m1, 'u_bob', now - 3_200_000);

  db.prepare(
    `INSERT INTO moment_comments (id, moment_id, user_id, reply_to_user_id, content, created_at)
     VALUES (?, ?, ?, NULL, ?, ?)`,
  ).run('mc_seed_1', m1, 'u_bob', '界面确实很干净，点赞！', now - 3_000_000);
}
