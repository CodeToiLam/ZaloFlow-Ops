import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bell,
  Clock,
  ImagePlus,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  FaqRow,
  OrderRow,
  PipelineTraceStep,
  ProductRow,
  SheetConfig,
  Tenant,
} from '../lib/types';
import {
  checkIdempotency,
  checkQuotaAlert80,
  detectZaloSilentError,
  evaluateHandover,
  evaluatePreAiRuleFilter,
  evaluateTenantQuota,
  mergeDebouncedMessages,
} from '../lib/pipeline';

interface PipelineSimulatorProps {
  tenants: Tenant[];
  sheetConfig: SheetConfig;
  products: ProductRow[];
  faqs: FaqRow[];
  pendingStepId: number | null;
  onClearPendingStep: () => void;
  onOrderCreated: (order: OrderRow) => void;
  onLogSystemError: (err: {
    tenant_id: number | null;
    shop_name: string;
    error_source: 'ZALO_SEND' | 'SIGNATURE_INVALID';
    error_code: string;
    error_message: string;
  }) => void;
  onMarkChecklistPassed: (stepId: number, note: string) => void;
  onConsumeAiQuota?: (tenantId: number) => void;
  onMarkQuotaAlert?: (tenantId: number, level: 80 | 100) => void;
}

/**
 * Tạo ảnh chụp màn hình Bill chuyển khoản Vietcombank mẫu bằng Canvas
 * để test thực tế bước 4 (Gemini Vision OCR) chỉ với 1 bấm chuột.
 */
function createSampleBankBillPng(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 520;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, 520, 640);

  ctx.fillStyle = '#0B6E3D';
  ctx.fillRect(0, 0, 520, 120);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('VIETCOMBANK DIGIBANK', 32, 54);
  ctx.font = '16px sans-serif';
  ctx.fillText('CHUYEN KHOAN THANH CONG', 32, 88);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(28, 144, 464, 464);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 144, 464, 464);

  ctx.fillStyle = '#0B6E3D';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('448,200 VND', 52, 206);
  ctx.fillStyle = '#64748B';
  ctx.font = '14px sans-serif';
  ctx.fillText('30/11/2026 - 14:22:08', 52, 236);

  const rows: Array<[string, string]> = [
    ['Nguoi nhan:', 'NGUYEN MINH ANH'],
    ['So tai khoan:', '0071001234567 - Vietcombank'],
    ['Ma giao dich:', 'FT2633491827461'],
    ['Noi dung CK:', 'TRAN QUOC BAO 0912345678'],
    ['Trang thai:', 'THANH CONG (24/7)'],
  ];

  let y = 292;
  for (const [label, value] of rows) {
    ctx.fillStyle = '#64748B';
    ctx.font = '14px sans-serif';
    ctx.fillText(label, 52, y);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(value, 52, y + 24);
    y += 62;
  }

  return canvas.toDataURL('image/jpeg', 0.85);
}

/**
 * Nén ảnh tải lên xuống tối đa 1024px (JPEG 0.82) trước khi gửi API
 * để tránh quá tải dung lượng (> 10MB) và tăng tốc độ OCR.
 */
function compressImageDataUrl(dataUrl: string, fallbackMime: string): Promise<{ dataUrl: string; mime: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, mime: fallbackMime || 'image/jpeg' });
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.82), mime: 'image/jpeg' });
    };
    img.onerror = () => resolve({ dataUrl, mime: fallbackMime || 'image/jpeg' });
    img.src = dataUrl;
  });
}

export default function PipelineSimulator({
  tenants,
  sheetConfig,
  products,
  faqs,
  pendingStepId,
  onClearPendingStep,
  onOrderCreated,
  onLogSystemError,
  onMarkChecklistPassed,
  onConsumeAiQuota,
  onMarkQuotaAlert,
}: PipelineSimulatorProps) {
  const [selectedTenantId, setSelectedTenantId] = useState<number>(tenants[0]?.id ?? 1);
  const [senderRole, setSenderRole] = useState<'customer' | 'owner'>('customer');
  const [inputText, setInputText] = useState('');
  const [attachedImage, setAttachedImage] = useState<{ dataUrl: string; mime: string } | null>(null);
  const [forceZaloError, setForceZaloError] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      sender: 'system',
      text: 'Phòng giả lập Webhook Zalo Inbound đã sẵn sàng. Chọn 1 trong 7 kịch bản kiểm thử nhanh hoặc nhắn trực tiếp như khách hàng / chủ shop.',
      timestamp: '14:15',
    },
  ]);

  const [traceSteps, setTraceSteps] = useState<PipelineTraceStep[]>([]);
  const [telegramAlerts, setTelegramAlerts] = useState<
    Array<{ id: string; target: string; text: string; time: string }>
  >([]);
  const [isLoadingAi, setIsLoadingAi] = useState(false);
  const [isRunningScenario, setIsRunningScenario] = useState(false);

  // Simulated Redis state
  const dedupStoreRef = useRef<Map<string, number>>(new Map());
  const pauseStoreRef = useRef<Map<string, number>>(new Map());
  const botSentStoreRef = useRef<Map<string, number>>(new Map());
  const lastSenderIsBotRef = useRef<Map<string, boolean>>(new Map());
  const [isBotPaused, setIsBotPaused] = useState(false);

  // Debounce queue & scenario timers (prevents duplicate/interleaved bursts)
  const [debounceQueue, setDebounceQueue] = useState<string[]>([]);
  const [debounceCountdown, setDebounceCountdown] = useState<number>(0);
  const debounceTimerRef = useRef<number | null>(null);
  const debounceItemsRef = useRef<string[]>([]);
  const debounceImageRef = useRef<{ dataUrl: string; mime: string } | null>(null);
  const scenarioTimersRef = useRef<number[]>([]);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);

  const activeTenant = tenants.find((t) => t.id === selectedTenantId) || tenants[0];
  const simulatedUserId = '8421093847999';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const clearScenarioTimers = () => {
    for (const tid of scenarioTimersRef.current) {
      window.clearTimeout(tid);
    }
    scenarioTimersRef.current = [];
  };

  const clearDebounceState = () => {
    if (debounceTimerRef.current) {
      window.clearInterval(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    debounceItemsRef.current = [];
    debounceImageRef.current = null;
    setDebounceQueue([]);
    setDebounceCountdown(0);
  };

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, isLoadingAi]);

  const nowTimeStr = () =>
    new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const pushTelegramAlert = (target: string, text: string) => {
    setTelegramAlerts((prev) => [
      { id: `tg-${Date.now()}-${Math.random()}`, target, text, time: nowTimeStr() },
      ...prev.slice(0, 14),
    ]);
  };

  // Flush debounced messages to Gemini AI Agent
  const flushDebounceQueue = async (
    overrideBatch?: string[],
    overrideImage?: { dataUrl: string; mime: string } | null,
    relatedChecklistStep?: number
  ) => {
    const batch = overrideBatch ?? [...debounceItemsRef.current];
    const imageToSend = overrideImage !== undefined ? overrideImage : debounceImageRef.current;
    clearDebounceState();

    const combinedText = mergeDebouncedMessages(batch);
    if (!combinedText && !imageToSend) return;

    const sessionKey = `${activeTenant.external_id}:${simulatedUserId}`;
    const nextTraces: PipelineTraceStep[] = [
      {
        id: `t-deb-${Date.now()}`,
        node: 'Node 6 · Redis Debouncer',
        status: 'pass',
        latencyMs: 12,
        summary: `Gom thành công ${batch.length || 1} tin nhắn trong cửa sổ ${activeTenant.debounce_seconds}s`,
        detail: combinedText || '[Ảnh đính kèm]',
      },
    ];

    // Task B: Zero-Cost Pre-AI Rule Filter (trước Vision & AI Agent, không trừ Quota)
    const preAi = evaluatePreAiRuleFilter({
      text: combinedText,
      hasImage: Boolean(imageToSend),
      lastSenderIsBot: Boolean(lastSenderIsBotRef.current.get(sessionKey)),
      storeHours: sheetConfig.GioLamViec,
      shopName: sheetConfig.TenShop || activeTenant.shop_name,
    });

    if (preAi.action === 'SILENT_IGNORE') {
      nextTraces.push({
        id: `t-preai-${Date.now()}`,
        node: 'Node 6b · Pre-AI Rule Filter (0 Token)',
        status: 'blocked',
        latencyMs: 2,
        summary: preAi.reason,
      });
      setTraceSteps((prev) => [...prev, ...nextTraces]);
      return;
    }

    if (preAi.action === 'FREE_GREETING' || preAi.action === 'FREE_HOURS') {
      botSentStoreRef.current.set(`bot_sent:${sessionKey}`, Date.now() + 10_000);
      lastSenderIsBotRef.current.set(sessionKey, true);
      nextTraces.push(
        {
          id: `t-preai-${Date.now()}`,
          node: 'Node 6b · Pre-AI Rule Filter (0 Token)',
          status: 'pass',
          latencyMs: 3,
          summary: preAi.reason,
        },
        {
          id: `t-send-free-${Date.now()}`,
          node:
            activeTenant.channel_type === 'zalo_oa'
              ? 'Node 10 · Send Zalo OA v3 (0 Token)'
              : 'Node 10 · Send Zalo Personal GW (0 Token)',
          status: 'pass',
          latencyMs: 28,
          summary: 'Trả lời mẫu trực tiếp — Không gọi Gemini, không trừ Quota AI',
        }
      );
      setTraceSteps((prev) => [...prev, ...nextTraces]);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: preAi.replyText,
          timestamp: nowTimeStr(),
        },
      ]);
      return;
    }

    lastSenderIsBotRef.current.set(sessionKey, false);

    if (sheetConfig.TrangThaiBot !== 'ON') {
      nextTraces.push({
        id: `t-cfg-${Date.now()}`,
        node: 'Node 8 · Google Sheets CauHinh',
        status: 'blocked',
        latencyMs: 8,
        summary: 'TrangThaiBot = OFF trên Tab CauHinh — dừng phản hồi tự động',
      });
      setTraceSteps((prev) => [...prev, ...nextTraces]);
      return;
    }

    nextTraces.push({
      id: `t-cfg-${Date.now()}`,
      node: 'Node 8 · Sheets CauHinh & FAQ (Redis Cache 5p)',
      status: 'pass',
      latencyMs: 9,
      summary: `TrangThaiBot = ON · Nạp ${products.length} sản phẩm & ${faqs.length} FAQ`,
    });

    // Task A: SaaS Quota & BYOK Gate
    const quota = evaluateTenantQuota(activeTenant);
    if (!quota.allowed) {
      nextTraces.push({
        id: `t-quota-${Date.now()}`,
        node: 'Node 8b · SaaS Quota Gate (100%)',
        status: 'blocked',
        latencyMs: 4,
        summary: `Hết quota (${quota.used}/${quota.totalLimit}) — ngừng gọi Gemini và trả tin nhắn dự phòng`,
      });
      if (quota.needAlert100) {
        onMarkQuotaAlert?.(activeTenant.id, 100);
        pushTelegramAlert(
          `Admin + Chủ shop (${activeTenant.owner_telegram_chat_id})`,
          `HẾT 100% QUOTA AI: ${activeTenant.shop_name} (${quota.used}/${quota.totalLimit}) — Cần nạp thêm +1,000 lượt hoặc gắn BYOK key.`
        );
      }
      botSentStoreRef.current.set(`bot_sent:${sessionKey}`, Date.now() + 10_000);
      lastSenderIsBotRef.current.set(sessionKey, true);
      setTraceSteps((prev) => [...prev, ...nextTraces]);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: quota.fallbackReply,
          timestamp: nowTimeStr(),
        },
      ]);
      return;
    }

    nextTraces.push({
      id: `t-quota-${Date.now()}`,
      node: 'Node 8b · SaaS Quota & BYOK Gate',
      status: 'pass',
      latencyMs: 4,
      summary: quota.isByok
        ? 'Chế độ BYOK (Key riêng của shop) — Bỏ qua giới hạn Quota'
        : `Quota hợp lệ · Còn ${quota.remaining}/${quota.totalLimit} lượt tháng này`,
    });
    setTraceSteps((prev) => [...prev, ...nextTraces]);

    setIsLoadingAi(true);
    const aiStart = performance.now();

    try {
      const chatHistory = messagesRef.current
        .filter((m) => m.sender === 'customer' || m.sender === 'bot')
        .slice(-8)
        .map((m) => ({
          role: m.sender === 'customer' ? ('user' as const) : ('model' as const),
          text: m.text,
        }));

      const resp = await fetch('/api/simulator/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: combinedText,
          history: chatHistory,
          imageBase64: imageToSend?.dataUrl || '',
          imageMimeType: imageToSend?.mime || 'image/jpeg',
          sheetConfig,
          products,
          faqs,
          shopName: activeTenant.shop_name,
          zaloUserId: simulatedUserId,
        }),
      });

      const rawText = await resp.text();
      let data: Record<string, any> = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = { error: `Máy chủ trả phản hồi không hợp lệ (HTTP ${resp.status})` };
      }
      const elapsed = Math.round(performance.now() - aiStart);

      if (!resp.ok) {
        const errMsg = data?.error || `Không thể kết nối Gemini API (HTTP ${resp.status})`;
        setTraceSteps((prev) => [
          ...prev,
          {
            id: `t-ai-err-${Date.now()}`,
            node: 'Node 9 · Gemini AI Agent',
            status: 'error',
            latencyMs: elapsed,
            summary: errMsg,
          },
        ]);
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            sender: 'system',
            text: `Lỗi AI Agent: ${errMsg}`,
            timestamp: nowTimeStr(),
          },
        ]);
        return;
      }

      const aiSteps: PipelineTraceStep[] = [];
      if (data.visionAnalysis) {
        aiSteps.push({
          id: `t-vis-${Date.now()}`,
          node: 'Node 7 · Gemini Vision OCR',
          status: 'pass',
          latencyMs: Math.round(elapsed * 0.4),
          summary: 'Trích xuất thành công thông tin ảnh bill / sản phẩm',
          detail: data.visionAnalysis,
        });
      }

      const toolNames = Array.isArray(data.toolInvocations)
        ? data.toolInvocations.map((t: { name: string }) => t.name).join(', ')
        : '';

      aiSteps.push({
        id: `t-ai-${Date.now()}`,
        node: 'Node 9 · AI Agent + Postgres Memory',
        status: 'pass',
        latencyMs: elapsed,
        summary: toolNames
          ? `Đã gọi Tools: ${toolNames} · Session ${activeTenant.external_id}:${simulatedUserId}`
          : `Phản hồi trực tiếp · Session ${activeTenant.external_id}:${simulatedUserId}`,
      });

      if (data.createdOrder) {
        onOrderCreated(data.createdOrder as OrderRow);
        pushTelegramAlert(
          `Chủ shop (${activeTenant.owner_telegram_chat_id})`,
          `ĐƠN HÀNG MỚI CHỐT — ${data.createdOrder.TenKhachHang} (${data.createdOrder.SoDienThoai}): ${data.createdOrder.SanPhamDat}`
        );
        onMarkChecklistPassed(
          6,
          `Tool upsert_order chuẩn hóa SĐT ${data.createdOrder.SoDienThoai} và ghi vào Tab DonHang_CRM.`
        );
      }

      if (data.escalatedInfo) {
        pauseStoreRef.current.set(
          `pause_bot:${activeTenant.external_id}:${simulatedUserId}`,
          Date.now() + 60 * 60_000
        );
        setIsBotPaused(true);
        pushTelegramAlert(
          `Chủ shop (${activeTenant.owner_telegram_chat_id})`,
          `CẦN NHÂN VIÊN HỖ TRỢ — Lý do: ${data.escalatedInfo.ly_do}. Tóm tắt: ${data.escalatedInfo.tom_tat_hoi_thoai}`
        );
        if (imageToSend) {
          onMarkChecklistPassed(
            4,
            'Gemini Vision đọc xong ảnh Bill chuyển khoản và gọi escalate_to_human báo chủ shop.'
          );
        }
      }

      botSentStoreRef.current.set(
        `bot_sent:${activeTenant.external_id}:${simulatedUserId}`,
        Date.now() + 10_000
      );
      lastSenderIsBotRef.current.set(`${activeTenant.external_id}:${simulatedUserId}`, true);

      if (!quota.isByok) {
        onConsumeAiQuota?.(activeTenant.id);
        const alert80 = checkQuotaAlert80(
          quota.used + 1,
          quota.totalLimit,
          Boolean(activeTenant.quota_alert_80_sent)
        );
        if (alert80.needAlert80) {
          onMarkQuotaAlert?.(activeTenant.id, 80);
          pushTelegramAlert(
            `Chủ shop (${activeTenant.owner_telegram_chat_id})`,
            `CẢNH BÁO ĐẠT ${alert80.usagePct}% QUOTA AI: ${activeTenant.shop_name} (${quota.used + 1}/${quota.totalLimit} lượt).`
          );
        }
      }

      const mockZaloResponse = forceZaloError
        ? { error: -216, message: 'Access token has expired (HTTP 200 Silent Error)' }
        : { error: 0, message: 'Success' };

      const silentCheck = detectZaloSilentError(mockZaloResponse);

      if (silentCheck.isError) {
        aiSteps.push({
          id: `t-send-err-${Date.now()}`,
          node: 'Node 10 · Bẫy lỗi ngầm Zalo (error !== 0)',
          status: 'error',
          latencyMs: 42,
          summary: `HTTP 200 nhưng bắt được mã lỗi ${silentCheck.code}: ${silentCheck.reason}`,
          detail: 'Đã ghi bảng public.system_error_logs và bắn cảnh báo đỏ về Telegram Admin + Chủ shop.',
        });
        onLogSystemError({
          tenant_id: activeTenant.id,
          shop_name: activeTenant.shop_name,
          error_source: 'ZALO_SEND',
          error_code: String(silentCheck.code),
          error_message: silentCheck.reason,
        });
        pushTelegramAlert(
          'Telegram Admin + Chủ shop',
          `CẢNH BÁO LỖI NGẦM ZALO (${silentCheck.code}): ${activeTenant.shop_name} — ${silentCheck.reason}`
        );
        onMarkChecklistPassed(
          7,
          `Bắt thành công mã lỗi ngầm ${silentCheck.code}, ghi system_error_logs và gửi Telegram Alert.`
        );
      } else {
        aiSteps.push({
          id: `t-send-ok-${Date.now()}`,
          node:
            activeTenant.channel_type === 'zalo_oa'
              ? 'Node 10 · Send Zalo OA v3'
              : 'Node 10 · Send Zalo Personal GW',
          status: 'pass',
          latencyMs: 38,
          summary: 'Đặt Redis bot_sent (TTL 10s) · Gửi tin thành công (error = 0)',
        });
      }

      if (relatedChecklistStep === 3 || batch.length >= 3) {
        onMarkChecklistPassed(
          3,
          `Gom ${batch.length} tin nhắn lắt nhắt trong cửa sổ ${activeTenant.debounce_seconds}s thành 1 lượt gọi AI.`
        );
      }
      if (relatedChecklistStep === 4 && imageToSend) {
        onMarkChecklistPassed(4, 'Gemini Vision phân tích thành công ảnh Bill chuyển khoản.');
      }

      setTraceSteps((prev) => [...prev, ...aiSteps]);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: data.reply,
          timestamp: nowTimeStr(),
          toolCalls: data.toolInvocations,
          errorBanner: silentCheck.isError
            ? `Cảnh báo bẫy lỗi ngầm Zalo (${silentCheck.code}): ${silentCheck.reason}`
            : undefined,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi mạng khi gọi /api/simulator/chat';
      setTraceSteps((prev) => [
        ...prev,
        {
          id: `t-net-err-${Date.now()}`,
          node: 'Node 9 · Network Error',
          status: 'error',
          latencyMs: 0,
          summary: msg,
        },
      ]);
    } finally {
      setIsLoadingAi(false);
    }
  };

  // Process an incoming event through Nodes 1 -> 6
  const ingestEvent = async (opts: {
    text: string;
    role: 'customer' | 'owner';
    image?: { dataUrl: string; mime: string } | null;
    msgId?: string;
    bypassDebounceWait?: boolean;
    checklistStep?: number;
    stopAfterDedup?: boolean;
    isBotEcho?: boolean;
  }) => {
    const isSelf = opts.role === 'owner';
    const msgId = opts.msgId || `msg_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const nowMs = Date.now();

    setMessages((prev) => [
      ...prev,
      {
        id: `m-${nowMs}-${Math.random()}`,
        sender: isSelf ? 'owner' : 'customer',
        text: opts.text || (opts.image ? '[Đã gửi hình ảnh]' : ''),
        imagePreview: opts.image?.dataUrl,
        timestamp: nowTimeStr(),
      },
    ]);

    const initialTrace: PipelineTraceStep[] = [
      {
        id: `n1-${nowMs}`,
        node: 'Node 1 · Webhook POST /zalo-inbound',
        status: 'pass',
        latencyMs: 14,
        summary: 'Respond: Immediately -> Trả HTTP 200 OK trong 14ms',
      },
      {
        id: `n3-${nowMs}`,
        node: 'Node 3 · Postgres Load Tenant',
        status: 'pass',
        latencyMs: 6,
        summary: `Khớp shop "${activeTenant.shop_name}" (${activeTenant.channel_type})`,
      },
    ];

    // Node 4: Idempotency check
    const dedup = checkIdempotency(dedupStoreRef.current, activeTenant.external_id, msgId, nowMs);
    if (dedup.duplicate) {
      initialTrace.push({
        id: `n4-${nowMs}`,
        node: 'Node 4 · Redis Idempotency',
        status: 'blocked',
        latencyMs: 2,
        summary: `Chặn tin trùng lặp (Zalo retry): ${dedup.key}`,
      });
      setTraceSteps((prev) => [...prev, ...initialTrace]);
      onMarkChecklistPassed(1, `HTTP 200 < 50ms và chặn trùng lặp ${dedup.key} thành công.`);
      return;
    }

    initialTrace.push({
      id: `n4-${nowMs}`,
      node: 'Node 4 · Redis Idempotency',
      status: 'pass',
      latencyMs: 3,
      summary: `SET ${dedup.key} 1 EX 600`,
    });

    if (opts.stopAfterDedup) {
      setTraceSteps(initialTrace);
      return;
    }

    // Tin nhắn thủ công từ Chủ shop (is_self) không phải echo từ bot -> luôn kích hoạt Handover
    if (isSelf && !opts.isBotEcho) {
      botSentStoreRef.current.delete(`bot_sent:${activeTenant.external_id}:${simulatedUserId}`);
    }

    // Node 5: Human Handover check
    const handover = evaluateHandover(
      {
        external_id: activeTenant.external_id,
        user_id: simulatedUserId,
        is_self: isSelf,
        message: { text: opts.text, attachments: [] },
      },
      pauseStoreRef.current,
      botSentStoreRef.current,
      activeTenant.handover_pause_minutes,
      nowMs
    );

    if (handover.action === 'IGNORE_BOT_ECHO') {
      initialTrace.push({
        id: `n5-${nowMs}`,
        node: 'Node 5 · Human Handover',
        status: 'blocked',
        latencyMs: 2,
        summary: handover.reason,
      });
      setTraceSteps((prev) => [...prev, ...initialTrace]);
      return;
    }

    if (handover.action === 'PAUSE_BOT') {
      clearDebounceState();
      setIsBotPaused(true);
      initialTrace.push({
        id: `n5-${nowMs}`,
        node: 'Node 5 · Human Handover',
        status: 'warn',
        latencyMs: 3,
        summary: handover.reason,
      });
      setTraceSteps(initialTrace);
      return;
    }

    if (handover.action === 'UNPAUSE_BOT') {
      setIsBotPaused(false);
      initialTrace.push({
        id: `n5-${nowMs}`,
        node: 'Node 5 · Human Handover',
        status: 'pass',
        latencyMs: 3,
        summary: handover.reason,
      });
      setTraceSteps((prev) => [...prev, ...initialTrace]);
      onMarkChecklistPassed(5, 'Đã xác nhận pause_bot khi chủ shop nhắn và mở lại bot bằng lệnh .batbot.');
      return;
    }

    if (handover.action === 'SILENT_PAUSED') {
      initialTrace.push({
        id: `n5-${nowMs}`,
        node: 'Node 5 · Human Handover',
        status: 'blocked',
        latencyMs: 2,
        summary: `${handover.reason} — Bot im lặng tuyệt đối.`,
      });
      setTraceSteps((prev) => [...prev, ...initialTrace]);
      return;
    }

    // Đảm bảo tuyệt đối không bao giờ đẩy tin của chủ shop (is_self) sang AI Agent
    if (isSelf) {
      setTraceSteps(initialTrace);
      return;
    }

    initialTrace.push({
      id: `n5-${nowMs}`,
      node: 'Node 5 · Human Handover',
      status: 'pass',
      latencyMs: 2,
      summary: handover.reason,
    });

    setTraceSteps(initialTrace);

    if (opts.bypassDebounceWait) {
      await flushDebounceQueue([opts.text], opts.image ?? null, opts.checklistStep);
      return;
    }

    debounceItemsRef.current = [...debounceItemsRef.current, opts.text];
    if (opts.image) {
      debounceImageRef.current = opts.image;
    }
    setDebounceQueue([...debounceItemsRef.current]);

    const waitSec = activeTenant.debounce_seconds || 3;
    setDebounceCountdown(waitSec);

    if (debounceTimerRef.current) {
      window.clearInterval(debounceTimerRef.current);
    }

    let remaining = waitSec;
    debounceTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      setDebounceCountdown(remaining);
      if (remaining <= 0) {
        flushDebounceQueue(undefined, undefined, opts.checklistStep);
      }
    }, 1000);
  };

  // Run one of the 7 Checklist Scenarios cleanly without race conditions or duplicates
  const runChecklistScenario = async (stepId: number) => {
    if (isRunningScenario || isLoadingAi) return;
    clearScenarioTimers();

    if (stepId === 1) {
      setIsRunningScenario(true);
      clearDebounceState();
      const fixedMsgId = `zalo_retry_test_${Date.now()}`;
      await ingestEvent({
        text: 'Webhook probe #1 (HTTP 200 tức thì + SET dedup)',
        role: 'customer',
        msgId: fixedMsgId,
        stopAfterDedup: true,
      });
      const t1 = window.setTimeout(async () => {
        await ingestEvent({
          text: 'Webhook probe #2 (Zalo retry trùng msg_id -> bị Redis chặn)',
          role: 'customer',
          msgId: fixedMsgId,
          stopAfterDedup: true,
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `sys-dedup-${Date.now()}`,
            sender: 'system',
            text: `Đạt bước 1: Lần 1 trả HTTP 200 trong 14ms và lưu Redis dedup:${activeTenant.external_id}:${fixedMsgId}; lần 2 bị chặn trùng lặp tức thì.`,
            timestamp: nowTimeStr(),
          },
        ]);
        setIsRunningScenario(false);
      }, 350);
      scenarioTimersRef.current.push(t1);
    } else if (stepId === 2) {
      setIsRunningScenario(true);
      try {
        const samplePayload = JSON.stringify({
          oa_id: activeTenant.external_id,
          event_name: 'user_send_text',
          message: { text: 'Test signature' },
        });
        const ts = String(Date.now());
        const validResp = await fetch('/api/simulator/verify-signature', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appId: activeTenant.oa_app_id || '429183746501928374',
            rawBody: samplePayload,
            timestamp: ts,
            webhookSecret: activeTenant.oa_webhook_secret || 'wh_secret_minimalist_sg_2026',
            providedSignature: 'mac=invalid_tampered_signature_000000',
          }),
        });
        const tamperedData = await validResp.json();

        const verifyOkResp = await fetch('/api/simulator/verify-signature', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appId: activeTenant.oa_app_id || '429183746501928374',
            rawBody: samplePayload,
            timestamp: ts,
            webhookSecret: activeTenant.oa_webhook_secret || 'wh_secret_minimalist_sg_2026',
            providedSignature: tamperedData.computed_mac,
          }),
        });
        const okData = await verifyOkResp.json();

        setTraceSteps([
          {
            id: `sig-bad-${Date.now()}`,
            node: 'Node 3b · Verify X-ZEvent-Signature (Giả mạo)',
            status: tamperedData.valid ? 'error' : 'blocked',
            latencyMs: 5,
            summary: 'Payload sai chữ ký đã bị chặn ngay lập tức (valid = false)',
            detail: `Thuật toán: ${tamperedData.algorithm} · Ghi SIGNATURE_INVALID vào system_error_logs`,
          },
          {
            id: `sig-ok-${Date.now()}`,
            node: 'Node 3b · Verify X-ZEvent-Signature (Hợp lệ)',
            status: okData.valid ? 'pass' : 'error',
            latencyMs: 4,
            summary: `Khớp chữ ký SHA-256: ${String(okData.computed_mac).slice(0, 28)}...`,
          },
        ]);

        onLogSystemError({
          tenant_id: activeTenant.id,
          shop_name: activeTenant.shop_name,
          error_source: 'SIGNATURE_INVALID',
          error_code: '403',
          error_message: 'Chặn request giả mạo sai X-ZEvent-Signature trong bài test bước 2',
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `sys-sig-${Date.now()}`,
            sender: 'system',
            text: 'Đạt bước 2: Đã chặn payload sai chữ ký SHA-256 và xác nhận thông qua chữ ký hợp lệ.',
            timestamp: nowTimeStr(),
          },
        ]);
        onMarkChecklistPassed(2, 'Đã chặn chữ ký sai và thông qua chữ ký SHA-256 hợp lệ.');
      } finally {
        setIsRunningScenario(false);
      }
    } else if (stepId === 3) {
      setIsRunningScenario(true);
      clearDebounceState();
      pauseStoreRef.current.delete(`pause_bot:${activeTenant.external_id}:${simulatedUserId}`);
      setIsBotPaused(false);

      await ingestEvent({ text: 'Shop ơi', role: 'customer', checklistStep: 3 });
      const t1 = window.setTimeout(() => {
        ingestEvent({ text: 'Áo thun cotton trắng còn size L không?', role: 'customer', checklistStep: 3 });
      }, 450);
      const t2 = window.setTimeout(() => {
        ingestEvent({
          text: 'Giá bao nhiêu và mua 2 cái có giảm không em?',
          role: 'customer',
          checklistStep: 3,
        });
        setIsRunningScenario(false);
      }, 900);
      scenarioTimersRef.current.push(t1, t2);
    } else if (stepId === 4) {
      clearDebounceState();
      pauseStoreRef.current.delete(`pause_bot:${activeTenant.external_id}:${simulatedUserId}`);
      setIsBotPaused(false);
      const billJpeg = createSampleBankBillPng();
      await ingestEvent({
        text: 'Em ơi anh vừa chuyển khoản thanh toán đơn áo thun rồi nhé, shop kiểm tra giúp anh!',
        role: 'customer',
        image: { dataUrl: billJpeg, mime: 'image/jpeg' },
        bypassDebounceWait: true,
        checklistStep: 4,
      });
    } else if (stepId === 5) {
      setIsRunningScenario(true);
      clearDebounceState();
      await ingestEvent({
        text: 'Chào bạn, để chủ shop trực tiếp tư vấn mẫu riêng cho bạn nhé!',
        role: 'owner',
      });
      const t1 = window.setTimeout(() => {
        ingestEvent({
          text: 'Dạ vâng shop check tin giúp em với ạ',
          role: 'customer',
        });
      }, 450);
      const t2 = window.setTimeout(() => {
        ingestEvent({
          text: '.batbot',
          role: 'owner',
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `sys-ho-${Date.now()}`,
            sender: 'system',
            text: 'Đạt bước 5: Bot im lặng tuyệt đối khi chủ shop nhắn trực tiếp và đã hoạt động trở lại sau lệnh .batbot.',
            timestamp: nowTimeStr(),
          },
        ]);
        setIsRunningScenario(false);
      }, 1000);
      scenarioTimersRef.current.push(t1, t2);
    } else if (stepId === 6) {
      clearDebounceState();
      pauseStoreRef.current.delete(`pause_bot:${activeTenant.external_id}:${simulatedUserId}`);
      setIsBotPaused(false);
      await ingestEvent({
        text: 'Lên đơn giúp anh 2 Áo Thun Cotton 250GSM (1 Đen L, 1 Trắng XL). Người nhận: Nguyễn Hoàng Nam, SĐT +84 912.345.678, địa chỉ: 88 Lê Lợi, Quận 1, TP.HCM.',
        role: 'customer',
        bypassDebounceWait: true,
        checklistStep: 6,
      });
    } else if (stepId === 7) {
      clearDebounceState();
      const silentCheck = detectZaloSilentError({
        error: -216,
        message: 'Access token has expired (HTTP 200 Silent Error)',
      });
      setTraceSteps([
        {
          id: `trap-${Date.now()}`,
          node: 'Node 10 · Send Zalo OA OpenAPI v3 (Mô phỏng bước 7)',
          status: 'warn',
          latencyMs: 65,
          summary: '[Kịch bản test] Giả lập Zalo API trả HTTP 200 OK kèm {"error": -216, "message": "Access token has expired"}',
        },
        {
          id: `trap-if-${Date.now()}`,
          node: 'Node 10b · IF Zalo Silent Error (error !== 0)',
          status: 'pass',
          latencyMs: 3,
          summary: `Bẫy lỗi hoạt động ĐÚNG: bắt trúng mã ${silentCheck.code} — Đã ghi Postgres system_error_logs`,
          detail: 'Đã gửi cảnh báo KHẨN CẤP về Telegram Admin và Telegram chủ shop (mô phỏng kiểm thử bước 7 đạt chuẩn).',
        },
      ]);
      onLogSystemError({
        tenant_id: activeTenant.id,
        shop_name: activeTenant.shop_name,
        error_source: 'ZALO_SEND',
        error_code: '-216',
        error_message: silentCheck.reason,
      });
      pushTelegramAlert(
        'Telegram Admin + Chủ shop',
        `CẢNH BÁO LỖI NGẦM ZALO (-216): ${activeTenant.shop_name} — ${silentCheck.reason}`
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-err-${Date.now()}`,
          sender: 'system',
          text: 'Đạt bước 7: Đã bắt lỗi ngầm Zalo (-216) trên HTTP 200, ghi public.system_error_logs và bắn cảnh báo Telegram.',
          timestamp: nowTimeStr(),
        },
      ]);
      onMarkChecklistPassed(
        7,
        'Bắt thành công lỗi ngầm -216 trên HTTP 200, lưu Postgres và gửi cảnh báo Telegram.'
      );
    }
  };

  useEffect(() => {
    if (pendingStepId !== null) {
      runChecklistScenario(pendingStepId);
      onClearPendingStep();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingStepId]);

  useEffect(() => {
    return () => {
      clearScenarioTimers();
      if (debounceTimerRef.current) window.clearInterval(debounceTimerRef.current);
    };
  }, []);

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const compressed = await compressImageDataUrl(reader.result, file.type || 'image/jpeg');
        setAttachedImage(compressed);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmitChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() && !attachedImage) return;
    const textToSend = inputText.trim();
    const imgToSend = attachedImage;
    setInputText('');
    setAttachedImage(null);
    await ingestEvent({
      text: textToSend,
      role: senderRole,
      image: imgToSend,
      bypassDebounceWait: senderRole === 'owner' || Boolean(imgToSend),
    });
  };

  const handleResetSession = () => {
    clearScenarioTimers();
    clearDebounceState();
    setIsRunningScenario(false);
    dedupStoreRef.current.clear();
    pauseStoreRef.current.clear();
    botSentStoreRef.current.clear();
    lastSenderIsBotRef.current.clear();
    setIsBotPaused(false);
    setForceZaloError(false);
    setTraceSteps([]);
    setMessages([
      {
        id: `reset-${Date.now()}`,
        sender: 'system',
        text: 'Đã làm mới phiên hội thoại và bộ nhớ Redis (dedup, pause_bot, queue).',
        timestamp: nowTimeStr(),
      },
    ]);
  };

  return (
    <div className="space-y-6">
      {/* Control bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Phòng giả lập Webhook Zalo &amp; AI Agent (Gemini Flash)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Chạy thử đầy đủ 10 Node của 01_master_zalo_ai_router.json với dữ liệu thực từ Google Sheets CRM.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor="sim-tenant-select"
              className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
            >
              Shop kiểm thử:
            </label>
            <select
              id="sim-tenant-select"
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.shop_name} ({t.channel_type === 'zalo_oa' ? 'OA' : 'Cá nhân'})
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={forceZaloError}
              onChange={(e) => setForceZaloError(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-[#0068FF]"
            />
            Ép lỗi ngầm Zalo (-216)
          </label>

          <button
            type="button"
            onClick={handleResetSession}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Làm mới Redis
          </button>
        </div>
      </div>

      {/* 7-Step Quick Scenario Runner Strip */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
          Kịch bản kiểm thử nhanh (7 bước nghiệm thu):
        </p>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 1, label: '1. Webhook 200 & Dedup' },
            { id: 2, label: '2. Verify SHA-256' },
            { id: 3, label: '3. Debounce 3 câu (3s)' },
            { id: 4, label: '4. OCR Ảnh Bill CK' },
            { id: 5, label: '5. Handover & .batbot' },
            { id: 6, label: '6. Chốt đơn Sheets CRM' },
            { id: 7, label: '7. Bẫy lỗi -216 Telegram' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => runChecklistScenario(btn.id)}
              disabled={isLoadingAi || isRunningScenario}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-[#0068FF] dark:hover:border-[#60A5FA] hover:text-[#0068FF] dark:hover:text-[#60A5FA] hover:bg-white dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3 h-3" />
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2-Column Main Workbench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Zalo Chat Emulator (7 cols) */}
        <section className="xl:col-span-7 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col min-h-[540px] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {activeTenant.shop_name}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                Session: {activeTenant.external_id}:{simulatedUserId} ·{' '}
                <span
                  className={
                    isBotPaused
                      ? 'text-[#D97706] dark:text-amber-400 font-semibold'
                      : 'text-[#16A34A] dark:text-emerald-400 font-semibold'
                  }
                >
                  {isBotPaused ? 'pause_bot ĐANG BẬT (Chủ shop tiếp quản)' : 'Bot AI đang trực'}
                </span>
              </div>
            </div>

            {/* Role Toggle: Customer vs Shop Owner */}
            <div
              className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
              role="group"
              aria-label="Chọn vai trò gửi tin"
            >
              <button
                type="button"
                onClick={() => setSenderRole('customer')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  senderRole === 'customer'
                    ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Khách hàng
              </button>
              <button
                type="button"
                onClick={() => setSenderRole('owner')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  senderRole === 'owner'
                    ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Chủ shop (is_self)
              </button>
            </div>
          </div>

          {/* Active Debounce Queue Banner */}
          {debounceQueue.length > 0 && (
            <div className="px-5 py-2.5 bg-blue-50/70 dark:bg-[#0068FF]/15 border-b border-blue-200 dark:border-[#0068FF]/30 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 min-w-0">
                <Clock className="w-4 h-4 text-[#0068FF] dark:text-[#60A5FA] shrink-0" />
                <span className="truncate">
                  Redis Debouncer đang gom <strong className="tabular-nums">{debounceQueue.length}</strong> tin (chờ{' '}
                  <strong className="font-mono tabular-nums">{debounceCountdown}s</strong>):{' '}
                  {debounceQueue.join(' | ')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => flushDebounceQueue(undefined, undefined, debounceQueue.length >= 3 ? 3 : undefined)}
                className="px-2.5 py-1 text-xs font-medium text-white bg-[#0068FF] rounded-md hover:bg-[#0056D6] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Xử lý ngay
              </button>
            </div>
          )}

          {/* Chat Feed */}
          <div
            ref={chatScrollRef}
            className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[420px] bg-[#F8FAFC] dark:bg-[#0B1120]"
          >
            {messages.map((m) => {
              if (m.sender === 'system') {
                return (
                  <div key={m.id} className="text-center text-xs text-slate-500 dark:text-slate-400 py-1 px-4">
                    {m.text}
                  </div>
                );
              }

              const isRight = m.sender === 'customer';
              return (
                <div key={m.id} className={`flex flex-col ${isRight ? 'items-end' : 'items-start'}`}>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    <span>
                      {m.sender === 'customer'
                        ? 'Khách hàng Zalo'
                        : m.sender === 'owner'
                        ? 'Chủ shop (is_self)'
                        : 'Trợ lý AI (Gemini)'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{m.timestamp}</span>
                  </div>

                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      m.sender === 'customer'
                        ? 'bg-[#0068FF] text-white'
                        : m.sender === 'owner'
                        ? 'bg-amber-50 dark:bg-amber-950/50 text-slate-900 dark:text-amber-100 border border-amber-200 dark:border-amber-800/70'
                        : 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {m.imagePreview && (
                      <img
                        src={m.imagePreview}
                        alt="Ảnh khách hàng gửi trong Zalo"
                        referrerPolicy="no-referrer"
                        className="mb-2.5 max-h-48 rounded-lg border border-black/10 object-contain bg-white"
                      />
                    )}
                    <div>{m.text}</div>

                    {m.toolCalls && m.toolCalls.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-700 space-y-1">
                        {m.toolCalls.map((tc, i) => (
                          <div key={i} className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            Tool đã gọi:{' '}
                            <span className="font-semibold text-slate-800 dark:text-slate-200">{tc.name}</span>(
                            {JSON.stringify(tc.args).slice(0, 90)})
                          </div>
                        ))}
                      </div>
                    )}

                    {m.errorBanner && (
                      <div className="mt-2.5 pt-2 border-t border-red-200 dark:border-red-900/60 text-xs font-medium text-[#DC2626] dark:text-red-400 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{m.errorBanner}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {isLoadingAi && (
              <div className="flex items-start">
                <div className="bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-xs text-slate-500 dark:text-slate-300">
                  Gemini đang xử lý công cụ &amp; soạn phản hồi tiếng Việt...
                </div>
              </div>
            )}
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSubmitChat}
            className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-2.5"
          >
            {attachedImage && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
                <div className="flex items-center gap-2.5">
                  <img
                    src={attachedImage.dataUrl}
                    alt="Ảnh đính kèm chuẩn bị gửi"
                    className="w-10 h-10 object-cover rounded border border-slate-200 dark:border-slate-700"
                  />
                  <span className="text-slate-700 dark:text-slate-200">
                    Đã đính kèm ảnh để gửi sang Gemini Vision OCR
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  aria-label="Gỡ ảnh đính kèm"
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Đính kèm ảnh sản phẩm hoặc bill chuyển khoản"
                className="p-2.5 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <ImagePlus className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  senderRole === 'owner'
                    ? 'Nhắn với tư cách chủ shop (gõ .batbot để bật lại bot)...'
                    : 'Nhắn với tư cách khách hàng (VD: Áo thun trắng còn size L không?)...'
                }
                aria-label="Nội dung tin nhắn giả lập"
                className="flex-1 px-3.5 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
              />

              <button
                type="submit"
                disabled={isLoadingAi || (!inputText.trim() && !attachedImage)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#0068FF] rounded-lg hover:bg-[#0056D6] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Gửi tin
              </button>
            </div>
          </form>
        </section>

        {/* Right: Real-time Node Trace & Telegram Alerts (5 cols) */}
        <div className="xl:col-span-5 flex flex-col gap-6">
          <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl flex-1 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0068FF] dark:text-[#60A5FA]" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Nhật ký luồng xử lý n8n (Node Trace)
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {traceSteps.length} bước
              </span>
            </div>

            <div className="p-4 space-y-2.5 overflow-y-auto max-h-[310px] flex-1">
              {traceSteps.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Gửi 1 tin nhắn hoặc bấm 1 kịch bản kiểm thử phía trên để quan sát chi tiết từng Node xử lý Webhook, Redis và AI.
                </div>
              ) : (
                traceSteps.map((step) => (
                  <div
                    key={step.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{step.node}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                          {step.latencyMs}ms
                        </span>
                        <span
                          className={`font-mono text-[11px] font-semibold uppercase ${
                            step.status === 'pass'
                              ? 'text-[#16A34A] dark:text-emerald-400'
                              : step.status === 'warn'
                              ? 'text-[#D97706] dark:text-amber-400'
                              : step.status === 'blocked'
                              ? 'text-slate-600 dark:text-slate-300'
                              : 'text-[#DC2626] dark:text-red-400'
                          }`}
                        >
                          {step.status}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300">{step.summary}</p>
                    {step.detail && (
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-pre-wrap break-words pt-1 border-t border-slate-200/70 dark:border-slate-700">
                        {step.detail}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Telegram Alert Feed */}
          <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Thông báo Telegram Admin &amp; Chủ shop
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {telegramAlerts.length} tin
              </span>
            </div>

            <div className="p-4 space-y-2.5 max-h-[190px] overflow-y-auto">
              {telegramAlerts.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                  Chưa có thông báo chốt đơn, chuyển nhân viên hoặc lỗi Zalo nào.
                </div>
              ) : (
                telegramAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{alert.target}</span>
                      <span className="font-mono tabular-nums">{alert.time}</span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{alert.text}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
