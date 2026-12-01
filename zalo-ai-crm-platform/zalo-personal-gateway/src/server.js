'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const Redis = require('ioredis');
const { Zalo, ThreadType } = require('zca-js');

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.API_KEY || '';
const N8N_WEBHOOK_URL = process.env.N8N_WEBHOOK_URL || 'http://n8n:5678/webhook/zalo-inbound';
const REDIS_URL = process.env.REDIS_URL || 'redis://redis:6379';
const SESSIONS_DIR = process.env.SESSIONS_DIR || '/app/sessions';
const ALLOW_GROUP_MESSAGES = process.env.ALLOW_GROUP_MESSAGES === 'true';

fs.mkdirSync(SESSIONS_DIR, { recursive: true });

// Redis client cho cơ chế đánh dấu tin nhắn bot (gw_bot_msg) và giới hạn tốc độ
const redis = new Redis(REDIS_URL, {
  maxRetriesPerRequest: 3,
  retryStrategy(times) {
    return Math.min(times * 500, 5000);
  },
});

redis.on('error', (err) => {
  console.error('[Redis] Lỗi kết nối:', err.message);
});

const app = express();
app.use(express.json({ limit: '5mb' }));

// Bộ nhớ quản lý phiên zca-js và hàng đợi gửi tin chống khóa nick theo từng tenantId
const activeSessions = new Map(); // tenantId -> { api, status, userId, connectedAt, lastError }
const sendQueues = new Map();     // tenantId -> { jobs: [], running: false, sentThisHour: [] }

function sanitizeTenantId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

function getSessionFilePath(tenantId) {
  return path.join(SESSIONS_DIR, `${sanitizeTenantId(tenantId)}.json`);
}

function randomInt(minMs, maxMs) {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Middleware xác thực nội bộ bằng x-api-key
function requireApiKey(req, res, next) {
  const providedKey = req.header('x-api-key');
  if (!API_KEY || providedKey !== API_KEY) {
    return res.status(401).json({
      error: -401,
      message: 'Unauthorized: invalid or missing x-api-key header',
    });
  }
  return next();
}

// Lưu cookie/session xuống ổ cứng bền vững để tự khôi phục khi restart container
function persistSessionCredentials(tenantId, credentials) {
  try {
    const filePath = getSessionFilePath(tenantId);
    const payload = {
      tenantId,
      savedAt: new Date().toISOString(),
      ...credentials,
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), { mode: 0o600 });
    console.log(`[Session:${tenantId}] Đã lưu session bền vững tại ${filePath}`);
  } catch (err) {
    console.error(`[Session:${tenantId}] Không thể lưu session:`, err.message);
  }
}

// Chuẩn hóa tin nhắn zca-js thành Unified Schema giống hệt Zalo OA v3 để n8n xử lý chung 1 luồng
function normalizeInboundMessage(tenantId, message) {
  const data = message?.data || {};
  const isSelf = Boolean(message?.isSelf);
  const msgId = String(data.msgId || data.cliMsgId || `${tenantId}_${Date.now()}`);
  const threadId = String(message?.threadId || data.uidFrom || data.idTo || '');
  const timestamp = Number(data.ts || Date.now());

  let text = '';
  const attachments = [];

  if (typeof data.content === 'string') {
    text = data.content;
  } else if (data.content && typeof data.content === 'object') {
    if (data.content.title) text = String(data.content.title);
    if (data.content.href || data.content.thumb) {
      attachments.push({
        type: 'image',
        url: data.content.href || data.content.thumb,
        description: data.content.description || '',
      });
    }
  }

  let eventName = 'user_send_text';
  if (isSelf) {
    eventName = 'oa_send_text'; // Kích hoạt Human Handover trong n8n
  } else if (attachments.length > 0) {
    eventName = 'user_send_image';
  }

  return {
    source: 'zalo_personal',
    external_id: tenantId,
    event_name: eventName,
    is_self: isSelf,
    msg_id: msgId,
    user_id: threadId,
    timestamp,
    message: {
      text,
      attachments,
    },
  };
}

// Gắn listener sự kiện cho phiên zca-js
function attachSessionListener(tenantId, api) {
  if (!api || !api.listener) {
    return;
  }

  api.listener.on('message', async (message) => {
    try {
      // Bỏ qua tin nhắn nhóm nếu chưa bật chế độ group
      if (!ALLOW_GROUP_MESSAGES && message.type === ThreadType.Group) {
        return;
      }

      const unified = normalizeInboundMessage(tenantId, message);

      // Nếu là tin nhắn tự gửi (isSelf), kiểm tra xem có phải do chính Bot vừa gọi /send không
      if (unified.is_self) {
        const botKey = `gw_bot_msg:${unified.msg_id}`;
        const isBotEcho = await redis.get(botKey).catch(() => null);
        if (isBotEcho) {
          console.log(`[Session:${tenantId}] Bỏ qua tin echo của chính bot (msg_id=${unified.msg_id})`);
          return;
        }
      }

      // Chuyển tiếp về n8n Master Webhook
      await axios.post(N8N_WEBHOOK_URL, unified, {
        timeout: 10000,
        headers: {
          'Content-Type': 'application/json',
          'X-Zalo-Gateway-Tenant': tenantId,
        },
      });
    } catch (err) {
      console.error(`[Session:${tenantId}] Lỗi chuyển tiếp webhook về n8n:`, err.message);
    }
  });

  api.listener.on('error', (err) => {
    console.error(`[Session:${tenantId}] Lỗi listener zca-js:`, err?.message || err);
    const current = activeSessions.get(tenantId);
    if (current) {
      current.lastError = err?.message || String(err);
    }
  });

  api.listener.on('closed', () => {
    console.warn(`[Session:${tenantId}] Listener đã đóng kết nối.`);
    const current = activeSessions.get(tenantId);
    if (current) {
      current.status = 'DISCONNECTED';
    }
  });

  api.listener.start();
}

// Khôi phục toàn bộ phiên đã lưu khi container khởi động lại
async function restoreSavedSessions() {
  try {
    const files = fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith('.json'));
    for (const file of files) {
      const tenantId = sanitizeTenantId(file.replace(/\.json$/, ''));
      if (!tenantId) continue;

      try {
        const raw = fs.readFileSync(path.join(SESSIONS_DIR, file), 'utf8');
        const saved = JSON.parse(raw);
        if (!saved.cookie || !saved.imei || !saved.userAgent) {
          console.warn(`[Restore:${tenantId}] Thiếu thông tin cookie/imei/userAgent, bỏ qua.`);
          continue;
        }

        const zalo = new Zalo({ selfListen: true, checkUpdate: false });
        const api = await zalo.login({
          cookie: saved.cookie,
          imei: saved.imei,
          userAgent: saved.userAgent,
        });

        activeSessions.set(tenantId, {
          api,
          status: 'CONNECTED',
          connectedAt: new Date().toISOString(),
          lastError: null,
        });
        attachSessionListener(tenantId, api);
        console.log(`[Restore:${tenantId}] Khôi phục phiên Zalo cá nhân thành công.`);
      } catch (err) {
        console.error(`[Restore:${tenantId}] Phiên cũ hết hạn hoặc lỗi:`, err.message);
        activeSessions.set(tenantId, {
          api: null,
          status: 'DISCONNECTED',
          connectedAt: null,
          lastError: err.message,
        });
      }
    }
  } catch (err) {
    console.error('[Restore] Lỗi đọc thư mục sessions:', err.message);
  }
}

// ==============================================================================
// ANTI-BAN SEND QUEUE
// - Trả lời khách nhắn trực tiếp (isBroadcast=false): delay gõ phím tự nhiên 2-4 giây
// - Nhắn chăm sóc / broadcast (isBroadcast=true): delay ngẫu nhiên 15-45 giây + giới hạn 40 tin/giờ
// ==============================================================================
function getOrCreateQueue(tenantId) {
  if (!sendQueues.has(tenantId)) {
    sendQueues.set(tenantId, { jobs: [], running: false, sentTimestamps: [] });
  }
  return sendQueues.get(tenantId);
}

async function processTenantQueue(tenantId) {
  const queue = getOrCreateQueue(tenantId);
  if (queue.running) return;
  queue.running = true;

  while (queue.jobs.length > 0) {
    const job = queue.jobs.shift();
    try {
      const session = activeSessions.get(tenantId);
      if (!session || session.status !== 'CONNECTED' || !session.api) {
        job.reject(new Error(`Tenant ${tenantId} chưa kết nối Zalo cá nhân`));
        continue;
      }

      // Giới hạn tốc độ an toàn cho broadcast (tối đa 40 tin/giờ/nick)
      const now = Date.now();
      queue.sentTimestamps = queue.sentTimestamps.filter((ts) => now - ts < 3600 * 1000);
      if (job.isBroadcast && queue.sentTimestamps.length >= 40) {
        job.reject(new Error('Vượt giới hạn an toàn 40 tin broadcast/giờ để chống khóa tài khoản'));
        continue;
      }

      // Áp dụng độ trễ tự nhiên chống khóa nick
      const delayMs = job.isBroadcast ? randomInt(15000, 45000) : randomInt(2000, 4000);
      await sleep(delayMs);

      const threadType = job.type === 'group' ? ThreadType.Group : ThreadType.User;
      const sendRes = await session.api.sendMessage(job.text, String(job.threadId), threadType);

      // Ghi nhận msg_id vừa gửi vào Redis TTL 30s để listener KHÔNG nhận nhầm thành chủ shop tự nhắn
      const sentMsgId =
        sendRes?.message?.msgId ||
        sendRes?.msgId ||
        sendRes?.data?.msgId ||
        null;

      if (sentMsgId) {
        await redis.set(`gw_bot_msg:${sentMsgId}`, '1', 'EX', 30).catch(() => {});
      }

      queue.sentTimestamps.push(Date.now());
      job.resolve({
        error: 0,
        message: 'Success',
        msg_id: sentMsgId,
        delay_applied_ms: delayMs,
        queue_remaining: queue.jobs.length,
      });
    } catch (err) {
      console.error(`[SendQueue:${tenantId}] Lỗi gửi tin:`, err.message);
      job.reject(err);
    }
  }

  queue.running = false;
}

function enqueueSendJob(tenantId, payload) {
  return new Promise((resolve, reject) => {
    const queue = getOrCreateQueue(tenantId);
    queue.jobs.push({
      ...payload,
      resolve,
      reject,
    });
    processTenantQueue(tenantId);
  });
}

// ==============================================================================
// HTTP ENDPOINTS
// ==============================================================================

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'zalo-personal-gateway',
    active_sessions: Array.from(activeSessions.values()).filter((s) => s.status === 'CONNECTED').length,
    timestamp: new Date().toISOString(),
  });
});

// 1. Khởi tạo đăng nhập QR cho 1 tenantId — trả về ảnh QR dạng Base64 để chủ shop quét
app.post('/api/sessions/:tenantId/qr', requireApiKey, async (req, res) => {
  const tenantId = sanitizeTenantId(req.params.tenantId);
  if (!tenantId) {
    return res.status(400).json({ error: -400, message: 'tenantId không hợp lệ' });
  }

  let responded = false;

  try {
    const zalo = new Zalo({ selfListen: true, checkUpdate: false });
    const qrFilePath = path.join(SESSIONS_DIR, `qr_${tenantId}.png`);

    const loginPromise = zalo.loginQR(
      { qrPath: qrFilePath },
      (event) => {
        try {
          if (event?.data?.image && !responded) {
            responded = true;
            const rawBase64 = String(event.data.image);
            const qrBase64 = rawBase64.startsWith('data:image')
              ? rawBase64
              : `data:image/png;base64,${rawBase64}`;
            res.json({
              error: 0,
              tenantId,
              status: 'WAITING_QR_SCAN',
              qr_base64: qrBase64,
              expires_in_seconds: 90,
            });
          } else if (!responded && fs.existsSync(qrFilePath)) {
            responded = true;
            const pngBase64 = fs.readFileSync(qrFilePath).toString('base64');
            res.json({
              error: 0,
              tenantId,
              status: 'WAITING_QR_SCAN',
              qr_base64: `data:image/png;base64,${pngBase64}`,
              expires_in_seconds: 90,
            });
          }
        } catch (cbErr) {
          console.error(`[QR:${tenantId}] Lỗi đọc ảnh QR:`, cbErr.message);
        }
      }
    );

    // Chạy nền chờ chủ shop quét QR xong thì lưu cookie/session & gắn listener
    loginPromise
      .then((api) => {
        const ctx = typeof api.getContext === 'function' ? api.getContext() : {};
        const cookie = typeof api.getCookie === 'function' ? api.getCookie() : ctx.cookie;

        if (cookie && ctx.imei && ctx.userAgent) {
          persistSessionCredentials(tenantId, {
            cookie,
            imei: ctx.imei,
            userAgent: ctx.userAgent,
          });
        }

        activeSessions.set(tenantId, {
          api,
          status: 'CONNECTED',
          connectedAt: new Date().toISOString(),
          lastError: null,
        });
        attachSessionListener(tenantId, api);
        console.log(`[QR:${tenantId}] Chủ shop đã quét QR và đăng nhập thành công.`);

        if (fs.existsSync(qrFilePath)) {
          fs.unlinkSync(qrFilePath);
        }
      })
      .catch((err) => {
        console.error(`[QR:${tenantId}] Quá trình đăng nhập QR thất bại:`, err.message);
        activeSessions.set(tenantId, {
          api: null,
          status: 'DISCONNECTED',
          connectedAt: null,
          lastError: err.message,
        });
        if (!responded) {
          responded = true;
          res.status(500).json({ error: -500, message: err.message });
        }
      });

    // Timeout dự phòng 15s nếu zca-js không sinh được QR
    setTimeout(() => {
      if (!responded) {
        responded = true;
        res.status(504).json({
          error: -504,
          message: 'Hết thời gian chờ khởi tạo mã QR Zalo, vui lòng thử lại',
        });
      }
    }, 15000);
  } catch (err) {
    console.error(`[QR:${tenantId}] Lỗi khởi tạo QR:`, err.message);
    if (!responded) {
      return res.status(500).json({ error: -500, message: err.message });
    }
  }
});

// 2. Kiểm tra trạng thái kết nối phiên Zalo Cá nhân
app.get('/api/sessions/:tenantId/status', requireApiKey, (req, res) => {
  const tenantId = sanitizeTenantId(req.params.tenantId);
  const session = activeSessions.get(tenantId);
  const queue = sendQueues.get(tenantId);

  res.json({
    error: 0,
    tenantId,
    status: session?.status || 'DISCONNECTED',
    connected_at: session?.connectedAt || null,
    last_error: session?.lastError || null,
    queue_length: queue ? queue.jobs.length : 0,
    has_saved_session: fs.existsSync(getSessionFilePath(tenantId)),
  });
});

// 3. Gửi tin nhắn qua hàng đợi Anti-Ban Queue
app.post('/api/sessions/:tenantId/send', requireApiKey, async (req, res) => {
  const tenantId = sanitizeTenantId(req.params.tenantId);
  const { threadId, text, type = 'user', isBroadcast = false } = req.body || {};

  if (!threadId || !text) {
    return res.status(400).json({
      error: -400,
      message: 'Thiếu trường bắt buộc: threadId và text',
    });
  }

  try {
    const result = await enqueueSendJob(tenantId, {
      threadId: String(threadId),
      text: String(text),
      type: String(type),
      isBroadcast: Boolean(isBroadcast),
    });
    return res.json(result);
  } catch (err) {
    // Trả HTTP 200 kèm error !== 0 giống chuẩn Zalo để n8n bắt bẫy lỗi ngầm đồng nhất
    return res.status(200).json({
      error: -500,
      message: err.message || 'Gửi tin nhắn thất bại',
      tenantId,
    });
  }
});

// Khởi chạy server và tự động nạp lại các session cũ
app.listen(PORT, '0.0.0.0', async () => {
  console.log(`[Zalo Personal Gateway] Đang chạy tại port ${PORT}`);
  await restoreSavedSessions();
});
