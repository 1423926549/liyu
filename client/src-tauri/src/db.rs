use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalConversation {
    pub conv_id: String,
    pub conv_type: String,
    pub target_id: String,
    pub title: String,
    pub avatar_color: String,
    pub last_msg_preview: String,
    pub last_msg_time: i64,
    pub unread_count: i64,
    pub pinned: bool,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub has_mention: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMessage {
    pub local_id: Option<i64>,
    pub client_msg_id: String,
    pub server_msg_id: Option<String>,
    pub conv_id: String,
    pub conv_type: String,
    pub sender_id: String,
    pub target_id: String,
    pub msg_type: String,
    pub content: String,
    pub media_id: Option<String>,
    pub media_meta_json: Option<String>,
    pub status: String,
    pub created_at: i64,
    pub is_mine: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalContact {
    pub user_id: String,
    pub username: String,
    pub wechat_id: String,
    pub nickname: String,
    #[serde(default)]
    pub remark: Option<String>,
    pub avatar_color: String,
    pub avatar_media_id: Option<String>,
    pub signature: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub chat_data_dir: String,
    pub file_storage_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalGroup {
    pub group_id: String,
    pub name: String,
    pub owner_id: String,
    pub members_json: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageStats {
    pub db_path: String,
    pub file_size_bytes: u64,
    pub message_count: i64,
    pub conversation_count: i64,
    pub contact_count: i64,
    pub sync_key: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMessageHit {
    pub conv_id: String,
    pub conv_title: String,
    pub client_msg_id: String,
    pub content: String,
    pub created_at: i64,
}

pub struct UserDb {
    #[allow(dead_code)]
    pub user_id: String,
    pub path: PathBuf,
    pub conn: Connection,
}

pub struct LocalDbManager {
    inner: Mutex<Option<UserDb>>,
}

impl Default for LocalDbManager {
    fn default() -> Self {
        Self::new()
    }
}

fn format_db_preview(msg_type: &str, content: &str) -> String {
    match msg_type {
        "image" => "[图片]".to_string(),
        "voice" => "[语音]".to_string(),
        "file" => format!("[文件] {content}"),
        _ => {
            let unbotted = if content.starts_with("[liyu_bot:") {
                if let Some(idx) = content.find("]\n") {
                    &content[idx + 2..]
                } else {
                    content
                }
            } else {
                content
            };
            let body = if unbotted.starts_with("[liyu_quote:") {
                if let Some(idx) = unbotted.find("]\n") {
                    &unbotted[idx + 2..]
                } else {
                    unbotted
                }
            } else {
                unbotted
            };
            if body.starts_with("[liyu_sticker:") && body.ends_with(']') {
                "[表情包]".to_string()
            } else if body.starts_with("[liyu_forward:") && body.ends_with(']') {
                "[聊天记录]".to_string()
            } else {
                body.to_string()
            }
        }
    }
}

impl LocalDbManager {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }

    pub fn open_for_user(&self, chat_data_dir: &Path, user_id: &str) -> Result<String, String> {
        let safe_id: String = user_id
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
            .collect();

        let user_dir = chat_data_dir.join(safe_id);
        fs::create_dir_all(&user_dir).map_err(|e| format!("Failed to create user db dir: {e}"))?;
        let db_path = user_dir.join("wechat_local.db");

        let conn =
            Connection::open(&db_path).map_err(|e| format!("Failed to open local SQLite: {e}"))?;
        init_schema(&conn)?;

        let path_str = db_path.to_string_lossy().to_string();
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        *guard = Some(UserDb {
            user_id: user_id.to_string(),
            path: db_path,
            conn,
        });
        Ok(path_str)
    }

    pub fn current_db_path(&self) -> Result<Option<PathBuf>, String> {
        let guard = self.inner.lock().map_err(|e| e.to_string())?;
        Ok(guard.as_ref().map(|u| u.path.clone()))
    }

    pub fn close(&self) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        *guard = None;
        Ok(())
    }

    fn with_db<F, T>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&UserDb) -> Result<T, String>,
    {
        let guard = self.inner.lock().map_err(|e| e.to_string())?;
        let user_db = guard
            .as_ref()
            .ok_or_else(|| "Local database is not opened for current user".to_string())?;
        f(user_db)
    }

    pub fn get_sync_key(&self) -> Result<i64, String> {
        self.with_db(|udb| {
            let val: Option<String> = udb
                .conn
                .query_row(
                    "SELECT value FROM sync_meta WHERE key = 'sync_key'",
                    [],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            Ok(val.and_then(|s| s.parse::<i64>().ok()).unwrap_or(0))
        })
    }

    pub fn set_sync_key(&self, sync_key: i64) -> Result<(), String> {
        self.with_db(|udb| {
            udb.conn
                .execute(
                    "INSERT INTO sync_meta (key, value) VALUES ('sync_key', ?1)
                     ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    params![sync_key.to_string()],
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn upsert_conversation(&self, conv: LocalConversation) -> Result<(), String> {
        self.with_db(|udb| {
            udb.conn
                .execute(
                    "INSERT INTO conversations (
                        conv_id, conv_type, target_id, title, avatar_color,
                        last_msg_preview, last_msg_time, unread_count, pinned, muted, has_mention, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                    ON CONFLICT(conv_id) DO UPDATE SET
                        title = excluded.title,
                        avatar_color = excluded.avatar_color,
                        last_msg_preview = CASE
                            WHEN excluded.last_msg_time >= conversations.last_msg_time AND excluded.last_msg_preview != ''
                            THEN excluded.last_msg_preview
                            ELSE conversations.last_msg_preview
                        END,
                        last_msg_time = MAX(conversations.last_msg_time, excluded.last_msg_time),
                        updated_at = MAX(conversations.updated_at, excluded.updated_at)",
                    params![
                        conv.conv_id,
                        conv.conv_type,
                        conv.target_id,
                        conv.title,
                        conv.avatar_color,
                        conv.last_msg_preview,
                        conv.last_msg_time,
                        conv.unread_count,
                        if conv.pinned { 1 } else { 0 },
                        if conv.muted { 1 } else { 0 },
                        if conv.has_mention { 1 } else { 0 },
                        conv.updated_at
                    ],
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn list_conversations(&self) -> Result<Vec<LocalConversation>, String> {
        self.with_db(|udb| {
            let mut stmt = udb
                .conn
                .prepare(
                    "SELECT conv_id, conv_type, target_id, title, avatar_color,
                            last_msg_preview, last_msg_time, unread_count, pinned, muted, has_mention, updated_at
                     FROM conversations
                     ORDER BY pinned DESC, last_msg_time DESC, updated_at DESC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([], |row| {
                    Ok(LocalConversation {
                        conv_id: row.get(0)?,
                        conv_type: row.get(1)?,
                        target_id: row.get(2)?,
                        title: row.get(3)?,
                        avatar_color: row.get(4)?,
                        last_msg_preview: row.get(5)?,
                        last_msg_time: row.get(6)?,
                        unread_count: row.get(7)?,
                        pinned: row.get::<_, i64>(8)? != 0,
                        muted: row.get::<_, i64>(9)? != 0,
                        has_mention: row.get::<_, i64>(10)? != 0,
                        updated_at: row.get(11)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            let mut out = Vec::new();
            for r in rows {
                out.push(r.map_err(|e| e.to_string())?);
            }
            Ok(out)
        })
    }

    pub fn clear_unread(&self, conv_id: &str) -> Result<(), String> {
        self.with_db(|udb| {
            udb.conn
                .execute(
                    "UPDATE conversations SET unread_count = 0, has_mention = 0 WHERE conv_id = ?1",
                    params![conv_id],
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn set_conversation_pinned(&self, conv_id: &str, pinned: bool) -> Result<(), String> {
        self.with_db(|udb| {
            udb.conn
                .execute(
                    "UPDATE conversations SET pinned = ?2 WHERE conv_id = ?1",
                    params![conv_id, if pinned { 1 } else { 0 }],
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn set_conversation_muted(&self, conv_id: &str, muted: bool) -> Result<(), String> {
        self.with_db(|udb| {
            udb.conn
                .execute(
                    "UPDATE conversations SET muted = ?2 WHERE conv_id = ?1",
                    params![conv_id, if muted { 1 } else { 0 }],
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn set_conversation_mention(&self, conv_id: &str, has_mention: bool) -> Result<(), String> {
        self.with_db(|udb| {
            udb.conn
                .execute(
                    "UPDATE conversations SET has_mention = ?2 WHERE conv_id = ?1",
                    params![conv_id, if has_mention { 1 } else { 0 }],
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn delete_conversation(&self, conv_id: &str) -> Result<(), String> {
        self.with_db(|udb| {
            let tx = udb.conn.unchecked_transaction().map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM messages WHERE conv_id = ?1", params![conv_id])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM conversations WHERE conv_id = ?1", params![conv_id])
                .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn insert_or_update_message(
        &self,
        msg: LocalMessage,
        conv_title: Option<String>,
        conv_avatar_color: Option<String>,
        increment_unread: bool,
    ) -> Result<bool, String> {
        self.with_db(|udb| {
            let existing: Option<i64> = udb
                .conn
                .query_row(
                    "SELECT local_id FROM messages WHERE client_msg_id = ?1",
                    params![msg.client_msg_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;

            let inserted_new = existing.is_none();

            if inserted_new {
                udb.conn
                    .execute(
                        "INSERT INTO messages (
                            client_msg_id, server_msg_id, conv_id, conv_type, sender_id, target_id,
                            msg_type, content, media_id, media_meta_json, status, created_at, is_mine
                        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                        params![
                            msg.client_msg_id,
                            msg.server_msg_id,
                            msg.conv_id,
                            msg.conv_type,
                            msg.sender_id,
                            msg.target_id,
                            msg.msg_type,
                            msg.content,
                            msg.media_id,
                            msg.media_meta_json,
                            msg.status,
                            msg.created_at,
                            if msg.is_mine { 1 } else { 0 }
                        ],
                    )
                    .map_err(|e| e.to_string())?;
            } else {
                udb.conn
                    .execute(
                        "UPDATE messages
                         SET server_msg_id = COALESCE(?2, server_msg_id),
                             status = CASE WHEN status = 'read' THEN 'read' ELSE ?3 END,
                             created_at = ?4
                         WHERE client_msg_id = ?1",
                        params![
                            msg.client_msg_id,
                            msg.server_msg_id,
                            msg.status,
                            msg.created_at
                        ],
                    )
                    .map_err(|e| e.to_string())?;
            }

            let preview = format_db_preview(&msg.msg_type, &msg.content);
            let title = conv_title.unwrap_or_else(|| msg.target_id.clone());
            let avatar_color = conv_avatar_color.unwrap_or_else(|| "#07C160".to_string());
            let unread_delta: i64 = if inserted_new && increment_unread { 1 } else { 0 };

            let conv_target = if msg.conv_type == "direct" && !msg.is_mine {
                msg.sender_id.clone()
            } else {
                msg.target_id.clone()
            };

            udb.conn
                .execute(
                    "INSERT INTO conversations (
                        conv_id, conv_type, target_id, title, avatar_color,
                        last_msg_preview, last_msg_time, unread_count, pinned, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?7)
                    ON CONFLICT(conv_id) DO UPDATE SET
                        last_msg_preview = CASE
                            WHEN excluded.last_msg_time >= conversations.last_msg_time
                            THEN excluded.last_msg_preview
                            ELSE conversations.last_msg_preview
                        END,
                        last_msg_time = MAX(conversations.last_msg_time, excluded.last_msg_time),
                        unread_count = conversations.unread_count + ?8,
                        updated_at = MAX(conversations.updated_at, excluded.updated_at)",
                    params![
                        msg.conv_id,
                        msg.conv_type,
                        conv_target,
                        title,
                        avatar_color,
                        preview,
                        msg.created_at,
                        unread_delta
                    ],
                )
                .map_err(|e| e.to_string())?;

            Ok(inserted_new)
        })
    }

    pub fn get_messages(
        &self,
        conv_id: &str,
        before_ts: Option<i64>,
        limit: i64,
    ) -> Result<Vec<LocalMessage>, String> {
        self.with_db(|udb| {
            let mut stmt = if before_ts.is_some() {
                udb.conn
                    .prepare(
                        "SELECT local_id, client_msg_id, server_msg_id, conv_id, conv_type, sender_id,
                                target_id, msg_type, content, media_id, media_meta_json, status, created_at, is_mine
                         FROM messages
                         WHERE conv_id = ?1 AND created_at < ?2
                         ORDER BY created_at DESC, local_id DESC
                         LIMIT ?3",
                    )
                    .map_err(|e| e.to_string())?
            } else {
                udb.conn
                    .prepare(
                        "SELECT local_id, client_msg_id, server_msg_id, conv_id, conv_type, sender_id,
                                target_id, msg_type, content, media_id, media_meta_json, status, created_at, is_mine
                         FROM messages
                         WHERE conv_id = ?1
                         ORDER BY created_at DESC, local_id DESC
                         LIMIT ?2",
                    )
                    .map_err(|e| e.to_string())?
            };

            let map_row = |row: &rusqlite::Row<'_>| -> rusqlite::Result<LocalMessage> {
                Ok(LocalMessage {
                    local_id: row.get(0)?,
                    client_msg_id: row.get(1)?,
                    server_msg_id: row.get(2)?,
                    conv_id: row.get(3)?,
                    conv_type: row.get(4)?,
                    sender_id: row.get(5)?,
                    target_id: row.get(6)?,
                    msg_type: row.get(7)?,
                    content: row.get(8)?,
                    media_id: row.get(9)?,
                    media_meta_json: row.get(10)?,
                    status: row.get(11)?,
                    created_at: row.get(12)?,
                    is_mine: row.get::<_, i64>(13)? != 0,
                })
            };

            let mut out = Vec::new();
            if let Some(ts) = before_ts {
                let rows = stmt
                    .query_map(params![conv_id, ts, limit], map_row)
                    .map_err(|e| e.to_string())?;
                for r in rows {
                    out.push(r.map_err(|e| e.to_string())?);
                }
            } else {
                let rows = stmt
                    .query_map(params![conv_id, limit], map_row)
                    .map_err(|e| e.to_string())?;
                for r in rows {
                    out.push(r.map_err(|e| e.to_string())?);
                }
            }

            // Return in chronological order (oldest -> newest)
            out.reverse();
            Ok(out)
        })
    }

    pub fn update_message_ack(
        &self,
        client_msg_id: &str,
        server_msg_id: Option<String>,
        status: &str,
        created_at: Option<i64>,
    ) -> Result<(), String> {
        self.with_db(|udb| {
            if let Some(ts) = created_at {
                udb.conn
                    .execute(
                        "UPDATE messages
                         SET server_msg_id = COALESCE(?2, server_msg_id),
                             status = CASE WHEN status = 'read' THEN 'read' ELSE ?3 END,
                             created_at = ?4
                         WHERE client_msg_id = ?1",
                        params![client_msg_id, server_msg_id, status, ts],
                    )
                    .map_err(|e| e.to_string())?;
            } else {
                udb.conn
                    .execute(
                        "UPDATE messages
                         SET server_msg_id = COALESCE(?2, server_msg_id),
                             status = CASE WHEN status = 'read' THEN 'read' ELSE ?3 END
                         WHERE client_msg_id = ?1",
                        params![client_msg_id, server_msg_id, status],
                    )
                    .map_err(|e| e.to_string())?;
            }
            Ok(())
        })
    }

    pub fn mark_peer_messages_read(&self, conv_id: &str, up_to_ts: i64) -> Result<(), String> {
        self.with_db(|udb| {
            udb.conn
                .execute(
                    "UPDATE messages
                     SET status = 'read'
                     WHERE conv_id = ?1 AND is_mine = 1 AND created_at <= ?2 AND status = 'sent'",
                    params![conv_id, up_to_ts],
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn delete_message(&self, client_msg_id: &str) -> Result<(), String> {
        self.with_db(|udb| {
            let conv_id: Option<String> = udb
                .conn
                .query_row(
                    "SELECT conv_id FROM messages WHERE client_msg_id = ?1 LIMIT 1",
                    params![client_msg_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;

            udb.conn
                .execute(
                    "DELETE FROM messages WHERE client_msg_id = ?1",
                    params![client_msg_id],
                )
                .map_err(|e| e.to_string())?;

            if let Some(cid) = conv_id {
                refresh_conversation_preview(&udb.conn, &cid)?;
            }

            Ok(())
        })
    }

    pub fn delete_messages(&self, client_msg_ids: &[String]) -> Result<(), String> {
        if client_msg_ids.is_empty() {
            return Ok(());
        }
        self.with_db(|udb| {
            let mut touched_convs = std::collections::HashSet::new();
            let tx = udb.conn.unchecked_transaction().map_err(|e| e.to_string())?;
            for cid in client_msg_ids {
                let conv_id: Option<String> = tx
                    .query_row(
                        "SELECT conv_id FROM messages WHERE client_msg_id = ?1 LIMIT 1",
                        params![cid],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;
                if let Some(cv) = conv_id {
                    touched_convs.insert(cv);
                }
                tx.execute("DELETE FROM messages WHERE client_msg_id = ?1", params![cid])
                    .map_err(|e| e.to_string())?;
            }
            for cv in touched_convs {
                refresh_conversation_preview(&tx, &cv)?;
            }
            tx.commit().map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn recall_message(
        &self,
        client_msg_id: &str,
        server_msg_id: Option<&str>,
        notice_text: &str,
    ) -> Result<bool, String> {
        self.with_db(|udb| {
            let found: Option<(i64, String)> = udb
                .conn
                .query_row(
                    "SELECT local_id, conv_id
                     FROM messages
                     WHERE client_msg_id = ?1
                        OR (?2 IS NOT NULL AND server_msg_id = ?2)
                     LIMIT 1",
                    params![client_msg_id, server_msg_id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()
                .map_err(|e| e.to_string())?;

            let Some((local_id, conv_id)) = found else {
                return Ok(false);
            };

            udb.conn
                .execute(
                    "UPDATE messages
                     SET msg_type = 'system',
                         content = ?2,
                         media_id = NULL,
                         media_meta_json = NULL,
                         status = 'sent'
                     WHERE local_id = ?1",
                    params![local_id, notice_text],
                )
                .map_err(|e| e.to_string())?;

            refresh_conversation_preview(&udb.conn, &conv_id)?;
            Ok(true)
        })
    }

    pub fn replace_contacts(&self, contacts: Vec<LocalContact>) -> Result<(), String> {
        self.with_db(|udb| {
            let tx = udb.conn.unchecked_transaction().map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM contacts", []).map_err(|e| e.to_string())?;
            {
                let mut stmt = tx
                    .prepare(
                        "INSERT INTO contacts (user_id, username, wechat_id, nickname, remark, avatar_color, avatar_media_id, signature, created_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                    )
                    .map_err(|e| e.to_string())?;
                for c in &contacts {
                    stmt.execute(params![
                        c.user_id,
                        c.username,
                        c.wechat_id,
                        c.nickname,
                        c.remark,
                        c.avatar_color,
                        c.avatar_media_id,
                        c.signature,
                        c.created_at
                    ])
                    .map_err(|e| e.to_string())?;
                }
            }
            tx.commit().map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn list_contacts(&self) -> Result<Vec<LocalContact>, String> {
        self.with_db(|udb| {
            let mut stmt = udb
                .conn
                .prepare(
                    "SELECT user_id, username, wechat_id, nickname, remark, avatar_color, avatar_media_id, signature, created_at
                     FROM contacts ORDER BY nickname ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([], |row| {
                    Ok(LocalContact {
                        user_id: row.get(0)?,
                        username: row.get(1)?,
                        wechat_id: row.get(2)?,
                        nickname: row.get(3)?,
                        remark: row.get(4)?,
                        avatar_color: row.get(5)?,
                        avatar_media_id: row.get(6)?,
                        signature: row.get(7)?,
                        created_at: row.get(8)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            let mut out = Vec::new();
            for r in rows {
                out.push(r.map_err(|e| e.to_string())?);
            }
            Ok(out)
        })
    }

    pub fn replace_groups(&self, groups: Vec<LocalGroup>) -> Result<(), String> {
        self.with_db(|udb| {
            let tx = udb.conn.unchecked_transaction().map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM groups", []).map_err(|e| e.to_string())?;
            {
                let mut stmt = tx
                    .prepare(
                        "INSERT INTO groups (group_id, name, owner_id, members_json, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5)",
                    )
                    .map_err(|e| e.to_string())?;
                for g in &groups {
                    stmt.execute(params![
                        g.group_id,
                        g.name,
                        g.owner_id,
                        g.members_json,
                        g.updated_at
                    ])
                    .map_err(|e| e.to_string())?;
                }
            }
            tx.commit().map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn list_groups(&self) -> Result<Vec<LocalGroup>, String> {
        self.with_db(|udb| {
            let mut stmt = udb
                .conn
                .prepare(
                    "SELECT group_id, name, owner_id, members_json, updated_at
                     FROM groups ORDER BY updated_at DESC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([], |row| {
                    Ok(LocalGroup {
                        group_id: row.get(0)?,
                        name: row.get(1)?,
                        owner_id: row.get(2)?,
                        members_json: row.get(3)?,
                        updated_at: row.get(4)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            let mut out = Vec::new();
            for r in rows {
                out.push(r.map_err(|e| e.to_string())?);
            }
            Ok(out)
        })
    }

    pub fn search_messages(&self, query: &str, limit: i64) -> Result<Vec<SearchMessageHit>, String> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }
        let pattern = format!("%{trimmed}%");
        self.with_db(|udb| {
            let mut stmt = udb
                .conn
                .prepare(
                    "SELECT m.conv_id, COALESCE(c.title, m.conv_id) AS conv_title,
                            m.client_msg_id, m.content, m.created_at
                     FROM messages m
                     LEFT JOIN conversations c ON c.conv_id = m.conv_id
                     WHERE m.msg_type = 'text' AND m.content LIKE ?1
                     ORDER BY m.created_at DESC
                     LIMIT ?2",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map(params![pattern, limit], |row| {
                    Ok(SearchMessageHit {
                        conv_id: row.get(0)?,
                        conv_title: row.get(1)?,
                        client_msg_id: row.get(2)?,
                        content: row.get(3)?,
                        created_at: row.get(4)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            let mut out = Vec::new();
            for r in rows {
                out.push(r.map_err(|e| e.to_string())?);
            }
            Ok(out)
        })
    }

    pub fn get_storage_stats(&self) -> Result<StorageStats, String> {
        self.with_db(|udb| {
            let file_size_bytes = fs::metadata(&udb.path).map(|m| m.len()).unwrap_or(0);
            let message_count: i64 = udb
                .conn
                .query_row("SELECT COUNT(*) FROM messages", [], |row| row.get(0))
                .map_err(|e| e.to_string())?;
            let conversation_count: i64 = udb
                .conn
                .query_row("SELECT COUNT(*) FROM conversations", [], |row| row.get(0))
                .map_err(|e| e.to_string())?;
            let contact_count: i64 = udb
                .conn
                .query_row("SELECT COUNT(*) FROM contacts", [], |row| row.get(0))
                .map_err(|e| e.to_string())?;
            let sync_key_str: Option<String> = udb
                .conn
                .query_row(
                    "SELECT value FROM sync_meta WHERE key = 'sync_key'",
                    [],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            let sync_key = sync_key_str.and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);

            Ok(StorageStats {
                db_path: udb.path.to_string_lossy().to_string(),
                file_size_bytes,
                message_count,
                conversation_count,
                contact_count,
                sync_key,
            })
        })
    }
}

fn refresh_conversation_preview(conn: &Connection, conv_id: &str) -> Result<(), String> {
    let latest: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT msg_type, content, created_at
             FROM messages
             WHERE conv_id = ?1
             ORDER BY created_at DESC, local_id DESC
             LIMIT 1",
            params![conv_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let (preview, ts) = match latest {
        Some((mt, content, t)) => (format_db_preview(&mt, &content), t),
        None => (String::new(), 0),
    };

    conn.execute(
        "UPDATE conversations
         SET last_msg_preview = ?2, last_msg_time = ?3
         WHERE conv_id = ?1",
        params![conv_id, preview, ts],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;

        CREATE TABLE IF NOT EXISTS sync_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS conversations (
            conv_id TEXT PRIMARY KEY,
            conv_type TEXT NOT NULL,
            target_id TEXT NOT NULL,
            title TEXT NOT NULL,
            avatar_color TEXT NOT NULL,
            last_msg_preview TEXT NOT NULL DEFAULT '',
            last_msg_time INTEGER NOT NULL DEFAULT 0,
            unread_count INTEGER NOT NULL DEFAULT 0,
            pinned INTEGER NOT NULL DEFAULT 0,
            muted INTEGER NOT NULL DEFAULT 0,
            has_mention INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS messages (
            local_id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_msg_id TEXT NOT NULL UNIQUE,
            server_msg_id TEXT,
            conv_id TEXT NOT NULL,
            conv_type TEXT NOT NULL,
            sender_id TEXT NOT NULL,
            target_id TEXT NOT NULL,
            msg_type TEXT NOT NULL,
            content TEXT NOT NULL,
            media_id TEXT,
            media_meta_json TEXT,
            status TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            is_mine INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_messages_conv_ts
            ON messages(conv_id, created_at);

        CREATE INDEX IF NOT EXISTS idx_messages_client_id
            ON messages(client_msg_id);

        CREATE TABLE IF NOT EXISTS contacts (
            user_id TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            wechat_id TEXT NOT NULL,
            nickname TEXT NOT NULL,
            remark TEXT,
            avatar_color TEXT NOT NULL,
            avatar_media_id TEXT,
            signature TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS groups (
            group_id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            owner_id TEXT NOT NULL,
            members_json TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );
        ",
    )
    .map_err(|e| format!("Failed to initialize local SQLite schema: {e}"))?;

    let mut stmt = conn
        .prepare("PRAGMA table_info(contacts)")
        .map_err(|e| e.to_string())?;
    let cols: Vec<String> = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();
    if !cols.iter().any(|c| c == "avatar_media_id") {
        conn.execute("ALTER TABLE contacts ADD COLUMN avatar_media_id TEXT", [])
            .map_err(|e| e.to_string())?;
    }
    if !cols.iter().any(|c| c == "remark") {
        conn.execute("ALTER TABLE contacts ADD COLUMN remark TEXT", [])
            .map_err(|e| e.to_string())?;
    }

    let mut conv_stmt = conn
        .prepare("PRAGMA table_info(conversations)")
        .map_err(|e| e.to_string())?;
    let conv_cols: Vec<String> = conv_stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();
    if !conv_cols.iter().any(|c| c == "muted") {
        conn.execute(
            "ALTER TABLE conversations ADD COLUMN muted INTEGER NOT NULL DEFAULT 0",
            [],
        )
        .map_err(|e| e.to_string())?;
    }
    if !conv_cols.iter().any(|c| c == "has_mention") {
        conn.execute(
            "ALTER TABLE conversations ADD COLUMN has_mention INTEGER NOT NULL DEFAULT 0",
            [],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(())
}

pub fn default_app_settings(app_data_dir: &Path, download_dir: Option<&Path>) -> AppSettings {
    let chat_data_dir = app_data_dir.join("users").to_string_lossy().to_string();
    let file_storage_dir = match download_dir {
        Some(dl) => dl.join("LiyuFiles").to_string_lossy().to_string(),
        None => app_data_dir.join("files").to_string_lossy().to_string(),
    };
    AppSettings {
        chat_data_dir,
        file_storage_dir,
    }
}

pub fn load_app_settings(app_data_dir: &Path, download_dir: Option<&Path>) -> Result<AppSettings, String> {
    let config_path = app_data_dir.join("app_config.json");
    if config_path.exists() {
        if let Ok(raw) = fs::read_to_string(&config_path) {
            if let Ok(parsed) = serde_json::from_str::<AppSettings>(&raw) {
                if !parsed.chat_data_dir.trim().is_empty() && !parsed.file_storage_dir.trim().is_empty() {
                    return Ok(parsed);
                }
            }
        }
    }
    let defaults = default_app_settings(app_data_dir, download_dir);
    save_app_settings(app_data_dir, &defaults)?;
    Ok(defaults)
}

pub fn save_app_settings(app_data_dir: &Path, settings: &AppSettings) -> Result<(), String> {
    fs::create_dir_all(app_data_dir).map_err(|e| format!("Failed to create config dir: {e}"))?;
    let config_path = app_data_dir.join("app_config.json");
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(config_path, json).map_err(|e| format!("Failed to write app_config.json: {e}"))?;
    Ok(())
}

pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let payload = match input.find("base64,") {
        Some(idx) => &input[idx + 7..],
        None => input,
    };
    let mut out = Vec::with_capacity(payload.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for b in payload.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' | b'\r' | b'\n' | b' ' | b'\t' => continue,
            _ => return Err("Invalid base64 character".to_string()),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

pub fn save_bytes_to_dir(dir: &Path, file_name: &str, bytes: &[u8]) -> Result<String, String> {
    fs::create_dir_all(dir).map_err(|e| format!("Failed to create file storage dir: {e}"))?;
    let sanitized: String = file_name
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let base_name = if sanitized.trim().is_empty() {
        "download.bin".to_string()
    } else {
        sanitized.trim().to_string()
    };

    let candidate = dir.join(&base_name);
    let final_path = if !candidate.exists() {
        candidate
    } else {
        let p = Path::new(&base_name);
        let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
        let ext = p.extension().and_then(|s| s.to_str());
        let mut idx = 1u32;
        loop {
            let alt_name = match ext {
                Some(e) if !e.is_empty() => format!("{stem} ({idx}).{e}"),
                _ => format!("{stem} ({idx})"),
            };
            let alt = dir.join(alt_name);
            if !alt.exists() {
                break alt;
            }
            idx += 1;
        }
    };

    fs::write(&final_path, bytes).map_err(|e| format!("Failed to write file: {e}"))?;
    Ok(final_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_base_dir() -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("weflow_rust_test_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_local_db_sync_messages_and_stats() {
        let base_dir = temp_base_dir();
        let mgr = LocalDbManager::new();
        let users_dir = base_dir.join("users");

        let db_path = mgr.open_for_user(&users_dir, "u_alice").unwrap();
        assert!(Path::new(&db_path).exists());

        // Verify AppSettings load/save and base64 file saving
        let settings = load_app_settings(&base_dir, None).unwrap();
        assert!(settings.chat_data_dir.ends_with("users"));
        let decoded = decode_base64("data:text/plain;base64,SGVsbG8=").unwrap();
        assert_eq!(decoded, b"Hello");
        let saved_path = save_bytes_to_dir(&base_dir.join("files"), "测试.txt", &decoded).unwrap();
        assert!(Path::new(&saved_path).exists());

        assert_eq!(mgr.get_sync_key().unwrap(), 0);
        mgr.set_sync_key(42).unwrap();
        assert_eq!(mgr.get_sync_key().unwrap(), 42);

        // Insert outgoing message as sending
        let msg1 = LocalMessage {
            local_id: None,
            client_msg_id: "c_1".into(),
            server_msg_id: None,
            conv_id: "dm:u_alice:u_bob".into(),
            conv_type: "direct".into(),
            sender_id: "u_alice".into(),
            target_id: "u_bob".into(),
            msg_type: "text".into(),
            content: "Hello Bob".into(),
            media_id: None,
            media_meta_json: None,
            status: "sending".into(),
            created_at: 1000,
            is_mine: true,
        };
        assert!(mgr
            .insert_or_update_message(msg1, Some("Bob".into()), Some("#2782D7".into()), false)
            .unwrap());

        // Ack and read receipt
        mgr.update_message_ack("c_1", Some("s_1".into()), "sent", Some(1005))
            .unwrap();
        mgr.mark_peer_messages_read("dm:u_alice:u_bob", 1005).unwrap();

        // Insert incoming message with unread increment
        let msg2 = LocalMessage {
            local_id: None,
            client_msg_id: "c_2".into(),
            server_msg_id: Some("s_2".into()),
            conv_id: "dm:u_alice:u_bob".into(),
            conv_type: "direct".into(),
            sender_id: "u_bob".into(),
            target_id: "u_alice".into(),
            msg_type: "text".into(),
            content: "Hi Alice, Local-First works!".into(),
            media_id: None,
            media_meta_json: None,
            status: "sent".into(),
            created_at: 2000,
            is_mine: false,
        };
        assert!(mgr
            .insert_or_update_message(msg2.clone(), Some("Bob".into()), Some("#2782D7".into()), true)
            .unwrap());
        // Duplicate insert must be idempotent
        assert!(!mgr
            .insert_or_update_message(msg2, Some("Bob".into()), Some("#2782D7".into()), true)
            .unwrap());

        let convs = mgr.list_conversations().unwrap();
        assert_eq!(convs.len(), 1);
        assert_eq!(convs[0].unread_count, 1);
        assert_eq!(convs[0].last_msg_preview, "Hi Alice, Local-First works!");

        mgr.clear_unread("dm:u_alice:u_bob").unwrap();
        assert_eq!(mgr.list_conversations().unwrap()[0].unread_count, 0);

        let msgs = mgr.get_messages("dm:u_alice:u_bob", None, 50).unwrap();
        assert_eq!(msgs.len(), 2);
        assert_eq!(msgs[0].status, "read");
        assert_eq!(msgs[1].content, "Hi Alice, Local-First works!");

        let hits = mgr.search_messages("Local-First", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].client_msg_id, "c_2");

        // Insert voice & file messages and check conversation preview
        let voice_msg = LocalMessage {
            local_id: None,
            client_msg_id: "c_voice".into(),
            server_msg_id: Some("s_voice".into()),
            conv_id: "dm:u_alice:u_bob".into(),
            conv_type: "direct".into(),
            sender_id: "u_bob".into(),
            target_id: "u_alice".into(),
            msg_type: "voice".into(),
            content: "[语音] 5\"".into(),
            media_id: Some("med_v1".into()),
            media_meta_json: None,
            status: "sent".into(),
            created_at: 3000,
            is_mine: false,
        };
        assert!(mgr
            .insert_or_update_message(voice_msg, Some("Bob".into()), Some("#2782D7".into()), true)
            .unwrap());
        assert_eq!(mgr.list_conversations().unwrap()[0].last_msg_preview, "[语音]");

        let file_msg = LocalMessage {
            local_id: None,
            client_msg_id: "c_file".into(),
            server_msg_id: Some("s_file".into()),
            conv_id: "dm:u_alice:u_bob".into(),
            conv_type: "direct".into(),
            sender_id: "u_alice".into(),
            target_id: "u_bob".into(),
            msg_type: "file".into(),
            content: "设计规范.pdf".into(),
            media_id: Some("med_f1".into()),
            media_meta_json: None,
            status: "sent".into(),
            created_at: 4000,
            is_mine: true,
        };
        assert!(mgr
            .insert_or_update_message(file_msg, Some("Bob".into()), Some("#2782D7".into()), false)
            .unwrap());
        assert_eq!(mgr.list_conversations().unwrap()[0].last_msg_preview, "[文件] 设计规范.pdf");

        let stats = mgr.get_storage_stats().unwrap();
        assert_eq!(stats.message_count, 4);
        assert_eq!(stats.conversation_count, 1);
        assert_eq!(stats.sync_key, 42);

        // Recall latest message and verify system notice & conversation preview update
        let recalled = mgr
            .recall_message("c_file", Some("s_file"), "你撤回了一条消息")
            .unwrap();
        assert!(recalled);
        let msgs_after_recall = mgr.get_messages("dm:u_alice:u_bob", None, 50).unwrap();
        let recalled_row = msgs_after_recall
            .iter()
            .find(|m| m.client_msg_id == "c_file")
            .unwrap();
        assert_eq!(recalled_row.msg_type, "system");
        assert_eq!(recalled_row.content, "你撤回了一条消息");
        assert!(recalled_row.media_id.is_none());
        assert_eq!(
            mgr.list_conversations().unwrap()[0].last_msg_preview,
            "你撤回了一条消息"
        );

        // Pin, mute, mention & ensure upsert_conversation does not overwrite flags
        mgr.set_conversation_pinned("dm:u_alice:u_bob", true).unwrap();
        mgr.set_conversation_muted("dm:u_alice:u_bob", true).unwrap();
        mgr.set_conversation_mention("dm:u_alice:u_bob", true).unwrap();
        mgr.upsert_conversation(LocalConversation {
            conv_id: "dm:u_alice:u_bob".into(),
            conv_type: "direct".into(),
            target_id: "u_bob".into(),
            title: "Bob 备注".into(),
            avatar_color: "#2782D7".into(),
            last_msg_preview: "".into(),
            last_msg_time: 0,
            unread_count: 0,
            pinned: false,
            muted: false,
            has_mention: false,
            updated_at: 5000,
        })
        .unwrap();
        let conv_after_upsert = &mgr.list_conversations().unwrap()[0];
        assert!(conv_after_upsert.pinned);
        assert!(conv_after_upsert.muted);
        assert!(conv_after_upsert.has_mention);
        assert_eq!(conv_after_upsert.title, "Bob 备注");

        mgr.clear_unread("dm:u_alice:u_bob").unwrap();
        assert!(!mgr.list_conversations().unwrap()[0].has_mention);

        assert_eq!(
            format_db_preview("text", "[liyu_forward:{\"title\":\"test\",\"items\":[]}]"),
            "[聊天记录]"
        );
        assert_eq!(
            format_db_preview("text", "[liyu_bot:{\"name\":\"Magpie\"}]\n你好"),
            "你好"
        );

        mgr.delete_messages(&["c_1".into(), "c_2".into()]).unwrap();
        assert_eq!(mgr.get_messages("dm:u_alice:u_bob", None, 50).unwrap().len(), 2);

        mgr.delete_conversation("dm:u_alice:u_bob").unwrap();
        assert_eq!(mgr.list_conversations().unwrap().len(), 0);

        mgr.close().unwrap();
        let _ = fs::remove_dir_all(&base_dir);
    }
}
