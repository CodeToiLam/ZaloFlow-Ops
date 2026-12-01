# Zalo AI Automation & Multi-Tenant Mini-CRM Platform

Nền tảng tự động hóa chăm sóc khách hàng và chốt đơn đa shop (**Multi-Tenant**) hỗ trợ đồng thời **Zalo Official Account (OpenAPI v3)** và **Zalo Cá nhân (`zca-js`)**, kết hợp **n8n + PostgreSQL 16 + Redis 7 + Google Gemini AI (Vision OCR & Function Calling) + Google Sheets CRM + NocoDB**.

---

## 1. Kiến trúc hệ thống & cấu trúc thư mục

Hệ thống gồm **7 dịch vụ Docker** vận hành đồng bộ:

| Dịch vụ | Vai trò chính |
| --- | --- |
| **Caddy** | Reverse Proxy tự động cấp & gia hạn chứng chỉ SSL HTTPS (`Let's Encrypt`) |
| **n8n** | Bộ não điều phối 4 workflow chuẩn Production (Master AI Router, Token Refresher, Health Monitor, Monthly Quota Reset) |
| **LiteLLM Proxy** | Cổng AI Gateway đa nhà cung cấp (Gemini, OpenAI, Claude, OpenRouter, DeepSeek, Groq) — định tuyến theo độ trễ thấp nhất (`latency-based-routing`), cache Redis 5 phút và tự nhảy hãng dự phòng khi lỗi 429/503 |
| **PostgreSQL 16** | Lưu danh sách shop (`tenants`), lịch sử hội thoại AI (`n8n_chat_histories`, 6 lượt gần nhất), sao lưu đơn hàng (`orders_backup`), log lỗi (`system_error_logs`) |
| **Redis 7** | Chống lặp tin nhắn (`dedup:`), gom tin lắt nhắt 3 giây (`queue:`), cache Google Sheets 5 phút (`sheets_ctx:`), ngắt bot khi chủ shop nhắn (`pause_bot:`), chống lặp echo (`bot_sent:`), cache & cooldown LiteLLM |
| **NocoDB** | Giao diện quản trị dạng bảng tính cho Admin thêm/sửa shop mà không cần viết SQL |
| **zalo-personal-gateway** | Microservice Node.js (`zca-js`, nhẹ RAM, không dùng Puppeteer) kết nối Zalo cá nhân qua QR Code, chuẩn hóa webhook và chống khóa nick bằng hàng đợi giãn cách |

### Cấu trúc thư mục

```text
zalo-ai-crm-platform/
├── README.md                                  # Tài liệu hướng dẫn cài đặt & sử dụng này
├── AGENTS.md                                  # Tài liệu bàn giao cho AI Coding Agent local
├── .env.example                               # Mẫu biến môi trường (gồm LITELLM_MASTER_KEY & đa nhà cung cấp)
├── docker-compose.yml                         # Triển khai Production trên VPS (7 dịch vụ + Caddy SSL)
├── docker-compose.local-tunnel.yml            # Chạy thử miễn phí trên máy cá nhân qua Cloudflare Tunnel + LiteLLM (:4000)
├── Caddyfile                                  # Cấu hình Reverse Proxy + SSL tự động
├── litellm/
│   └── config.yaml                            # Cấu hình xoay vòng key & nhảy hãng AI dự phòng (LiteLLM)
├── db/
│   ├── init.sql                               # Schema PostgreSQL Multi-Tenant (5 bảng + Quota/BYOK/LiteLLM)
│   └── migrations/
│       ├── 002_quota_and_byok.sql             # Migration thêm cột Quota tháng, Top-up, BYOK & Virtual Key
│       └── 003_sheet_mapping.sql              # Migration hỗ trợ map cột Sheets tùy chỉnh & theo dõi lỗi sync
├── scripts/
│   ├── setup.sh                               # Script cài đặt tự động 1 lệnh cho Ubuntu VPS
│   └── backup.sh                              # Script sao lưu Postgres + Zalo Sessions hằng ngày
├── zalo-personal-gateway/
│   ├── Dockerfile
│   ├── package.json
│   └── src/server.js                          # Microservice zca-js + QR login + hàng đợi an toàn
├── n8n-workflows/
│   ├── 01_master_zalo_ai_router.json          # Workflow chính (Sheets Cache 5m + Bộ lọc 0đ + Quota/BYOK + AI + CRM + Zalo)
│   ├── 02_zalo_oa_token_refresher.json        # Tự động gia hạn Zalo OA OAuth v4 mỗi 10 tiếng
│   ├── 03_daily_health_monitor.json           # Kiểm tra sức khỏe dịch vụ & báo Telegram Admin mỗi sáng
│   └── 04_monthly_quota_reset.json            # Tự động reset Quota AI đầu tháng (00:00 ngày 1)
├── prompts/
│   └── system_prompt_vietnamese.md            # Prompt chuẩn bán hàng tiếng Việt
└── docs/
    ├── GOOGLE_SHEETS_TEMPLATE.md              # Cấu trúc 4 tab Google Sheets CRM cho chủ shop
    └── DEPLOY_GUIDE.md                        # Sổ tay triển khai chi tiết & Checklist 7 bước
```

---

## 2. Chuẩn bị trước khi cài đặt

1. **Hạ tầng:**
   - **Chạy Production (khuyên dùng):** 1 VPS Ubuntu 22.04/24.04 (tối thiểu 2 vCPU, 4GB RAM, 30GB SSD) và 1 tên miền đã trỏ 3 bản ghi DNS kiểu `A` về IP VPS:
     - `n8n.yourdomain.com`
     - `admin.yourdomain.com`
     - `zalo-gw.yourdomain.com`
   - **Hoặc chạy thử Local miễn phí:** Máy tính có cài Docker Desktop + tài khoản Cloudflare Zero Trust (Cloudflare Tunnel).
2. **Tài khoản & khóa API:**
   - **Google Gemini API Key** (tạo tại Google AI Studio).
   - **Google Cloud Service Account (file JSON)** đã bật Google Sheets API (dùng bất tử không hết hạn token).
   - **Telegram Bot Token** (tạo qua `@BotFather`) và **Chat ID** của Admin + từng chủ shop.
   - **Zalo OA:** `App ID`, `Secret Key`, `Webhook Secret`, `Refresh Token` từ Zalo Developers (nếu dùng Zalo OA) hoặc tài khoản Zalo cá nhân (nếu quét QR qua `zalo-personal-gateway`).

---

## 3. Hướng dẫn cài đặt

### Cách A: Triển khai Production lên VPS Ubuntu (1 lệnh)

**Bước 1:** Tải thư mục `zalo-ai-crm-platform` lên VPS (ví dụ `/opt/zalo-ai-crm-platform`) và mở terminal:

```bash
cd /opt/zalo-ai-crm-platform
```

**Bước 2:** Tạo và điền file cấu hình `.env` (nếu bạn tải từ nút **Tải trọn bộ (.zip)** đã điền sẵn tên miền & khóa bảo mật thì kiểm tra lại các key API):

```bash
cp .env.example .env
nano .env
```

Các biến bắt buộc phải điền trong `.env`:
- `N8N_DOMAIN`, `NOCODB_DOMAIN`, `ZALO_GW_DOMAIN`, `ACME_EMAIL`
- `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `N8N_ENCRYPTION_KEY`, `N8N_BASIC_AUTH_PASSWORD`, `ZALO_GW_API_KEY`
- `GEMINI_API_KEY`, `ADMIN_TELEGRAM_BOT_TOKEN`, `ADMIN_TELEGRAM_CHAT_ID`

**Bước 3:** Chạy script cài đặt tự động:

```bash
chmod +x scripts/setup.sh scripts/backup.sh
sudo bash scripts/setup.sh
```

Script sẽ tự động:
- Cài đặt Docker & Docker Compose Plugin (nếu chưa có), cấu hình firewall UFW (mở cổng 22, 80, 443).
- Dựng đủ 6 container và tự chạy `db/init.sql` tạo sẵn 5 bảng PostgreSQL.
- Thiết lập cronjob chạy `scripts/backup.sh` lúc **03:00 sáng hằng ngày** (giữ bản sao lưu 7 ngày gần nhất).

**Bước 4:** Kiểm tra các container đang chạy khỏe:

```bash
docker compose ps
```

---

### Cách B: Chạy thử Local trên máy cá nhân (Cloudflare Tunnel)

Nếu chưa mua VPS/tên miền, bạn có thể chạy ngay trên máy tính:

1. Điền `CLOUDFLARE_TUNNEL_TOKEN` và `LOCAL_TUNNEL_PUBLIC_URL` trong file `.env`.
2. Khởi chạy bằng file Compose dành riêng cho local:

```bash
docker compose -f docker-compose.local-tunnel.yml up -d --build
```

3. Truy cập n8n tại `http://localhost:5678`, NocoDB tại `http://localhost:8080`, Zalo Personal Gateway tại `http://localhost:3100`.

---

## 4. Cấu hình ban đầu sau khi cài đặt

### Bước 1: Tạo Google Sheet 4 tab cho từng shop
Tạo 1 file Google Sheets theo đúng cấu trúc trong `docs/GOOGLE_SHEETS_TEMPLATE.md` gồm 4 tab chính xác từng ký tự:
1. `CauHinh` (`ThamSo`, `GiaTri`) — chứa `TrangThaiBot` (`ON`/`OFF`), `TenShop`, `PhongCachXungHo`, `GioLamViec`, `ThongTinChuyenKhoan`, `GhiChuThem`.
2. `SanPham` (`MaSP`, `TenSanPham`, `PhanLoai_Size_Mau`, `GiaBan`, `TonKho`, `MoTaChiTiet`, `KhuyenMai`).
3. `KichBan_FAQ` (`ChuDe`, `CauHoiThuongGap`, `CauTraLoiChuan`).
4. `DonHang_CRM` (`ThoiGian`, `Zalo_User_ID`, `TenKhachHang`, `SoDienThoai`, `DiaChi`, `SanPhamDat`, `TongTien`, `TrangThaiDon`, `GhiChu`).

Sau đó bấm **Chia sẻ (Share)** trên file Sheet -> thêm email của **Google Service Account** với quyền **Người chỉnh sửa (Editor)**, rồi lấy `google_sheet_id` từ đường dẫn URL của Sheet.

### Bước 2: Import 4 Workflow vào n8n
1. Đăng nhập n8n tại `https://n8n.yourdomain.com` (dùng `N8N_BASIC_AUTH_USER` / `N8N_BASIC_AUTH_PASSWORD`).
2. Vào **Credentials** tạo sẵn 5 kết nối:
   - `Zalo Platform Postgres` (Host: `postgres`, Port: `5432`, DB/User/Pass theo `.env`)
   - `Zalo Platform Redis` (Host: `redis`, Port: `6379`, Password theo `.env`)
   - `Google Service Account` (dán nội dung JSON key của Service Account)
   - `Google Gemini API` (dán `GEMINI_API_KEY` nếu gọi thẳng Google Gemini)
   - *(Khuyên dùng cho xoay vòng nhiều hãng AI)* Tạo 1 Credential loại **`OpenAI API`** trỏ vào LiteLLM Proxy nội bộ:
     - **Base URL:** `http://litellm:4000/v1`
     - **API Key:** giá trị `LITELLM_MASTER_KEY` trong file `.env`
     - Khi đó chỉ cần chọn model `zalo-sales-agent` (tư vấn + chốt đơn) và `zalo-vision-ocr` (đọc ảnh bill); mọi key của Gemini, OpenAI, Claude, OpenRouter, DeepSeek, Groq bạn khai báo trong `.env` và `litellm/config.yaml` sẽ tự động xoay vòng và nhảy dự phòng khi dính `429`/`503`.
   - `Admin Telegram Bot` (dán `ADMIN_TELEGRAM_BOT_TOKEN`)
3. Chọn **Workflows -> Import from File** và nạp lần lượt 4 file trong thư mục `n8n-workflows/`:
   - `01_master_zalo_ai_router.json`
   - `02_zalo_oa_token_refresher.json`
   - `03_daily_health_monitor.json`
   - `04_monthly_quota_reset.json`
4. Mở từng workflow, gán đúng Credential tương ứng cho các node rồi gạt công tắc **Active (Bật)**.

### Bước 3: Thêm shop mới trong NocoDB (Multi-Tenant)
1. Truy cập `https://admin.yourdomain.com`, kết nối tới cơ sở dữ liệu `zalo_platform` (PostgreSQL).
2. Mở bảng `tenants` và thêm 1 dòng cho mỗi shop:
   - `shop_name`: Tên cửa hàng.
   - `channel_type`: `zalo_oa` hoặc `zalo_personal`.
   - `external_id`: Điền **OA ID** (nếu là Zalo OA) hoặc **mã định danh shop** không dấu như `shop_thoitrang_sg` (nếu là Zalo Cá nhân).
   - `google_sheet_id`: ID file Google Sheets 4 tab ở Bước 1.
   - `ai_model`: Mặc định `gemini-4-hydrogen`.
   - `debounce_seconds`: `3` (số giây gom tin liên tiếp, tối ưu tốc độ phản hồi).
   - `handover_pause_minutes`: `45` (số phút bot tạm nghỉ khi chủ shop vào chat).
   - `owner_telegram_chat_id`: Chat ID Telegram của chủ shop để nhận đơn mới & cảnh báo.
   - Nếu là `zalo_oa`, điền thêm `oa_app_id`, `oa_secret_key`, `oa_webhook_secret`, `access_token`, `refresh_token`, `token_expires_at`.

### Bước 4: Kết nối kênh Zalo
- **Với Zalo OA:** Vào trang quản trị **Zalo Developers -> Webhook**, dán URL `https://n8n.yourdomain.com/webhook/zalo-inbound`, bật các sự kiện `user_send_text`, `user_send_image`, `oa_send_text`.
- **Với Zalo Cá nhân (`zca-js`):** Gọi API tạo mã QR đăng nhập (kèm header `x-api-key: <ZALO_GW_API_KEY>`):
  ```bash
  curl -X POST https://zalo-gw.yourdomain.com/api/sessions/shop_thoitrang_sg/qr \
    -H "x-api-key: YOUR_ZALO_GW_API_KEY"
  ```
  Quét mã QR trả về bằng app Zalo trên điện thoại. Cookie phiên sẽ được lưu bền vững trong volume `/app/sessions/`.

---

## 5. Hướng dẫn sử dụng hằng ngày (cho Chủ shop & Admin)

### Dành cho Chủ shop
- **Bật / tắt bot toàn shop:** Vào tab `CauHinh` trên Google Sheets, đổi `TrangThaiBot` thành `ON` hoặc `OFF` (có hiệu lực sau tối đa 5 phút hết cache).
- **Cập nhật giá, tồn kho, khuyến mãi:** Sửa trực tiếp trên tab `SanPham`. AI sẽ tự gọi công cụ `search_products` đọc dữ liệu mới nhất — không bao giờ bịa giá hay sai tồn kho.
- **Nhảy vào chat trực tiếp với khách (Human Handover):**
  - Chỉ cần chủ shop nhắn bất kỳ câu nào trong khung chat Zalo với khách -> hệ thống tự động đặt `pause_bot` và **bot im lặng tuyệt đối trong 45 phút** để không tranh lời chủ shop.
  - Gõ `.tatbot` để chủ động tắt bot cho khách đó.
  - Gõ `.batbot` để giao lại cuộc trò chuyện cho AI tiếp tục trực ngay lập tức.
- **Nhận thông báo Telegram tự động:**
  - Khi khách chốt đủ 4 thông tin (sản phẩm/size, tên, SĐT, địa chỉ) -> AI chuẩn hóa SĐT (`+84` -> `0`), ghi vào PostgreSQL + tab `DonHang_CRM` và báo Telegram ngay.
  - Khi khách gửi **ảnh bill chuyển khoản** -> Gemini Vision đọc số tiền, ngân hàng, mã giao dịch, phản hồi xác nhận với khách, tự ngắt bot 60 phút và bắn Telegram cho chủ shop đối soát.

### Dành cho Admin hệ thống
- **Kiểm tra nhật ký lỗi:** Mở bảng `system_error_logs` trong NocoDB để xem các lỗi Zalo API (ví dụ `-216` hết hạn token, `-201` quá 48 giờ tương tác, `403` sai chữ ký).
- **Chạy sao lưu thủ công bất kỳ lúc nào:**
  ```bash
  sudo bash scripts/backup.sh
  ```
- **Xem log từng dịch vụ khi cần kiểm tra:**
  ```bash
  docker compose logs -f n8n
  docker compose logs -f zalo-personal-gateway
  ```

---

## 6. Checklist kiểm thử 7 bước trước khi bàn giao

1. **Webhook HTTP 200 & Chống lặp:** Gửi tin thử, xác nhận phản hồi `< 50ms` và Redis chặn trùng `msg_id`.
2. **Xác thực chữ ký SHA-256:** Gửi payload sai header `X-ZEvent-Signature` -> bị chặn & ghi log `SIGNATURE_INVALID`.
3. **Message Debouncing (3 giây) & Bộ lọc 0đ:** Nhắn `"Shop ơi"` -> trả lời tức thì `< 50ms` (0 token); nhắn 3 câu rời rạc liên tiếp -> AI gom thành 1 khối và trả lời duy nhất 1 lần.
4. **OCR Ảnh Bill chuyển khoản:** Gửi ảnh chụp bill -> AI trích xuất đúng số tiền/ngân hàng/mã GD và báo Telegram chủ shop.
5. **Human Handover & `.batbot`:** Chủ shop nhắn trực tiếp -> bot im lặng khi khách nhắn tiếp -> chủ shop gõ `.batbot` -> bot hoạt động lại.
6. **Chốt đơn CRM:** Cung cấp đủ 4 thông tin với SĐT dạng `+84...` -> tự chuẩn hóa thành `0...`, lưu `orders_backup` và ghi dòng mới vào tab `DonHang_CRM`.
7. **Bẫy lỗi ngầm Zalo (`error !== 0`):** Khi Zalo trả HTTP 200 kèm `{"error": -216}` hoặc `-201` -> hệ thống tự ghi `system_error_logs` và bắn cảnh báo khẩn về Telegram Admin + Chủ shop.

---

## 7. Xử lý nhanh các lỗi thường gặp

| Hiện tượng / Mã lỗi | Nguyên nhân | Cách khắc phục |
| --- | --- | --- |
| Zalo trả `{"error": -216}` | Access Token OA hết hạn | Kiểm tra workflow `02_zalo_oa_token_refresher.json` đã bật **Active** chưa và cập nhật lại `refresh_token` mới nhất trong bảng `tenants`. |
| Zalo trả `{"error": -201}` | Quá 48 giờ kể từ tin nhắn cuối của khách | Quy định chính sách Zalo OA — chỉ gửi được tin tư vấn trong vòng 48h hoặc dùng ZNS. |
| AI không đọc được Google Sheets | Chưa share quyền cho Service Account | Mở file Sheet -> Share quyền **Editor** cho `client_email` trong file JSON Service Account. |
| Zalo Cá nhân bị ngắt kết nối | Đăng xuất trên điện thoại hoặc hết hạn cookie | Gọi lại endpoint `/api/sessions/:tenantId/qr` để quét lại mã QR mới. |
| Bot không trả lời một khách cụ thể | Đang ở trạng thái `pause_bot` do chủ shop vừa nhắn hoặc khách vừa gửi bill | Chủ shop nhắn `.batbot` trong khung chat với khách đó để mở lại AI. |
