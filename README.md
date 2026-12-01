# ZaloFlow Ops — Nền tảng Kiểm thử & Triển khai Zalo AI Mini-CRM

**ZaloFlow Ops** là giao diện vận hành và phòng giả lập trực tiếp cho bộ giải pháp **Zalo AI Automation & Multi-Tenant Mini-CRM** (hỗ trợ cả **Zalo OA OpenAPI v3** và **Zalo Cá nhân `zca-js`**).

Ứng dụng gồm 2 phần gắn liền nhau:
1. **Giao diện Web ZaloFlow Ops (`src/` + `server.ts`):** Cho phép kiểm thử trực tiếp toàn bộ luồng 10 Node của n8n với Gemini AI thật (tư vấn sản phẩm, OCR ảnh bill chuyển khoản, chốt đơn chuẩn hóa SĐT), quản lý đa shop, chỉnh sửa Google Sheets CRM 4 tab và tùy biến `.env` rồi đóng gói `.zip`.
2. **Gói mã nguồn triển khai Production (`zalo-ai-crm-platform/`):** Toàn bộ 17 tệp hạ tầng Docker Compose (VPS + Cloudflare Tunnel), Caddy SSL, PostgreSQL schema, Redis, Microservice `zca-js`, 3 Workflow n8n (`.json`), Prompt tiếng Việt và tài liệu triển khai đầy đủ.

---

## 1. Cài đặt & chạy giao diện Web ZaloFlow Ops (Local)

### Yêu cầu
- Node.js `>= 20` và `npm`
- Một khóa **Google Gemini API Key**

### Các bước chạy
```bash
# 1. Cài đặt thư viện
npm install

# 2. Tạo file biến môi trường và điền GEMINI_API_KEY
cp .env.example .env

# 3. Chạy máy chủ phát triển (Express + Vite tại cổng 3000)
npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

### Lệnh build & kiểm thử
```bash
# Chạy unit test cho logic nghiệp vụ (SĐT VN, Idempotency, Handover, Debounce, Silent Error, n8n JSON)
npx tsx --test src/lib/pipeline.test.ts

# Kiểm tra kiểu TypeScript
npm run lint

# Build bản Production
npm run build
```

---

## 2. Hướng dẫn sử dụng giao diện Web ZaloFlow Ops

Ứng dụng hỗ trợ chuyển đổi nhanh giao diện **Tối / Sáng** (mặc định giao diện Tối) ở góc dưới thanh bên trái hoặc nút trên thanh công cụ.

| Mục điều hướng | Chức năng chính |
| --- | --- |
| **Tổng quan & 7 Bước** | Xem chỉ số vận hành (shop, đơn hàng CRM, cảnh báo lỗi Zalo API) và theo dõi Checklist 7 bước kiểm thử trước khi bàn giao. |
| **Giả lập Pipeline AI** | Chạy nhanh 7 kịch bản kiểm thử hoặc nhắn tin trực tiếp với vai trò **Khách hàng** (hỗ trợ tải ảnh bill/sản phẩm, tự động nén ảnh trước khi gửi OCR) và **Chủ shop (`is_self`)** (tự bật `pause_bot`, gõ `.batbot` để mở lại bot). Theo dõi trực tiếp từng bước tại bảng **Node Trace** và **Thông báo Telegram**. |
| **Khách hàng & Token** | Thêm/tạm dừng shop trong `public.tenants`, chạy giả lập gia hạn Token Zalo OA v4 và kiểm tra kết nối QR / hàng đợi chống khóa nick của Zalo Personal Gateway (`zca-js`). |
| **Google Sheets CRM** | Chỉnh sửa trực tiếp 4 tab chuẩn (`CauHinh`, `SanPham`, `KichBan_FAQ`, `DonHang_CRM`). Mọi thay đổi áp dụng ngay cho AI trong phòng giả lập; có nút **Sao chép TSV** để dán thẳng sang Google Sheets thật. |
| **Mã nguồn & n8n JSON** | Xem trực tiếp 17 tệp trong `zalo-ai-crm-platform/`, tải riêng từng file workflow `.json`, điền sẵn tên miền & sinh khóa bảo mật 32-hex cho file `.env`, sau đó bấm **Tải trọn bộ (.zip)**. |

---

## 3. Triển khai chạy thật lên VPS / Cloudflare Tunnel

Sau khi tải gói `zalo-ai-crm-platform.zip` từ nút **Tải trọn bộ (.zip)** (hoặc mở trực tiếp thư mục `zalo-ai-crm-platform/`):

1. Xem hướng dẫn cài đặt chi tiết từ A–Z trong **`zalo-ai-crm-platform/README.md`** (và `zalo-ai-crm-platform/docs/DEPLOY_GUIDE.md`).
2. Trên Ubuntu VPS: điền `.env` rồi chạy `sudo bash scripts/setup.sh` để dựng trọn bộ 6 dịch vụ Docker (`Caddy`, `PostgreSQL 16`, `Redis 7`, `n8n`, `NocoDB`, `zalo-personal-gateway`).
3. Trên máy cá nhân (test miễn phí): dùng `docker compose -f docker-compose.local-tunnel.yml up -d --build`.
4. Import 3 file `.json` trong `zalo-ai-crm-platform/n8n-workflows/` vào n8n, gắn Credentials, tạo Google Sheet 4 tab theo `docs/GOOGLE_SHEETS_TEMPLATE.md` và trỏ Webhook Zalo OA (hoặc quét QR Zalo cá nhân) là hoàn tất.
