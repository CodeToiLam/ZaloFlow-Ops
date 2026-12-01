export type ChannelType = 'zalo_oa' | 'zalo_personal';

export interface Tenant {
  id: number;
  shop_name: string;
  channel_type: ChannelType;
  external_id: string;
  oa_app_id: string;
  oa_secret_key: string;
  oa_webhook_secret: string;
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
  google_sheet_id: string;
  ai_model: string;
  debounce_seconds: number;
  handover_pause_minutes: number;
  owner_telegram_chat_id: string;
  plan_name?: string;
  monthly_ai_quota?: number;
  monthly_ai_used?: number;
  topup_credits?: number;
  quota_alert_80_sent?: boolean;
  quota_alert_100_sent?: boolean;
  custom_gemini_api_key?: string;
  ai_gateway_virtual_key?: string;
  is_active: boolean;
  subscription_expires_at: string;
}

export interface TokenRefreshLog {
  id: number;
  tenant_id: number;
  shop_name: string;
  status: 'SUCCESS' | 'FAILED';
  old_refresh_token_prefix: string;
  new_expires_at: string | null;
  detail: string;
  created_at: string;
}

export interface SystemErrorLog {
  id: number;
  tenant_id: number | null;
  shop_name: string;
  error_source: 'ZALO_SEND' | 'TOKEN_REFRESH' | 'AI_AGENT' | 'GOOGLE_SHEETS' | 'SIGNATURE_INVALID';
  error_code: string;
  error_message: string;
  created_at: string;
}

export interface SheetConfig {
  TenShop: string;
  TrangThaiBot: 'ON' | 'OFF';
  PhongCachXungHo: string;
  GioLamViec: string;
  ThongTinChuyenKhoan: string;
  GhiChuThem: string;
}

export interface ProductRow {
  MaSP: string;
  TenSanPham: string;
  PhanLoai_Size_Mau: string;
  GiaBan: number;
  TonKho: number;
  KhuyenMai: string;
  MoTaNgan: string;
}

export interface FaqRow {
  id: string;
  ChuDe: string;
  CauHoiThuongGap: string;
  CauTraLoiChuan: string;
}

export interface OrderRow {
  id: number;
  ThoiGian: string;
  Zalo_User_ID: string;
  TenKhachHang: string;
  SoDienThoai: string;
  DiaChi: string;
  SanPhamDat: string;
  TongTien: number;
  TrangThaiDon: 'MOI_CHOT' | 'DA_XAC_NHAN' | 'DANG_GIAO' | 'HOAN_THANH';
  GhiChu: string;
  synced_to_sheet: boolean;
}

export interface UnifiedZaloEvent {
  source: ChannelType;
  external_id: string;
  event_name: string;
  is_self: boolean;
  msg_id: string;
  user_id: string;
  timestamp: number;
  app_id: string;
  signature_header: string;
  raw_body: string;
  message: {
    text: string;
    attachments: Array<{ type: string; url?: string }>;
  };
}

export interface PipelineTraceStep {
  id: string;
  node: string;
  status: 'pass' | 'blocked' | 'warn' | 'error';
  latencyMs: number;
  summary: string;
  detail?: string;
}

export interface ToolInvocationRecord {
  name: 'search_products' | 'upsert_order' | 'escalate_to_human';
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  sender: 'customer' | 'bot' | 'owner' | 'system';
  text: string;
  imagePreview?: string;
  timestamp: string;
  toolCalls?: ToolInvocationRecord[];
  errorBanner?: string;
}

export interface BundleFile {
  path: string;
  name: string;
  category: 'Infrastructure' | 'Database' | 'Zalo Gateway' | 'n8n Workflows' | 'Prompts & Docs';
  language: string;
  content: string;
  lines: number;
  bytes: number;
}

export interface ChecklistStep {
  id: number;
  code: string;
  title: string;
  target: string;
  expected: string;
  passed: boolean;
  lastRunNote?: string;
}

export interface GatewaySessionState {
  tenantId: string;
  shopName: string;
  status: 'CONNECTED' | 'WAITING_QR' | 'DISCONNECTED';
  connectedAt: string | null;
  queueLength: number;
  sentThisHour: number;
  lastDelayMs: number;
  allowGroup: boolean;
}
