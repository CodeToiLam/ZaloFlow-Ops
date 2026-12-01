import { expect, test } from '@playwright/test';
import { navigateTab, pauseToRead, READ_PAUSE, showSlowly, triggerAndAwaitSimulatorChat } from './helpers';

test('03 - Nghiệm thu trọn bộ 7 bước chuẩn Production & xác nhận đơn hàng CRM', async ({ page }) => {
  test.setTimeout(240_000);

  await page.goto('/');
  await expect(page.getByText(/\d+ tệp sẵn sàng/)).toBeVisible();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Vào Phòng giả lập Pipeline AI
  await navigateTab(page, 'Giả lập Pipeline AI');
  await expect(page.getByText('Kịch bản kiểm thử nhanh (7 bước nghiệm thu):')).toBeVisible();
  await pauseToRead(page, READ_PAUSE.SHORT);

  const step1Btn = page.getByRole('button', { name: /1\. Webhook 200 & Dedup/ });
  const step2Btn = page.getByRole('button', { name: /2\. Verify SHA-256/ });
  const step3Btn = page.getByRole('button', { name: /3\. Debounce 3 câu \(3s\)/ });
  const step4Btn = page.getByRole('button', { name: /4\. OCR Ảnh Bill CK/ });
  const step5Btn = page.getByRole('button', { name: /5\. Handover & \.batbot/ });
  const step6Btn = page.getByRole('button', { name: /6\. Chốt đơn Sheets CRM/ });
  const step7Btn = page.getByRole('button', { name: /7\. Bẫy lỗi -216 Telegram/ });

  // Bước 1: Webhook HTTP 200 tức thì & Redis Dedup
  await step1Btn.click();
  await expect(page.getByText(/Đạt bước 1:/)).toBeVisible();
  await expect(step2Btn).toBeEnabled();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Bước 2: Verify X-ZEvent-Signature SHA-256
  const verifySigPromise = page.waitForResponse(
    (res) => res.url().includes('/api/simulator/verify-signature') && res.status() === 200
  );
  await step2Btn.click();
  await verifySigPromise;
  await expect(page.getByText(/Đạt bước 2:/)).toBeVisible();
  await expect(step3Btn).toBeEnabled();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Bước 3: Debounce 3 câu liên tiếp trong 3 giây -> gộp 1 lần gọi Gemini AI
  const step3Data = await triggerAndAwaitSimulatorChat(page, () => step3Btn.click());
  expect(step3Data.reply && step3Data.reply.trim().length).toBeGreaterThan(5);
  await expect(step4Btn).toBeEnabled();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Bước 4: OCR Ảnh Bill chuyển khoản Vietcombank mẫu (Gemini Vision + escalate_to_human)
  const step4Data = await triggerAndAwaitSimulatorChat(page, () => step4Btn.click());
  expect(step4Data.visionAnalysis).toBeTruthy();
  await expect(page.getByText('Node 7 · Gemini Vision OCR').first()).toBeVisible();
  await expect(step5Btn).toBeEnabled();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Bước 5: Human Handover (chủ shop nhắn trực tiếp -> bot im lặng -> .batbot mở lại)
  await step5Btn.click();
  await expect(page.getByText(/Đạt bước 5:/)).toBeVisible();
  await expect(step6Btn).toBeEnabled();
  await pauseToRead(page, READ_PAUSE.MEDIUM);

  // Bước 6: Chốt đơn tự động (chuẩn hóa +84 -> 0, ghi Postgres Backup & DonHang_CRM)
  const step6Data = await triggerAndAwaitSimulatorChat(page, () => step6Btn.click());
  expect(step6Data.createdOrder?.SoDienThoai).toBe('0912345678');
  await expect(step7Btn).toBeEnabled();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Bước 7: Bẫy lỗi ngầm Zalo HTTP 200 (error -216) & cảnh báo Telegram
  await step7Btn.click();
  await expect(page.getByText(/Đạt bước 7:/)).toBeVisible();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Kiểm tra đơn hàng vừa chốt trên Tab DonHang_CRM
  await navigateTab(page, 'Google Sheets CRM');
  await page.getByRole('tab', { name: /^DonHang_CRM/ }).click();
  await expect(page.getByText('Nguyễn Hoàng Nam')).toBeVisible();
  await expect(page.getByText('0912345678').first()).toBeVisible();
  await pauseToRead(page, READ_PAUSE.LONG);

  // Quay lại Tổng quan & 7 Bước -> cuộn chậm cho người xem đọc cả 7 bước Đã nghiệm thu
  await navigateTab(page, 'Tổng quan & 7 Bước');
  const checklistHeader = page.getByText('Đã đạt 7/7 bước');
  await expect(checklistHeader).toBeVisible();
  await expect(page.getByText('Đạt chuẩn bàn giao')).toBeVisible();
  await showSlowly(checklistHeader, page, READ_PAUSE.MEDIUM);

  await showSlowly(page.getByText('04').first(), page, READ_PAUSE.MEDIUM);
  await showSlowly(page.getByText('07').first(), page, READ_PAUSE.LONG);
});
