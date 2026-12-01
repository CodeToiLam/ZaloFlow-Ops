import { useState, type FormEvent } from 'react';
import { Check, Copy, Plus, Search, Trash2 } from 'lucide-react';
import type { FaqRow, OrderRow, ProductRow, SheetConfig } from '../lib/types';
import { formatVnd } from '../lib/pipeline';

interface SheetsCrmViewProps {
  sheetConfig: SheetConfig;
  products: ProductRow[];
  faqs: FaqRow[];
  orders: OrderRow[];
  onUpdateConfig: (next: SheetConfig) => void;
  onAddProduct: (product: ProductRow) => void;
  onDeleteProduct: (maSp: string) => void;
  onAddFaq: (faq: Omit<FaqRow, 'id'>) => void;
  onDeleteFaq: (id: string) => void;
  onUpdateOrderStatus: (orderId: number, status: OrderRow['TrangThaiDon']) => void;
}

type SheetTab = 'CauHinh' | 'SanPham' | 'KichBan_FAQ' | 'DonHang_CRM';

export default function SheetsCrmView({
  sheetConfig,
  products,
  faqs,
  orders,
  onUpdateConfig,
  onAddProduct,
  onDeleteProduct,
  onAddFaq,
  onDeleteFaq,
  onUpdateOrderStatus,
}: SheetsCrmViewProps) {
  const [activeTab, setActiveTab] = useState<SheetTab>('SanPham');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedTab, setCopiedTab] = useState<string | null>(null);

  const [newMaSp, setNewMaSp] = useState('');
  const [newTenSp, setNewTenSp] = useState('');
  const [newPhanLoai, setNewPhanLoai] = useState('');
  const [newGiaBan, setNewGiaBan] = useState('');
  const [newTonKho, setNewTonKho] = useState('');
  const [newKhuyenMai, setNewKhuyenMai] = useState('');
  const [newMoTa, setNewMoTa] = useState('');
  const [productError, setProductError] = useState('');

  const [newChuDe, setNewChuDe] = useState('');
  const [newCauHoi, setNewCauHoi] = useState('');
  const [newCauTraLoi, setNewCauTraLoi] = useState('');
  const [faqError, setFaqError] = useState('');

  const filteredProducts = products.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return `${p.MaSP} ${p.TenSanPham} ${p.PhanLoai_Size_Mau} ${p.MoTaNgan}`
      .toLowerCase()
      .includes(q);
  });

  const handleCopyTsv = async () => {
    let tsv = '';
    if (activeTab === 'CauHinh') {
      tsv = [
        'ThamSo\tGiaTri',
        ...Object.entries(sheetConfig).map(([k, v]) => `${k}\t${v}`),
      ].join('\n');
    } else if (activeTab === 'SanPham') {
      tsv = [
        'MaSP\tTenSanPham\tPhanLoai_Size_Mau\tGiaBan\tTonKho\tKhuyenMai\tMoTaNgan',
        ...products.map(
          (p) =>
            `${p.MaSP}\t${p.TenSanPham}\t${p.PhanLoai_Size_Mau}\t${p.GiaBan}\t${p.TonKho}\t${p.KhuyenMai}\t${p.MoTaNgan}`
        ),
      ].join('\n');
    } else if (activeTab === 'KichBan_FAQ') {
      tsv = [
        'ChuDe\tCauHoiThuongGap\tCauTraLoiChuan',
        ...faqs.map((f) => `${f.ChuDe}\t${f.CauHoiThuongGap}\t${f.CauTraLoiChuan}`),
      ].join('\n');
    } else {
      tsv = [
        'ThoiGian\tZalo_User_ID\tTenKhachHang\tSoDienThoai\tDiaChi\tSanPhamDat\tTongTien\tTrangThaiDon\tGhiChu',
        ...orders.map(
          (o) =>
            `${o.ThoiGian}\t${o.Zalo_User_ID}\t${o.TenKhachHang}\t${o.SoDienThoai}\t${o.DiaChi}\t${o.SanPhamDat}\t${o.TongTien}\t${o.TrangThaiDon}\t${o.GhiChu}`
        ),
      ].join('\n');
    }

    try {
      await navigator.clipboard.writeText(tsv);
    } catch {
      // Clipboard blocked in restricted iframe
    }
    setCopiedTab(activeTab);
    setTimeout(() => setCopiedTab(null), 2000);
  };

  const handleCreateProduct = (e: FormEvent) => {
    e.preventDefault();
    if (!newMaSp.trim() || !newTenSp.trim() || !newGiaBan.trim()) {
      setProductError('Vui lòng nhập Mã SP, Tên sản phẩm và Giá bán.');
      return;
    }
    const price = Number(newGiaBan);
    const stock = Number(newTonKho || 0);
    if (Number.isNaN(price) || price < 0) {
      setProductError('Giá bán phải là số hợp lệ.');
      return;
    }
    setProductError('');
    onAddProduct({
      MaSP: newMaSp.trim().toUpperCase(),
      TenSanPham: newTenSp.trim(),
      PhanLoai_Size_Mau: newPhanLoai.trim() || 'Mặc định',
      GiaBan: price,
      TonKho: Number.isNaN(stock) ? 0 : stock,
      KhuyenMai: newKhuyenMai.trim() || 'Không có',
      MoTaNgan: newMoTa.trim() || 'Sản phẩm mới cập nhật',
    });
    setNewMaSp('');
    setNewTenSp('');
    setNewPhanLoai('');
    setNewGiaBan('');
    setNewTonKho('');
    setNewKhuyenMai('');
    setNewMoTa('');
  };

  const handleCreateFaq = (e: FormEvent) => {
    e.preventDefault();
    if (!newChuDe.trim() || !newCauHoi.trim() || !newCauTraLoi.trim()) {
      setFaqError('Vui lòng nhập đủ Chủ đề, Câu hỏi thường gặp và Câu trả lời chuẩn.');
      return;
    }
    setFaqError('');
    onAddFaq({
      ChuDe: newChuDe.trim(),
      CauHoiThuongGap: newCauHoi.trim(),
      CauTraLoiChuan: newCauTraLoi.trim(),
    });
    setNewChuDe('');
    setNewCauHoi('');
    setNewCauTraLoi('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Bảng điều khiển Google Sheets &amp; Mini-CRM (4 Tab chuẩn)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Mọi chỉnh sửa tại đây đồng bộ trực tiếp vào Tool search_products, System Prompt và DonHang_CRM trong phòng giả lập AI.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopyTsv}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copiedTab === activeTab ? (
            <Check className="w-3.5 h-3.5 text-[#16A34A] dark:text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
          )}
          {copiedTab === activeTab ? 'Đã sao chép TSV' : `Sao chép TSV tab ${activeTab}`}
        </button>
      </div>

      {/* Spreadsheet Container */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* 4-Tab Bar */}
        <div className="px-4 pt-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex items-center gap-1" role="tablist" aria-label="Các Tab Google Sheets">
            {(
              [
                { id: 'CauHinh', label: 'CauHinh', count: 6 },
                { id: 'SanPham', label: 'SanPham', count: products.length },
                { id: 'KichBan_FAQ', label: 'KichBan_FAQ', count: faqs.length },
                { id: 'DonHang_CRM', label: 'DonHang_CRM', count: orders.length },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2.5 text-xs font-mono font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-[#0068FF] dark:border-[#60A5FA] text-[#0068FF] dark:text-[#60A5FA] bg-white dark:bg-[#0F172A] rounded-t-md'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
                <span className="ml-1.5 text-slate-400 dark:text-slate-500 tabular-nums">({tab.count})</span>
              </button>
            ))}
          </div>

          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap pb-2 hidden sm:inline">
            Phân quyền: Service Account (Editor) · Cache Redis 5 phút
          </span>
        </div>

        {/* TAB 1: CauHinh */}
        {activeTab === 'CauHinh' && (
          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="cfg-ten-shop"
                  className="block text-xs font-mono font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  TenShop
                </label>
                <input
                  id="cfg-ten-shop"
                  type="text"
                  value={sheetConfig.TenShop}
                  onChange={(e) => onUpdateConfig({ ...sheetConfig, TenShop: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-trang-thai"
                  className="block text-xs font-mono font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  TrangThaiBot (Công tắc tổng từ Google Sheets)
                </label>
                <select
                  id="cfg-trang-thai"
                  value={sheetConfig.TrangThaiBot}
                  onChange={(e) =>
                    onUpdateConfig({ ...sheetConfig, TrangThaiBot: e.target.value as 'ON' | 'OFF' })
                  }
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                >
                  <option value="ON">ON — Bot đang bật và phản hồi khách hàng</option>
                  <option value="OFF">OFF — Tạm tắt toàn bộ Bot của shop này</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="cfg-xung-ho"
                  className="block text-xs font-mono font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  PhongCachXungHo
                </label>
                <input
                  id="cfg-xung-ho"
                  type="text"
                  value={sheetConfig.PhongCachXungHo}
                  onChange={(e) => onUpdateConfig({ ...sheetConfig, PhongCachXungHo: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-gio-lam"
                  className="block text-xs font-mono font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  GioLamViec
                </label>
                <input
                  id="cfg-gio-lam"
                  type="text"
                  value={sheetConfig.GioLamViec}
                  onChange={(e) => onUpdateConfig({ ...sheetConfig, GioLamViec: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="cfg-ck"
                  className="block text-xs font-mono font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  ThongTinChuyenKhoan
                </label>
                <input
                  id="cfg-ck"
                  type="text"
                  value={sheetConfig.ThongTinChuyenKhoan}
                  onChange={(e) => onUpdateConfig({ ...sheetConfig, ThongTinChuyenKhoan: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="cfg-ghichu"
                  className="block text-xs font-mono font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  GhiChuThem
                </label>
                <textarea
                  id="cfg-ghichu"
                  rows={2}
                  value={sheetConfig.GhiChuThem}
                  onChange={(e) => onUpdateConfig({ ...sheetConfig, GhiChuThem: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: SanPham */}
        {activeTab === 'SanPham' && (
          <div>
            <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative max-w-sm w-full">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm mã SP, tên sản phẩm, màu sắc..."
                  aria-label="Tìm kiếm sản phẩm"
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-lg focus:bg-white dark:focus:bg-[#0B1120] focus:outline-none focus:border-[#0068FF]"
                />
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Hiển thị {filteredProducts.length} / {products.length} sản phẩm
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-mono font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-6">MaSP</th>
                    <th className="py-2.5 px-4">TenSanPham</th>
                    <th className="py-2.5 px-4">PhanLoai_Size_Mau</th>
                    <th className="py-2.5 px-4 text-right">GiaBan</th>
                    <th className="py-2.5 px-4 text-right">TonKho</th>
                    <th className="py-2.5 px-4">KhuyenMai</th>
                    <th className="py-2.5 px-6 text-right">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filteredProducts.map((p) => (
                    <tr key={p.MaSP} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-6 font-mono font-semibold text-slate-700 dark:text-slate-200">
                        {p.MaSP}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{p.TenSanPham}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{p.MoTaNgan}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{p.PhanLoai_Size_Mau}</td>
                      <td className="py-3 px-4 text-right font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                        {formatVnd(p.GiaBan)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                          p.TonKho === 0
                            ? 'text-[#DC2626] dark:text-red-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {p.TonKho}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{p.KhuyenMai}</td>
                      <td className="py-3 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteProduct(p.MaSP)}
                          aria-label={`Xóa sản phẩm ${p.TenSanPham}`}
                          className="p-1.5 text-slate-400 hover:text-[#DC2626] dark:hover:text-red-400 rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Quick Add Product Row */}
            <form
              onSubmit={handleCreateProduct}
              className="p-5 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 space-y-3"
            >
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Thêm dòng sản phẩm mới vào Tab SanPham
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                <input
                  type="text"
                  value={newMaSp}
                  onChange={(e) => setNewMaSp(e.target.value)}
                  placeholder="Mã SP (VD: PK05)"
                  aria-label="Mã sản phẩm"
                  className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
                <input
                  type="text"
                  value={newTenSp}
                  onChange={(e) => setNewTenSp(e.target.value)}
                  placeholder="Tên sản phẩm *"
                  aria-label="Tên sản phẩm"
                  className="px-3 py-1.5 text-xs bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
                <input
                  type="text"
                  value={newPhanLoai}
                  onChange={(e) => setNewPhanLoai(e.target.value)}
                  placeholder="Màu / Size"
                  aria-label="Phân loại size màu"
                  className="px-3 py-1.5 text-xs bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
                <input
                  type="number"
                  value={newGiaBan}
                  onChange={(e) => setNewGiaBan(e.target.value)}
                  placeholder="Giá bán (VNĐ) *"
                  aria-label="Giá bán"
                  className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
                <input
                  type="number"
                  value={newTonKho}
                  onChange={(e) => setNewTonKho(e.target.value)}
                  placeholder="Tồn kho"
                  aria-label="Tồn kho"
                  className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
                <input
                  type="text"
                  value={newKhuyenMai}
                  onChange={(e) => setNewKhuyenMai(e.target.value)}
                  placeholder="Khuyến mãi"
                  aria-label="Khuyến mãi"
                  className="px-3 py-1.5 text-xs bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="text"
                  value={newMoTa}
                  onChange={(e) => setNewMoTa(e.target.value)}
                  placeholder="Mô tả ngắn sản phẩm để AI tư vấn chất liệu, form dáng..."
                  aria-label="Mô tả ngắn sản phẩm"
                  className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-[#0068FF] rounded-lg hover:bg-[#0056D6] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Thêm sản phẩm
                </button>
              </div>
              {productError && (
                <p className="text-xs font-medium text-[#DC2626] dark:text-red-400" role="alert">
                  {productError}
                </p>
              )}
            </form>
          </div>
        )}

        {/* TAB 3: KichBan_FAQ */}
        {activeTab === 'KichBan_FAQ' && (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-mono font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-6">ChuDe</th>
                    <th className="py-2.5 px-4">CauHoiThuongGap</th>
                    <th className="py-2.5 px-4">CauTraLoiChuan</th>
                    <th className="py-2.5 px-6 text-right">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {faqs.map((faq) => (
                    <tr key={faq.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-6 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {faq.ChuDe}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-200">{faq.CauHoiThuongGap}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 leading-relaxed">
                        {faq.CauTraLoiChuan}
                      </td>
                      <td className="py-3 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteFaq(faq.id)}
                          aria-label={`Xóa kịch bản FAQ ${faq.ChuDe}`}
                          className="p-1.5 text-slate-400 hover:text-[#DC2626] dark:hover:text-red-400 rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form
              onSubmit={handleCreateFaq}
              className="p-5 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 space-y-3"
            >
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Thêm kịch bản FAQ mới</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={newChuDe}
                  onChange={(e) => setNewChuDe(e.target.value)}
                  placeholder="Chủ đề (VD: Bảo hành)"
                  aria-label="Chủ đề FAQ"
                  className="px-3 py-1.5 text-xs bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
                <input
                  type="text"
                  value={newCauHoi}
                  onChange={(e) => setNewCauHoi(e.target.value)}
                  placeholder="Câu hỏi thường gặp *"
                  aria-label="Câu hỏi thường gặp"
                  className="px-3 py-1.5 text-xs bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCauTraLoi}
                    onChange={(e) => setNewCauTraLoi(e.target.value)}
                    placeholder="Câu trả lời chuẩn *"
                    aria-label="Câu trả lời chuẩn"
                    className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0068FF]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0068FF] rounded-lg hover:bg-[#0056D6] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm
                  </button>
                </div>
              </div>
              {faqError && (
                <p className="text-xs font-medium text-[#DC2626] dark:text-red-400" role="alert">
                  {faqError}
                </p>
              )}
            </form>
          </div>
        )}

        {/* TAB 4: DonHang_CRM */}
        {activeTab === 'DonHang_CRM' && (
          <div className="overflow-x-auto">
            {orders.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Chưa có đơn hàng nào. Hãy chạy kịch bản chốt đơn ở phòng giả lập AI để xem tool upsert_order ghi trực tiếp vào đây.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-mono font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-6">ThoiGian</th>
                    <th className="py-2.5 px-4">TenKhachHang</th>
                    <th className="py-2.5 px-4">SoDienThoai</th>
                    <th className="py-2.5 px-4">SanPhamDat</th>
                    <th className="py-2.5 px-4 text-right">TongTien</th>
                    <th className="py-2.5 px-4">TrangThaiDon</th>
                    <th className="py-2.5 px-6">Postgres Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {orders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-6 font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {ord.ThoiGian}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{ord.TenKhachHang}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[200px] truncate">
                          {ord.DiaChi}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                        {ord.SoDienThoai}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 max-w-[240px]">
                        <div>{ord.SanPhamDat}</div>
                        {ord.GhiChu && (
                          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                            {ord.GhiChu}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                        {formatVnd(ord.TongTien)}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={ord.TrangThaiDon}
                          onChange={(e) =>
                            onUpdateOrderStatus(ord.id, e.target.value as OrderRow['TrangThaiDon'])
                          }
                          aria-label={`Trạng thái đơn hàng của ${ord.TenKhachHang}`}
                          className="px-2 py-1 text-xs font-mono bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0068FF]"
                        >
                          <option value="MOI_CHOT">MOI_CHOT</option>
                          <option value="DA_XAC_NHAN">DA_XAC_NHAN</option>
                          <option value="DANG_GIAO">DANG_GIAO</option>
                          <option value="HOAN_THANH">HOAN_THANH</option>
                        </select>
                      </td>
                      <td className="py-3 px-6 whitespace-nowrap font-medium text-[#16A34A] dark:text-emerald-400">
                        {ord.synced_to_sheet ? 'Đã đồng bộ' : 'Đang chờ'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
