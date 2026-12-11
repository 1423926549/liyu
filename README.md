# WeFlow — 类微信桌面端应用（Phase 1 – 3 完整版）

WeFlow 是一个基于 **Tauri 2 + React + TypeScript + Tailwind CSS** 与 **Node.js (SQLite + WebSocket)** 构建的桌面端即时通讯应用，采用微信式的 **Local-First（本地数据库为主）+ SyncKey 增量中转** 架构，并采用 **D2 海盐苏打蓝极简三栏风格**。

## 核心架构

1. **客户端本地存储（Tauri 2 Rust + `rusqlite` SQLite WAL）**
   - 每个登录账号在 `<app_data_dir>/users/<user_id>/wechat_local.db` 维护独立的本地 SQLite 数据库。
   - 保存本地 `sync_key`、会话列表、全量聊天消息、联系人与群成员快照。
2. **服务端短期中转与长连接信令（Node 24 `node:sqlite` + HTTP + `ws`）**
   - `relay_events` 仅作为按接收方隔离的短期中转队列；客户端通过 `GET /api/sync` 拉取并确认 `POST /api/sync/ack` 后，服务端立即删除已确认记录。
   - 富媒体（图片/语音/文件）通过 SHA-256 秒传去重存储，支持音频 `Range (206)` 分片拉取及中文文件名附件下载。
   - 好友动态（朋友圈）与点赞评论持久化保存在服务端 SQLite 中，严格按好友关系做可见性隔离。
   - 实时音视频通话通过 `/ws` 转发呼叫信令（`invite` / `accept` / `offer` / `answer` / `ice` / `hangup`），由 **WebRTC** 建立端到端音视频流。

## 快速启动

### 1. 启动服务端（默认端口 `3100`）

```powershell
npm.cmd --prefix server run dev
```

首次启动会自动初始化 3 个演示账号（密码均为 `123456`）：
- `alice`（微信号 `wx_alice`，已与 `bob` 互为好友，在「产品研发群」中）
- `bob`（微信号 `wx_bob`）
- `charlie`（微信号 `wx_charlie`，未加好友，可用于体验搜索与好友申请）

### 2. 启动桌面客户端（Tauri 2）

```powershell
npm.cmd --prefix client run tauri dev
```

或运行 `npm.cmd --prefix client run dev` 在浏览器多窗口分别登录 `alice` 和 `bob`（登录态基于 `sessionStorage` 隔离），互测实时消息、文件收发、动态点赞评论以及 WebRTC 语音/视频通话。

## 已完成功能

- **Phase 1**：账号注册登录、通讯录与好友申请、单聊与群聊（建群/拉人/改群名）、文字/Emoji/图片消息（粘贴+大图预览）、未读角标与单聊已读回执、本地聊天记录搜索。
- **Phase 2**：语音消息录制与播放、拖拽/选择文件发送（最大 25MB）、好友动态（九宫格图文、点赞、评论回复、删除与实时红点提醒）。
- **Phase 3**：WebRTC 一对一语音/视频通话（来电浮卡、静音/摄像头控制、画中画、最小化悬浮胶囊、断线自动挂断与通话记录入库）。
