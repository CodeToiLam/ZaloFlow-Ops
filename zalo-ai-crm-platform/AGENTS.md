# AGENTS.md — AI Coding Agent Handoff & Maintenance Guide (`zalo-ai-crm-platform`)

This file is written specifically for local AI coding agents (Claude Code, Codex, Cursor, Windsurf, Gemini CLI, Aider) working on this repository. Read this file completely before modifying any SQL, workflow JSON, Docker config, or Node.js code.

---

## 1. System Architecture & File Map

Multi-tenant **Zalo AI Automation & Mini-CRM Platform** supporting both **Zalo OA OpenAPI v3** and **Zalo Personal (`zca-js`)** on a single Docker stack.

```text
zalo-ai-crm-platform/
├── AGENTS.md                                  # This agent guide & structured upgrade specs
├── README.md                                  # Human install & operations guide (Vietnamese)
├── .env.example                               # All environment variables (copy to .env)
├── docker-compose.yml                         # Production VPS stack (7 services + Caddy SSL + LiteLLM)
├── docker-compose.local-tunnel.yml            # Free local testing via Cloudflare Tunnel + LiteLLM (:4000)
├── Caddyfile                                  # Reverse proxy for n8n, NocoDB, zalo-personal-gateway
├── litellm/
│   └── config.yaml                            # Multi-provider AI router (Gemini/OpenAI/Claude/OpenRouter/DeepSeek/Groq)
├── db/init.sql                                # PostgreSQL 16 schema (5 tables + indexes + ai_gateway_virtual_key)
├── scripts/setup.sh                           # One-command Ubuntu VPS bootstrap + cron
├── scripts/backup.sh                          # Daily pg_dump + Zalo session backup (7-day retention)
├── zalo-personal-gateway/
│   ├── Dockerfile
│   ├── package.json
│   └── src/server.js                          # Express + zca-js QR login, cookie persistence, anti-ban queue
├── n8n-workflows/
│   ├── 01_master_zalo_ai_router.json          # 46-node master pipeline (Webhook -> Redis -> Vision -> AI -> CRM -> Zalo)
│   ├── 02_zalo_oa_token_refresher.json        # 13-node OAuth v4 token refresher (every 10h + Redis lock)
│   └── 03_daily_health_monitor.json           # 4-node daily health & error monitor -> Telegram Admin
├── prompts/system_prompt_vietnamese.md        # Vietnamese sales persona & tool rules
└── docs/
    ├── GOOGLE_SHEETS_TEMPLATE.md              # 4-tab Sheets CRM schema (CauHinh, SanPham, KichBan_FAQ, DonHang_CRM)
    └── DEPLOY_GUIDE.md                        # Step-by-step deploy guide + 7-step acceptance checklist
```

### PostgreSQL Tables (`db/init.sql`)
1. `public.tenants` — Multi-tenant registry (`external_id` = OA ID or personal tenant slug, `channel_type` in `('zalo_oa', 'zalo_personal')`, OA tokens, `google_sheet_id`, `ai_model`, `debounce_seconds`, `handover_pause_minutes`, `owner_telegram_chat_id`, `is_active`, `subscription_expires_at`).
2. `public.n8n_chat_histories` — LangChain Postgres memory keyed by `session_id = "{external_id}:{user_id}"`.
3. `public.orders_backup` — Durable backup of orders before/alongside Google Sheets `DonHang_CRM`.
4. `public.token_refresh_logs` — Audit history of OA OAuth v4 refreshes.
5. `public.system_error_logs` — Logs `SIGNATURE_INVALID`, Zalo silent errors (`-216`, `-201`, etc.), and runtime failures.

---

## 2. Hard Invariants (NEVER BREAK)

1. **Immediate Webhook Response:** `Webhook Zalo Inbound` MUST respond HTTP 200 immediately (`< 50ms`) before any Redis/AI work so Zalo never retries due to timeout.
2. **Unified Event Schema:** Both Zalo OA and `zalo-personal-gateway` normalize to:
   `{ source, external_id, event_name, is_self, msg_id, user_id, timestamp, message: { text, attachments } }`.
3. **Redis Key Conventions:**
   - `dedup:{external_id}:{msg_id}` (TTL `600s`) — idempotency guard.
   - `pause_bot:{external_id}:{user_id}` (TTL `handover_pause_minutes * 60`) — human handover pause.
   - `bot_sent:{external_id}:{user_id}` (TTL `10s`) — suppresses bot's own outgoing echo.
   - `queue:{external_id}:{user_id}` + `last_ts:{external_id}:{user_id}` — message debouncing batch (`3s` default).
   - `sheets_ctx:{external_id}` (TTL `300s`) — 5-minute Redis cache for Google Sheets `CauHinh` & `KichBan_FAQ`.
   - `lock:refresh_token:{external_id}` — distributed lock for OA refresh token rotation.
4. **Human Handover Safety:** Any `is_self === true` event MUST NEVER reach the AI Agent.
   - If `bot_sent` echo -> stop silently.
   - If text contains `.batbot` -> delete `pause_bot` and stop.
   - Otherwise (any owner message or `.tatbot`) -> set `pause_bot`, clear pending debounce queue, and stop.
5. **Zalo Silent Error Trap:** Zalo OA returns HTTP `200 OK` even on failures with body `{"error": -216}` (expired token) or `{"error": -201}` (48h window). Always inspect `error !== 0`, insert into `public.system_error_logs`, and alert Telegram Admin + Shop Owner.
6. **Vietnamese Phone Normalization:** Always normalize customer phone numbers (`+84`, `84`, spaces, dots, dashes) to `0xxxxxxxxx` before inserting into `orders_backup` and `DonHang_CRM`.
7. **Active Gemini Models Only:**
   - Primary: `gemini-4-hydrogen` (low latency: `thinkingLevel: LOW` when using SDK).
   - Fast backup / free-tier fallback: `gemini-3.1-flash-lite`.
   - **NEVER** use deprecated models (`gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`) or deprecated sampling params (`temperature`, `topP`, `topK`) on Gemini 4 models.
8. **No Catalog Stuffing:** Never dump all rows of `SanPham` into the system prompt; AI MUST call `search_products(keyword)` to fetch only matching SKUs.
9. **Google Sheets Auth:** Always use **Google Service Account** (never expiring OAuth2 user tokens).

---

## 3. Master n8n Workflow Node Order (`01_master_zalo_ai_router.json`)

Key anchor nodes for safe edits (verify JSON validity after any edit):
1. `Webhook Zalo Inbound` (`node-webhook-inbound`)
2. `Normalize Zalo OA & Personal` (`node-normalize-payload`)
3. `Postgres Load Tenant` (`node-load-tenant`)
4. `Verify Tenant & X-ZEvent-Signature` (`node-verify-signature`) -> `IF Signature & Tenant Valid` (`node-if-valid-sig`)
5. `Redis Check Dedup msg_id` (`node-redis-dedup-get`) -> `IF Not Duplicate` (`node-if-not-dup`) -> `Redis Set Dedup TTL 600s` (`node-redis-dedup-set`)
6. `IF Shop Owner Sent (is_self)` (`node-if-is-self`):
   - True branch: `Redis Check bot_sent Echo` -> `IF Real Owner (Not Bot Echo)` -> `IF Owner Typed .batbot` -> `Redis Delete pause_bot` OR `Redis Set pause_bot (Handover)`
   - False branch: `Redis Check pause_bot` -> `IF Bot Not Paused`
7. Debouncer: `Redis Push Debounce Queue` -> `Redis Set last_ts` -> `Wait Debounce Window (3s)` -> `Redis Get Latest last_ts` -> `IF Latest Message In Burst` -> `Redis Read Queue Batch` -> `Redis Clear Queue` -> `Merge Debounced Text & Attachments` (`node-merge-batch-text`)
8. Sheets Context (5-min Redis Cache): `Redis Get Sheets Cache (5m)` -> `IF Sheets Cache Hit` -> (Miss: `Google Sheets Read CauHinh` -> `Google Sheets Read KichBan_FAQ` -> `Pack Sheets Cache Payload` -> `Redis Set Sheets Cache (300s)`) -> `Build Dynamic Vietnamese System Prompt` -> `IF TrangThaiBot == ON` (`node-if-bot-on`)
9. Zero-Cost Rule Filter (`< 5ms`, 0 tokens): `Zero-Cost Rule Filter (0đ)` (`node-zero-cost-rule-filter`) -> `IF Zero-Cost Reply Matched` (True -> `Prepare Outbound Reply`; False -> `IF Pass To AI (Not Silent Ignore)`)
10. Vision OCR & AI Agent: `IF Has Image Attachment` (`node-if-has-image`) -> (`Download Customer Image` -> `Gemini 4 Flash Vision OCR Bill`) -> `Append Vision Analysis To Message` -> `AI Sales Agent (Gemini 4 Flash)` (`node-ai-agent`) + `Google Gemini 4 Flash` (`modelName: "models/gemini-4-hydrogen"`) + `Postgres Chat Memory` (`contextWindowLength: 6`) + 3 tools (`Tool: search_products`, `Tool: upsert_order`, `Tool: escalate_to_human`)
11. Outbound & Trap: `Prepare Outbound Reply` -> `Redis Set bot_sent (TTL 10s)` -> `IF Channel == zalo_oa` -> `Send Zalo OA OpenAPI v3` / `Send Zalo Personal Gateway` -> `IF Zalo Silent Error (error !== 0)` -> `Postgres Log Zalo API Error` + `Telegram Alert Admin & Owner`.

---

## 4. Planned Upgrade Specs (Ready for Local AI Agent Execution)

When the user asks to implement SaaS cost controls & billing tiers, implement these two tasks cleanly in order:

### Task A — SaaS Monthly AI Quota, Top-Up Credits & Optional Per-Tenant BYOK Key

**Goal:** Support tiered monthly AI message quotas (`Gói Cơ bản: 2,000`, `Gói Shop Đông Khách: 6,000`), top-up credits (`+1,000`), automatic Telegram alerts at 80% / 100%, monthly reset, and optional customer-supplied Gemini API key (`BYOK`) that bypasses quota limits.

1. **Database Migration (`db/init.sql` + create `db/migrations/002_quota_and_byok.sql`):**
   Add columns to `public.tenants`:
   ```sql
   ALTER TABLE public.tenants
     ADD COLUMN IF NOT EXISTS plan_name VARCHAR(50) DEFAULT 'BASIC_2000',
     ADD COLUMN IF NOT EXISTS monthly_ai_quota INT DEFAULT 2000,
     ADD COLUMN IF NOT EXISTS monthly_ai_used INT DEFAULT 0,
     ADD COLUMN IF NOT EXISTS topup_credits INT DEFAULT 0,
     ADD COLUMN IF NOT EXISTS quota_reset_at TIMESTAMPTZ DEFAULT date_trunc('month', NOW()) + INTERVAL '1 month',
     ADD COLUMN IF NOT EXISTS quota_alert_80_sent BOOLEAN DEFAULT FALSE,
     ADD COLUMN IF NOT EXISTS quota_alert_100_sent BOOLEAN DEFAULT FALSE,
     ADD COLUMN IF NOT EXISTS custom_gemini_api_key TEXT;
   ```
2. **Multi-Provider AI Gateway (`.env.example` + `litellm/config.yaml` — ALREADY INCLUDED):**
   - `litellm` runs on internal URL `http://litellm:4000/v1` with `LITELLM_MASTER_KEY` and Redis-backed cooldown (`cooldown_time: 60s`).
   - Exposes `zalo-sales-agent` (Gemini + OpenAI + Claude + OpenRouter pool with fallback to `zalo-sales-fallback`: DeepSeek + Groq) and `zalo-vision-ocr` (Vision-only pool).
   - To switch n8n from direct Gemini to multi-provider routing, swap `node-gemini-llm` to `@n8n/n8n-nodes-langchain.lmChatOpenAi` pointed at `http://litellm:4000/v1` with model `zalo-sales-agent` (and optional per-tenant `tenant.ai_gateway_virtual_key` header).
3. **n8n Quota Gate (`01_master_zalo_ai_router.json`):**
   - **Insertion point:** Directly after `IF TrangThaiBot == ON` (`node-if-bot-on` True branch), BEFORE `AI Sales Agent`.
   - **Logic:**
     - If `tenant.custom_gemini_api_key` is non-empty -> **BYOK mode**: bypass quota limit and route Gemini requests using `tenant.custom_gemini_api_key`.
     - Else compute `remaining = (tenant.monthly_ai_quota + tenant.topup_credits) - tenant.monthly_ai_used`.
     - If `remaining <= 0`:
       - Do NOT call Gemini.
       - If `!tenant.quota_alert_100_sent`, set `quota_alert_100_sent = TRUE` and notify `owner_telegram_chat_id` + `ADMIN_TELEGRAM_CHAT_ID` to top up (`+1,000` tin) or attach a BYOK key.
       - Send a polite fallback reply to customer from `CauHinh` (e.g. `"Dạ shop đã nhận tin nhắn, nhân viên sẽ phản hồi anh/chị trong ít phút ạ!"`) and stop.
     - After successful AI Agent reply (non-BYOK):
       - Atomically increment: `UPDATE public.tenants SET monthly_ai_used = monthly_ai_used + 1 WHERE id = $1 RETURNING monthly_ai_used, monthly_ai_quota, topup_credits, quota_alert_80_sent;`.
       - If usage reaches `>= 80%` and `!quota_alert_80_sent`, mark `quota_alert_80_sent = TRUE` and notify `owner_telegram_chat_id`.
4. **Monthly Quota Reset Cron (`n8n-workflows/04_monthly_quota_reset.json`):**
   - Schedule Trigger: `0 0 1 * *` (00:00 on day 1 of every month, `Asia/Ho_Chi_Minh`).
   - Query: Reset `monthly_ai_used = 0`, `quota_alert_80_sent = FALSE`, `quota_alert_100_sent = FALSE`, `quota_reset_at = date_trunc('month', NOW()) + INTERVAL '1 month'` for active tenants with `subscription_expires_at > NOW()`.

---

### Task B — Zero-Cost Rule-Based Pre-AI Filter (IMPLEMENTED)

Already implemented in BOTH the Web Simulator (`src/lib/pipeline.ts` `matchZeroCostRule` + `PipelineSimulator.tsx`) AND the n8n workflow (`01_master_zalo_ai_router.json` `Zero-Cost Rule Filter (0đ)` + `IF Zero-Cost Reply Matched` + `IF Pass To AI`), paired with:
- **Adaptive Smart Debounce:** `3s` default window (`0s` instant flush in simulator for complete sentences >= 45 chars, phone/order messages, or images).
- **Redis 5-Minute Google Sheets Cache (`sheets_ctx:{external_id}`):** Eliminates 400–800ms per-message Sheets API roundtrips.
- **LiteLLM `latency-based-routing` + Redis Cache (`ttl: 300`):** Routes to the fastest healthy provider/key and serves repeated Q&A from Redis in `< 15ms`.
- **6-Turn Context Window Pruning:** `Postgres Chat Memory` (`contextWindowLength: 6`) + Server Pre-RAG 1-pass product injection.

---

## 5. Verification Commands

Run these checks after every edit before committing or deploying:

```bash
# 1. Validate shell scripts
bash -n scripts/setup.sh
bash -n scripts/backup.sh

# 2. Validate Zalo Personal Gateway JS syntax
node --check zalo-personal-gateway/src/server.js

# 3. Validate all n8n workflow JSON files & connections
node -e '
const fs = require("fs");
for (const file of fs.readdirSync("n8n-workflows").filter(f => f.endsWith(".json"))) {
  const wf = JSON.parse(fs.readFileSync("n8n-workflows/" + file, "utf8"));
  if (!Array.isArray(wf.nodes) || !wf.connections) throw new Error("Invalid workflow: " + file);
  console.log("OK:", file, "nodes=" + wf.nodes.length);
}
'

# 4. Ensure no deprecated Gemini models remain
grep -rnE "gemini-2\.5|gemini-2\.0|gemini-1\.5" db n8n-workflows zalo-personal-gateway || echo "MODELS_CLEAN"

# 5. Validate Docker Compose files (if Docker is installed locally)
docker compose -f docker-compose.yml config >/dev/null
docker compose -f docker-compose.local-tunnel.yml config >/dev/null
```
