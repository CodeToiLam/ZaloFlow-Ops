import { expect, type Locator, type Page } from '@playwright/test';

export const READ_PAUSE = {
  SHORT: 1400,
  MEDIUM: 2200,
  LONG: 3000,
} as const;

export async function pauseToRead(page: Page, ms: number = READ_PAUSE.MEDIUM): Promise<void> {
  await page.waitForTimeout(ms);
}

export async function navigateTab(
  page: Page,
  tabLabel: 'Tổng quan & 7 Bước' | 'Giả lập Pipeline AI' | 'Khách hàng & Token' | 'Google Sheets CRM' | 'Mã nguồn & n8n JSON'
): Promise<void> {
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('button', { name: tabLabel, exact: true }).click();
}

export async function typeSlowly(locator: Locator, text: string, delayMs: number = 35): Promise<void> {
  await locator.click();
  await locator.fill('');
  await locator.pressSequentially(text, { delay: delayMs });
}

export async function showSlowly(locator: Locator, page: Page, ms: number = READ_PAUSE.MEDIUM): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await pauseToRead(page, ms);
}

export interface SimulatorChatResponse {
  reply?: string;
  visionAnalysis?: string;
  toolInvocations?: Array<{ name: string; args: Record<string, unknown>; result: Record<string, unknown> }>;
  createdOrder?: {
    TenKhachHang?: string;
    SoDienThoai?: string;
    TongTien?: number;
    SanPhamDat?: string;
  } | null;
  escalatedInfo?: { ly_do?: string; tom_tat_hoi_thoai?: string } | null;
  error?: string;
}

export async function triggerAndAwaitSimulatorChat(
  page: Page,
  action: () => Promise<void>,
  timeoutMs: number = 60_000
): Promise<SimulatorChatResponse> {
  const responsePromise = page.waitForResponse(
    (res) => res.url().includes('/api/simulator/chat') && res.request().method() === 'POST',
    { timeout: timeoutMs }
  );
  await action();
  const res = await responsePromise;
  expect(res.status()).toBe(200);
  const data = (await res.json()) as SimulatorChatResponse;
  expect(data.error).toBeFalsy();
  return data;
}
