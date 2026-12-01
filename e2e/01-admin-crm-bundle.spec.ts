import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { navigateTab, pauseToRead, READ_PAUSE, showSlowly, typeSlowly } from './helpers';

test('01 - Quản trị Multi-Tenant, zca-js QR, Google Sheets CRM 4 Tab & Xuất gói ZIP', async ({ page }) => {
  test.setTimeout(150_000);

  await page.goto('/');
  await expect(page.getByText(/\d+ tệp sẵn sàng/)).toBeVisible();
  await expect(page.getByText('Đã đạt 0/7 bước')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Kiểm tra chuyển đổi giao diện Sáng / Tối từ tốn để người xem quan sát
  await page.getByRole('button', { name: 'Sáng', exact: true }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  await page.getByRole('button', { name: 'Tối', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await pauseToRead(page, READ_PAUSE.SHORT);

  // 1. Khách hàng & Token: Kiểm tra validation, thêm Shop mới, lọc kênh, gia hạn Token & QR zca-js
  await navigateTab(page, 'Khách hàng & Token');
  await expect(page.getByText('Danh sách khách hàng Multi-Tenant (public.tenants)')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  await page.getByRole('button', { name: 'Thêm Shop mới' }).click();
  await pauseToRead(page, 800);

  // Test validation khi bỏ trống
  await page.getByRole('button', { name: 'Lưu Shop vào PostgreSQL' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.SHORT);

  // Nhập đầy đủ thông tin Shop thật
  await typeSlowly(page.getByLabel('Tên Shop / Khách hàng *'), 'Cà Phê Rang Mộc Đà Lạt', 30);
  await typeSlowly(page.getByLabel('External ID (OA ID / Tenant ID) *'), '3918472610999888', 25);
  await typeSlowly(page.getByLabel('Google Sheet ID (4 Tab CRM) *'), '1SheetCafeDalatProd2026AbCdEf', 20);
  await page.getByRole('button', { name: 'Lưu Shop vào PostgreSQL' }).click();
  await expect(page.getByText('Cà Phê Rang Mộc Đà Lạt')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Test nạp thêm +1,000 lượt AI (Top-up Credits) trên bảng tenants
  const anNhienRow = page.locator('tr', { hasText: 'Mỹ Phẩm Thảo Mộc An Nhiên' });
  await expect(anNhienRow.getByText('1599/2000')).toBeVisible();
  await anNhienRow.getByRole('button', { name: '+1k' }).click();
  await expect(anNhienRow.getByText('1599/3000')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.SHORT);

  // Lọc kênh Zalo Cá nhân rồi quay lại Tất cả
  await page.getByRole('group', { name: 'Lọc theo kênh Zalo' }).getByRole('button', { name: 'Zalo Cá nhân' }).click();
  await pauseToRead(page, READ_PAUSE.SHORT);
  await page.getByRole('group', { name: 'Lọc theo kênh Zalo' }).getByRole('button', { name: 'Tất cả' }).click();
  await pauseToRead(page, READ_PAUSE.SHORT);

  // Gia hạn Token Zalo OA v4 dưới Redis Lock
  const refreshBtn = page.getByRole('button', { name: 'Chạy gia hạn ngay' });
  await refreshBtn.scrollIntoViewIfNeeded();
  await refreshBtn.click();
  await expect(page.getByText(/Gia hạn thành công toàn bộ Zalo OA/)).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Zalo Personal Gateway (zca-js): Tạo mã QR, quét QR giả lập và test hàng đợi chống khóa nick
  const qrButtons = page.getByRole('button', { name: 'Tạo mã QR đăng nhập' });
  const secondGatewayQrBtn = qrButtons.nth(1);
  await secondGatewayQrBtn.scrollIntoViewIfNeeded();
  await secondGatewayQrBtn.click();
  await expect(page.getByLabel('Mã QR đăng nhập Zalo cá nhân cho shop_noithat_dn')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  await page.getByRole('button', { name: 'Giả lập chủ shop đã quét QR' }).click();
  await expect(page.getByText('Đã kết nối').nth(1)).toBeVisible();
  await pauseToRead(page, READ_PAUSE.SHORT);

  await page.getByRole('button', { name: 'Test Reply (2–4s)' }).nth(1).click();
  await expect(page.getByText('Tin gửi/giờ: 1/40')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // 2. Google Sheets CRM: Tìm kiếm, thêm sản phẩm mới, thêm FAQ, cập nhật trạng thái đơn & copy TSV
  await navigateTab(page, 'Google Sheets CRM');
  await expect(page.getByText('Bảng điều khiển Google Sheets & Mini-CRM (4 Tab chuẩn)')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.SHORT);

  // Tìm kiếm sản phẩm trong Tab SanPham
  const searchBox = page.getByLabel('Tìm kiếm sản phẩm');
  await typeSlowly(searchBox, 'Linen', 50);
  await expect(page.getByText('Hiển thị 1 / 4 sản phẩm')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.SHORT);
  await searchBox.fill('');
  await expect(page.getByText('Hiển thị 4 / 4 sản phẩm')).toBeVisible();

  // Thêm sản phẩm mới PK05
  await typeSlowly(page.getByLabel('Mã sản phẩm'), 'PK05', 45);
  await typeSlowly(page.getByLabel('Tên sản phẩm'), 'Mũ Lưỡi Trai Cotton', 30);
  await typeSlowly(page.getByLabel('Phân loại size màu'), 'Đen, Be / Freesize', 30);
  await typeSlowly(page.getByLabel('Giá bán'), '159000', 40);
  await typeSlowly(page.getByLabel('Tồn kho'), '25', 45);
  await typeSlowly(page.getByLabel('Khuyến mãi'), 'Mua kèm áo giảm 20k', 30);
  await typeSlowly(page.getByLabel('Mô tả ngắn sản phẩm'), 'Vải kaki cotton thoáng khí, khóa đồng chỉnh size', 25);
  await page.getByRole('button', { name: 'Thêm sản phẩm' }).click();
  await expect(page.getByText('Mũ Lưỡi Trai Cotton')).toBeVisible();
  await showSlowly(page.getByText('Mũ Lưỡi Trai Cotton'), page, READ_PAUSE.MEDIUM);

  // Tab KichBan_FAQ: thêm kịch bản mới
  await page.getByRole('tab', { name: /^KichBan_FAQ/ }).click();
  await pauseToRead(page, READ_PAUSE.SHORT);
  await typeSlowly(page.getByLabel('Chủ đề FAQ'), 'Bảo hành', 40);
  await typeSlowly(page.getByLabel('Câu hỏi thường gặp'), 'Đường may bị lỗi có được đổi mới không?', 25);
  await typeSlowly(
    page.getByLabel('Câu trả lời chuẩn'),
    'Dạ shop hỗ trợ bảo hành đường may và đổi mới miễn phí trong 30 ngày ạ!',
    22
  );
  await page.getByRole('button', { name: 'Thêm', exact: true }).click();
  await expect(page.getByText('Đường may bị lỗi có được đổi mới không?')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Tab CauHinh: xem cấu hình bot
  await page.getByRole('tab', { name: /^CauHinh/ }).click();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Tab DonHang_CRM: cập nhật trạng thái đơn và thử Sao chép TSV
  await page.getByRole('tab', { name: /^DonHang_CRM/ }).click();
  await page.getByLabel('Trạng thái đơn hàng của Trần Quốc Bảo').selectOption('DA_XAC_NHAN');
  await page.getByRole('button', { name: 'Sao chép TSV tab DonHang_CRM' }).click();
  await expect(page.getByRole('button', { name: 'Đã sao chép TSV' })).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // 3. Mã nguồn & n8n JSON: cấu hình .env, sinh khóa 32-hex, xem JSON và tải gói ZIP thật
  await navigateTab(page, 'Mã nguồn & n8n JSON');
  await expect(page.getByText('Kho mã nguồn Production & 3 Workflows n8n (.json)')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.SHORT);

  await typeSlowly(page.locator('#env-n8n-domain'), 'n8n.cafedalat.vn', 35);
  await page.getByRole('button', { name: /Sinh khóa bảo mật ngẫu nhiên/ }).click();
  await expect(page.getByText(/Đã sinh khóa bảo mật cho \.env/)).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  await page.getByRole('group', { name: 'Lọc thư mục mã nguồn' }).getByRole('button', { name: 'n8n Workflows' }).click();
  await expect(page.getByRole('button', { name: /04_monthly_quota_reset\.json/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /01_master_zalo_ai_router\.json/ }).first().click();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Tải file ZIP thực tế từ API /api/bundle/download
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất trọn bộ kèm .env (.zip)' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('.zip');
  const zipPath = await download.path();
  expect(zipPath).toBeTruthy();
  if (zipPath) {
    expect(fs.statSync(zipPath).size).toBeGreaterThan(10_000);
  }
  await pauseToRead(page, READ_PAUSE.LONG);
});
