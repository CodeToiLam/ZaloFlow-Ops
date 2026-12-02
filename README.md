# ZaloFlow Ops — Multi-Tenant Zalo AI Sales & Mini-CRM Platform

**ZaloFlow Ops** là ứng dụng Web Console quản trị và đóng gói hạ tầng cho nền tảng **tự động hóa chăm sóc khách hàng, tư vấn bán hàng & chốt đơn qua Zalo** theo kiến trúc Multi-Tenant (hỗ trợ đồng thời **Zalo Official Account OpenAPI v3** và **Zalo Cá nhân** qua `zca-js`).

---

## Tính năng chính

### Web Console (`src/` + `server.ts`)
- **Quản trị Multi-Tenant & Token Vault:** Quản lý danh sách cửa hàng (`public.tenants`), theo dõi hạn mức Quota AI hàng tháng, nạp gói Top-up (`+1k`), gán BYOK Gemini key / LiteLLM Virtual Key, gia hạn OAuth token dưới Redis Lock và quản lý phiên QR `zca-js`.
- **Google Sheets Mini-CRM 4 Tab:** Xem, tìm kiếm, chỉnh sửa trực tiếp dữ liệu `CauHinh`, `SanPham`, `KichBan_FAQ`, `DonHang_CRM`, hỗ trợ xuất nhanh định dạng TSV để dán vào Google Sheets và tùy biến mapping tab/cột (`sheet_mapping`).
- **Trợ lý AI & OCR giả lập trực tiếp:** Chạy thử hội thoại với `@google/genai` (gọi tool tra cứu sản phẩm `search_products`, chốt đơn `upsert_order` tự chuẩn hóa SĐT `+84 -> 0`, chuyển nhân viên `escalate_to_human`), OCR ảnh bill chuyển khoản, gom tin nhắn liên tiếp `3s` (debounce) và bộ lọc 0 đồng (`Pre-AI / Zero-Cost Rule`).
- **Tùy biến `.env` & Đóng gói `.zip` tự động:** Duyệt toàn bộ mã nguồn hạ tầng, điền sẵn domain/khóa bảo mật ngẫu nhiên và tải gói `zalo-ai-crm-platform.zip` hoàn chỉnh chỉ với một lần bấm.
- **Giao diện Sáng / Tối (Dark / Light Mode):** Tối ưu hiển thị responsive cho desktop và mobile.

### Gói triển khai Self-Hosted (`zalo-ai-crm-platform/`)
- **7 dịch vụ Docker Compose:** `caddy` (HTTPS tự động), `n8n` (4 workflow JSON), `litellm` (AI Gateway xoay vòng key, `latency-based-routing`, Redis cache 5 phút), `postgres` (PostgreSQL 16), `redis` (Redis 7), `nocodb`, và `zalo-personal-gateway` (`zca-js`).
- **Tối ưu chi phí & chịu lỗi:** Cache Google Sheets 5 phút (`sheets_ctx`), bộ lọc câu chào/giờ mở cửa/STK không tốn AI token, cảnh báo Telegram ở mốc 80%/100% quota, và đọc Google Sheets chống sập khi gặp ô lỗi `#REF!`/`#N/A`.

---

## Công nghệ sử dụng

| Thành phần | Công nghệ |
| --- | --- |
| **Frontend Web App** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion |
| **Backend Server** | Node.js, Express, `@google/genai`, JSZip |
| **AI & Automation Stack** | n8n (4 workflows), LiteLLM Proxy, Google Gemini Flash |
| **Database & Cache** | PostgreSQL 16, Redis 7, NocoDB, Google Sheets API v4 |
| **Zalo Channels & Proxy** | Zalo OA OpenAPI v3, `zca-js` Personal Gateway, Caddy 2 SSL |

---

## Kiến trúc tổng quan

```text
Zalo OA / Zalo Cá nhân (zca-js)
        │
        ▼
  n8n Master Router ──► Redis 7 (Dedup, 3s Debounce, Sheets Cache 5m, Handover)
        │
        ├──► Zero-Cost Rule Filter (0đ) ──► Trả lời nhanh / Bỏ qua im lặng
        │
        └──► Quota Gate & BYOK ──► LiteLLM Proxy / Gemini API + Vision OCR
                                        │
                                        ▼
                            PostgreSQL 16 + Google Sheets CRM (4 Tabs)
```

---

## Cấu trúc thư mục

```text
.
├── src/                        # Mã nguồn giao diện Web Console (React + TypeScript)
│   ├── components/             # 5 phân hệ UI: Overview, Simulator, TenantsVault, SheetsCRM, RepoExplorer
│   └── lib/                    # Logic xử lý pipeline, kiểu dữ liệu & dữ liệu mẫu
├── server.ts                   # Express server phục vụ Vite, API đóng gói ZIP & Gemini AI
├── e2e/                        # Kịch bản kiểm thử tự động Playwright
├── zalo-ai-crm-platform/       # Bộ mã nguồn Production (22 tệp Docker, SQL, n8n JSON, docs)
│   ├── db/                     # Schema init.sql & migrations (002_quota_and_byok, 003_sheet_mapping)
│   ├── n8n-workflows/          # 4 workflow n8n (Master Router, Token Refresher, Health, Quota Reset)
│   ├── litellm/                # Cấu hình LiteLLM Proxy (multi-provider routing & Redis cache)
│   ├── zalo-personal-gateway/  # Microservice Node.js kết nối Zalo Cá nhân qua QR
│   ├── scripts/                # setup.sh & backup.sh cho Ubuntu VPS
│   └── docs/                   # DEPLOY_GUIDE.md & GOOGLE_SHEETS_TEMPLATE.md
├── .env.example                # Mẫu biến môi trường cho Web App
└── package.json
```

---

## Cài đặt & chạy Web Console (Local)

### Yêu cầu
- **Node.js** `>= 20` và `npm`
- **Google Gemini API Key** (để dùng tính năng AI Chat & Vision OCR trên Web Console)

### Khởi chạy môi trường phát triển

```bash
# 1. Cài đặt dependencies
npm install

# 2. Tạo file biến môi trường và điền GEMINI_API_KEY
cp .env.example .env

# 3. Khởi động Express + Vite (mặc định http://localhost:3000)
npm run dev
```

Mở trình duyệt tại **`http://localhost:3000`**.

### Build & chạy bản Production

```bash
npm run build
npm start
```

### Các lệnh kiểm tra nhanh

| Lệnh | Mô tả |
| --- | --- |
| `npm run lint` | Kiểm tra kiểu TypeScript (`tsc --noEmit`) |
| `npm test` | Chạy unit test cho logic nghiệp vụ & kiểm tra cấu trúc 4 workflow n8n |
| `npm run build` | Build bundle frontend vào `dist/` |
| `npm run test:e2e` | Chạy bộ kiểm thử Playwright |

---

## API Endpoints (`server.ts`)

| Method | Endpoint | Chức năng |
| --- | --- | --- |
| `GET` | `/api/bundle/files` | Trả danh sách toàn bộ tệp cấu hình trong `zalo-ai-crm-platform/` |
| `POST` | `/api/bundle/download` | Nhúng biến `.env` tùy chỉnh và xuất file `zalo-ai-crm-platform.zip` |
| `POST` | `/api/simulator/verify-signature` | Xác thực chữ ký SHA-256 `X-ZEvent-Signature` của Zalo OA |
| `POST` | `/api/simulator/chat` | Xử lý hội thoại AI, nén/OCR ảnh hóa đơn và gọi tool CRM |

---

## Triển khai Self-Hosted (VPS / Local Tunnel)

Toàn bộ cấu hình hạ tầng nằm trong thư mục **`zalo-ai-crm-platform/`** (hoặc tải trực tiếp từ tab **Mã nguồn & n8n JSON** trên Web Console):

- **Triển khai Ubuntu VPS (Production SSL):** Xem chi tiết tại [`zalo-ai-crm-platform/README.md`](./zalo-ai-crm-platform/README.md) và [`zalo-ai-crm-platform/docs/DEPLOY_GUIDE.md`](./zalo-ai-crm-platform/docs/DEPLOY_GUIDE.md).
- **Chạy thử qua Cloudflare Tunnel:** Dùng `docker-compose.local-tunnel.yml` bên trong `zalo-ai-crm-platform/`.
- **Thiết lập Google Sheets CRM:** Làm theo mẫu 4 tab và hướng dẫn `sheet_mapping` tại [`zalo-ai-crm-platform/docs/GOOGLE_SHEETS_TEMPLATE.md`](./zalo-ai-crm-platform/docs/GOOGLE_SHEETS_TEMPLATE.md).
