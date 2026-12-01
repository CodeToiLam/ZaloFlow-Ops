import { useEffect, useState } from 'react';
import {
  Download,
  FileCode2,
  LayoutDashboard,
  Menu,
  MessageSquareCode,
  Moon,
  Server,
  Sheet,
  Sun,
  X,
} from 'lucide-react';
import OverviewChecklist from './components/OverviewChecklist';
import PipelineSimulator from './components/PipelineSimulator';
import TenantsVault from './components/TenantsVault';
import SheetsCrmView from './components/SheetsCrmView';
import RepoExplorer from './components/RepoExplorer';
import {
  INITIAL_CHECKLIST,
  INITIAL_ERROR_LOGS,
  INITIAL_FAQS,
  INITIAL_GATEWAY_SESSIONS,
  INITIAL_ORDERS,
  INITIAL_PRODUCTS,
  INITIAL_SHEET_CONFIG,
  INITIAL_TENANTS,
  INITIAL_TOKEN_LOGS,
} from './lib/seedData';
import { formatVietnamDateTime } from './lib/pipeline';
import type {
  BundleFile,
  ChecklistStep,
  FaqRow,
  GatewaySessionState,
  OrderRow,
  ProductRow,
  SheetConfig,
  SystemErrorLog,
  Tenant,
  TokenRefreshLog,
} from './lib/types';

type WorkspaceTab = 'overview' | 'simulator' | 'tenants' | 'sheets' | 'repo';

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; breadcrumb: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Tổng quan & 7 Bước', breadcrumb: 'Tổng quan & Kiểm thử 7 bước', icon: LayoutDashboard },
  { id: 'simulator', label: 'Giả lập Pipeline AI', breadcrumb: 'Phòng giả lập Webhook & AI Agent', icon: MessageSquareCode },
  { id: 'tenants', label: 'Khách hàng & Token', breadcrumb: 'Multi-Tenant, Token Vault & zca-js', icon: Server },
  { id: 'sheets', label: 'Google Sheets CRM', breadcrumb: 'Bảng điều khiển 4 Tab Sheets CRM', icon: Sheet },
  { id: 'repo', label: 'Mã nguồn & n8n JSON', breadcrumb: 'Kho mã nguồn & Workflows n8n', icon: FileCode2 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Dark mode state synced with <html class="dark"> and localStorage
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('zaloflow-theme');
      if (saved === 'light') return false;
      if (saved === 'dark') return true;
      return true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem('zaloflow-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors inside restricted iframes
    }
  }, [isDark]);

  // Core shared application state
  const [tenants, setTenants] = useState<Tenant[]>(INITIAL_TENANTS);
  const [tokenLogs, setTokenLogs] = useState<TokenRefreshLog[]>(INITIAL_TOKEN_LOGS);
  const [errorLogs, setErrorLogs] = useState<SystemErrorLog[]>(INITIAL_ERROR_LOGS);
  const [sheetConfig, setSheetConfig] = useState<SheetConfig>(INITIAL_SHEET_CONFIG);
  const [products, setProducts] = useState<ProductRow[]>(INITIAL_PRODUCTS);
  const [faqs, setFaqs] = useState<FaqRow[]>(INITIAL_FAQS);
  const [orders, setOrders] = useState<OrderRow[]>(INITIAL_ORDERS);
  const [gatewaySessions, setGatewaySessions] = useState<GatewaySessionState[]>(INITIAL_GATEWAY_SESSIONS);
  const [checklist, setChecklist] = useState<ChecklistStep[]>(INITIAL_CHECKLIST);

  // Triggered step from OverviewChecklist -> PipelineSimulator
  const [pendingStepId, setPendingStepId] = useState<number | null>(null);

  // Real generated files from /api/bundle/files
  const [bundleFiles, setBundleFiles] = useState<BundleFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [envOverrides, setEnvOverrides] = useState<Record<string, string>>({
    N8N_DOMAIN: 'n8n.yourdomain.com',
    NOCODB_DOMAIN: 'admin.yourdomain.com',
    ZALO_GW_DOMAIN: 'zalo-gw.yourdomain.com',
    ACME_EMAIL: 'admin@yourdomain.com',
  });

  useEffect(() => {
    let mounted = true;
    fetch('/api/bundle/files')
      .then((res) => res.json())
      .then((data) => {
        if (mounted && Array.isArray(data.files)) {
          setBundleFiles(data.files);
        }
      })
      .catch(() => {
        // Ignore silent fetch error during dev restart
      })
      .finally(() => {
        if (mounted) setLoadingFiles(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      const resp = await fetch('/api/bundle/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ envOverrides }),
      });
      if (!resp.ok) throw new Error('Tải ZIP thất bại');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'zalo-ai-crm-platform.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleRunChecklistStep = (stepId: number) => {
    setPendingStepId(stepId);
    setActiveTab('simulator');
  };

  const handleMarkChecklistPassed = (stepId: number, note: string) => {
    setChecklist((prev) =>
      prev.map((step) =>
        step.id === stepId ? { ...step, passed: true, lastRunNote: note } : step
      )
    );
  };

  const handleToggleChecklistStep = (stepId: number) => {
    setChecklist((prev) =>
      prev.map((step) => (step.id === stepId ? { ...step, passed: !step.passed } : step))
    );
  };

  const handleResetChecklist = () => {
    setChecklist(INITIAL_CHECKLIST);
  };

  const handleAddTenant = (newTenant: Omit<Tenant, 'id'>) => {
    const nextId = Math.max(0, ...tenants.map((t) => t.id)) + 1;
    setTenants((prev) => [{ ...newTenant, id: nextId }, ...prev]);
    if (newTenant.channel_type === 'zalo_personal') {
      setGatewaySessions((prev) => [
        {
          tenantId: newTenant.external_id,
          shopName: newTenant.shop_name,
          status: 'DISCONNECTED',
          connectedAt: null,
          queueLength: 0,
          sentThisHour: 0,
          lastDelayMs: 0,
          allowGroup: false,
        },
        ...prev,
      ]);
    }
  };

  const handleToggleTenantActive = (id: number) => {
    setTenants((prev) =>
      prev.map((t) => (t.id === id ? { ...t, is_active: !t.is_active } : t))
    );
  };

  const handleConsumeAiQuota = (id: number) => {
    setTenants((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, monthly_ai_used: (t.monthly_ai_used ?? 0) + 1 } : t
      )
    );
  };

  const handleMarkQuotaAlert = (id: number, level: 80 | 100) => {
    setTenants((prev) =>
      prev.map((t) =>
        t.id === id
          ? level === 80
            ? { ...t, quota_alert_80_sent: true }
            : { ...t, quota_alert_100_sent: true }
          : t
      )
    );
  };

  const handleTopupQuota = (id: number, credits: number = 1000) => {
    setTenants((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              topup_credits: (t.topup_credits ?? 0) + credits,
              quota_alert_100_sent: false,
            }
          : t
      )
    );
  };

  const handleRefreshAllTokens = () => {
    const nowStr = formatVietnamDateTime(new Date());
    const nextExpiry = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const oaTenants = tenants.filter((t) => t.channel_type === 'zalo_oa' && t.is_active);

    setTenants((prev) =>
      prev.map((t) =>
        t.channel_type === 'zalo_oa' && t.is_active
          ? {
              ...t,
              access_token: `oa_acc_refreshed_${Math.floor(100000 + Math.random() * 900000)}`,
              refresh_token: `oa_ref_rotated_${Math.floor(100000 + Math.random() * 900000)}`,
              token_expires_at: nextExpiry,
            }
          : t
      )
    );

    const newLogs: TokenRefreshLog[] = oaTenants.map((t, idx) => ({
      id: Date.now() + idx,
      tenant_id: t.id,
      shop_name: t.shop_name,
      status: 'SUCCESS',
      old_refresh_token_prefix: `${t.refresh_token.slice(0, 14)}...`,
      new_expires_at: nextExpiry,
      detail: 'Gia hạn OAuth v4 thành công dưới khóa Redis Lock (expires_in: 90000s)',
      created_at: nowStr,
    }));

    setTokenLogs((prev) => [...newLogs, ...prev]);
  };

  const handleGenerateQr = (tenantId: string) => {
    setGatewaySessions((prev) =>
      prev.map((s) => (s.tenantId === tenantId ? { ...s, status: 'WAITING_QR' } : s))
    );
  };

  const handleConfirmQrScan = (tenantId: string) => {
    setGatewaySessions((prev) =>
      prev.map((s) =>
        s.tenantId === tenantId
          ? { ...s, status: 'CONNECTED', connectedAt: formatVietnamDateTime(new Date()) }
          : s
      )
    );
  };

  const handleTestGatewaySend = (tenantId: string, isBroadcast: boolean) => {
    const delayMs = isBroadcast
      ? Math.floor(15000 + Math.random() * 30000)
      : Math.floor(2000 + Math.random() * 2000);
    setGatewaySessions((prev) =>
      prev.map((s) =>
        s.tenantId === tenantId
          ? { ...s, sentThisHour: Math.min(40, s.sentThisHour + 1), lastDelayMs: delayMs }
          : s
      )
    );
  };

  const handleAddProduct = (product: ProductRow) => {
    setProducts((prev) => [product, ...prev]);
  };

  const handleDeleteProduct = (maSp: string) => {
    setProducts((prev) => prev.filter((p) => p.MaSP !== maSp));
  };

  const handleAddFaq = (faq: Omit<FaqRow, 'id'>) => {
    setFaqs((prev) => [{ ...faq, id: `faq-${Date.now()}` }, ...prev]);
  };

  const handleDeleteFaq = (id: string) => {
    setFaqs((prev) => prev.filter((f) => f.id !== id));
  };

  const handleOrderCreated = (order: OrderRow) => {
    setOrders((prev) => [order, ...prev]);
  };

  const handleUpdateOrderStatus = (orderId: number, status: OrderRow['TrangThaiDon']) => {
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, TrangThaiDon: status } : o))
    );
  };

  const handleLogSystemError = (err: {
    tenant_id: number | null;
    shop_name: string;
    error_source: 'ZALO_SEND' | 'SIGNATURE_INVALID';
    error_code: string;
    error_message: string;
  }) => {
    setErrorLogs((prev) => [
      {
        id: Date.now(),
        ...err,
        created_at: formatVietnamDateTime(new Date()),
      },
      ...prev,
    ]);
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-slate-100 flex transition-colors duration-200">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800 z-30">
        <div className="h-16 px-6 flex items-center border-b border-slate-200 dark:border-slate-800">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            ZaloFlow Ops
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Điều hướng chính">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-blue-50 dark:bg-[#0068FF]/15 text-[#0068FF] dark:text-[#60A5FA]'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive
                      ? 'text-[#0068FF] dark:text-[#60A5FA]'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Theme Switcher & Bundle Summary in Sidebar Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div
            className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg"
            role="group"
            aria-label="Chọn giao diện sáng hoặc tối"
          >
            <button
              type="button"
              onClick={() => setIsDark(false)}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                !isDark
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Sáng
            </button>
            <button
              type="button"
              onClick={() => setIsDark(true)}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                isDark
                  ? 'bg-[#0F172A] text-slate-100 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Tối
            </button>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5 px-1">
            <div className="font-medium text-slate-700 dark:text-slate-300">zalo-ai-crm-platform</div>
            <div className="tabular-nums">
              {bundleFiles.length} tệp sẵn sàng · {tenants.length} shop
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-[#0F172A] h-full border-r border-slate-200 dark:border-slate-800 flex flex-col z-10">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                ZaloFlow Ops
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Đóng menu điều hướng"
                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1" aria-label="Điều hướng di động">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-blue-50 dark:bg-[#0068FF]/15 text-[#0068FF] dark:text-[#60A5FA]'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsDark((prev) => !prev)}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {isDark ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Top Bar Contract: Breadcrumb on left + compact Theme toggle & 1 Primary Action on right */}
        <header className="h-16 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu điều hướng"
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                ZaloFlow Ops
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeNav.breadcrumb}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="p-2 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloadingZip}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0068FF] rounded-lg hover:bg-[#0056D6] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingZip ? 'Đang đóng gói...' : 'Tải trọn bộ (.zip)'}
            </button>
          </div>
        </header>

        {/* Active Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1280px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewChecklist
              tenants={tenants}
              orders={orders}
              errorLogs={errorLogs}
              checklist={checklist}
              bundleFileCount={bundleFiles.length}
              onRunChecklistStep={handleRunChecklistStep}
              onToggleChecklistStep={handleToggleChecklistStep}
              onResetChecklist={handleResetChecklist}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'simulator' && (
            <PipelineSimulator
              tenants={tenants}
              sheetConfig={sheetConfig}
              products={products}
              faqs={faqs}
              pendingStepId={pendingStepId}
              onClearPendingStep={() => setPendingStepId(null)}
              onOrderCreated={handleOrderCreated}
              onLogSystemError={handleLogSystemError}
              onMarkChecklistPassed={handleMarkChecklistPassed}
              onConsumeAiQuota={handleConsumeAiQuota}
              onMarkQuotaAlert={handleMarkQuotaAlert}
            />
          )}

          {activeTab === 'tenants' && (
            <TenantsVault
              tenants={tenants}
              tokenLogs={tokenLogs}
              gatewaySessions={gatewaySessions}
              onAddTenant={handleAddTenant}
              onToggleTenantActive={handleToggleTenantActive}
              onTopupQuota={handleTopupQuota}
              onRefreshAllTokens={handleRefreshAllTokens}
              onGenerateQr={handleGenerateQr}
              onConfirmQrScan={handleConfirmQrScan}
              onTestGatewaySend={handleTestGatewaySend}
            />
          )}

          {activeTab === 'sheets' && (
            <SheetsCrmView
              sheetConfig={sheetConfig}
              products={products}
              faqs={faqs}
              orders={orders}
              onUpdateConfig={setSheetConfig}
              onAddProduct={handleAddProduct}
              onDeleteProduct={handleDeleteProduct}
              onAddFaq={handleAddFaq}
              onDeleteFaq={handleDeleteFaq}
              onUpdateOrderStatus={handleUpdateOrderStatus}
            />
          )}

          {activeTab === 'repo' && (
            <RepoExplorer
              files={bundleFiles}
              loading={loadingFiles}
              envOverrides={envOverrides}
              onChangeEnvOverrides={setEnvOverrides}
              onDownloadZip={handleDownloadZip}
            />
          )}
        </main>
      </div>
    </div>
  );
}
