# Hướng dẫn Triển khai, Vận hành & Bàn giao Hệ thống Zalo AI Mini-CRM

## 1. Triển khai Production trên VPS (Ubuntu 22.04 / 24.04 LTS)

### Bước 1: Trỏ DNS tên miền về IP VPS
Tạo 3 bản ghi **A Record** trỏ về địa chỉ IPv4 của VPS (tắt Proxy cam nếu dùng Cloudflare DNS để Caddy tự cấp chứng chỉ Let's Encrypt HTTPS):
- `n8n.yourdomain.com` -> `<VPS_IP>`
- `admin.yourdomain.com` -> `<VPS_IP>` (NocoDB quản lý khách hàng Multi-tenant)
- `zalo-gw.yourdomain.com` -> `<VPS_IP>` (Gateway Zalo Cá nhân)

### Bước 2: Chạy cài đặt 1 chạm
```bash
chmod +x scripts/setup.sh scripts/backup.sh
./scripts/setup.sh
```
Script sẽ tự động:
1. Cài đặt Docker Engine & Docker Compose Plugin.
2. Mở cổng tường lửa `80/443`.
3. Tạo file `.env` và sinh ngẫu nhiên mật khẩu/khóa bảo mật (`openssl rand -hex 16`).
4. Đăng ký cronjob tự động backup PostgreSQL + Workflows mỗi ngày lúc `02:30` sáng (tự xóa bản cũ > 14 ngày).
5. Build và khởi chạy đủ 6 container (`postgres`, `redis`, `n8n`, `nocodb`, `zalo-personal-gateway`, `caddy`).

> **Lưu ý sau khi chạy lần đầu:** Mở file `.env`, cập nhật đúng tên miền (`N8N_DOMAIN`, `NOCODB_DOMAIN`, `ZALO_GW_DOMAIN`, `ACME_EMAIL`), khóa AI (`GEMINI_API_KEY`) và Telegram giám sát (`ADMIN_TELEGRAM_BOT_TOKEN`, `ADMIN_TELEGRAM_CHAT_ID`), sau đó chạy `docker compose up -d --force-recreate`.

---

## 2. Chế độ Chạy thử Miễn phí trên Laptop (Cloudflare Tunnel)
Không cần mua VPS hay tên miền vẫn có link `https://` thật để gắn Webhook Zalo OA:
```bash
cp .env.example .env
docker compose -f docker-compose.local-tunnel.yml up -d --build
docker logs -f zalo_cloudflared
```
- Copy URL `https://xxxx.trycloudflare.com` xuất hiện trong log.
- Dán URL đó vào `LOCAL_TUNNEL_PUBLIC_URL` trong `.env` rồi chạy `docker compose -f docker-compose.local-tunnel.yml up -d n8n`.
- Truy cập:
  - **n8n:** `http://localhost:5678`
  - **NocoDB:** `http://localhost:8080`
  - **Zalo Personal Gateway:** `http://localhost:3001`

---

## 3. Import 3 Workflows n8n & Gắn Credentials
Mở giao diện n8n -> **Workflows > Import from File**, nạp lần lượt 3 file trong thư mục `n8n-workflows/`:
1. `01_master_zalo_ai_router.json`
2. `02_zalo_oa_token_refresher.json`
3. `03_daily_health_monitor.json`

Tạo 5 Credentials dùng chung trong n8n (chỉ cần tạo 1 lần duy nhất cho toàn bộ N khách hàng):
- **Postgres** (`host: postgres`, `port: 5432`, `database: zalo_platform`, user/pass trong `.env`)
- **Redis** (`host: redis`, `port: 6379`, `password` trong `.env`)
- **Google Gemini (PaLM) API** (nhập `GEMINI_API_KEY`)
- **Google Sheets Service Account** (theo hướng dẫn `docs/GOOGLE_SHEETS_TEMPLATE.md`)
- **Telegram API** (nhập `ADMIN_TELEGRAM_BOT_TOKEN`)

Sau đó bật công tắc **Active** cho cả 3 workflows.

---

## 4. Quy trình Bàn giao Shop mới (Multi-tenant Onboarding — 5 phút/shop)
1. Nhân bản Google Sheets mẫu 4 Tab (`CauHinh`, `SanPham`, `KichBan_FAQ`, `DonHang_CRM`) -> Share quyền **Editor** cho email Service Account.
2. Mở **NocoDB** (`https://admin.yourdomain.com`) -> Vào bảng `tenants` -> Nhấn **Add Record**:
   - **Nếu dùng Zalo OA:** Chọn `channel_type = zalo_oa`, nhập `external_id` (OA ID), `oa_app_id`, `oa_secret_key`, `oa_webhook_secret`, `access_token`, `refresh_token`, `google_sheet_id`, `owner_telegram_chat_id`. Trên Zalo Developers, trỏ Webhook về `https://n8n.yourdomain.com/webhook/zalo-inbound`.
   - **Nếu dùng Zalo Cá nhân:** Chọn `channel_type = zalo_personal`, đặt `external_id = shop_xyz`, điền `google_sheet_id`. Gọi `POST https://zalo-gw.yourdomain.com/api/sessions/shop_xyz/qr` kèm header `x-api-key` để lấy ảnh QR gửi chủ shop quét bằng app Zalo.
3. Gửi tin nhắn thử để nghiệm thu theo Checklist 7 bước bên dưới.

---

## 5. Checklist Kiểm thử 7 Bước trước khi Bàn giao (Production Acceptance)

1. **Bước 1 — Test Webhook HTTP 200 tức thì (< 50ms):**
   - Gửi `POST /webhook/zalo-inbound` với payload Zalo OA mẫu.
   - Đạt chuẩn: n8n trả về `HTTP 200 OK` ngay lập tức (không chờ AI xử lý), ngăn Zalo retry trùng lặp.
2. **Bước 2 — Test Verify Signature (`X-ZEvent-Signature`):**
   - Gửi cùng payload nhưng sửa 1 ký tự trong `X-ZEvent-Signature` (chuẩn `mac = sha256(appId + data + timeStamp + OAsecretKey)`).
   - Đạt chuẩn: Workflow chặn luồng, ghi 1 bản ghi `SIGNATURE_INVALID` vào bảng `system_error_logs` và không trả lời khách.
3. **Bước 3 — Test Message Debouncing (Nhắn 3 câu liên tiếp trong 6 giây):**
   - Nhắn nhanh 3 tin rời rạc: `"Shop ơi"`, `"Áo thun trắng còn size L không"`, `"Giá bao nhiêu vậy em"`.
   - Đạt chuẩn: Redis List gom cả 3 câu thành 1 khối duy nhất, AI chỉ gọi 1 lần và trả lời đầy đủ cả 3 ý trong 1 tin nhắn gọn gàng.
4. **Bước 4 — Test OCR Ảnh Bill Chuyển Khoản (Multimodal Gemini 2.5 Flash):**
   - Gửi 1 ảnh chụp màn hình chuyển khoản ngân hàng vào khung chat Zalo.
   - Đạt chuẩn: Node Vision trích xuất chính xác Số tiền, Ngân hàng, Mã giao dịch -> Bot xác nhận lại số tiền với khách và tự động gọi `escalate_to_human` báo Telegram chủ shop đối soát.
5. **Bước 5 — Test Human Handover (Chủ shop nhảy vào chat & lệnh `.tatbot` / `.batbot`):**
   - Dùng tài khoản OA/Zalo cá nhân nhắn 1 câu trực tiếp cho khách -> Khách nhắn tiếp câu mới.
   - Đạt chuẩn: Redis tự tạo khóa `pause_bot:{external_id}:{user_id}` (TTL 45 phút) và Bot **im lặng tuyệt đối**. Khi chủ shop nhắn `.batbot`, khóa được gỡ và Bot phản hồi lại bình thường.
6. **Bước 6 — Test Chốt đơn ghi lên Google Sheets & Postgres Backup:**
   - Nhắn đủ 4 thông tin (Sản phẩm + Tên + SĐT dạng `+84 912.345.678` + Địa chỉ).
   - Đạt chuẩn: AI gọi tool `upsert_order`, SĐT tự chuẩn hóa thành `0912345678`, bản ghi xuất hiện đồng thời trong bảng `orders_backup` (Postgres) và Tab `DonHang_CRM` (Google Sheets), đồng thời Telegram chủ shop nhận thông báo đơn mới.
7. **Bước 7 — Test Bẫy lỗi ngầm Zalo (`error !== 0`) & Cảnh báo Telegram:**
   - Sửa tạm `access_token` của tenant thành chuỗi sai rồi nhắn 1 tin để ép Zalo trả HTTP 200 kèm `{"error": -216, "message": "Access token has expired"}`.
   - Đạt chuẩn: IF Node phát hiện `error !== 0`, ghi lỗi vào `system_error_logs` và bắn cảnh báo đỏ về cả Telegram Admin lẫn Telegram chủ shop.
