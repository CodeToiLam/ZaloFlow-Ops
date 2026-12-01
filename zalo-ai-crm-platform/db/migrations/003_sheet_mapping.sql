-- ==============================================================================
-- Migration 003: Resilient Google Sheets Mapping & Sync Error Tracking
-- ==============================================================================

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS sheet_mapping JSONB DEFAULT '{"tabs":{"config":"CauHinh","products":"SanPham","faq":"KichBan_FAQ","orders":"DonHang_CRM"},"productColumns":{"sku":"MaSP","name":"TenSanPham","variants":"PhanLoai_Size_Mau","price":"GiaBan","stock":"TonKho","promo":"KhuyenMai","description":"MoTaNgan"}}'::jsonb,
  ADD COLUMN IF NOT EXISTS sheet_last_sync_error TEXT;
