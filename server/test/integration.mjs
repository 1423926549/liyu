import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'weflow-srv-test-'));
process.env.DATA_DIR = tmpDir;
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.SEED_DEMO = '1';

const { startServer } = await import('../src/index.ts');

async function jsonReq(baseUrl, pathname, opts = {}) {
  const headers = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function connectWs(wsUrl, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const messages = [];
    const waiters = [];

    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
    });

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.type === 'auth_ok') {
        resolve({
          ws,
          waitFor(predicate, timeoutMs = 4000) {
            const idx = messages.findIndex(predicate);
            if (idx !== -1) {
              return Promise.resolve(messages.splice(idx, 1)[0]);
            }
            return new Promise((res, rej) => {
              const timer = setTimeout(() => {
                rej(new Error('WS waitFor timeout'));
              }, timeoutMs);
              waiters.push({ predicate, res, timer });
            });
          },
          close() {
            ws.close();
          },
        });
        return;
      }
      if (msg.type === 'auth_error') {
        reject(new Error(msg.message));
        return;
      }
      const wIdx = waiters.findIndex((w) => w.predicate(msg));
      if (wIdx !== -1) {
        const w = waiters.splice(wIdx, 1)[0];
        clearTimeout(w.timer);
        w.res(msg);
      } else {
        messages.push(msg);
      }
    });

    ws.on('error', reject);
  });
}

let srv;
let wsAlice;
let wsCharlie;

try {
  srv = await startServer(0);
  const wsUrl = srv.url.replace('http://', 'ws://') + '/ws';

  // 1. Health check
  const health = await jsonReq(srv.url, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);

  // 2. Login seeded alice & charlie, and test bad password
  const badLogin = await jsonReq(srv.url, '/api/auth/login', {
    method: 'POST',
    body: { username: 'alice', password: 'wrong' },
  });
  assert.equal(badLogin.status, 401);

  const loginAlice = await jsonReq(srv.url, '/api/auth/login', {
    method: 'POST',
    body: { username: 'alice', password: '123456' },
  });
  assert.equal(loginAlice.status, 200);
  const aliceToken = loginAlice.data.token;
  const aliceUser = loginAlice.data.user;

  const loginCharlie = await jsonReq(srv.url, '/api/auth/login', {
    method: 'POST',
    body: { username: 'charlie', password: '123456' },
  });
  assert.equal(loginCharlie.status, 200);
  const charlieToken = loginCharlie.data.token;
  const charlieUser = loginCharlie.data.user;

  // Register a fresh user david (only username + password)
  const regDavid = await jsonReq(srv.url, '/api/auth/register', {
    method: 'POST',
    body: { username: 'david', password: 'secret' },
  });
  assert.equal(regDavid.status, 201);
  assert.equal(regDavid.data.user.username, 'david');
  assert.equal(regDavid.data.user.nickname, 'david');
  assert.ok(regDavid.data.user.wechatId.startsWith('ly_'));
  assert.equal(regDavid.data.user.handleUpdatedAt, null);

  // Profile update: avatar + nickname + signature + first 梨语号 change succeeds
  const updateDavid1 = await jsonReq(srv.url, '/api/auth/profile', {
    method: 'PATCH',
    token: regDavid.data.token,
    body: {
      nickname: '大卫',
      signature: '你好梨语',
      wechatId: 'david_liyu',
      avatarMediaId: 'media_test_1',
    },
  });
  assert.equal(updateDavid1.status, 200);
  assert.equal(updateDavid1.data.user.nickname, '大卫');
  assert.equal(updateDavid1.data.user.signature, '你好梨语');
  assert.equal(updateDavid1.data.user.wechatId, 'david_liyu');
  assert.equal(updateDavid1.data.user.avatarMediaId, 'media_test_1');
  assert.equal(typeof updateDavid1.data.user.handleUpdatedAt, 'number');

  // Second 梨语号 change within 365 days is rejected
  const updateDavid2 = await jsonReq(srv.url, '/api/auth/profile', {
    method: 'PATCH',
    token: regDavid.data.token,
    body: { wechatId: 'david_liyu_2' },
  });
  assert.equal(updateDavid2.status, 400);
  assert.ok(String(updateDavid2.data.error).includes('每年仅可修改一次'));

  // Updating nickname while passing unchanged 梨语号 still succeeds
  const updateDavid3 = await jsonReq(srv.url, '/api/auth/profile', {
    method: 'PATCH',
    token: regDavid.data.token,
    body: { nickname: '大卫2', wechatId: 'david_liyu' },
  });
  assert.equal(updateDavid3.status, 200);
  assert.equal(updateDavid3.data.user.nickname, '大卫2');

  // 3. Search user + Friend request + Accept
  const searchRes = await jsonReq(srv.url, '/api/users/search?q=charlie', {
    token: aliceToken,
  });
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.users.length, 1);
  assert.equal(searchRes.data.users[0].isFriend, false);

  const sendReqRes = await jsonReq(srv.url, '/api/friends/requests', {
    method: 'POST',
    token: aliceToken,
    body: { toUserId: charlieUser.id, greeting: 'Hi Charlie' },
  });
  assert.equal(sendReqRes.status, 201);
  const reqId = sendReqRes.data.request.id;

  const acceptRes = await jsonReq(
    srv.url,
    `/api/friends/requests/${reqId}/respond`,
    {
      method: 'POST',
      token: charlieToken,
      body: { action: 'accept' },
    },
  );
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.data.status, 'accepted');

  // Verify mutual friendship
  const aliceFriends = await jsonReq(srv.url, '/api/friends', { token: aliceToken });
  assert.ok(aliceFriends.data.friends.some((f) => f.id === charlieUser.id));

  // Clear charlie's prior sync events (friend_request) first
  const charlieInitialSync = await jsonReq(srv.url, '/api/sync?since=0', {
    token: charlieToken,
  });
  if (charlieInitialSync.data.latestSeq > 0) {
    await jsonReq(srv.url, '/api/sync/ack', {
      method: 'POST',
      token: charlieToken,
      body: { upToSeq: charlieInitialSync.data.latestSeq },
    });
  }

  // 4. WebSocket direct message + sync_notify + pull + ack cleanup
  wsAlice = await connectWs(wsUrl, aliceToken);
  wsCharlie = await connectWs(wsUrl, charlieToken);

  const clientMsgId = 'test_dm_1';
  const convId =
    aliceUser.id < charlieUser.id
      ? `dm:${aliceUser.id}:${charlieUser.id}`
      : `dm:${charlieUser.id}:${aliceUser.id}`;

  wsAlice.ws.send(
    JSON.stringify({
      type: 'send_message',
      data: {
        clientMsgId,
        convId,
        convType: 'direct',
        targetId: charlieUser.id,
        msgType: 'text',
        content: 'Hello Charlie via WS!',
      },
    }),
  );

  const ackFrame = await wsAlice.waitFor(
    (m) => m.type === 'message_ack' && m.data.clientMsgId === clientMsgId,
  );
  assert.equal(ackFrame.data.status, 'sent');

  const notifyFrame = await wsCharlie.waitFor((m) => m.type === 'sync_notify');
  assert.ok(notifyFrame.latestSeq > 0);

  const syncRes = await jsonReq(srv.url, '/api/sync?since=0', {
    token: charlieToken,
  });
  assert.equal(syncRes.status, 200);
  const dmEvt = syncRes.data.events.find(
    (e) => e.eventType === 'chat_message' && e.payload.clientMsgId === clientMsgId,
  );
  assert.ok(dmEvt);
  assert.equal(dmEvt.payload.content, 'Hello Charlie via WS!');

  // Ack & verify server deleted confirmed relay_events (Local-First)
  const syncAckRes = await jsonReq(srv.url, '/api/sync/ack', {
    method: 'POST',
    token: charlieToken,
    body: { upToSeq: syncRes.data.latestSeq },
  });
  assert.equal(syncAckRes.status, 200);
  assert.ok(syncAckRes.data.deletedCount >= 1);

  const syncAfterAck = await jsonReq(srv.url, '/api/sync?since=0', {
    token: charlieToken,
  });
  assert.equal(syncAfterAck.data.events.length, 0);

  // 5. Read receipt propagation
  wsCharlie.ws.send(
    JSON.stringify({
      type: 'mark_read',
      data: { convId, peerId: aliceUser.id, upToTs: dmEvt.payload.createdAt },
    }),
  );
  await wsAlice.waitFor((m) => m.type === 'sync_notify');
  const aliceSync = await jsonReq(srv.url, '/api/sync?since=0', { token: aliceToken });
  assert.ok(aliceSync.data.events.some((e) => e.eventType === 'read_receipt'));

  // 6. Group creation & broadcast
  const grpRes = await jsonReq(srv.url, '/api/groups', {
    method: 'POST',
    token: aliceToken,
    body: { name: '测试群', memberIds: [charlieUser.id] },
  });
  assert.equal(grpRes.status, 201);
  const groupId = grpRes.data.group.id;

  wsAlice.ws.send(
    JSON.stringify({
      type: 'send_message',
      data: {
        clientMsgId: 'test_grp_1',
        convId: `grp:${groupId}`,
        convType: 'group',
        targetId: groupId,
        msgType: 'text',
        content: '群消息测试',
      },
    }),
  );
  await wsAlice.waitFor(
    (m) => m.type === 'message_ack' && m.data.clientMsgId === 'test_grp_1',
  );
  const charlieGrpSync = await jsonReq(srv.url, '/api/sync?since=0', {
    token: charlieToken,
  });
  assert.ok(
    charlieGrpSync.data.events.some(
      (e) => e.eventType === 'chat_message' && e.payload.content === '群消息测试',
    ),
  );

  // 7. Image upload with SHA-256 deduplication & download
  // Minimal valid 1x1 PNG base64
  const pngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const up1 = await jsonReq(srv.url, '/api/media/upload', {
    method: 'POST',
    token: aliceToken,
    body: { dataBase64: pngBase64, mimeType: 'image/png', fileName: 'dot.png' },
  });
  assert.equal(up1.status, 201);
  assert.equal(up1.data.deduplicated, false);

  const up2 = await jsonReq(srv.url, '/api/media/upload', {
    method: 'POST',
    token: charlieToken,
    body: { dataBase64: pngBase64, mimeType: 'image/png', fileName: 'dot2.png' },
  });
  assert.equal(up2.status, 200);
  assert.equal(up2.data.deduplicated, true);
  assert.equal(up2.data.mediaId, up1.data.mediaId);

  const dlRes = await fetch(
    `${srv.url}/api/media/${up1.data.mediaId}?token=${encodeURIComponent(charlieToken)}`,
  );
  assert.equal(dlRes.status, 200);
  assert.equal(dlRes.headers.get('content-type'), 'image/png');
  const dlBuf = Buffer.from(await dlRes.arrayBuffer());
  assert.equal(dlBuf.toString('base64'), pngBase64);

  // 8. Voice upload + Range 206 + WS voice message
  const fakeVoice = Buffer.from('WEFLOW_VOICE_WEBM_BYTES_1234567890').toString('base64');
  const voiceUp = await jsonReq(srv.url, '/api/media/upload', {
    method: 'POST',
    token: aliceToken,
    body: {
      dataBase64: fakeVoice,
      mimeType: 'audio/webm;codecs=opus',
      fileName: 'voice_1.webm',
      kind: 'voice',
    },
  });
  assert.equal(voiceUp.status, 201);
  assert.equal(voiceUp.data.mimeType, 'audio/webm');

  const rangeRes = await fetch(
    `${srv.url}/api/media/${voiceUp.data.mediaId}?token=${encodeURIComponent(charlieToken)}`,
    { headers: { Range: 'bytes=0-5' } },
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
  const rangeBytes = await rangeRes.text();
  assert.equal(rangeBytes, 'WEFLOW');

  wsAlice.ws.send(
    JSON.stringify({
      type: 'send_message',
      data: {
        clientMsgId: 'test_voice_1',
        convId,
        convType: 'direct',
        targetId: charlieUser.id,
        msgType: 'voice',
        content: '[语音] 4"',
        mediaId: voiceUp.data.mediaId,
        mediaMeta: { mimeType: 'audio/webm', size: voiceUp.data.size, durationSec: 4 },
      },
    }),
  );
  await wsAlice.waitFor(
    (m) => m.type === 'message_ack' && m.data.clientMsgId === 'test_voice_1',
  );

  // 9. File upload (Chinese filename RFC 5987 download) + executable block + WS file message
  const badExe = await jsonReq(srv.url, '/api/media/upload', {
    method: 'POST',
    token: aliceToken,
    body: {
      dataBase64: Buffer.from('MZ').toString('base64'),
      mimeType: 'application/octet-stream',
      fileName: 'virus.exe',
      kind: 'file',
    },
  });
  assert.equal(badExe.status, 400);

  const pdfPayload = Buffer.from('%PDF-1.4 weflow test document').toString('base64');
  const fileUp = await jsonReq(srv.url, '/api/media/upload', {
    method: 'POST',
    token: aliceToken,
    body: {
      dataBase64: pdfPayload,
      mimeType: 'application/pdf',
      fileName: '设计规范.pdf',
      kind: 'file',
    },
  });
  assert.equal(fileUp.status, 201);

  const fileDlRes = await fetch(
    `${srv.url}/api/media/${fileUp.data.mediaId}?token=${encodeURIComponent(charlieToken)}&download=1&name=${encodeURIComponent('设计规范.pdf')}`,
  );
  assert.equal(fileDlRes.status, 200);
  const disp = fileDlRes.headers.get('content-disposition') || '';
  assert.ok(disp.includes("filename*=UTF-8''%E8%AE%BE%E8%AE%A1%E8%A7%84%E8%8C%83.pdf"));

  wsAlice.ws.send(
    JSON.stringify({
      type: 'send_message',
      data: {
        clientMsgId: 'test_file_1',
        convId,
        convType: 'direct',
        targetId: charlieUser.id,
        msgType: 'file',
        content: '设计规范.pdf',
        mediaId: fileUp.data.mediaId,
        mediaMeta: { mimeType: 'application/pdf', size: fileUp.data.size, fileName: '设计规范.pdf' },
      },
    }),
  );
  await wsAlice.waitFor(
    (m) => m.type === 'message_ack' && m.data.clientMsgId === 'test_file_1',
  );

  // 10. Moments: create, visibility isolation (david is not friend of alice), like, comment, reply, delete
  const davidToken = regDavid.data.token;
  const createdMoment = await jsonReq(srv.url, '/api/moments', {
    method: 'POST',
    token: aliceToken,
    body: { content: '今天天气真不错', imageIds: [up1.data.mediaId] },
  });
  assert.equal(createdMoment.status, 201);
  const momentId = createdMoment.data.moment.id;

  const charlieMoments = await jsonReq(srv.url, '/api/moments', { token: charlieToken });
  assert.ok(charlieMoments.data.moments.some((m) => m.id === momentId));

  const davidMoments = await jsonReq(srv.url, '/api/moments', { token: davidToken });
  assert.equal(davidMoments.data.moments.some((m) => m.id === momentId), false);

  const likeRes = await jsonReq(srv.url, `/api/moments/${momentId}/like`, {
    method: 'POST',
    token: charlieToken,
  });
  assert.equal(likeRes.status, 200);
  assert.equal(likeRes.data.liked, true);
  assert.equal(likeRes.data.moment.likes.length, 1);

  const commentRes = await jsonReq(srv.url, `/api/moments/${momentId}/comments`, {
    method: 'POST',
    token: charlieToken,
    body: { content: '赞同！' },
  });
  assert.equal(commentRes.status, 201);
  const commentId = commentRes.data.moment.comments[0].id;

  const replyRes = await jsonReq(srv.url, `/api/moments/${momentId}/comments`, {
    method: 'POST',
    token: aliceToken,
    body: { content: '谢谢', replyToUserId: charlieUser.id },
  });
  assert.equal(replyRes.status, 201);
  assert.equal(replyRes.data.moment.comments[1].replyToUserId, charlieUser.id);

  const delCommentRes = await jsonReq(
    srv.url,
    `/api/moments/${momentId}/comments/${commentId}`,
    { method: 'DELETE', token: charlieToken },
  );
  assert.equal(delCommentRes.status, 200);
  assert.equal(delCommentRes.data.moment.comments.length, 1);

  const delMomentRes = await jsonReq(srv.url, `/api/moments/${momentId}`, {
    method: 'DELETE',
    token: aliceToken,
  });
  assert.equal(delMomentRes.status, 200);

  // 11. WebRTC signaling: offline block, invite -> accept -> offer/answer/ice -> busy block -> hangup + call record
  const loginBob = await jsonReq(srv.url, '/api/auth/login', {
    method: 'POST',
    body: { username: 'bob', password: '123456' },
  });
  const bobToken = loginBob.data.token;
  const bobUser = loginBob.data.user;

  // Bob is currently offline -> OFFLINE error
  wsAlice.ws.send(
    JSON.stringify({
      type: 'call_signal',
      data: { callId: 'call_offline', targetUserId: bobUser.id, callKind: 'audio', action: 'invite' },
    }),
  );
  const offlineErr = await wsAlice.waitFor(
    (m) => m.type === 'call_error' && m.data.callId === 'call_offline',
  );
  assert.equal(offlineErr.data.code, 'OFFLINE');

  // Alice calls online Charlie
  wsAlice.ws.send(
    JSON.stringify({
      type: 'call_signal',
      data: { callId: 'call_live_1', targetUserId: charlieUser.id, callKind: 'video', action: 'invite' },
    }),
  );
  const incomingSig = await wsCharlie.waitFor(
    (m) => m.type === 'call_signal' && m.data.action === 'invite' && m.data.callId === 'call_live_1',
  );
  assert.equal(incomingSig.data.fromUserId, aliceUser.id);
  assert.equal(incomingSig.data.fromUser.username, 'alice');

  // Bob connects and tries calling Alice -> BUSY
  const wsBob = await connectWs(wsUrl, bobToken);
  wsBob.ws.send(
    JSON.stringify({
      type: 'call_signal',
      data: { callId: 'call_busy_1', targetUserId: aliceUser.id, callKind: 'audio', action: 'invite' },
    }),
  );
  const busyErr = await wsBob.waitFor(
    (m) => m.type === 'call_error' && m.data.callId === 'call_busy_1',
  );
  assert.equal(busyErr.data.code, 'BUSY');
  wsBob.close();

  // Charlie accepts, exchanges offer/answer/ice, then hangs up
  wsCharlie.ws.send(
    JSON.stringify({
      type: 'call_signal',
      data: { callId: 'call_live_1', targetUserId: aliceUser.id, callKind: 'video', action: 'accept' },
    }),
  );
  await wsAlice.waitFor(
    (m) => m.type === 'call_signal' && m.data.action === 'accept' && m.data.callId === 'call_live_1',
  );

  wsAlice.ws.send(
    JSON.stringify({
      type: 'call_signal',
      data: {
        callId: 'call_live_1',
        targetUserId: charlieUser.id,
        callKind: 'video',
        action: 'offer',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
      },
    }),
  );
  const offerSig = await wsCharlie.waitFor(
    (m) => m.type === 'call_signal' && m.data.action === 'offer',
  );
  assert.equal(offerSig.data.sdp.type, 'offer');

  wsCharlie.ws.send(
    JSON.stringify({
      type: 'call_signal',
      data: {
        callId: 'call_live_1',
        targetUserId: aliceUser.id,
        callKind: 'video',
        action: 'answer',
        sdp: { type: 'answer', sdp: 'v=0\r\n' },
      },
    }),
  );
  await wsAlice.waitFor((m) => m.type === 'call_signal' && m.data.action === 'answer');

  wsCharlie.ws.send(
    JSON.stringify({
      type: 'call_signal',
      data: { callId: 'call_live_1', targetUserId: aliceUser.id, callKind: 'video', action: 'hangup' },
    }),
  );
  await wsAlice.waitFor((m) => m.type === 'call_signal' && m.data.action === 'hangup');

  // Verify system call history message arrived in sync queue
  const aliceCallSync = await jsonReq(srv.url, '/api/sync?since=0', { token: aliceToken });
  assert.ok(
    aliceCallSync.data.events.some(
      (e) =>
        e.eventType === 'chat_message' &&
        e.payload.msgType === 'system' &&
        String(e.payload.content).includes('视频通话时长'),
    ),
  );

  // 12. Message recall: direct recall, unauthorized recall rejection, group recall
  // Drain Charlie's sync queue first
  const charliePreRecallSync = await jsonReq(srv.url, '/api/sync?since=0', {
    token: charlieToken,
  });
  if (charliePreRecallSync.data.latestSeq > 0) {
    await jsonReq(srv.url, '/api/sync/ack', {
      method: 'POST',
      token: charlieToken,
      body: { upToSeq: charliePreRecallSync.data.latestSeq },
    });
  }

  // Alice recalls her direct message test_dm_1
  wsAlice.ws.send(
    JSON.stringify({
      type: 'recall_message',
      data: {
        clientMsgId,
        convId,
        convType: 'direct',
        targetId: charlieUser.id,
      },
    }),
  );
  const dmRecallAck = await wsAlice.waitFor(
    (m) => m.type === 'recall_ack' && m.data.clientMsgId === clientMsgId,
  );
  assert.equal(dmRecallAck.data.convId, convId);
  await wsCharlie.waitFor((m) => m.type === 'sync_notify');

  const charlieRecallSync = await jsonReq(srv.url, '/api/sync?since=0', {
    token: charlieToken,
  });
  const dmRecallEvt = charlieRecallSync.data.events.find(
    (e) => e.eventType === 'message_recalled' && e.payload.clientMsgId === clientMsgId,
  );
  assert.ok(dmRecallEvt);
  assert.equal(dmRecallEvt.payload.senderId, aliceUser.id);
  assert.equal(dmRecallEvt.payload.convId, convId);

  // Charlie tries to recall Alice's message -> rejected
  wsCharlie.ws.send(
    JSON.stringify({
      type: 'recall_message',
      data: {
        clientMsgId,
        convId,
        convType: 'direct',
        targetId: aliceUser.id,
      },
    }),
  );
  const recallDenied = await wsCharlie.waitFor(
    (m) => m.type === 'error' && m.clientMsgId === clientMsgId,
  );
  assert.equal(recallDenied.code, 'RECALL_NOT_FOUND');

  // Alice recalls her group message test_grp_1
  wsAlice.ws.send(
    JSON.stringify({
      type: 'recall_message',
      data: {
        clientMsgId: 'test_grp_1',
        convId: `grp:${groupId}`,
        convType: 'group',
        targetId: groupId,
      },
    }),
  );
  const grpRecallAck = await wsAlice.waitFor(
    (m) => m.type === 'recall_ack' && m.data.clientMsgId === 'test_grp_1',
  );
  assert.equal(grpRecallAck.data.convId, `grp:${groupId}`);
  await wsCharlie.waitFor((m) => m.type === 'sync_notify');

  const charlieGrpRecallSync = await jsonReq(srv.url, '/api/sync?since=0', {
    token: charlieToken,
  });
  assert.ok(
    charlieGrpRecallSync.data.events.some(
      (e) =>
        e.eventType === 'message_recalled' &&
        e.payload.clientMsgId === 'test_grp_1' &&
        e.payload.convType === 'group',
    ),
  );

  // 13. Typing indicator, presence snapshot/update, File Transfer Assistant, friend remark & delete friend
  // Typing indicator from Alice to Charlie
  wsAlice.ws.send(
    JSON.stringify({
      type: 'typing',
      data: { convId, targetId: charlieUser.id, isTyping: true },
    }),
  );
  const typingEvt = await wsCharlie.waitFor(
    (m) => m.type === 'typing' && m.data.fromUserId === aliceUser.id && m.data.isTyping === true,
  );
  assert.equal(typingEvt.data.convId, convId);

  // Bob connects and receives presence_snapshot including Alice, and Alice receives presence_update(bob, true/false)
  const wsBob2 = await connectWs(wsUrl, bobToken);
  const bobSnap = await wsBob2.waitFor((m) => m.type === 'presence_snapshot');
  assert.ok(bobSnap.data.onlineUserIds.includes(aliceUser.id));
  const aliceBobOnline = await wsAlice.waitFor(
    (m) => m.type === 'presence_update' && m.data.userId === bobUser.id && m.data.online === true,
  );
  assert.equal(aliceBobOnline.data.online, true);
  wsBob2.close();
  await wsAlice.waitFor(
    (m) => m.type === 'presence_update' && m.data.userId === bobUser.id && m.data.online === false,
  );

  // File Transfer Assistant (self-message)
  const helperConvId = `dm:${aliceUser.id}:${aliceUser.id}`;
  wsAlice.ws.send(
    JSON.stringify({
      type: 'send_message',
      data: {
        clientMsgId: 'test_helper_1',
        convId: helperConvId,
        convType: 'direct',
        targetId: aliceUser.id,
        msgType: 'text',
        content: '发给文件传输助手的笔记',
      },
    }),
  );
  const helperAck = await wsAlice.waitFor(
    (m) => m.type === 'message_ack' && m.data.clientMsgId === 'test_helper_1',
  );
  assert.equal(helperAck.data.convId, helperConvId);

  // Friend remark & delete friend (Charlie <-> Alice)
  const remarkRes = await jsonReq(srv.url, `/api/friends/${charlieUser.id}/remark`, {
    method: 'PATCH',
    token: aliceToken,
    body: { remark: '查理同学' },
  });
  assert.equal(remarkRes.status, 200);
  assert.equal(remarkRes.data.remark, '查理同学');

  const friendsWithRemark = await jsonReq(srv.url, '/api/friends', { token: aliceToken });
  const charlieEntry = friendsWithRemark.data.friends.find((f) => f.id === charlieUser.id);
  assert.equal(charlieEntry.remark, '查理同学');

  const delFriendRes = await jsonReq(srv.url, `/api/friends/${charlieUser.id}`, {
    method: 'DELETE',
    token: aliceToken,
  });
  assert.equal(delFriendRes.status, 200);
  const aliceAfterDel = await jsonReq(srv.url, '/api/friends', { token: aliceToken });
  assert.equal(aliceAfterDel.data.friends.some((f) => f.id === charlieUser.id), false);
  const charlieRemovedSync = await jsonReq(srv.url, '/api/sync?since=0', {
    token: charlieToken,
  });
  assert.ok(
    charlieRemovedSync.data.events.some(
      (e) => e.eventType === 'friend_removed' && e.payload.friendId === aliceUser.id,
    ),
  );

  console.log('ALL SERVER INTEGRATION TESTS PASSED');
} finally {
  wsAlice?.close();
  wsCharlie?.close();
  await srv?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
