import path from 'node:path';
import { expect, test } from '@playwright/test';
import { navigateTab, pauseToRead, READ_PAUSE, showSlowly, triggerAndAwaitSimulatorChat, typeSlowly } from './helpers';

const SAMPLE_BILL_PATH = path.resolve(process.cwd(), 'e2e/fixtures/sample-vietcombank-bill.png');

test('02 - Kiểm thử tình huống thực tế: Sản phẩm mới CRM, Hết hàng, Upload Bill OCR, Tắt Bot & Lỗi -216', async ({
  page,
}) => {
  test.setTimeout(240_000);

  await page.goto('/');
  await expect(page.getByText(/\d+ tệp sẵn sàng/)).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // A. Thêm sản phẩm mới trên Google Sheets CRM -> kiểm tra AI biết ngay dữ liệu mới
  await navigateTab(page, 'Google Sheets CRM');
  await typeSlowly(page.getByLabel('Mã sản phẩm'), 'PK05', 35);
  await typeSlowly(page.getByLabel('Tên sản phẩm'), 'Mũ Lưỡi Trai Cotton', 30);
  await typeSlowly(page.getByLabel('Phân loại size màu'), 'Đen, Be / Freesize', 25);
  await typeSlowly(page.getByLabel('Giá bán'), '159000', 35);
  await typeSlowly(page.getByLabel('Tồn kho'), '25', 35);
  await typeSlowly(page.getByLabel('Khuyến mãi'), 'Mua kèm áo giảm 20k', 25);
  await typeSlowly(page.getByLabel('Mô tả ngắn sản phẩm'), 'Vải kaki cotton thoáng mát, khóa đồng', 20);
  await page.getByRole('button', { name: 'Thêm sản phẩm' }).click();
  await expect(page.getByText('Mũ Lưỡi Trai Cotton')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Sang Phòng giả lập Pipeline AI
  await navigateTab(page, 'Giả lập Pipeline AI');
  await expect(page.getByText('Phòng giả lập Webhook Zalo & AI Agent (Gemini Flash)')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.SHORT);

  const chatInput = page.getByLabel('Nội dung tin nhắn giả lập');
  const sendBtn = page.getByRole('button', { name: 'Gửi tin' });

  // Tình huống 0 (Task B): Bộ lọc Pre-AI 0-Token (Chào hỏi -> Hỏi giờ -> Cảm ơn im lặng)
  await typeSlowly(chatInput, 'Alo', 40);
  await sendBtn.click();
  await expect(page.getByText(/Node 6b · Pre-AI Rule Filter \(0 Token\)/).first()).toBeVisible();
  await expect(page.getByText(/Dạ chào anh\/chị ạ! Anh\/chị đang quan tâm mẫu nào/).first()).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  await typeSlowly(chatInput, 'Ok cảm ơn shop', 35);
  await sendBtn.click();
  await expect(page.getByText(/bỏ qua im lặng/).first()).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  await typeSlowly(chatInput, 'Shop mấy giờ đóng cửa vậy?', 30);
  await sendBtn.click();
  await expect(page.getByText(/08:30 – 21:30/).last()).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Tình huống 1: Khách hỏi sản phẩm mới thêm (AI phải gọi search_products và báo đúng giá 159.000đ)
  await typeSlowly(chatInput, 'Shop ơi bên mình có bán mũ lưỡi trai cotton không, giá bao nhiêu vậy em?', 25);
  const res1 = await triggerAndAwaitSimulatorChat(page, () => sendBtn.click());
  expect(res1.reply).toMatch(/159/);
  await showSlowly(page.getByText(/159/).last(), page, READ_PAUSE.LONG);

  // Tình huống 2: Khách hỏi sản phẩm hết hàng (JK04 - TonKho = 0)
  await typeSlowly(chatInput, 'Cho anh hỏi Áo Khoác Kaki Bomber bên mình còn hàng size L không?', 25);
  const res2 = await triggerAndAwaitSimulatorChat(page, () => sendBtn.click());
  expect(res2.reply?.toLowerCase()).toMatch(/hết|tạm hết|thứ 6|không còn/);
  await showSlowly(page.getByText(/Kaki Bomber|hết/i).last(), page, READ_PAUSE.LONG);

  // Tình huống 3: Khách tải ảnh Bill chuyển khoản thật qua <input type="file"> -> nén ảnh -> Gemini Vision OCR
  const fileInput = page.locator('input[type="file"][accept="image/*"]');
  await fileInput.setInputFiles(SAMPLE_BILL_PATH);
  await expect(page.getByText('Đã đính kèm ảnh để gửi sang Gemini Vision OCR')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  await typeSlowly(chatInput, 'Em ơi anh vừa chuyển khoản xong rồi, kiểm tra bill giúp anh nhé!', 25);
  const res3 = await triggerAndAwaitSimulatorChat(page, () => sendBtn.click());
  expect(res3.visionAnalysis).toBeTruthy();
  await expect(page.getByText('Node 7 · Gemini Vision OCR').first()).toBeVisible();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Tình huống 4: Handover (pause_bot) -> khách nhắn bot phải im lặng -> chủ shop gõ .batbot để mở lại
  const isAlreadyPaused = await page.getByText('pause_bot ĐANG BẬT (Chủ shop tiếp quản)').isVisible();
  if (!isAlreadyPaused) {
    await page.getByRole('button', { name: 'Chủ shop (is_self)' }).click();
    await typeSlowly(chatInput, 'Để chủ shop trực tiếp kiểm tra giao dịch này cho anh nhé!', 25);
    await sendBtn.click();
    await expect(page.getByText('pause_bot ĐANG BẬT (Chủ shop tiếp quản)')).toBeVisible();
    await pauseToRead(page, READ_PAUSE.SHORT);
    await page.getByRole('button', { name: 'Khách hàng', exact: true }).click();
  }

  // Khách nhắn khi đang tạm nghỉ -> Bot im lặng tuyệt đối
  await typeSlowly(chatInput, 'Alo shop kiểm tra được chưa ạ?', 25);
  await sendBtn.click();
  await expect(page.getByText(/Bot im lặng tuyệt đối/)).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Chủ shop gõ .batbot để kích hoạt lại AI
  await page.getByRole('button', { name: 'Chủ shop (is_self)' }).click();
  await typeSlowly(chatInput, '.batbot', 45);
  await sendBtn.click();
  await expect(page.getByText('Bot AI đang trực')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Tình huống 5: Tắt công tắc tổng TrangThaiBot = OFF trên Google Sheets -> Node 8 dừng bot
  await navigateTab(page, 'Google Sheets CRM');
  await page.getByRole('tab', { name: /^CauHinh/ }).click();
  await page.locator('#cfg-trang-thai').selectOption('OFF');
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  await navigateTab(page, 'Giả lập Pipeline AI');
  await page.getByRole('button', { name: 'Khách hàng', exact: true }).click();
  await typeSlowly(chatInput, 'Shop còn mở cửa không em?', 25);
  await sendBtn.click();
  await expect(page.getByText(/TrangThaiBot = OFF trên Tab CauHinh/)).toBeVisible();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Bật lại TrangThaiBot = ON
  await navigateTab(page, 'Google Sheets CRM');
  await page.getByRole('tab', { name: /^CauHinh/ }).click();
  await page.locator('#cfg-trang-thai').selectOption('ON');
  await pauseToRead(page, READ_PAUSE.SHORT);

  // Tình huống 6: Chuyển sang kênh Zalo Cá nhân (zca-js) + Bật Ép lỗi ngầm Zalo (-216)
  await navigateTab(page, 'Giả lập Pipeline AI');
  await page.locator('#sim-tenant-select').selectOption('3');
  await expect(page.getByText(/Session: shop_giadung_hn:/)).toBeVisible();
  await page.getByLabel('Ép lỗi ngầm Zalo (-216)').check();
  await pauseToRead(page, READ_PAUSE.SHORT);

  await typeSlowly(chatInput, 'Shop giao hàng về tỉnh mất mấy ngày vậy ạ?', 25);
  const res6 = await triggerAndAwaitSimulatorChat(page, () => sendBtn.click());
  expect(res6.reply).toBeTruthy();
  await expect(page.getByText(/Node 10 · Bẫy lỗi ngầm Zalo/).first()).toBeVisible();
  await expect(page.getByText(/Cảnh báo bẫy lỗi ngầm Zalo \(-216\)/).first()).toBeVisible();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Kiểm tra Tổng quan đã ghi nhận thêm log cảnh báo lỗi Zalo API mới
  await navigateTab(page, 'Tổng quan & 7 Bước');
  await showSlowly(page.getByText('Nhật ký cảnh báo gần đây (public.system_error_logs)'), page, READ_PAUSE.LONG);
});
