import {
  ArrowRight,
  Check,
  FileCode2,
  Play,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import type { ChecklistStep, OrderRow, SystemErrorLog, Tenant } from '../lib/types';
import { formatVnd } from '../lib/pipeline';

interface OverviewChecklistProps {
  tenants: Tenant[];
  orders: OrderRow[];
  errorLogs: SystemErrorLog[];
  checklist: ChecklistStep[];
  bundleFileCount: number;
  onRunChecklistStep: (stepId: number) => void;
  onToggleChecklistStep: (stepId: number) => void;
  onResetChecklist: () => void;
  onNavigate: (tab: 'overview' | 'simulator' | 'tenants' | 'sheets' | 'repo') => void;
}

const ARCHITECTURE_LAYERS = [
  {
    index: '01',
    title: 'Tiếp nhận song song 2 kênh Zalo',
    meta: 'Zalo OA OpenAPI v3 · Zalo Cá nhân (zca-js)',
    detail:
      'Caddy tự động cấp chứng chỉ SSL HTTPS. Zalo Personal Gateway chạy Node.js nhẹ RAM không dùng Puppeteer, tự chuẩn hóa tin nhắn thành Unified Schema giống hệt Zalo OA.',
  },
  {
    index: '02',
    title: '4 Cơ chế chống lỗi thực tế trên Redis',
    meta: 'Idempotency 10p · Debounce 6s · Handover · Bẫy lỗi -216',
    detail:
      'Trả HTTP 200 trong <50ms, chặn trùng msg_id, gom tin lắt nhắt bằng Redis List, tự ngắt bot khi chủ shop nhắn trực tiếp (.tatbot / .batbot) và bắt mọi mã lỗi ngầm error !== 0.',
  },
  {
    index: '03',
    title: 'AI Đa phương thức & Trí nhớ PostgreSQL',
    meta: 'Gemini Flash Vision · OCR Bill · 3 Function Tools',
    detail:
      'Phân tách trí nhớ theo session_id = {oa_id}:{user_id}. Không nhồi bảng giá vào prompt — AI gọi trực tiếp search_products, upsert_order (+84 -> 0) và escalate_to_human.',
  },
  {
    index: '04',
    title: 'Vận hành Multi-Tenant & Google Sheets CRM',
    meta: '1 Master Workflow · NocoDB Admin · 4 Tab Sheet',
    detail:
      'Một luồng n8n duy nhất phục vụ N shop qua bảng public.tenants. Chủ shop quản lý giá, tồn kho, FAQ và đơn hàng trực tiếp trên Google Sheets (Service Account bất tử token).',
  },
];

export default function OverviewChecklist({
  tenants,
  orders,
  errorLogs,
  checklist,
  bundleFileCount,
  onRunChecklistStep,
  onToggleChecklistStep,
  onResetChecklist,
  onNavigate,
}: OverviewChecklistProps) {
  const activeTenants = tenants.filter((t) => t.is_active).length;
  const passedCount = checklist.filter((c) => c.passed).length;
  const totalRevenue = orders.reduce((acc, o) => acc + o.TongTien, 0);

  return (
    <div className="space-y-8">
      {/* Header summary */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div className="max-w-3xl">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Zalo AI Automation &amp; Multi-Tenant Mini-CRM · Docker Compose + n8n + PostgreSQL 16 + Redis 7
          </p>
          <h1 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Nền tảng tự động hóa Zalo OA &amp; Zalo Cá nhân sẵn sàng triển khai Production
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Toàn bộ {bundleFileCount || 17} tệp hạ tầng, schema PostgreSQL, microservice zca-js, 3 workflow n8n (.json), README và tài liệu Google Sheets đã được khởi tạo hoàn chỉnh. Kiểm thử trực tiếp 7 kịch bản cốt lõi trước khi tải gói triển khai lên VPS hoặc Cloudflare Tunnel.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('repo')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileCode2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            Xem {bundleFileCount} tệp mã nguồn
          </button>
          <button
            type="button"
            onClick={() => onNavigate('simulator')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#0068FF] dark:text-[#60A5FA] bg-blue-50 dark:bg-[#0068FF]/15 border border-blue-200 dark:border-[#0068FF]/30 rounded-lg hover:bg-blue-100/70 dark:hover:bg-[#0068FF]/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            Chạy giả lập 7 bước
          </button>
        </div>
      </section>

      {/* Single-elevation 4-column metric strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="p-5 border-b sm:border-r lg:border-b-0 border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Shop đang hoạt động</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {activeTenants}
            <span className="text-sm font-normal text-slate-400 dark:text-slate-500"> / {tenants.length}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {tenants.filter((t) => t.channel_type === 'zalo_oa').length} Zalo OA ·{' '}
            {tenants.filter((t) => t.channel_type === 'zalo_personal').length} Zalo Cá nhân
          </p>
        </div>

        <div className="p-5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Đơn hàng trên CRM</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{orders.length}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Tổng giá trị: {formatVnd(totalRevenue)}
          </p>
        </div>

        <div className="p-5 border-b sm:border-b-0 sm:border-r border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Cảnh báo lỗi Zalo API</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{errorLogs.length}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Ghi nhận vào public.system_error_logs
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tiến độ kiểm thử 7 bước</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {passedCount}
            <span className="text-sm font-normal text-slate-400 dark:text-slate-500"> / {checklist.length}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {passedCount === checklist.length ? 'Đạt chuẩn bàn giao' : 'Bấm chạy thử ở danh sách bên dưới'}
          </p>
        </div>
      </section>

      {/* Architecture 4-block grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Kiến trúc hệ thống 6 dịch vụ Docker &amp; luồng xử lý chuẩn
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('simulator')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0068FF] dark:text-[#60A5FA] hover:text-[#0056D6] dark:hover:text-blue-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Mở phòng giả lập Pipeline
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {ARCHITECTURE_LAYERS.map((layer) => (
            <div
              key={layer.index}
              className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                    {layer.index}.
                  </span>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{layer.title}</h3>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{layer.meta}</p>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{layer.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 7-Step Production Acceptance Checklist */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Checklist kiểm thử 7 bước trước khi bàn giao Production
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Mỗi bước gắn trực tiếp với kịch bản chạy thật trong phòng giả lập Webhook &amp; AI Agent.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
              Đã đạt {passedCount}/{checklist.length} bước
            </span>
            {passedCount > 0 && (
              <button
                type="button"
                onClick={onResetChecklist}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Đặt lại
              </button>
            )}
          </div>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {checklist.map((step) => (
            <div
              key={step.id}
              className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <button
                  type="button"
                  onClick={() => onToggleChecklistStep(step.id)}
                  aria-label={`Đánh dấu bước ${step.id}: ${step.title}`}
                  className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    step.passed
                      ? 'bg-[#16A34A] border-[#16A34A] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 hover:border-slate-400'
                  }`}
                >
                  {step.passed && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                </button>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                      0{step.id}
                    </span>
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{step.title}</span>
                    <span className="text-xs text-slate-400 dark:text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        step.passed ? 'text-[#16A34A] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {step.passed ? 'Đã nghiệm thu' : 'Chưa chạy'}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400 truncate">{step.target}</p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{step.expected}</p>
                  {step.lastRunNote && (
                    <p className="mt-1.5 text-xs text-[#16A34A] dark:text-emerald-400 font-medium">
                      Kết quả gần nhất: {step.lastRunNote}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 pl-8 md:pl-0">
                <button
                  type="button"
                  onClick={() => onRunChecklistStep(step.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-[#0068FF] dark:hover:border-[#60A5FA] hover:text-[#0068FF] dark:hover:text-[#60A5FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Chạy kiểm thử
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recent system errors preview */}
      {errorLogs.length > 0 && (
        <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#D97706] dark:text-amber-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Nhật ký cảnh báo gần đây (public.system_error_logs)
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{errorLogs.length} bản ghi</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-6">Thời gian</th>
                  <th className="py-2.5 px-4">Shop</th>
                  <th className="py-2.5 px-4">Nguồn lỗi</th>
                  <th className="py-2.5 px-4">Mã</th>
                  <th className="py-2.5 px-6">Nội dung cảnh báo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {errorLogs.slice(0, 5).map((err) => (
                  <tr key={err.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-6 font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {err.created_at}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {err.shop_name}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {err.error_source}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#DC2626] dark:text-red-400 tabular-nums whitespace-nowrap">
                      {err.error_code}
                    </td>
                    <td className="py-2.5 px-6 text-slate-600 dark:text-slate-300">{err.error_message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
