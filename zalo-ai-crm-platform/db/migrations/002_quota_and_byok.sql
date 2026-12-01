-- ==============================================================================
-- Migration 002: SaaS Monthly AI Quota, Top-Up Credits & Optional Per-Tenant BYOK
-- ==============================================================================

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS plan_name VARCHAR(50) DEFAULT 'BASIC_2000',
  ADD COLUMN IF NOT EXISTS monthly_ai_quota INT DEFAULT 2000,
  ADD COLUMN IF NOT EXISTS monthly_ai_used INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS topup_credits INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS quota_reset_at TIMESTAMPTZ DEFAULT date_trunc('month', NOW()) + INTERVAL '1 month',
  ADD COLUMN IF NOT EXISTS quota_alert_80_sent BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS quota_alert_100_sent BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS custom_gemini_api_key TEXT,
  ADD COLUMN IF NOT EXISTS ai_gateway_virtual_key TEXT;
