import type { FaqRow, ProductRow, SheetConfig, Tenant, UnifiedZaloEvent } from './types';

/**
 * Chuẩn hóa số điện thoại Việt Nam:
 * - Bỏ khoảng trắng, dấu chấm, gạch ngang
 * - Đổi tiền tố +84 hoặc 84 thành 0
 */
export function normalizeVietnamesePhone(raw: string): string {
  const cleaned = String(raw || '').replace(/[^\d+]/g, '');
  if (!cleaned) return '';

  let normalized = cleaned;
  if (normalized.startsWith('+84')) {
    normalized = '0' + normalized.slice(3);
  } else if (normalized.startsWith('84') && normalized.length >= 11) {
    normalized = '0' + normalized.slice(2);
  } else if (!normalized.startsWith('0') && normalized.length === 9) {
    normalized = '0' + normalized;
  }

  return normalized;
}

/**
 * Chuẩn hóa payload đến từ Zalo OA Webhook v3 hoặc Zalo Personal Gateway
 * thành Unified Schema giống hệt Node 2 trong 01_master_zalo_ai_router.json
 */
export function normalizeWebhookPayload(
  body: Record<string, unknown>,
  headers: Record<string, string | undefined> = {}
): UnifiedZaloEvent {
  if (body.source === 'zalo_personal') {
    const msgObj = (body.message as { text?: string; attachments?: Array<{ type: string; url?: string }> }) || {};
    return {
      source: 'zalo_personal',
      external_id: String(body.external_id || ''),
      event_name: String(body.event_name || 'user_send_text'),
      is_self: Boolean(body.is_self),
      msg_id: String(body.msg_id || `zp_${Date.now()}`),
      user_id: String(body.user_id || ''),
      timestamp: Number(body.timestamp || Date.now()),
      app_id: '',
      signature_header: '',
      raw_body: JSON.stringify(body),
      message: {
        text: String(msgObj.text || ''),
        attachments: Array.isArray(msgObj.attachments) ? msgObj.attachments : [],
      },
    };
  }

  const eventName = String(body.event_name || '');
  const sender = (body.sender as { id?: string } | undefined) || {};
  const recipient = (body.recipient as { id?: string } | undefined) || {};
  const msg = (body.message as {
    msg_id?: string;
    text?: string;
    attachments?: Array<{ type: string; url?: string }>;
  } | undefined) || {};

  const oaId = String(body.oa_id || sender.id || recipient.id || '');
  const isOaSelfSend = eventName.startsWith('oa_send_');
  const userId = String(isOaSelfSend ? recipient.id || '' : sender.id || '');
  const timestamp = Number(body.timestamp || Date.now());

  return {
    source: 'zalo_oa',
    external_id: oaId,
    event_name: eventName || 'user_send_text',
    is_self: isOaSelfSend,
    msg_id: String(msg.msg_id || `${oaId}_${timestamp}`),
    user_id: userId,
    timestamp,
    app_id: String(body.app_id || ''),
    signature_header: headers['x-zevent-signature'] || headers['X-ZEvent-Signature'] || '',
    raw_body: JSON.stringify(body),
    message: {
      text: String(msg.text || ''),
      attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
    },
  };
}

/**
 * Kiểm tra chống lặp msg_id trong cửa sổ TTL 10 phút (600s)
 */
export function checkIdempotency(
  dedupStore: Map<string, number>,
  externalId: string,
  msgId: string,
  nowMs: number = Date.now(),
  ttlMs: number = 600_000
): { duplicate: boolean; key: string } {
  const key = `dedup:${externalId}:${msgId}`;
  const expiresAt = dedupStore.get(key);
  if (expiresAt !== undefined && expiresAt > nowMs) {
    return { duplicate: true, key };
  }
  dedupStore.set(key, nowMs + ttlMs);
  return { duplicate: false, key };
}

export interface HandoverDecision {
  action: 'IGNORE_BOT_ECHO' | 'UNPAUSE_BOT' | 'PAUSE_BOT' | 'SILENT_PAUSED' | 'PROCEED';
  reason: string;
  pauseUntilMs?: number;
}

/**
 * Cơ chế Human Handover thông minh:
 * - Nếu chủ shop nhắn (is_self=true):
 *   + Nếu trùng bot_sent -> bỏ qua echo của chính bot
 *   + Nếu chứa .batbot -> gỡ khóa pause_bot
 *   + Ngược lại (tin thường hoặc .tatbot) -> đặt pause_bot trong N phút
 * - Nếu khách nhắn (is_self=false):
 *   + Nếu pause_bot còn hiệu lực -> im lặng tuyệt đối
 */
export function evaluateHandover(
  event: Pick<UnifiedZaloEvent, 'external_id' | 'user_id' | 'is_self' | 'message'>,
  pauseStore: Map<string, number>,
  botSentStore: Map<string, number>,
  pauseMinutes: number = 45,
  nowMs: number = Date.now()
): HandoverDecision {
  const pairKey = `${event.external_id}:${event.user_id}`;
  const pauseKey = `pause_bot:${pairKey}`;
  const botSentKey = `bot_sent:${pairKey}`;

  if (event.is_self) {
    const botSentExp = botSentStore.get(botSentKey);
    if (botSentExp !== undefined && botSentExp > nowMs) {
      return {
        action: 'IGNORE_BOT_ECHO',
        reason: `Bỏ qua tin echo do chính bot gửi (${botSentKey})`,
      };
    }

    const lower = (event.message.text || '').toLowerCase();
    if (lower.includes('.batbot')) {
      pauseStore.delete(pauseKey);
      return {
        action: 'UNPAUSE_BOT',
        reason: `Chủ shop gửi lệnh .batbot — đã xóa khóa ${pauseKey}`,
      };
    }

    const pauseUntilMs = nowMs + pauseMinutes * 60_000;
    pauseStore.set(pauseKey, pauseUntilMs);
    return {
      action: 'PAUSE_BOT',
      reason: `Chủ shop tiếp quản hội thoại — đã đặt ${pauseKey} (${pauseMinutes} phút)`,
      pauseUntilMs,
    };
  }

  const pauseExp = pauseStore.get(pauseKey);
  if (pauseExp !== undefined && pauseExp > nowMs) {
    const remainMin = Math.max(1, Math.ceil((pauseExp - nowMs) / 60_000));
    return {
      action: 'SILENT_PAUSED',
      reason: `Bot đang tạm nghỉ theo chế độ Handover (còn ~${remainMin} phút)`,
      pauseUntilMs: pauseExp,
    };
  }

  return {
    action: 'PROCEED',
    reason: 'Không có khóa pause_bot — cho phép đi tiếp tới bộ gom tin Debouncer',
  };
}

/**
 * Gom danh sách tin nhắn lắt nhắt trong cửa sổ 3 giây thành 1 chuỗi duy nhất
 */
export function mergeDebouncedMessages(items: string[]): string {
  return items
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Bẫy lỗi ngầm Zalo API (Zalo thường trả HTTP 200 kèm {"error": -216 / -201})
 */
export function detectZaloSilentError(response: {
  error?: number;
  message?: string;
}): { isError: boolean; code: number; reason: string } {
  const code = Number(response?.error ?? 0);
  if (code === 0) {
    return { isError: false, code: 0, reason: 'Gửi tin Zalo thành công (error = 0)' };
  }

  const knownCodes: Record<number, string> = {
    [-216]: 'Access Token OA đã hết hạn hoặc không hợp lệ',
    [-201]: 'Quá 48 giờ tương tác kể từ tin nhắn cuối của khách hàng',
    [-213]: 'Người dùng chưa quan tâm Official Account',
    [-230]: 'Người dùng không cho phép nhận tin nhắn từ OA',
    [-500]: 'Lỗi kết nối Zalo Personal Gateway',
  };

  return {
    isError: true,
    code,
    reason: response.message || knownCodes[code] || `Lỗi ngầm Zalo API (mã ${code})`,
  };
}

/**
 * Tra cứu sản phẩm trên Tab SanPham (Google Sheets) theo từ khóa
 */
export function searchProductsCatalog(products: ProductRow[], query: string): ProductRow[] {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return products;

  const getHaystack = (p: ProductRow) =>
    `${p.MaSP} ${p.TenSanPham} ${p.PhanLoai_Size_Mau} ${p.MoTaNgan}`.toLowerCase();

  // 1. Ưu tiên khớp chính xác cụm từ hoặc khớp đủ tất cả các từ khóa
  const tokens = q.split(/\s+/).filter((t) => t.length > 1);
  const strictMatches = products.filter((p) => {
    const h = getHaystack(p);
    if (h.includes(q)) return true;
    return tokens.length > 0 && tokens.every((tok) => h.includes(tok));
  });

  if (strictMatches.length > 0) return strictMatches;

  // 2. Fallback: khớp bất kỳ từ khóa nào nếu không có kết quả chính xác
  return products.filter((p) => {
    const h = getHaystack(p);
    return tokens.some((tok) => h.includes(tok));
  });
}

/**
 * Nạp System Prompt bán hàng chuẩn Việt Nam từ Tab CauHinh + KichBan_FAQ
 */
export function buildVietnameseSystemPrompt(
  config: SheetConfig,
  faqs: FaqRow[],
  shopNameFallback: string
): string {
  const tenShop = config.TenShop || shopNameFallback;
  const xưngHo = config.PhongCachXungHo || 'xưng "em", gọi khách là "anh/chị", thân thiện, lịch sự';
  const faqContent = faqs
    .map((f) => `- [${f.ChuDe}] Hỏi: ${f.CauHoiThuongGap} -> Trả lời: ${f.CauTraLoiChuan}`)
    .join('\n');

  return `Bạn là trợ lý tư vấn bán hàng chuyên nghiệp của ${tenShop}.
Phong cách xưng hô: ${xưngHo} (trả lời ngắn gọn tự nhiên như người thật nhắn Zalo, KHÔNG dùng markdown phức tạp như **bold** hay bảng biểu vì Zalo hiển thị xấu).
Giờ làm việc: ${config.GioLamViec}.
Thông tin chuyển khoản: ${config.ThongTinChuyenKhoan}.
Ghi chú thêm: ${config.GhiChuThem}.

NGUYÊN TẮC BẮT BUỘC:
1. TRUNG THỰC TUYỆT ĐỐI VỀ GIÁ & TỒN KHO: Khi khách hỏi về sản phẩm, giá, màu sắc, size hoặc khuyến mãi, BẮT BUỘC gọi tool search_products để kiểm tra. Tuyệt đối KHÔNG tự bịa giá hay đoán tồn kho. Nếu không có trong dữ liệu, trả lời khéo và gọi escalate_to_human.
2. QUY TRÌNH CHỐT ĐƠN: Để lên đơn thành công, cần thu thập đủ 4 thông tin: (1) Sản phẩm + Số lượng/Size, (2) Tên người nhận, (3) Số điện thoại (đủ 10 số), (4) Địa chỉ giao hàng. Nếu thiếu thông tin nào, hỏi xin nhẹ nhàng trong 1 câu ngắn gọn. Khi đã đủ, BẮT BUỘC gọi tool upsert_order rồi mới báo khách đã lên đơn thành công.
3. XỬ LÝ ẢNH BILL CHUYỂN KHOẢN: Nếu tin nhắn có ảnh chuyển khoản, hãy đọc kỹ số tiền, ngân hàng, mã giao dịch và xác nhận lại với khách, đồng thời gọi escalate_to_human để chủ shop đối soát tiền về tài khoản.
4. CHUYỂN NHÂN VIÊN: Nếu khách khiếu nại, giận dữ, hỏi chiết khấu sỉ số lượng lớn, hoặc yêu cầu gặp người thật -> xin lỗi lịch sự, báo sẽ chuyển nhân viên hỗ trợ ngay và gọi tool escalate_to_human.
5. TRẢ LỜI NGẮN GỌN: Mỗi tin nhắn tối đa 3–5 dòng, chia đoạn thoáng mắt để khách dễ đọc trên điện thoại.

THÔNG TIN SHOP & CÂU HỎI THƯỜNG GẶP (FAQ):
${faqContent}`;
}

/**
 * Áp dụng các giá trị tùy chỉnh (domain, email, random hex keys) vào nội dung .env.example
 */
export function customizeEnvTemplate(
  template: string,
  overrides: Record<string, string>
): string {
  return template
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return line;
      const eqIndex = line.indexOf('=');
      if (eqIndex === -1) return line;
      const key = line.slice(0, eqIndex).trim();
      if (Object.prototype.hasOwnProperty.call(overrides, key) && overrides[key] !== undefined) {
        return `${key}=${overrides[key]}`;
      }
      return line;
    })
    .join('\n');
}

export function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0)) + ' đ';
}

export function formatVietnamDateTime(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const d = new Date(date.toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface PreAiFilterDecision {
  action: 'SILENT_IGNORE' | 'FREE_GREETING' | 'FREE_HOURS' | 'PROCEED_AI';
  replyText: string;
  reason: string;
}

/**
 * Bộ lọc Pre-AI 0-Token (chạy sau Debounce, trước Vision & Gemini AI)
 * Không bao giờ short-circuit nếu có ảnh, SĐT, mã SKU hoặc từ khóa sản phẩm/giá/size.
 */
export function evaluatePreAiRuleFilter(input: {
  text: string;
  hasImage: boolean;
  hasStickerOnly?: boolean;
  lastSenderIsBot: boolean;
  storeHours?: string;
  shopName?: string;
}): PreAiFilterDecision {
  const text = String(input.text || '').trim();
  const lower = text.toLowerCase();

  const hasPhone = /(?:\+?84|0)\s*[\d.\-\s]{8,}|\d{4,}/.test(text);
  const hasSku = /\b[a-z]{1,4}\d{2,4}\b/i.test(text);
  const hasIntentKeyword =
    /(giá|bao nhiêu|size|còn hàng|hết hàng|mẫu|áo|quần|váy|đầm|mũ|nón|giày|túi|mua|đặt|chốt|ship|giao|đổi|trả|bill|chuyển khoản|stk|tài khoản|sỉ|tư vấn)/i.test(
      lower
    );

  if (input.hasImage || hasPhone || hasSku || hasIntentKeyword) {
    return {
      action: 'PROCEED_AI',
      replyText: '',
      reason: 'Chứa ảnh/SĐT/SKU hoặc ý định mua hàng — chuyển sang Gemini AI',
    };
  }

  if (input.hasStickerOnly) {
    return {
      action: 'SILENT_IGNORE',
      replyText: '',
      reason: 'Tin nhắn chỉ gồm sticker (0 Token, không phản hồi)',
    };
  }

  if (
    input.lastSenderIsBot &&
    /^(?:ok|oke|okie|dạ|vâng|dạ vâng|cảm ơn|cảm ơn shop|cám ơn|cám ơn shop|thanks|tks|thank you|👍|❤️|🙏)(?:[!.,\s]+(?:ok|oke|okie|dạ|vâng|dạ vâng|cảm ơn|cảm ơn shop|cám ơn|cám ơn shop|thanks|tks|thank you|👍|❤️|🙏))*[!.,\s]*$/iu.test(
      text
    )
  ) {
    return {
      action: 'SILENT_IGNORE',
      replyText: '',
      reason: 'Lời cảm ơn/xác nhận ngay sau tin bot (0 Token, bỏ qua im lặng)',
    };
  }

  if (/^(alo|shop ơi|shop|ad ơi|hello|hi|chào shop|check ib|check inbox)+[!?.,\s]*$/iu.test(text)) {
    return {
      action: 'FREE_GREETING',
      replyText:
        'Dạ chào anh/chị ạ! Anh/chị đang quan tâm mẫu nào bên em để em kiểm tra size và báo giá ngay cho mình nhé?',
      reason: 'Câu chào hỏi chung — trả lời mẫu 0 Token, không trừ Quota AI',
    };
  }

  if (text.length <= 60 && /(giờ mở cửa|mấy giờ đóng cửa|giờ làm việc|mấy giờ mở|mấy giờ nghỉ)/iu.test(lower)) {
    const shop = input.shopName || 'shop';
    const hours = input.storeHours || '08:30 – 21:30 hằng ngày';
    return {
      action: 'FREE_HOURS',
      replyText: `Dạ ${shop} làm việc từ ${hours} ạ. Anh/chị cần tư vấn mẫu nào nhắn em kiểm tra ngay cho mình nhé!`,
      reason: 'Hỏi giờ làm việc — đọc trực tiếp CauHinh.GioLamViec (0 Token)',
    };
  }

  return {
    action: 'PROCEED_AI',
    replyText: '',
    reason: 'Chuyển tiếp sang Gemini AI Agent',
  };
}

export interface TenantQuotaDecision {
  isByok: boolean;
  totalLimit: number;
  used: number;
  remaining: number;
  allowed: boolean;
  needAlert100: boolean;
  fallbackReply: string;
}

/**
 * Kiểm tra Quota AI tháng, Top-up Credits & chế độ BYOK (custom_gemini_api_key)
 */
export function evaluateTenantQuota(
  tenant: Pick<
    Tenant,
    | 'monthly_ai_quota'
    | 'monthly_ai_used'
    | 'topup_credits'
    | 'quota_alert_100_sent'
    | 'custom_gemini_api_key'
  >
): TenantQuotaDecision {
  const customKey = String(tenant.custom_gemini_api_key || '').trim();
  const isByok = customKey.length > 0;
  const totalLimit = Number(tenant.monthly_ai_quota ?? 2000) + Number(tenant.topup_credits ?? 0);
  const used = Number(tenant.monthly_ai_used ?? 0);
  const remaining = totalLimit - used;
  const allowed = isByok || remaining > 0;
  const needAlert100 = !isByok && remaining <= 0 && !Boolean(tenant.quota_alert_100_sent);

  return {
    isByok,
    totalLimit,
    used,
    remaining,
    allowed,
    needAlert100,
    fallbackReply: 'Dạ shop đã nhận tin nhắn, nhân viên sẽ phản hồi anh/chị trong ít phút ạ!',
  };
}

export function checkQuotaAlert80(
  usedAfterIncrement: number,
  totalLimit: number,
  alreadySent80: boolean
): { needAlert80: boolean; usagePct: number } {
  const usagePct = totalLimit > 0 ? Math.round((usedAfterIncrement / totalLimit) * 100) : 100;
  return {
    needAlert80: usagePct >= 80 && !alreadySent80,
    usagePct,
  };
}
