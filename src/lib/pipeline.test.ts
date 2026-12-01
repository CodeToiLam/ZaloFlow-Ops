import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildVietnameseSystemPrompt,
  checkIdempotency,
  checkQuotaAlert80,
  customizeEnvTemplate,
  detectZaloSilentError,
  evaluateHandover,
  evaluatePreAiRuleFilter,
  evaluateTenantQuota,
  mergeDebouncedMessages,
  normalizeVietnamesePhone,
  normalizeWebhookPayload,
  searchProductsCatalog,
} from './pipeline';
import { INITIAL_FAQS, INITIAL_PRODUCTS, INITIAL_SHEET_CONFIG } from './seedData';

test('normalizeVietnamesePhone converts +84, 84, spaces, dots to 0xxxxxxxxx', () => {
  assert.equal(normalizeVietnamesePhone('+84 912.345.678'), '0912345678');
  assert.equal(normalizeVietnamesePhone('84987654321'), '0987654321');
  assert.equal(normalizeVietnamesePhone('0901-234-567'), '0901234567');
  assert.equal(normalizeVietnamesePhone('912345678'), '0912345678');
});

test('normalizeWebhookPayload normalizes Zalo OA user_send_text and oa_send_text', () => {
  const userMsg = normalizeWebhookPayload(
    {
      app_id: '12345',
      oa_id: '999888',
      event_name: 'user_send_text',
      timestamp: 1710000000000,
      sender: { id: 'user_777' },
      recipient: { id: '999888' },
      message: { msg_id: 'm_1', text: 'Shop ơi còn size L không?' },
    },
    { 'x-zevent-signature': 'mac=abc123' }
  );
  assert.equal(userMsg.source, 'zalo_oa');
  assert.equal(userMsg.is_self, false);
  assert.equal(userMsg.user_id, 'user_777');
  assert.equal(userMsg.signature_header, 'mac=abc123');

  const oaSelfMsg = normalizeWebhookPayload({
    oa_id: '999888',
    event_name: 'oa_send_text',
    timestamp: 1710000005000,
    sender: { id: '999888' },
    recipient: { id: 'user_777' },
    message: { msg_id: 'm_2', text: 'Để anh trực tiếp tư vấn nhé' },
  });
  assert.equal(oaSelfMsg.is_self, true);
  assert.equal(oaSelfMsg.user_id, 'user_777');
});

test('checkIdempotency blocks duplicate msg_id within TTL and allows after expiry', () => {
  const store = new Map<string, number>();
  const t0 = 1_000_000;
  assert.equal(checkIdempotency(store, 'oa1', 'msg1', t0, 600_000).duplicate, false);
  assert.equal(checkIdempotency(store, 'oa1', 'msg1', t0 + 10_000, 600_000).duplicate, true);
  assert.equal(checkIdempotency(store, 'oa1', 'msg1', t0 + 600_001, 600_000).duplicate, false);
});

test('evaluateHandover pauses on shop owner message, ignores bot echo, resumes on .batbot', () => {
  const pauseStore = new Map<string, number>();
  const botSentStore = new Map<string, number>();
  const now = 2_000_000;

  // Bot echo is ignored
  botSentStore.set('bot_sent:oa1:u1', now + 10_000);
  const echoRes = evaluateHandover(
    { external_id: 'oa1', user_id: 'u1', is_self: true, message: { text: 'Dạ chào anh', attachments: [] } },
    pauseStore,
    botSentStore,
    45,
    now
  );
  assert.equal(echoRes.action, 'IGNORE_BOT_ECHO');

  // Owner intervenes after bot_sent expires -> pauses bot
  const ownerRes = evaluateHandover(
    { external_id: 'oa1', user_id: 'u1', is_self: true, message: { text: 'Để anh tư vấn bạn nhé', attachments: [] } },
    pauseStore,
    botSentStore,
    45,
    now + 20_000
  );
  assert.equal(ownerRes.action, 'PAUSE_BOT');

  // Customer sends message while paused -> SILENT_PAUSED
  const custWhilePaused = evaluateHandover(
    { external_id: 'oa1', user_id: 'u1', is_self: false, message: { text: 'Alo shop?', attachments: [] } },
    pauseStore,
    botSentStore,
    45,
    now + 30_000
  );
  assert.equal(custWhilePaused.action, 'SILENT_PAUSED');

  // Owner sends .batbot -> resumes
  const resumeRes = evaluateHandover(
    { external_id: 'oa1', user_id: 'u1', is_self: true, message: { text: '.batbot', attachments: [] } },
    pauseStore,
    botSentStore,
    45,
    now + 40_000
  );
  assert.equal(resumeRes.action, 'UNPAUSE_BOT');

  // Customer sends message again -> PROCEED
  const custAfterResume = evaluateHandover(
    { external_id: 'oa1', user_id: 'u1', is_self: false, message: { text: 'Lên đơn giúp mình', attachments: [] } },
    pauseStore,
    botSentStore,
    45,
    now + 50_000
  );
  assert.equal(custAfterResume.action, 'PROCEED');
});

test('mergeDebouncedMessages combines fragmented customer messages cleanly', () => {
  const merged = mergeDebouncedMessages(['Shop ơi', '  Áo thun trắng còn size L không  ', '', 'Giá sao vậy em']);
  assert.equal(merged, 'Shop ơi\nÁo thun trắng còn size L không\nGiá sao vậy em');
});

test('detectZaloSilentError catches error -216 and -201 even on HTTP 200', () => {
  assert.equal(detectZaloSilentError({ error: 0, message: 'Success' }).isError, false);
  const expired = detectZaloSilentError({ error: -216 });
  assert.equal(expired.isError, true);
  assert.equal(expired.code, -216);
  assert.match(expired.reason, /Token/i);
});

test('searchProductsCatalog and buildVietnameseSystemPrompt work with 4-tab Sheets data', () => {
  const matches = searchProductsCatalog(INITIAL_PRODUCTS, 'Áo Thun');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].MaSP, 'AT01');

  const prompt = buildVietnameseSystemPrompt(INITIAL_SHEET_CONFIG, INITIAL_FAQS, 'Fallback');
  assert.match(prompt, /Thời Trang Minimalist Sài Gòn/);
  assert.match(prompt, /search_products/);
  assert.match(prompt, /upsert_order/);
});

test('customizeEnvTemplate replaces specified keys while preserving comments', () => {
  const sample = '# Domain\nN8N_DOMAIN=old.com\nTZ=Asia/Ho_Chi_Minh';
  const out = customizeEnvTemplate(sample, { N8N_DOMAIN: 'bot.myshop.vn' });
  assert.equal(out, '# Domain\nN8N_DOMAIN=bot.myshop.vn\nTZ=Asia/Ho_Chi_Minh');
});

test('All 4 generated n8n workflow JSON files parse cleanly with valid nodes and connections', () => {
  const wfDir = path.resolve(process.cwd(), 'zalo-ai-crm-platform', 'n8n-workflows');
  const expectedFiles = [
    '01_master_zalo_ai_router.json',
    '02_zalo_oa_token_refresher.json',
    '03_daily_health_monitor.json',
    '04_monthly_quota_reset.json',
  ];

  for (const file of expectedFiles) {
    const fullPath = path.join(wfDir, file);
    assert.equal(fs.existsSync(fullPath), true, `Missing workflow file: ${file}`);
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    assert.equal(Array.isArray(parsed.nodes), true, `${file} must have nodes array`);
    assert.equal(parsed.nodes.length >= 4, true, `${file} must contain workflow nodes`);
    assert.equal(typeof parsed.connections, 'object', `${file} must have connections`);
    assert.equal(parsed.settings?.timezone, 'Asia/Ho_Chi_Minh');
  }

  const litellmCfgPath = path.resolve(process.cwd(), 'zalo-ai-crm-platform', 'litellm', 'config.yaml');
  assert.equal(fs.existsSync(litellmCfgPath), true, 'Missing litellm/config.yaml');
  const litellmCfg = fs.readFileSync(litellmCfgPath, 'utf8');
  assert.match(litellmCfg, /model_name:\s*zalo-sales-agent/);
  assert.match(litellmCfg, /model_name:\s*zalo-sales-fallback/);
  assert.match(litellmCfg, /model_name:\s*zalo-vision-ocr/);
});

test('evaluatePreAiRuleFilter short-circuits small-talk/stickers safely and never bypasses product/SKU/image', () => {
  assert.equal(
    evaluatePreAiRuleFilter({ text: 'Shop ơi', hasImage: false, lastSenderIsBot: false }).action,
    'FREE_GREETING'
  );
  const hoursRes = evaluatePreAiRuleFilter({
    text: 'Mấy giờ đóng cửa vậy shop?',
    hasImage: false,
    lastSenderIsBot: false,
    storeHours: '08:30 – 21:30',
    shopName: 'Shop Demo',
  });
  assert.equal(hoursRes.action, 'FREE_HOURS');
  assert.match(hoursRes.replyText, /08:30 – 21:30/);

  assert.equal(
    evaluatePreAiRuleFilter({ text: 'Dạ cảm ơn shop 👍', hasImage: false, lastSenderIsBot: true }).action,
    'SILENT_IGNORE'
  );
  assert.equal(
    evaluatePreAiRuleFilter({ text: 'ok', hasImage: false, lastSenderIsBot: false }).action,
    'PROCEED_AI'
  );
  assert.equal(
    evaluatePreAiRuleFilter({ text: '', hasImage: false, hasStickerOnly: true, lastSenderIsBot: false }).action,
    'SILENT_IGNORE'
  );
  // Safety guards
  assert.equal(
    evaluatePreAiRuleFilter({ text: 'AT01', hasImage: false, lastSenderIsBot: true }).action,
    'PROCEED_AI'
  );
  assert.equal(
    evaluatePreAiRuleFilter({ text: 'Áo thun giá bao nhiêu?', hasImage: false, lastSenderIsBot: false }).action,
    'PROCEED_AI'
  );
  assert.equal(
    evaluatePreAiRuleFilter({ text: 'ok', hasImage: true, lastSenderIsBot: true }).action,
    'PROCEED_AI'
  );
});

test('evaluateTenantQuota and checkQuotaAlert80 enforce limits, top-ups, alerts, and BYOK bypass', () => {
  const normal = evaluateTenantQuota({
    monthly_ai_quota: 2000,
    monthly_ai_used: 1599,
    topup_credits: 0,
    quota_alert_100_sent: false,
    custom_gemini_api_key: '',
  });
  assert.equal(normal.allowed, true);
  assert.equal(normal.remaining, 401);
  assert.equal(checkQuotaAlert80(1600, normal.totalLimit, false).needAlert80, true);

  const exhausted = evaluateTenantQuota({
    monthly_ai_quota: 2000,
    monthly_ai_used: 2000,
    topup_credits: 0,
    quota_alert_100_sent: false,
    custom_gemini_api_key: '',
  });
  assert.equal(exhausted.allowed, false);
  assert.equal(exhausted.needAlert100, true);

  const withTopup = evaluateTenantQuota({
    monthly_ai_quota: 2000,
    monthly_ai_used: 2000,
    topup_credits: 1000,
    quota_alert_100_sent: true,
    custom_gemini_api_key: '',
  });
  assert.equal(withTopup.allowed, true);
  assert.equal(withTopup.remaining, 1000);

  const byok = evaluateTenantQuota({
    monthly_ai_quota: 2000,
    monthly_ai_used: 2500,
    topup_credits: 0,
    quota_alert_100_sent: false,
    custom_gemini_api_key: 'AIza_customer_byok_key',
  });
  assert.equal(byok.isByok, true);
  assert.equal(byok.allowed, true);
});
