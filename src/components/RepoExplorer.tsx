import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, KeyRound, Workflow } from 'lucide-react';
import type { BundleFile } from '../lib/types';

interface RepoExplorerProps {
  files: BundleFile[];
  loading: boolean;
  envOverrides: Record<string, string>;
  onChangeEnvOverrides: (next: Record<string, string>) => void;
  onDownloadZip: () => void;
}

const CATEGORIES: Array<'Tất cả' | BundleFile['category']> = [
  'Tất cả',
  'Infrastructure',
  'Database',
  'Zalo Gateway',
  'n8n Workflows',
  'Prompts & Docs',
];

function generateHexKey(bytesLength: number): string {
  const arr = new Uint8Array(bytesLength);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export default function RepoExplorer({
  files,
  loading,
  envOverrides,
  onChangeEnvOverrides,
  onDownloadZip,
}: RepoExplorerProps) {
  const [categoryFilter, setCategoryFilter] = useState<'Tất cả' | BundleFile['category']>('Tất cả');
  const [selectedPath, setSelectedPath] = useState<string>('docker-compose.yml');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const filteredFiles = useMemo(
    () =>
      categoryFilter === 'Tất cả'
        ? files
        : files.filter((f) => f.category === categoryFilter),
    [files, categoryFilter]
  );

  const selectedFile =
    files.find((f) => f.path === selectedPath) || filteredFiles[0] || files[0] || null;

  const workflowFiles = useMemo(
    () => files.filter((f) => f.category === 'n8n Workflows'),
    [files]
  );

  const handleCopyCode = async () => {
    if (!selectedFile) return;
    try {
      await navigator.clipboard.writeText(selectedFile.content);
    } catch {
      // Fallback
    }
    setCopiedPath(selectedFile.path);
    setTimeout(() => setCopiedPath(null), 2000);
  };

  const handleDownloadSingleFile = (file: BundleFile) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleGenerateRandomSecrets = () => {
    onChangeEnvOverrides({
      ...envOverrides,
      POSTGRES_PASSWORD: generateHexKey(16),
      REDIS_PASSWORD: generateHexKey(16),
      N8N_ENCRYPTION_KEY: generateHexKey(16),
      N8N_BASIC_AUTH_PASSWORD: generateHexKey(12),
      ZALO_GW_API_KEY: generateHexKey(16),
      LITELLM_MASTER_KEY: `sk-litellm-${generateHexKey(16)}`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Kho mã nguồn Production &amp; 3 Workflows n8n (.json)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Toàn bộ {files.length} tệp thật trong thư mục zalo-ai-crm-platform/ — hoàn thiện 100%, không chứa TODO.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-lg hover:border-[#0068FF] dark:hover:border-[#60A5FA] hover:text-[#0068FF] dark:hover:text-[#60A5FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Xuất trọn bộ kèm .env (.zip)
        </button>
      </div>

      {/* Quick Download Bar for 3 Importable n8n Workflows */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <Workflow className="w-4 h-4 text-[#0068FF] dark:text-[#60A5FA]" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Tải nhanh 3 file n8n Workflow JSON (Import from File)
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {workflowFiles.map((wf) => (
            <div
              key={wf.path}
              className="p-3.5 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-slate-800/50 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedPath(wf.path)}
                  className="text-left text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 hover:text-[#0068FF] dark:hover:text-[#60A5FA] truncate block w-full cursor-pointer"
                >
                  {wf.name}
                </button>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {wf.lines} dòng · {(wf.bytes / 1024).toFixed(1)} KB
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadSingleFile(wf)}
                aria-label={`Tải file ${wf.name}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-md hover:border-[#0068FF] dark:hover:border-[#60A5FA] hover:text-[#0068FF] dark:hover:text-[#60A5FA] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Tải JSON
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Live .env Customizer before ZIP Export */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cấu hình sẵn file .env trước khi đóng gói ZIP triển khai VPS
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Điền tên miền thật và bấm sinh khóa ngẫu nhiên — gói ZIP tải về sẽ đính kèm sẵn file .env chuẩn Production.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerateRandomSecrets}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#0068FF] dark:text-[#60A5FA]" />
            Sinh khóa bảo mật ngẫu nhiên (32-hex)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label
              htmlFor="env-n8n-domain"
              className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
            >
              N8N_DOMAIN
            </label>
            <input
              id="env-n8n-domain"
              type="text"
              value={envOverrides.N8N_DOMAIN || ''}
              onChange={(e) => onChangeEnvOverrides({ ...envOverrides, N8N_DOMAIN: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
            />
          </div>
          <div>
            <label
              htmlFor="env-nocodb-domain"
              className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
            >
              NOCODB_DOMAIN
            </label>
            <input
              id="env-nocodb-domain"
              type="text"
              value={envOverrides.NOCODB_DOMAIN || ''}
              onChange={(e) => onChangeEnvOverrides({ ...envOverrides, NOCODB_DOMAIN: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
            />
          </div>
          <div>
            <label
              htmlFor="env-zalogw-domain"
              className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
            >
              ZALO_GW_DOMAIN
            </label>
            <input
              id="env-zalogw-domain"
              type="text"
              value={envOverrides.ZALO_GW_DOMAIN || ''}
              onChange={(e) => onChangeEnvOverrides({ ...envOverrides, ZALO_GW_DOMAIN: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
            />
          </div>
          <div>
            <label
              htmlFor="env-acme-email"
              className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
            >
              ACME_EMAIL (Caddy SSL)
            </label>
            <input
              id="env-acme-email"
              type="email"
              value={envOverrides.ACME_EMAIL || ''}
              onChange={(e) => onChangeEnvOverrides({ ...envOverrides, ACME_EMAIL: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
            />
          </div>
        </div>

        {envOverrides.N8N_ENCRYPTION_KEY && (
          <p className="text-xs font-mono text-[#16A34A] dark:text-emerald-400">
            Đã sinh khóa bảo mật cho .env (N8N_ENCRYPTION_KEY: {envOverrides.N8N_ENCRYPTION_KEY.slice(0, 12)}... · ZALO_GW_API_KEY: {envOverrides.ZALO_GW_API_KEY?.slice(0, 12)}...)
          </p>
        )}
      </section>

      {/* File Tree + Code Viewer */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Lọc thư mục mã nguồn">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {filteredFiles.length} tệp
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
          {/* Left File List */}
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[560px] overflow-y-auto">
            {loading ? (
              <div className="p-6 text-xs text-slate-500 dark:text-slate-400">Đang tải danh sách tệp...</div>
            ) : (
              filteredFiles.map((file) => {
                const isActive = selectedFile?.path === file.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`w-full text-left px-4 py-3 transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                      isActive
                        ? 'bg-blue-50/60 dark:bg-[#0068FF]/15 text-[#0068FF] dark:text-[#60A5FA]'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="text-xs font-mono font-medium truncate">{file.path}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                        {file.category} · <span className="tabular-nums">{file.lines} dòng</span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Code Preview */}
          <div className="lg:col-span-8 flex flex-col min-w-0">
            {selectedFile ? (
              <>
                <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/40 dark:bg-slate-900/50">
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate block">
                      zalo-ai-crm-platform/{selectedFile.path}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {selectedFile.language} · {selectedFile.lines} dòng · {(selectedFile.bytes / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      {copiedPath === selectedFile.path ? (
                        <Check className="w-3.5 h-3.5 text-[#16A34A] dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedPath === selectedFile.path ? 'Đã chép' : 'Sao chép'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadSingleFile(selectedFile)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Tải tệp
                    </button>
                  </div>
                </div>
                <pre className="flex-1 p-5 text-xs font-mono bg-[#0B1120] text-[#E2E8F0] overflow-auto max-h-[500px] leading-relaxed">
                  <code>{selectedFile.content}</code>
                </pre>
              </>
            ) : (
              <div className="p-8 text-xs text-slate-500 dark:text-slate-400">
                Chọn một tệp ở cột trái để xem mã nguồn.
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
