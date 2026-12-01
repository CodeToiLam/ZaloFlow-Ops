-- ==============================================================================
-- ZALO AI AUTOMATION & MULTI-TENANT MINI-CRM PLATFORM
-- Database Schema Initialization (PostgreSQL 16)
-- ==============================================================================

-- Tạo schema riêng cho n8n để tách biệt hoàn toàn với dữ liệu nghiệp vụ
CREATE SCHEMA IF NOT EXISTS n8n;

-- 1. Bảng quản lý danh sách Shop / Khách hàng thuê Bot (Multi-tenant)
CREATE TABLE IF NOT EXISTS public.tenants (
    id SERIAL PRIMARY KEY,
    shop_name VARCHAR(255) NOT NULL,
    channel_type VARCHAR(20) NOT NULL CHECK (channel_type IN ('zalo_oa', 'zalo_personal')),
    external_id VARCHAR(100) UNIQUE NOT NULL, -- Zalo OA ID hoặc Tenant ID của Zalo Cá nhân

    -- Thông tin xác thực Zalo OA (để trống nếu là zalo_personal)
    oa_app_id VARCHAR(100),
    oa_secret_key TEXT,
    oa_webhook_secret TEXT,
    access_token TEXT,
    refresh_token TEXT,
    token_expires_at TIMESTAMPTZ,

    -- Cấu hình Google Sheets & AI (dùng 'zalo-sales-agent' nếu đi qua LiteLLM Proxy đa nhà cung cấp)
    google_sheet_id VARCHAR(255) NOT NULL,
    sheet_mapping JSONB DEFAULT '{"tabs":{"config":"CauHinh","products":"SanPham","faq":"KichBan_FAQ","orders":"DonHang_CRM"},"productColumns":{"sku":"MaSP","name":"TenSanPham","variants":"PhanLoai_Size_Mau","price":"GiaBan","stock":"TonKho","promo":"KhuyenMai","description":"MoTaNgan"}}'::jsonb,
    sheet_last_sync_error TEXT,
    ai_model VARCHAR(50) DEFAULT 'gemini-4-hydrogen',
    ai_gateway_virtual_key TEXT,
    base_system_prompt TEXT,
    debounce_seconds INT DEFAULT 3,
    handover_pause_minutes INT DEFAULT 45,

    -- Thông báo cho chủ shop
    owner_telegram_chat_id VARCHAR(100),

    -- Quản lý gói thuê, Quota AI SaaS, Top-up & BYOK
    plan_name VARCHAR(50) DEFAULT 'BASIC_2000',
    monthly_ai_quota INT DEFAULT 2000,
    monthly_ai_used INT DEFAULT 0,
    topup_credits INT DEFAULT 0,
    quota_reset_at TIMESTAMPTZ DEFAULT date_trunc('month', NOW()) + INTERVAL '1 month',
    quota_alert_80_sent BOOLEAN DEFAULT FALSE,
    quota_alert_100_sent BOOLEAN DEFAULT FALSE,
    custom_gemini_api_key TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    subscription_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenants_external_id ON public.tenants(external_id);
CREATE INDEX IF NOT EXISTS idx_tenants_active_channel ON public.tenants(channel_type, is_active);

-- 2. Bảng lịch sử gia hạn Token (Chống mất dấu Refresh Token khi có sự cố)
CREATE TABLE IF NOT EXISTS public.token_refresh_logs (
    id BIGSERIAL PRIMARY KEY,
    tenant_id INT REFERENCES public.tenants(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL CHECK (status IN ('SUCCESS', 'FAILED')),
    old_refresh_token_prefix VARCHAR(20),
    new_expires_at TIMESTAMPTZ,
    raw_response JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_token_logs_tenant_created ON public.token_refresh_logs(tenant_id, created_at DESC);

-- 3. Bảng lưu trữ đơn hàng dự phòng (Phòng khi Google Sheets lỗi quyền hoặc đạt giới hạn)
CREATE TABLE IF NOT EXISTS public.orders_backup (
    id BIGSERIAL PRIMARY KEY,
    tenant_id INT REFERENCES public.tenants(id) ON DELETE CASCADE,
    zalo_user_id VARCHAR(100) NOT NULL,
    customer_name VARCHAR(255),
    phone VARCHAR(30),
    address TEXT,
    items_summary TEXT,
    total_amount NUMERIC(15, 2) DEFAULT 0,
    status VARCHAR(50) DEFAULT 'MOI_CHOT',
    synced_to_sheet BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_user ON public.orders_backup(tenant_id, zalo_user_id);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders_backup(created_at DESC);

-- 4. Bảng ghi nhận lỗi hệ thống để báo cáo sáng 8h
CREATE TABLE IF NOT EXISTS public.system_error_logs (
    id BIGSERIAL PRIMARY KEY,
    tenant_id INT REFERENCES public.tenants(id) ON DELETE SET NULL,
    error_source VARCHAR(50), -- 'ZALO_SEND', 'TOKEN_REFRESH', 'AI_AGENT', 'GOOGLE_SHEETS', 'SIGNATURE_INVALID'
    error_code VARCHAR(50),
    error_message TEXT,
    payload JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_error_logs_created_at ON public.system_error_logs(created_at DESC);

-- 5. Bảng lưu lịch sử hội thoại bền vững cho LangChain Postgres Chat Memory
CREATE TABLE IF NOT EXISTS public.n8n_chat_histories (
    id BIGSERIAL PRIMARY KEY,
    session_id VARCHAR(255) NOT NULL, -- Định dạng: {external_id}:{user_id}
    message JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_histories_session ON public.n8n_chat_histories(session_id, id DESC);

-- Trigger tự động cập nhật updated_at cho tenants và orders_backup
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
   NEW.updated_at = NOW();
   RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_tenants_modtime ON public.tenants;
CREATE TRIGGER update_tenants_modtime
BEFORE UPDATE ON public.tenants
FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();

DROP TRIGGER IF EXISTS update_orders_modtime ON public.orders_backup;
CREATE TRIGGER update_orders_modtime
BEFORE UPDATE ON public.orders_backup
FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
