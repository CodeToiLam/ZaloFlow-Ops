import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { GoogleGenAI, ThinkingLevel, Type, type FunctionDeclaration } from '@google/genai';
import {
  buildVietnameseSystemPrompt,
  customizeEnvTemplate,
  formatVietnamDateTime,
  normalizeVietnamesePhone,
  searchProductsCatalog,
} from './src/lib/pipeline';
import type { BundleFile, FaqRow, ProductRow, SheetConfig, ToolInvocationRecord } from './src/lib/types';

const app = express();
app.use(express.json({ limit: '15mb' }));

// Circuit breaker tạm thời (90s) nếu gemini-4-hydrogen đang quá tải 503 để tránh chờ lặp lại
let hydrogenCooldownUntil = 0;

const PLATFORM_DIR = path.resolve(process.cwd(), 'zalo-ai-crm-platform');

function classifyBundleFile(relPath: string): { category: BundleFile['category']; language: string } {
  const ext = path.extname(relPath).toLowerCase();
  const langMap: Record<string, string> = {
    '.yml': 'yaml',
    '.yaml': 'yaml',
    '.sql': 'sql',
    '.js': 'javascript',
    '.json': 'json',
    '.sh': 'bash',
    '.md': 'markdown',
    '.example': 'dotenv',
  };
  let language = langMap[ext] || 'text';
  if (relPath.endsWith('Dockerfile')) language = 'dockerfile';
  if (relPath.endsWith('Caddyfile')) language = 'caddyfile';

  let category: BundleFile['category'] = 'Infrastructure';
  if (relPath.startsWith('db/')) category = 'Database';
  else if (relPath.startsWith('zalo-personal-gateway/')) category = 'Zalo Gateway';
  else if (relPath.startsWith('n8n-workflows/')) category = 'n8n Workflows';
  else if (relPath.startsWith('prompts/') || relPath.startsWith('docs/') || relPath.toLowerCase().endsWith('readme.md')) {
    category = 'Prompts & Docs';
  }

  return { category, language };
}

function readAllBundleFiles(dir: string, baseDir: string = dir): BundleFile[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: BundleFile[] = [];

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...readAllBundleFiles(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      const content = fs.readFileSync(full, 'utf8');
      const { category, language } = classifyBundleFile(rel);
      results.push({
        path: rel,
        name: entry.name,
        category,
        language,
        content,
        lines: content.split('\n').length,
        bytes: Buffer.byteLength(content, 'utf8'),
      });
    }
  }

  return results.sort((a, b) => a.path.localeCompare(b.path));
}

// 1. Trả danh sách toàn bộ file production thật trong thư mục zalo-ai-crm-platform/
app.get('/api/bundle/files', (_req, res) => {
  try {
    const files = readAllBundleFiles(PLATFORM_DIR);
    res.json({ files, total: files.length });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read platform files' });
  }
});

// 2. Đóng gói toàn bộ zalo-ai-crm-platform/ thành file ZIP (hỗ trợ tùy chỉnh .env trực tiếp)
app.post('/api/bundle/download', async (req, res) => {
  try {
    const envOverrides = (req.body?.envOverrides as Record<string, string> | undefined) || {};
    const files = readAllBundleFiles(PLATFORM_DIR);
    const zip = new JSZip();
    const rootFolder = zip.folder('zalo-ai-crm-platform');

    if (!rootFolder) {
      throw new Error('Không thể khởi tạo thư mục ZIP');
    }

    for (const file of files) {
      rootFolder.file(file.path, file.content);
      if (file.path === '.env.example' && Object.keys(envOverrides).length > 0) {
        const customizedEnv = customizeEnvTemplate(file.content, envOverrides);
        rootFolder.file('.env', customizedEnv);
      }
    }

    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="zalo-ai-crm-platform.zip"');
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'ZIP export failed' });
  }
});

// 3. Xác thực chữ ký Zalo OA X-ZEvent-Signature thật bằng Node crypto SHA-256
app.post('/api/simulator/verify-signature', (req, res) => {
  try {
    const {
      appId = '',
      rawBody = '',
      timestamp = '',
      webhookSecret = '',
      providedSignature = '',
    } = req.body || {};

    const payloadToSign = `${appId}${rawBody}${timestamp}${webhookSecret}`;
    const computedMac = crypto.createHash('sha256').update(payloadToSign).digest('hex');
    const cleanProvided = String(providedSignature || '').replace(/^mac=/i, '').trim();
    const valid = cleanProvided.length > 0 && computedMac.toLowerCase() === cleanProvided.toLowerCase();

    res.json({
      valid,
      computed_mac: `mac=${computedMac}`,
      provided_signature: providedSignature,
      algorithm: 'sha256(appId + data + timeStamp + OAsecretKey)',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Signature check failed' });
  }
});

// 4. AI Sales Agent & Multimodal OCR (Gemini 2.5 Flash với Function Calling thật)
const salesTools: FunctionDeclaration[] = [
  {
    name: 'search_products',
    description: 'Tra cứu giá bán, size, màu sắc, tồn kho và khuyến mãi sản phẩm từ Tab SanPham trên Google Sheets theo từ khóa tên hoặc mã sản phẩm.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        keyword: {
          type: Type.STRING,
          description: 'Từ khóa tên sản phẩm hoặc mã sản phẩm (ví dụ: áo thun, sơ mi, AT01, jeans). Để trống để lấy toàn bộ danh mục.',
        },
      },
      required: ['keyword'],
    },
  },
  {
    name: 'upsert_order',
    description: 'Lên đơn hàng mới vào Postgres orders_backup và Tab DonHang_CRM khi khách đã cung cấp đủ 4 thông tin: sản phẩm/size, tên người nhận, SĐT, địa chỉ.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ten_khach: { type: Type.STRING, description: 'Họ tên người nhận hàng' },
        sdt: { type: Type.STRING, description: 'Số điện thoại khách cung cấp (sẽ tự chuẩn hóa +84 thành 0)' },
        dia_chi: { type: Type.STRING, description: 'Địa chỉ giao hàng chi tiết' },
        san_pham_va_so_luong: { type: Type.STRING, description: 'Danh sách sản phẩm, màu sắc, size và số lượng' },
        tong_tien: { type: Type.NUMBER, description: 'Tổng số tiền đơn hàng tính theo VNĐ' },
        ghi_chu: { type: Type.STRING, description: 'Ghi chú khuyến mãi hoặc yêu cầu giao hàng' },
      },
      required: ['ten_khach', 'sdt', 'dia_chi', 'san_pham_va_so_luong', 'tong_tien'],
    },
  },
  {
    name: 'escalate_to_human',
    description: 'Chuyển cuộc hội thoại cho nhân viên/chủ shop, tự động đặt pause_bot 60 phút và báo Telegram chủ shop khi khách gửi bill chuyển khoản, khiếu nại, hỏi sỉ hoặc cần gặp người thật.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ly_do: { type: Type.STRING, description: 'Lý do chuyển nhân viên (ví dụ: Đối soát bill chuyển khoản, Khiếu nại, Hỏi giá sỉ)' },
        tom_tat_hoi_thoai: { type: Type.STRING, description: 'Tóm tắt ngắn gọn tình huống cho chủ shop' },
      },
      required: ['ly_do', 'tom_tat_hoi_thoai'],
    },
  },
];

app.post('/api/simulator/chat', async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'Chưa cấu hình GEMINI_API_KEY trong biến môi trường máy chủ (Settings > Secrets).',
    });
  }

  try {
    const {
      message = '',
      history = [],
      imageBase64 = '',
      imageMimeType = 'image/jpeg',
      sheetConfig,
      products = [],
      faqs = [],
      shopName = 'Shop Demo',
      zaloUserId = '8421093847999',
    } = req.body as {
      message: string;
      history: Array<{ role: 'user' | 'model'; text: string }>;
      imageBase64?: string;
      imageMimeType?: string;
      sheetConfig: SheetConfig;
      products: ProductRow[];
      faqs: FaqRow[];
      shopName: string;
      zaloUserId: string;
    };

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const isTransientOverload = (err: unknown): boolean => {
      const msg = err instanceof Error ? err.message : String(err);
      return (
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429') ||
        msg.includes('high demand') ||
        msg.includes('TIMEOUT')
      );
    };

    const callWithTimeout = async <T,>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          promise,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('UPSTREAM_TIMEOUT')), timeoutMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const generateFast = async (
      params: Omit<Parameters<typeof ai.models.generateContent>[0], 'model'>
    ) => {
      const models: ReadonlyArray<'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'> =
        Date.now() < hydrogenCooldownUntil
          ? ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
          : ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

      let lastErr: unknown;
      for (const model of models) {
        try {
          const baseConfig = params.config || {};
          const mergedConfig =
            model === 'gemini-4-hydrogen'
              ? { ...baseConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : baseConfig;
          return await callWithTimeout(
            ai.models.generateContent({ ...params, model, config: mergedConfig }),
            14_000
          );
        } catch (err) {
          lastErr = err;
          if (!isTransientOverload(err)) {
            throw err;
          }
          if (model === 'gemini-4-hydrogen') {
            hydrogenCooldownUntil = Date.now() + 90_000;
          }
        }
      }
      throw lastErr;
    };

    const finalUserText = String(message || '').trim();
    const hasImage = Boolean(imageBase64);
    const pureBase64 = hasImage
      ? imageBase64.includes(',')
        ? imageBase64.split(',')[1]
        : imageBase64
      : '';

    const safeConfig: SheetConfig = sheetConfig || {
      TrangThaiBot: 'ON',
      TenShop: shopName,
      PhongCach: 'Lịch sự, gọi dạ/em',
      GioLamViec: '08:00 - 22:00',
      ChinhSachShip: 'Miễn phí ship đơn từ 500k',
      ChinhSachDoiTra: 'Đổi size trong 7 ngày',
      SoTaiKhoan: '',
      KhuyenMaiHienTai: '',
    };
    const systemInstruction = buildVietnameseSystemPrompt(safeConfig, faqs, shopName);

    const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
    for (const h of history.slice(-8)) {
      if (h.text && (h.role === 'user' || h.role === 'model')) {
        contents.push({ role: h.role, parts: [{ text: h.text }] });
      }
    }

    // Xử lý Đa phương thức 1-lượt (Single-pass Multimodal Vision + Tool Calling) để giảm một nửa độ trễ
    const userParts: Array<Record<string, unknown>> = [];
    if (hasImage && pureBase64) {
      userParts.push({
        inlineData: {
          mimeType: imageMimeType || 'image/jpeg',
          data: pureBase64,
        },
      });
      userParts.push({
        text: `${finalUserText || '[Khách hàng gửi hình ảnh]'}\n\n[Hướng dẫn xử lý ảnh đính kèm]: Hãy đọc trực tiếp ảnh này. Nếu là ảnh bill/chuyển khoản ngân hàng, trích xuất rõ Số tiền, Ngân hàng, Mã giao dịch rồi gọi tool escalate_to_human báo chủ shop đối soát. Nếu là ảnh sản phẩm, mô tả ngắn gọn và gọi search_products để báo giá.`,
      });
    } else {
      userParts.push({ text: finalUserText });
    }
    contents.push({ role: 'user', parts: userParts });

    const toolInvocations: ToolInvocationRecord[] = [];
    let createdOrder: Record<string, unknown> | null = null;
    let escalatedInfo: { ly_do: string; tom_tat_hoi_thoai: string } | null = null;
    let visionAnalysis = '';

    // Vòng lặp gọi Gemini + thực thi Tool Calling tối đa 3 lượt
    let replyText = '';
    for (let step = 0; step < 3; step++) {
      const response = await generateFast({
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: salesTools }],
        },
      });

      const calls = response.functionCalls;
      if (!calls || calls.length === 0) {
        replyText = (response.text || '').trim();
        break;
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent as unknown as { role: string; parts: Array<Record<string, unknown>> });
      }

      const responseParts: Array<Record<string, unknown>> = [];
      for (const call of calls) {
        const args = (call.args || {}) as Record<string, unknown>;
        let toolResult: Record<string, unknown> = {};

        if (call.name === 'search_products') {
          const matches = searchProductsCatalog(products, String(args.keyword || ''));
          toolResult = {
            matched_count: matches.length,
            products: matches,
          };
          toolInvocations.push({ name: 'search_products', args, result: toolResult });
        } else if (call.name === 'upsert_order') {
          const normalizedPhone = normalizeVietnamesePhone(String(args.sdt || ''));
          createdOrder = {
            id: Math.floor(1000 + Math.random() * 9000),
            ThoiGian: formatVietnamDateTime(new Date()),
            Zalo_User_ID: zaloUserId,
            TenKhachHang: String(args.ten_khach || ''),
            SoDienThoai: normalizedPhone,
            DiaChi: String(args.dia_chi || ''),
            SanPhamDat: String(args.san_pham_va_so_luong || ''),
            TongTien: Number(args.tong_tien || 0),
            TrangThaiDon: 'MOI_CHOT',
            GhiChu: String(args.ghi_chu || ''),
            synced_to_sheet: true,
          };
          toolResult = {
            success: true,
            normalized_phone: normalizedPhone,
            postgres_backup: 'SAVED',
            google_sheets_tab: 'DonHang_CRM (Upserted)',
            telegram_owner_notified: true,
            order: createdOrder,
          };
          toolInvocations.push({ name: 'upsert_order', args, result: toolResult });
        } else if (call.name === 'escalate_to_human') {
          escalatedInfo = {
            ly_do: String(args.ly_do || 'Yêu cầu hỗ trợ trực tiếp'),
            tom_tat_hoi_thoai: String(args.tom_tat_hoi_thoai || ''),
          };
          toolResult = {
            escalated: true,
            redis_pause_bot_minutes: 60,
            telegram_alert_sent: true,
          };
          toolInvocations.push({ name: 'escalate_to_human', args, result: toolResult });
        }

        responseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: toolResult,
          },
        });
      }

      contents.push({ role: 'user', parts: responseParts });
    }

    if (hasImage && !visionAnalysis) {
      visionAnalysis = escalatedInfo
        ? `Đã đọc ảnh trực tiếp (Gemini Vision) · ${escalatedInfo.ly_do}`
        : 'Đã phân tích trực tiếp hình ảnh đính kèm qua Gemini Multimodal Vision';
    }

    res.json({
      reply: replyText || 'Dạ em đã tiếp nhận thông tin của anh/chị rồi ạ!',
      visionAnalysis,
      toolInvocations,
      createdOrder,
      escalatedInfo,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi gọi Gemini API';
    res.status(500).json({ error: message });
  }
});

// Mount Vite dev server in development or serve built dist in production
async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ZaloFlow Ops] Server listening on http://localhost:${PORT}`);
  });
}

startServer();
