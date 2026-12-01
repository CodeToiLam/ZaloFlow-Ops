import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  ChannelType,
  GatewaySessionState,
  Tenant,
  TokenRefreshLog,
} from '../lib/types';

interface TenantsVaultProps {
  tenants: Tenant[];
  tokenLogs: TokenRefreshLog[];
  gatewaySessions: GatewaySessionState[];
  onAddTenant: (tenant: Omit<Tenant, 'id'>) => void;
  onToggleTenantActive: (id: number) => void;
  onTopupQuota?: (id: number, credits?: number) => void;
  onRefreshAllTokens: () => void;
  onGenerateQr: (tenantId: string) => void;
  onConfirmQrScan: (tenantId: string) => void;
  onTestGatewaySend: (tenantId: string, isBroadcast: boolean) => void;
}

function DeterministicQrSvg({ seed }: { seed: string }) {
  const size = 21;
  const cells: Array<{ x: number; y: number }> = [];
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const isFinder = (x: number, y: number) => {
    const inBox = (bx: number, by: number) => x >= bx && x < bx + 7 && y >= by && y < by + 7;
    if (!inBox(0, 0) && !inBox(size - 7, 0) && !inBox(0, size - 7)) return null;
    const lx = x >= size - 7 ? x - (size - 7) : x;
    const ly = y >= size - 7 ? y - (size - 7) : y;
    const border = lx === 0 || lx === 6 || ly === 0 || ly === 6;
    const core = lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4;
    return border || core;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const finder = isFinder(x, y);
      if (finder !== null) {
        if (finder) cells.push({ x, y });
        continue;
      }
      const v = Math.abs(Math.imul(hash ^ (x * 31 + y * 97), 2654435761)) % 10;
      if (v < 5) cells.push({ x, y });
    }
  }

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-36 h-36 bg-white p-2 border border-slate-200 dark:border-slate-700 rounded-lg"
      role="img"
      aria-label={`Mã QR đăng nhập Zalo cá nhân cho ${seed}`}
    >
      {cells.map((c, idx) => (
        <rect key={idx} x={c.x} y={c.y} width={1} height={1} fill="#0F172A" />
      ))}
    </svg>
  );
}

export default function TenantsVault({
  tenants,
  tokenLogs,
  gatewaySessions,
  onAddTenant,
  onToggleTenantActive,
  onTopupQuota,
  onRefreshAllTokens,
  onGenerateQr,
  onConfirmQrScan,
  onTestGatewaySend,
}: TenantsVaultProps) {
  const [channelFilter, setChannelFilter] = useState<'all' | ChannelType>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lockMessage, setLockMessage] = useState('');

  const [shopName, setShopName] = useState('');
  const [channelType, setChannelType] = useState<ChannelType>('zalo_oa');
  const [externalId, setExternalId] = useState('');
  const [oaAppId, setOaAppId] = useState('');
  const [googleSheetId, setGoogleSheetId] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [formError, setFormError] = useState('');

  const filteredTenants = tenants.filter((t) =>
    channelFilter === 'all' ? true : t.channel_type === channelFilter
  );

  const handleSubmitTenant = (e: FormEvent) => {
    e.preventDefault();
    if (!shopName.trim() || !externalId.trim() || !googleSheetId.trim()) {
      setFormError('Vui lòng nhập đủ Tên Shop, External ID (OA ID / Tenant ID) và Google Sheet ID.');
      return;
    }
    if (tenants.some((t) => t.external_id === externalId.trim())) {
      setFormError('External ID này đã tồn tại trong bảng public.tenants.');
      return;
    }
    setFormError('');
    onAddTenant({
      shop_name: shopName.trim(),
      channel_type: channelType,
      external_id: externalId.trim(),
      oa_app_id: channelType === 'zalo_oa' ? oaAppId.trim() || '429183746500000001' : '',
      oa_secret_key: channelType === 'zalo_oa' ? 'oa_secret_new_tenant' : '',
      oa_webhook_secret: channelType === 'zalo_oa' ? 'wh_secret_new_tenant' : '',
      access_token: channelType === 'zalo_oa' ? 'oa_acc_initial_token_valid' : '',
      refresh_token: channelType === 'zalo_oa' ? 'oa_ref_initial_token_valid' : '',
      token_expires_at: channelType === 'zalo_oa' ? '2026-12-01T23:59:00+07:00' : '',
      google_sheet_id: googleSheetId.trim(),
      ai_model: 'gemini-4-hydrogen',
      debounce_seconds: 3,
      handover_pause_minutes: 45,
      owner_telegram_chat_id: telegramChatId.trim() || '-1002198379999',
      plan_name: 'BASIC_2000',
      monthly_ai_quota: 2000,
      monthly_ai_used: 0,
      topup_credits: 0,
      quota_alert_80_sent: false,
      quota_alert_100_sent: false,
      custom_gemini_api_key: '',
      is_active: true,
      subscription_expires_at: '2027-06-01T00:00:00+07:00',
    });
    setShopName('');
    setExternalId('');
    setOaAppId('');
    setGoogleSheetId('');
    setTelegramChatId('');
    setShowAddForm(false);
  };

  const handleTriggerTokenRefresh = () => {
    setRefreshing(true);
    setLockMessage('Đã chiếm khóa Redis SET lock:zalo_token_refresh 1 EX 180 NX — đang gọi OAuth v4...');
    setTimeout(() => {
      onRefreshAllTokens();
      setRefreshing(false);
      setLockMessage('Gia hạn thành công toàn bộ Zalo OA đang hoạt động và đã giải phóng khóa Redis.');
    }, 650);
  };

  return (
    <div className="space-y-8">
      {/* Section 1: Multi-tenant Table */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Danh sách khách hàng Multi-Tenant (public.tenants)
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              1 Master Workflow n8n tự động định tuyến tin nhắn theo external_id và tra cứu cấu hình từ PostgreSQL.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
              role="group"
              aria-label="Lọc theo kênh Zalo"
            >
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'zalo_oa', label: 'Zalo OA' },
                  { id: 'zalo_personal', label: 'Zalo Cá nhân' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChannelFilter(opt.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    channelFilter === opt.id
                      ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0068FF] rounded-lg hover:bg-[#0056D6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showAddForm ? 'Đóng biểu mẫu' : 'Thêm Shop mới'}
            </button>
          </div>
        </div>

        {/* Add Tenant Inline Form */}
        {showAddForm && (
          <form
            onSubmit={handleSubmitTenant}
            className="px-6 py-5 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="tenant-shop-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Tên Shop / Khách hàng *
                </label>
                <input
                  id="tenant-shop-name"
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="VD: Cà Phê Rang Mộc Đà Lạt"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="tenant-channel"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Kênh kết nối *
                </label>
                <select
                  id="tenant-channel"
                  value={channelType}
                  onChange={(e) => setChannelType(e.target.value as ChannelType)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                >
                  <option value="zalo_oa">Hướng A — Zalo OA (OpenAPI v3)</option>
                  <option value="zalo_personal">Hướng B — Zalo Cá nhân (zca-js)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="tenant-external-id"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  External ID (OA ID / Tenant ID) *
                </label>
                <input
                  id="tenant-external-id"
                  type="text"
                  value={externalId}
                  onChange={(e) => setExternalId(e.target.value)}
                  placeholder={channelType === 'zalo_oa' ? '3918472610999999' : 'shop_caphe_dl'}
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="tenant-sheet-id"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Google Sheet ID (4 Tab CRM) *
                </label>
                <input
                  id="tenant-sheet-id"
                  type="text"
                  value={googleSheetId}
                  onChange={(e) => setGoogleSheetId(e.target.value)}
                  placeholder="1BxiMVs0XRA5nFMdKvBdBZjgm..."
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>

              {channelType === 'zalo_oa' && (
                <div>
                  <label
                    htmlFor="tenant-app-id"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Zalo OA App ID
                  </label>
                  <input
                    id="tenant-app-id"
                    type="text"
                    value={oaAppId}
                    onChange={(e) => setOaAppId(e.target.value)}
                    placeholder="429183746501928374"
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="tenant-telegram"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Telegram Chat ID chủ shop
                </label>
                <input
                  id="tenant-telegram"
                  type="text"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                  placeholder="-1002198374651"
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>
            </div>

            {formError && (
              <p className="text-xs font-medium text-[#DC2626] dark:text-red-400" role="alert">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddForm(false);
                  setFormError('');
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-[#0068FF] rounded-lg hover:bg-[#0056D6] cursor-pointer"
              >
                Lưu Shop vào PostgreSQL
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-6">ID</th>
                <th className="py-3 px-4">Tên Shop</th>
                <th className="py-3 px-4">Kênh</th>
                <th className="py-3 px-4">External ID</th>
                <th className="py-3 px-4">Debounce / Handover</th>
                <th className="py-3 px-4">Quota AI tháng</th>
                <th className="py-3 px-4">Hạn Token OA</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-6 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {filteredTenants.map((tenant) => {
                const quotaTotal = (tenant.monthly_ai_quota ?? 2000) + (tenant.topup_credits ?? 0);
                const quotaUsed = tenant.monthly_ai_used ?? 0;
                const hasByok = Boolean(tenant.custom_gemini_api_key?.trim());
                return (
                <tr key={tenant.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-6 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    #{tenant.id}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{tenant.shop_name}</div>
                    <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500 truncate max-w-[220px]">
                      Sheet: {tenant.google_sheet_id}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {tenant.channel_type === 'zalo_oa' ? 'Zalo OA v3' : 'Zalo Cá nhân'}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                    {tenant.external_id}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                    {tenant.debounce_seconds}s · {tenant.handover_pause_minutes} phút
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                    {hasByok ? (
                      <span className="text-[#0068FF] dark:text-[#60A5FA] font-semibold">BYOK (Không giới hạn)</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span>
                          {quotaUsed}/{quotaTotal}
                        </span>
                        {onTopupQuota && (
                          <button
                            type="button"
                            onClick={() => onTopupQuota(tenant.id, 1000)}
                            className="px-1.5 py-0.5 text-[10px] font-semibold text-[#0068FF] dark:text-[#60A5FA] bg-blue-50 dark:bg-[#0068FF]/15 border border-blue-200 dark:border-[#0068FF]/30 rounded hover:bg-blue-100 dark:hover:bg-[#0068FF]/25 cursor-pointer"
                            title="Nạp thêm +1,000 lượt AI"
                          >
                            +1k
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                    {tenant.channel_type === 'zalo_oa'
                      ? tenant.token_expires_at.slice(0, 16).replace('T', ' ')
                      : 'Session Cookie'}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span
                      className={`font-medium ${
                        tenant.is_active
                          ? 'text-[#16A34A] dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {tenant.is_active ? 'Đang bật' : 'Tạm ngưng'}
                    </span>
                  </td>
                  <td className="py-3 px-6 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleTenantActive(tenant.id)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                      {tenant.is_active ? 'Tạm dừng' : 'Kích hoạt'}
                    </button>
                  </td>
                </tr>
              );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Token Refresher + Zalo Personal Gateway */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
        {/* Zalo OA Token Refresher */}
        <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Gia hạn Token Zalo OA v4 (Workflow 02)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Chạy tự động mỗi 10 giờ kèm Redis Lock chống race condition hủy refresh_token.
              </p>
            </div>
            <button
              type="button"
              onClick={handleTriggerTokenRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0068FF] rounded-lg hover:bg-[#0056D6] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Chạy gia hạn ngay
            </button>
          </div>

          <div className="p-6 space-y-4 flex-1">
            {lockMessage && (
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-200">
                <Lock className="w-4 h-4 text-[#0068FF] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                <span>{lockMessage}</span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3">Thời gian</th>
                    <th className="py-2 px-3">Shop</th>
                    <th className="py-2 px-3">Kết quả</th>
                    <th className="py-2 pl-3">Chi tiết Audit Log</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {tokenLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {log.created_at}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {log.shop_name}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            log.status === 'SUCCESS'
                              ? 'text-[#16A34A] dark:text-emerald-400'
                              : 'text-[#DC2626] dark:text-red-400'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-300">{log.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Zalo Personal Gateway (zca-js) */}
        <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Zalo Personal Gateway (Microservice zca-js)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Quét QR lưu cookie bền vững /app/sessions/ · Hàng đợi chống khóa nick (Reply 2–4s, Broadcast 15–45s).
            </p>
          </div>

          <div className="p-6 space-y-5 flex-1">
            {gatewaySessions.map((sess) => (
              <div
                key={sess.tenantId}
                className="pb-5 last:pb-0 border-b last:border-b-0 border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {sess.shopName}
                    </span>
                    <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
                      ({sess.tenantId})
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      sess.status === 'CONNECTED'
                        ? 'text-[#16A34A] dark:text-emerald-400'
                        : sess.status === 'WAITING_QR'
                        ? 'text-[#D97706] dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {sess.status === 'CONNECTED'
                      ? 'Đã kết nối'
                      : sess.status === 'WAITING_QR'
                      ? 'Đang chờ quét QR'
                      : 'Chưa kết nối'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>Tin gửi/giờ: {sess.sentThisHour}/40</span>
                  <span aria-hidden="true">·</span>
                  <span>Hàng đợi: {sess.queueLength}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Độ trễ gần nhất: {sess.lastDelayMs > 0 ? `${(sess.lastDelayMs / 1000).toFixed(1)}s` : '—'}
                  </span>
                </div>

                {sess.status === 'WAITING_QR' && (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pt-2">
                    <DeterministicQrSvg seed={sess.tenantId} />
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        POST /api/sessions/{sess.tenantId}/qr
                      </p>
                      <p>
                        Mở ứng dụng Zalo trên điện thoại của chủ shop để quét mã QR. Sau khi đăng nhập, cookie sẽ tự lưu vào{' '}
                        <code className="font-mono text-slate-800 dark:text-slate-200">
                          /app/sessions/{sess.tenantId}.json
                        </code>
                        .
                      </p>
                      <button
                        type="button"
                        onClick={() => onConfirmQrScan(sess.tenantId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#16A34A] rounded-lg hover:bg-[#15803D] cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Giả lập chủ shop đã quét QR
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onGenerateQr(sess.tenantId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Tạo mã QR đăng nhập
                  </button>
                  <button
                    type="button"
                    disabled={sess.status !== 'CONNECTED'}
                    onClick={() => onTestGatewaySend(sess.tenantId, false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Test Reply (2–4s)
                  </button>
                  <button
                    type="button"
                    disabled={sess.status !== 'CONNECTED'}
                    onClick={() => onTestGatewaySend(sess.tenantId, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Test Broadcast (15–45s)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
