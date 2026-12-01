# Hướng dẫn Cấu hình Google Sheets Control Panel & Mini-CRM (4 Tab)

Mỗi Shop (Tenant) sở hữu 1 file Google Sheets độc lập. Chủ shop chỉnh sửa trực tiếp giá sản phẩm, tồn kho, kịch bản FAQ hoặc tắt/bật Bot ngay trên điện thoại mà không cần chạm vào n8n hay code.

---

## 1. Cấu trúc bắt buộc 4 Tab (Đặt tên chính xác không dấu)

### Tab 1: `CauHinh`
Dùng định dạng Key-Value (Cột A: `ThamSo`, Cột B: `GiaTri`). n8n sẽ cache tab này lên Redis 5 phút để tối ưu tốc độ phản hồi.

| ThamSo | GiaTri |
| :--- | :--- |
| `TenShop` | Thời Trang Minimalist Sài Gòn |
| `TrangThaiBot` | `ON` (Đổi thành `OFF` để tạm dừng toàn bộ Bot của shop) |
| `PhongCachXungHo` | Xưng "em", gọi khách là "anh/chị", giọng thân thiện, lịch sự |
| `GioLamViec` | 08:30 – 21:30 hằng ngày (kể cả T7, CN) |
| `ThongTinChuyenKhoan` | Vietcombank - 0071001234567 - NGUYEN MINH ANH - Nội dung: Tên + SĐT |
| `GhiChuThem` | Miễn phí ship cho đơn từ 500.000đ. Đổi size miễn phí trong 7 ngày. |

---

### Tab 2: `SanPham`
Tool `search_products` của AI Agent sẽ tìm kiếm trực tiếp trên bảng này theo từ khóa tên hoặc mã sản phẩm.

| MaSP | TenSanPham | PhanLoai_Size_Mau | GiaBan | TonKho | KhuyenMai | MoTaNgan |
| :--- | :--- | :--- | ---: | ---: | :--- | :--- |
| `AT01` | Áo Thun Cotton 250GSM | Trắng, Đen, Xám / M, L, XL | 249000 | 42 | Mua 2 giảm 10% | Vải cotton 100% dày dặn, không xù lông, form oversize |
| `SM02` | Áo Sơ Mi Linen Tay Dài | Kem, Xanh Nhạt / S, M, L | 389000 | 18 | Freeship từ 2 áo | Chất linen thoáng mát, ít nhăn, phù hợp đi làm và đi chơi |
| `QJ03` | Quần Jeans Ống Suông | Xanh Đậm, Đen / 29, 30, 31, 32 | 465000 | 12 | Tặng tất cotton | Form straight hack dáng, denim 12oz mềm mịn |
| `JK04` | Áo Khoác Kaki Bomber | Rêu, Đen / M, L, XL | 590000 | 0 | Hết hàng — dự kiến về thứ 6 | Kaki 2 lớp chống nắng nhẹ, có túi trong tiện lợi |

---

### Tab 3: `KichBan_FAQ`
Chứa chính sách giao hàng, đổi trả, khuyến mãi cố định. Được nạp tự động vào phần `{{ faq_content }}` của System Prompt.

| ChuDe | CauHoiThuongGap | CauTraLoiChuan |
| :--- | :--- | :--- |
| Giao hàng | Ship tỉnh mấy ngày nhận được? Phí ship bao nhiêu? | Nội thành HCM/HN giao 1-2 ngày (phí 25k), các tỉnh 2-4 ngày (phí 30k). Đơn từ 500k bên em miễn phí ship ạ. |
| Đổi trả | Mặc không vừa size có được đổi không? | Dạ được ạ! Shop hỗ trợ đổi size trong vòng 7 ngày kể từ lúc nhận hàng, chỉ cần giữ nguyên tem mác giúp em nhé. |
| Thanh toán | Có được kiểm tra hàng trước khi thanh toán (COD) không? | Dạ anh/chị được mở hộp kiểm tra đúng mẫu, đúng size trước khi thanh toán cho shipper ạ. |
| Mua sỉ | Shop có bỏ sỉ từ 10 cái không? | Dạ với đơn sỉ từ 10 sản phẩm em xin phép chuyển quản lý báo chiết khấu riêng tốt nhất cho anh/chị nhé! |

---

### Tab 4: `DonHang_CRM`
Tool `upsert_order` tự động chuẩn hóa SĐT Việt Nam (`+84` -> `0`), lưu dự phòng vào PostgreSQL (`orders_backup`) trước rồi thực hiện **Append or Update Row** tại tab này.

| ThoiGian | Zalo_User_ID | TenKhachHang | SoDienThoai | DiaChi | SanPhamDat | TongTien | TrangThaiDon | GhiChu |
| :--- | :--- | :--- | :--- | :--- | :--- | ---: | :--- | :--- |
| `30/11/2026 14:20` | `8421093847123` | Trần Quốc Bảo | `0912345678` | 125 Nguyễn Huệ, Q1, TP.HCM | 2x Áo Thun Cotton 250GSM (Đen L, Trắng XL) | 448200 | `MOI_CHOT` | Áp dụng giảm 10% mua 2 áo |

---

## 2. Hướng dẫn phân quyền bền vững bằng Google Service Account (Không bao giờ hết hạn token)

Không dùng OAuth cá nhân (hay bị hết hạn sau 7 ngày ở chế độ Testing). Hãy dùng **Service Account**:

1. Truy cập **Google Cloud Console** (`console.cloud.google.com`) -> Tạo Project mới (ví dụ: `zalo-ai-crm-prod`).
2. Vào **APIs & Services > Library** -> Tìm và nhấn **Enable** cả 2 API:
   - **Google Sheets API**
   - **Google Drive API**
3. Vào **IAM & Admin > Service Accounts** -> Nhấn **Create Service Account**:
   - Name: `zalo-crm-bot`
   - Nhấn **Done**.
4. Bấm vào Service Account vừa tạo -> Tab **Keys** -> **Add Key > Create new key > JSON**. File `.json` chứa `client_email` và `private_key` sẽ tải về máy.
5. Trong **n8n** -> **Credentials > Add Credential > Google Service Account API**:
   - Điền **Service Account Email** (`zalo-crm-bot@zalo-ai-crm-prod.iam.gserviceaccount.com`).
   - Dán toàn bộ nội dung `private_key` (giữ nguyên `-----BEGIN PRIVATE KEY-----`).
6. Mở file Google Sheets của từng khách hàng -> Bấm nút **Share (Chia sẻ)** -> Dán email Service Account vào -> Chọn quyền **Editor (Người chỉnh sửa)** -> Bỏ tick Notify people -> **Share**.
7. Copy **Spreadsheet ID** từ thanh địa chỉ trình duyệt (`https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`) và dán vào cột `google_sheet_id` trong bảng `public.tenants` trên NocoDB.

---

## 3. Khóa dòng tiêu đề (Protect Row 1) trước khi nhân bản cho khách thuê

Để 90% chủ shop không bao giờ lỡ tay xóa hoặc đổi tên cột tiêu đề khi dùng trên điện thoại:
1. Tạo 1 **File Google Sheets Mẫu** duy nhất chuẩn 4 tab ở trên.
2. Tại mỗi tab, bôi đen **Dòng 1 (Row 1)** -> chọn menu **Dữ liệu (Data) > Bảo vệ trang tính và dải ô (Protect sheets and ranges)**.
3. Chọn **Đặt quyền (Set permissions) > Chỉ bạn (Only you)** — chủ shop vẫn sửa giá/tồn kho từ **dòng 2 trở xuống** thoải mái nhưng không thể sửa hoặc xóa dòng tiêu đề.
4. Khi có khách thuê mới, chỉ cần bấm **Tệp (File) > Tạo bản sao (Make a copy)** rồi gửi link cho chủ shop.

---

## 4. Cho phép shop dùng sẵn file Google Sheets riêng (`sheet_mapping`)

Nếu chủ shop đã có sẵn bảng giá với tên tab/tên cột khác mẫu (ví dụ tab `Bảng Giá`, cột `Mã hàng`, `Tên hàng`, `Đơn giá`):
- Không cần bắt khách sửa lại toàn bộ file. Chỉ cần cập nhật cột `sheet_mapping` (kiểu `JSONB`) trong bảng `public.tenants` trên NocoDB:

```json
{
  "tabs": {
    "config": "Cấu Hình",
    "products": "Bảng Giá",
    "faq": "Hỏi Đáp",
    "orders": "Đơn Hàng"
  },
  "productColumns": {
    "sku": "Mã hàng",
    "name": "Tên hàng hóa",
    "variants": "Size & Màu",
    "price": "Đơn giá",
    "stock": "Kho",
    "promo": "Ưu đãi",
    "description": "Ghi chú"
  }
}
```

- **Chống sập tự động:** Hệ thống tự bỏ qua dòng tiêu đề trang trí, bỏ qua ô công thức lỗi (`#REF!`, `#N/A`), tự hiểu giá viết kiểu `250k`, `249.000đ`, `1,2tr` thành số nguyên VNĐ, và bật `continueOnFail` trên n8n để bot không bao giờ chết đứng nếu Google Sheets bị đổi nhầm quyền Share.
