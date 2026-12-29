"use client";

import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  Upload,
  Download,
  Plus,
  Filter,
  X,
  FileSpreadsheet,
  Loader2,
  CheckCircle,
  AlertCircle,
  Edit2,
  Trash2,
  ArrowLeft
} from 'lucide-react';
import { useRouter } from "next/navigation";
import { isNotParticipatedStatus, resultStatusLabel } from "@/app/lib/tenders/utils";
import MoneyInput from "@/components/MoneyInput";
const API = `${process.env.NEXT_PUBLIC_API_BASE_URL}/api/MdTable`;
const PAGE_SIZE = 100;

const normalizeSearchText = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

interface MdTableDto {
  id?: number;
  tenderNo: string;
  endUser?: string | null;
  state?: string | null;
  area?: string | null;
  marketing?: string | null;
  sales?: string | null;
  tenderCategory?: string | null;
  existingVendor?: string | null;
  existingBrand?: string | null;
  existingQuantity?: number | null;
  contractDuration?: string | null;
  contractEndDate?: string | null;
  contractEndDateNext?: string | null;   // 🆕 Section 3 - determines which "year" this row belongs to
  expectedTenderOpenDate?: string | null;
  tenderOpenDate?: string | null;
  specsRequirement?: string | null;
  budget?: number | null;
  companyName?: string | null;           // 🆕 Section 4 - multi-select, comma-separated
  submissionPrice?: number | null;
  remarkSubmissionprice?: string | null; // 🆕 Section 4
  proposedBrand?: string | null;         // moved to Section 4 - multi-select, comma-separated
  updateRemark?: string | null;          // 🆕 Section 5 "Remark"
  resultStatus?: string | null;
  opportunityLifecycle?: string | null;
  awardedVendor?: string | null;
  awardedBrand?: string | null;
  awardedAmount?: number | null;
  awardedVariance?: string | null;
}

export default function TenderManagementPage() {
  const router = useRouter();
  const [data, setData] = useState<MdTableDto[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [globalSearch, setGlobalSearch] = useState<string>('');
  const [currentPage, setCurrentPage] = useState(1);

  // 🔍 扩展后的列过滤器状态
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({
    tenderNo: '',
    endUser: '',
    state: '',
    marketing: '',
    sales: '',
    awardedBrand: '',
    resultStatus: '',
    contractEndYear: '',
    contractEndNextYear: '',    // 🆕 Contract End Date (Next) 年份筛选
    expectedTenderOpenYear: '',
    tenderOpenYear: ''
  });

  const [showFilterPanel, setShowFilterPanel] = useState<boolean>(false);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
  const [uploading, setUploading] = useState<boolean>(false);

  const initialFormState: Partial<MdTableDto> = {
    tenderNo: '',
    endUser: '',
    state: '',
    area: '',
    marketing: '',
    sales: '',
    tenderCategory: '',
    existingVendor: '',
    existingBrand: '',
    existingQuantity: null,
    contractDuration: '',
    contractEndDate: '',
    contractEndDateNext: '', // 🆕
    expectedTenderOpenDate: '',
    tenderOpenDate: '',
    specsRequirement: '',
    budget: null,
    companyName: '',           // 🆕
    remarkSubmissionprice: '', // 🆕
    proposedBrand: '',
    updateRemark: '',          // 🆕
    resultStatus: 'Pending',
    opportunityLifecycle: 'Active',
    awardedVendor: '',
    awardedBrand: '',
    awardedAmount: null
  };

  const [formRecord, setFormRecord] = useState<Partial<MdTableDto>>(initialFormState);
  const [closeOpportunityIds, setCloseOpportunityIds] = useState<number[]>([]);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // 🆕 自动补全相关的选项清单 (Existing Vendor 用)
  const [existingVendors, setExistingVendors] = useState<string[]>([]);

  const showToast = (message: string, type: 'success' | 'error') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchTenders = async (): Promise<MdTableDto[] | null> => {
    setLoading(true);
    try {
      const res = await fetch(API);
      if (!res.ok) throw new Error('Failed to fetch data');
      const result: MdTableDto[] = await res.json();
      setData(result);
      return result;
    } catch (error) {
      console.error(error);
      showToast('Error loading database records.', 'error');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const fetchExistingVendors = async () => {
    try {
      const res = await fetch(`${API}/existing-vendors`);
      if (!res.ok) throw new Error('Failed to fetch vendors');
      setExistingVendors(await res.json());
    } catch (error) {
      console.error(error);
      // 静默失败即可,不影响主流程,不用 toast 打扰使用者
    }
  };

  useEffect(() => {
    fetchTenders();
    fetchExistingVendors();
  }, []);

  // 动态提取现有数据里的所有可用年份，供下拉菜单使用
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    data.forEach(item => {
      if (item.contractEndDate) years.add(new Date(item.contractEndDate).getFullYear().toString());
      if (item.contractEndDateNext) years.add(new Date(item.contractEndDateNext).getFullYear().toString());
      if (item.expectedTenderOpenDate) years.add(new Date(item.expectedTenderOpenDate).getFullYear().toString());
      if (item.tenderOpenDate) years.add(new Date(item.tenderOpenDate).getFullYear().toString());
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a)); // 降序排列
  }, [data]);

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    const formData = new FormData();
    formData.append('file', files[0]);

    try {
      const res = await fetch(`${API}/import`, { method: 'POST', body: formData });
      const result = await res.json();
      if (res.ok) {
        showToast(result.message || 'Excel imported successfully!', 'success');
        fetchTenders();
      } else {
        throw new Error(result.message || 'Import failed');
      }
    } catch (error: any) {
      showToast(error.message || 'Failed to import Excel.', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleExportExcel = () => {
    try {
      showToast('Generating Excel report...', 'success');
      // When the table is showing every loaded row, use the compact API call.
      // Sending hundreds of IDs in the query string can exceed the reverse
      // proxy URL limit and return HTTP 414.
      if (filteredData.length === data.length) {
        window.location.href = `${API}/export?filtered=false`;
        return;
      }

      const params = new URLSearchParams({ filtered: 'true' });
      filteredData.forEach(item => {
        if (item.id != null) params.append('ids', String(item.id));
      });
      const exportUrl = `${API}/export?${params.toString()}`;
      if (exportUrl.length > 7000) {
        showToast('This filtered result is too large for the current export URL. Please narrow the filters and try again.', 'error');
        return;
      }
      window.location.href = exportUrl;
    } catch (error) {
      showToast('Export failed.', 'error');
    }
  };

const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!formRecord.tenderNo?.trim()) {
      setFormError('Tender No. is required.');
      return;
    }

    // 💡 改为校验 expectedTenderOpenDate（同时将空字符串或未填项转为 null 传给后端）
    if (!formRecord.expectedTenderOpenDate) {
      setFormError('Expected Open Date is required.');
      return;
    }

    const isEdit = modalMode === 'edit';
    const selectedPreviousOpportunities = !isEdit
      ? data.filter((item) => item.id != null && closeOpportunityIds.includes(item.id) && item.opportunityLifecycle?.toLowerCase() !== 'closed')
      : [];
    if (selectedPreviousOpportunities.length > 0 && !window.confirm(
      `Create this new opportunity and close ${selectedPreviousOpportunities.length} selected previous opportunity record(s)? Their tender result and historical data will be kept.`
    )) return;

    const url = isEdit ? `${API}/${formRecord.id}` : API;
    const method = isEdit ? 'PUT' : 'POST';

    // 💡 构造提交给后端的 Payload，把空的字符串日期处理为 null，防止后端 400 报错
    const payload = {
      ...formRecord,
      opportunityLifecycle: isEdit ? (formRecord.opportunityLifecycle ?? 'Active') : 'Active',
      contractEndDate: formRecord.contractEndDate || null,
      contractEndDateNext: formRecord.contractEndDateNext || null,
      expectedTenderOpenDate: formRecord.expectedTenderOpenDate || null,
      tenderOpenDate: formRecord.tenderOpenDate || null,
    };

    try {
      const res = await fetch(url, {
        method: method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload) // 传递处理后的 payload
      });

      if (res.status === 409) {
        const errorText = await res.text();
        setFormError(errorText || 'Record already exists!');
        return;
      }

      if (!res.ok) throw new Error('Failed to save record.');

      const failedCloseIds: number[] = [];
      for (const previous of selectedPreviousOpportunities) {
        if (previous.id == null) continue;
        try {
          const closeResponse = await fetch(`${API}/${previous.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...previous, opportunityLifecycle: 'Closed' }),
          });
          if (!closeResponse.ok) failedCloseIds.push(previous.id);
        } catch {
          failedCloseIds.push(previous.id);
        }
      }

      const refreshedRows = await fetchTenders();
      const lifecycleNotPersisted = selectedPreviousOpportunities
        .filter((item) => item.id != null && !failedCloseIds.includes(item.id))
        .filter((item) => refreshedRows?.find((fresh) => fresh.id === item.id)?.opportunityLifecycle?.toLowerCase() !== 'closed')
        .map((item) => item.id as number);
      const closeFailures = new Set([...failedCloseIds, ...lifecycleNotPersisted]);

      if (closeFailures.size > 0) {
        showToast(`New opportunity saved, but ${closeFailures.size} previous record(s) could not be confirmed closed. Check that the backend supports opportunityLifecycle.`, 'error');
      } else {
        showToast(isEdit ? 'Record updated successfully.' : 'Record added successfully.', 'success');
      }
      setIsModalOpen(false);
      setFormRecord(initialFormState);
      setCloseOpportunityIds([]);
      fetchExistingVendors();
    } catch (error) {
      setFormError(error instanceof Error && error.message !== 'Failed to save record.'
        ? error.message
        : 'Error saving data row. Please try again.');
    }
  };

  const handleDelete = async (id: number | undefined, tenderNo: string) => {
    if (id === undefined) return;
    if (!window.confirm(`Are you sure you want to delete Tender No: ${tenderNo}?`)) return;

    try {
      const res = await fetch(`${API}/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete row.');
      showToast('Record deleted successfully.', 'success');
      fetchTenders();
    } catch (error) {
      showToast('Error deleting row.', 'error');
    }
  };

  const openEditModal = (item: MdTableDto) => {
    setModalMode('edit');
    setFormError(null);
    setCloseOpportunityIds([]);
    setFormRecord({
      ...item,
      opportunityLifecycle: item.opportunityLifecycle ?? 'Active',
      contractEndDate: item.contractEndDate ? item.contractEndDate.split('T')[0] : '',
      contractEndDateNext: item.contractEndDateNext ? item.contractEndDateNext.split('T')[0] : '',
      expectedTenderOpenDate: item.expectedTenderOpenDate ? item.expectedTenderOpenDate.split('T')[0] : '',
      tenderOpenDate: item.tenderOpenDate ? item.tenderOpenDate.split('T')[0] : '',
    });
    setIsModalOpen(true);
  };

  const openAddModal = () => {
    setModalMode('add');
    setFormError(null);
    setCloseOpportunityIds([]);
    setFormRecord(initialFormState);
    setIsModalOpen(true);
  };

  const matchingEndUserOpportunities = useMemo(() => {
    if (!isModalOpen || modalMode !== 'add') return [];
    const query = normalizeSearchText(formRecord.endUser ?? '');
    const terms = query.split(/\s+/).filter(Boolean);
    if (query.length < 3 || terms.length === 0) return [];
    return data
      .filter((item) => {
        const existingEndUser = normalizeSearchText(item.endUser ?? '');
        return existingEndUser && terms.every((term) => existingEndUser.includes(term));
      })
      .sort((a, b) => (b.tenderOpenDate ?? b.expectedTenderOpenDate ?? '').localeCompare(a.tenderOpenDate ?? a.expectedTenderOpenDate ?? ''));
  }, [data, formRecord.endUser, isModalOpen, modalMode]);

  // 🔍 核心多维度复合过滤网格
  const filteredData = useMemo(() => {
    return data.filter(item => {
      // 1. 全局模糊搜索
      if (globalSearch.trim() !== '') {
        const searchTerms = normalizeSearchText(globalSearch).split(/\s+/).filter(Boolean);
        if (searchTerms.length === 0) return false;
        const searchableText = normalizeSearchText(Object.values(item)
          .filter((value) => value !== null && value !== undefined)
          .map(String)
          .join(' '));
        if (!searchTerms.every((term) => searchableText.includes(term))) return false;
      }

      // 2. 文本与状态过滤器
      const textFilters = ['tenderNo', 'endUser', 'state', 'marketing', 'sales', 'awardedBrand', 'resultStatus'];
      for (const key of textFilters) {
        const filterValue = columnFilters[key];
        if (filterValue && filterValue.trim() !== '') {
          const itemValue = item[key as keyof MdTableDto];
          if (itemValue === null || itemValue === undefined) return false;
          if (!String(itemValue).toLowerCase().includes(filterValue.toLowerCase())) {
            return false;
          }
        }
      }

      // 3. 年份过滤器逻辑
      if (columnFilters.contractEndYear) {
        if (!item.contractEndDate) return false;
        const y = new Date(item.contractEndDate).getFullYear().toString();
        if (y !== columnFilters.contractEndYear) return false;
      }

      if (columnFilters.contractEndNextYear) {
        if (!item.contractEndDateNext) return false;
        const y = new Date(item.contractEndDateNext).getFullYear().toString();
        if (y !== columnFilters.contractEndNextYear) return false;
      }

      if (columnFilters.expectedTenderOpenYear) {
        if (!item.expectedTenderOpenDate) return false;
        const y = new Date(item.expectedTenderOpenDate).getFullYear().toString();
        if (y !== columnFilters.expectedTenderOpenYear) return false;
      }

      if (columnFilters.tenderOpenYear) {
        if (!item.tenderOpenDate) return false;
        const y = new Date(item.tenderOpenDate).getFullYear().toString();
        if (y !== columnFilters.tenderOpenYear) return false;
      }

      return true;
    });
  }, [data, globalSearch, columnFilters]);

  const totalPages = Math.max(1, Math.ceil(filteredData.length / PAGE_SIZE));
  const pageData = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredData.slice(start, start + PAGE_SIZE);
  }, [filteredData, currentPage]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const handleColumnFilterChange = (columnName: string, value: string) => {
    setCurrentPage(1);
    setColumnFilters(prev => ({ ...prev, [columnName]: value }));
  };

  const clearAllFilters = () => {
    setCurrentPage(1);
    setColumnFilters({
      tenderNo: '',
      endUser: '',
      state: '',
      marketing: '',
      sales: '',
      awardedBrand: '',
      resultStatus: '',
      contractEndYear: '',
      contractEndNextYear: '',
      expectedTenderOpenYear: '',
      tenderOpenYear: ''
    });
    setGlobalSearch('');
  };

  const formatCurrency = (amount: number | null | undefined) => {
    if (amount === null || amount === undefined) return '-';
    return new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' }).format(amount).replace('MYR', 'RM');
  };

  const formatDate = (dateString: string | null | undefined) => {
    if (!dateString) return '-';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
  };

  const MARKETING_PERSONS = ['Khloe', 'Sonia', 'Syafiqah', 'Liah'];
  const SALES_PERSONS = ['Husni', 'Husna', 'Hannah', 'Aina', 'Ikhwan'];

  return (
    <div className="h-screen bg-slate-50 p-6 text-slate-800 font-sans flex flex-col overflow-hidden"> 
      {toast && (
        <div className={`fixed top-4 right-4 z-[100] flex items-center space-x-2 px-4 py-3 rounded-lg shadow-lg text-white transition-all duration-300 ${toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'}`}>
          {toast.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
          <span className="text-sm font-medium">{toast.message}</span>
        </div>
      )}

      {/* 顶部操作条 */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6 space-y-4 md:space-y-0">
        <div className="flex items-start gap-3">
          <button
            onClick={() => window.history.back()}
            className="mt-1 p-1.5 hover:bg-slate-200 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200 bg-white shadow-sm transition"
            title="Back to previous page"
          >
            <ArrowLeft size={16} />
          </button>

          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="text-indigo-600" />
              Master Tender Database
            </h1>
            <p className="text-sm text-slate-500 mt-1">Manage, import, export, and dynamically filter logistics department tender logs.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center space-x-2 px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shadow-sm transition">
            {uploading ? <Loader2 size={16} className="animate-spin text-slate-500" /> : <Upload size={16} className="text-slate-500" />}
            <span>{uploading ? 'Importing...' : 'Import Excel'}</span>
            <input type="file" accept=".xlsx, .xls" className="hidden" onChange={handleImportExcel} disabled={uploading} />
          </label>

          <button
            onClick={handleExportExcel}
            className="flex items-center space-x-2 px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 shadow-sm transition"
          >
            <Download size={16} className="text-slate-500" />
            <span>Export Excel</span>
          </button>

          <button
            onClick={openAddModal}
            className="flex items-center space-x-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium shadow-sm transition"
          >
            <Plus size={16} />
            <span>Add Opportunity</span>
          </button>
        </div>
      </div>

      {/* 🔍 增强版高级条件搜索控制台 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 mb-6">
        <div className="flex flex-col sm:flex-row items-center gap-4">
          <div className="relative w-full sm:flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search any field or enter keywords in any order..."
              value={globalSearch}
              onChange={(e) => { setGlobalSearch(e.target.value); setCurrentPage(1); }}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
            />
          </div>

          <div className="flex w-full sm:w-auto items-center justify-end gap-2">
            <button
              onClick={() => setShowFilterPanel(!showFilterPanel)}
              className={`flex items-center space-x-2 px-4 py-2 border rounded-lg text-sm font-medium transition ${showFilterPanel ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
            >
              <Filter size={16} />
              <span>Advanced Filter Panel</span>
              {Object.values(columnFilters).filter(Boolean).length > 0 && (
                <span className="ml-1 px-2 py-0.5 text-xs bg-indigo-600 text-white rounded-full">
                  {Object.values(columnFilters).filter(Boolean).length}
                </span>
              )}
            </button>

            {(globalSearch || Object.values(columnFilters).filter(Boolean).length > 0) && (
              <button
                onClick={clearAllFilters}
                className="flex items-center space-x-1 px-3 py-2 text-sm font-medium text-rose-600 hover:text-rose-700 transition"
              >
                <X size={14} />
                <span>Clear Filters</span>
              </button>
            )}
          </div>
        </div>

        {showFilterPanel && (
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4 mt-4 pt-4 border-t border-slate-100">
            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">State</label>
              <input type="text" value={columnFilters.state} onChange={(e) => handleColumnFilterChange('state', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="Filter State..." />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Marketing</label>
              <input type="text" value={columnFilters.marketing} onChange={(e) => handleColumnFilterChange('marketing', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="Filter Marketing..." />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Salesperson</label>
              <input type="text" value={columnFilters.sales} onChange={(e) => handleColumnFilterChange('sales', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="Filter Salesperson..." />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Awarded Brand</label>
              <input type="text" value={columnFilters.awardedBrand} onChange={(e) => handleColumnFilterChange('awardedBrand', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="Filter Brand..." />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Result Status</label>
              <select value={columnFilters.resultStatus} onChange={(e) => handleColumnFilterChange('resultStatus', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500">
                <option value="">All Statuses</option>
                <option value="Not Participated">Not Participated</option>
                <option value="Win">Win</option>
                <option value="Lose">Lose</option>
                <option value="Pending">Pending</option>
              </select>
            </div>

            <div className="p-3 bg-amber-50/60 border border-amber-100 rounded-xl col-span-2 md:col-span-4 lg:col-span-5 grid grid-cols-1 sm:grid-cols-4 gap-3 mt-1">
              <div>
                <label className="block text-xs font-bold text-amber-900 uppercase mb-1">📆 Contract End Year</label>
                <select value={columnFilters.contractEndYear} onChange={(e) => handleColumnFilterChange('contractEndYear', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-amber-200 rounded-md bg-white focus:outline-none text-slate-700">
                  <option value="">All Years</option>
                  {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-rose-900 uppercase mb-1">📆 Contract End (Next) Year</label>
                <select value={columnFilters.contractEndNextYear} onChange={(e) => handleColumnFilterChange('contractEndNextYear', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-rose-200 rounded-md bg-white focus:outline-none text-slate-700">
                  <option value="">All Years</option>
                  {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-emerald-900 uppercase mb-1">📆 Expected Tender Open Year</label>
                <select value={columnFilters.expectedTenderOpenYear} onChange={(e) => handleColumnFilterChange('expectedTenderOpenYear', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-emerald-200 rounded-md bg-white focus:outline-none text-slate-700">
                  <option value="">All Years</option>
                  {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-indigo-900 uppercase mb-1">📆 Actual Tender Open Year</label>
                <select value={columnFilters.tenderOpenYear} onChange={(e) => handleColumnFilterChange('tenderOpenYear', e.target.value)} className="w-full px-3 py-1.5 text-xs border border-indigo-200 rounded-md bg-white focus:outline-none text-slate-700">
                  <option value="">All Years</option>
                  {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 数据明细表格 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex-1 flex flex-col min-h-0">
        <div className="overflow-auto flex-1 min-h-0">
          <table className="w-full text-left border-separate border-spacing-0 table-auto">
            <thead className="text-xs font-bold text-slate-600 tracking-wider sticky top-0 z-20">
              <tr className="bg-slate-100 text-slate-900">
                <th rowSpan={2} className="w-[52px] min-w-[52px] px-2 py-2 text-center bg-slate-200 text-slate-900 border-b border-r border-slate-300 sticky left-0 z-30">No.</th>
                <th colSpan={1} className="px-4 py-2 text-center bg-slate-200 text-slate-900 border-b border-r border-slate-300 sticky left-[52px] z-30">Actions</th>
                <th colSpan={6} className="px-4 py-2 text-center bg-indigo-50 text-indigo-900 border-b border-r border-slate-200">Category & Current Contract</th>
                <th colSpan={6} className="px-4 py-2 text-center bg-amber-50 text-amber-900 border-b border-r border-slate-200">Planning & Requirements</th>
                <th colSpan={5} className="px-4 py-2 text-center bg-sky-50 text-sky-900 border-b border-r border-slate-200">Tender Planning</th>
                <th colSpan={3} className="px-4 py-2 text-center bg-purple-50 text-purple-900 border-b border-r border-slate-200">Submission Info</th>
                <th colSpan={6} className="px-4 py-2 text-center bg-emerald-50 text-emerald-950 border-b border-slate-200">Result Outcomes</th>
                <th colSpan={1} className="px-4 py-2 text-center bg-red-50 text-red-950 border-b border-l border-slate-200">Variance</th>
              </tr>
              <tr className="bg-slate-50 text-slate-700 text-[11px] uppercase">
                <th className="px-4 py-3 font-semibold text-center min-w-[90px] border-b border-r border-slate-300 sticky left-[52px] z-30 bg-slate-50">Action</th>
                <th className="px-4 py-3 font-semibold min-w-[220px] border-b border-slate-300 sticky left-[142px] z-30 bg-slate-50 shadow-[2px_0_4px_rgba(15,23,42,0.08)]">End User</th>
                <th className="px-4 py-3 font-semibold min-w-[180px] border-b border-slate-200">Tender No.</th>
                <th className="px-4 py-3 font-semibold min-w-[120px] border-b border-slate-200">State</th>
                <th className="px-4 py-3 font-semibold min-w-[120px] border-b border-slate-200">Area</th>
                <th className="px-4 py-3 font-semibold min-w-[100px] border-b border-slate-200">Marketing</th>
                <th className="px-4 py-3 font-semibold min-w-[100px] border-b border-r border-slate-300">Sales</th>
                <th className="px-4 py-3 font-semibold min-w-[120px] border-b border-slate-300">Category</th>
                <th className="px-4 py-3 font-semibold min-w-[150px] border-b border-slate-200">Existing Vendor</th>
                <th className="px-4 py-3 font-semibold min-w-[110px] border-b border-slate-200">Existing Brand</th>
                <th className="px-4 py-3 font-semibold min-w-[90px] border-b border-slate-200">Existing Qty</th>
                <th className="px-4 py-3 font-semibold min-w-[90px] border-b border-slate-200">Duration</th>
                <th className="px-4 py-3 font-semibold min-w-[120px] border-b border-r border-slate-300 border-slate-200">End Date</th>
                <th className="px-4 py-3 font-semibold min-w-[120px] border-b border-slate-300">Open Date</th>
                <th className="px-4 py-3 font-semibold min-w-[240px] border-b border-slate-200">Specs Requirement</th>
                <th className="px-4 py-3 font-semibold min-w-[120px] border-b border-slate-200">Budget</th>
                <th className="px-4 py-3 font-semibold min-w-[120px] border-b border-slate-200">End Date (Next)</th>
                <th className="px-4 py-3 font-semibold min-w-[130px] border-b border-r border-slate-300 bg-rose-50 text-rose-900">Expected Open (Next) *</th>
                <th className="px-4 py-3 font-semibold min-w-[160px] border-b border-slate-200">Company Name</th>
                <th className="px-4 py-3 font-semibold min-w-[140px] border-b border-slate-200">Proposed Brand</th>
                <th className="px-4 py-3 font-semibold min-w-[160px] border-b border-r border-slate-300">Remark (Submission)</th>
                <th className="px-4 py-3 font-semibold min-w-[100px] border-b border-slate-200">Status</th>
                <th className="px-4 py-3 font-semibold min-w-[130px] border-b border-slate-200">Opportunity Lifecycle</th>
                <th className="px-4 py-3 font-semibold min-w-[160px] border-b border-slate-200">Awarded Vendor</th>
                <th className="px-4 py-3 font-semibold min-w-[120px] border-b border-slate-200">Awarded Brand</th>
                <th className="px-4 py-3 font-semibold min-w-[135px] border-b border-slate-200">Awarded Amt</th>
                <th className="px-4 py-3 font-semibold min-w-[150px] border-b border-slate-200">Remark</th>
                <th className="px-4 py-3 font-semibold min-w-[110px] border-b border-l border-slate-300 bg-red-50 text-red-900">Variance</th>
              </tr>
            </thead>
            <tbody className="text-xs text-slate-600">
              {loading ? (
                <tr>
                  <td colSpan={29} className="px-4 py-12 text-center text-slate-400 border-b border-slate-200">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
                      <span>Loading records...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredData.length === 0 ? (
                <tr>
                  <td colSpan={29} className="px-4 py-12 text-center text-slate-400 border-b border-slate-200">
                    No records found matching the specified query filters.
                  </td>
                </tr>
              ) : (
                pageData.map((item, index) => (
                  <tr key={(item.id ?? item.tenderNo) + '-' + index} className="hover:bg-slate-50/80 transition duration-150 group">
                    <td className="w-[52px] min-w-[52px] px-2 py-3 text-center tabular-nums text-slate-500 border-b border-r border-slate-300 sticky left-0 bg-white group-hover:bg-slate-50 transition z-10">{(currentPage - 1) * PAGE_SIZE + index + 1}</td>
                    <td className="px-4 py-3 text-center border-b border-r border-slate-300 sticky left-[52px] bg-white group-hover:bg-slate-50 transition z-10">
                      <div className="flex items-center justify-center space-x-2">
                        <button
                          onClick={() => openEditModal(item)}
                          className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded transition"
                          title="Edit Tender Row"
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          onClick={() => handleDelete(item.id, item.tenderNo)}
                          className="p-1 text-slate-500 hover:text-rose-600 hover:bg-slate-100 rounded transition"
                          title="Delete Row"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 min-w-[220px] whitespace-normal break-words border-b border-slate-300 sticky left-[142px] z-10 bg-white group-hover:bg-slate-50 transition shadow-[2px_0_4px_rgba(15,23,42,0.08)]" title={item.endUser || ''}>{item.endUser || '-'}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 break-all border-b border-slate-200">{item.tenderNo}</td>
                    <td className="px-4 py-3 border-b border-slate-200">{item.state || '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-200">{item.area || '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-200"><span className="px-2 py-0.5 rounded-full bg-slate-100 font-medium">{item.marketing || '-'}</span></td>
                    <td className="px-4 py-3 border-b border-r border-slate-300">{item.sales || '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-300 font-medium text-indigo-700">{item.tenderCategory || '-'}</td>
                    <td className="px-4 py-3 min-w-[150px] whitespace-normal break-words border-b border-slate-200">{item.existingVendor || '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-200">{item.existingBrand || '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-200">{item.existingQuantity ?? '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-200">{item.contractDuration ? `${item.contractDuration} Mths` : '-'}</td>
                    <td className="px-4 py-3 border-r border-b border-slate-200">{formatDate(item.contractEndDate)}</td>
                    <td className="px-4 py-3 border-b border-slate-300">{formatDate(item.tenderOpenDate)}</td>
                    <td className="px-4 py-3 border-b  border-slate-200 whitespace-pre-line text-slate-600 text-[11px] leading-relaxed max-w-[240px] font-mono">{item.specsRequirement || '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-200 font-semibold">{formatCurrency(item.budget)}</td>
                    <td className="px-4 py-3 border-b border-slate-200">{formatDate(item.contractEndDateNext)}</td>
                    <td className="px-4 py-3 border-b border-r border-slate-300 bg-rose-50/40 font-medium text-rose-900">{formatDate(item.expectedTenderOpenDate)}</td>
                    <td className="px-4 py-3 min-w-[160px] whitespace-normal break-words border-b border-slate-200">{item.companyName || '-'}</td>
                    <td className="px-4 py-3 min-w-[140px] whitespace-normal break-words border-b border-slate-200">{item.proposedBrand || '-'}</td>
                    <td className="px-4 py-3 border-b border-r border-slate-300 whitespace-pre-line break-words max-w-[160px]">
                      {item.remarkSubmissionprice || '-'}
                    </td>
                    <td className="px-4 py-3 border-b border-slate-200">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        item.resultStatus === 'Win' ? 'bg-emerald-100 text-emerald-800' :
                        item.resultStatus === 'Lose' ? 'bg-rose-100 text-rose-800' :
                        isNotParticipatedStatus(item.resultStatus) ? 'bg-blue-100 text-blue-800' :
                        'bg-amber-100 text-amber-800'
                      }`}>
                        {resultStatusLabel(item.resultStatus || 'Pending')}
                      </span>
                    </td>
                    <td className="px-4 py-3 border-b border-slate-200">
                      <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${item.opportunityLifecycle?.toLowerCase() === 'closed' ? 'bg-slate-200 text-slate-700' : 'bg-cyan-100 text-cyan-800'}`}>
                        {item.opportunityLifecycle?.toLowerCase() === 'closed' ? 'Closed' : 'Active'}
                      </span>
                    </td>
                    <td className="px-4 py-3 max-w-[150px] truncate border-b border-slate-200">{item.awardedVendor || '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-200">{item.awardedBrand || '-'}</td>
                    <td className="px-4 py-3 border-b border-slate-200 font-semibold text-slate-900">{formatCurrency(item.awardedAmount)}</td>
                    <td className="px-4 py-3 border-b border-r border-slate-300 whitespace-pre-line break-words max-w-[160px]">{item.updateRemark || '-'}</td>
                    <td className={`px-4 py-3 font-bold border-b bg-emerald-50/30 ${
                      item.awardedVariance?.startsWith('-') ? 'text-rose-600' : item.awardedVariance ? 'text-emerald-600' : 'text-slate-400'
                    }`}>
                      {item.awardedVariance || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-3 border-t border-slate-200 bg-white px-4 py-3 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>
            {filteredData.length === 0
              ? 'No records'
              : `Showing ${(currentPage - 1) * PAGE_SIZE + 1}–${Math.min(currentPage * PAGE_SIZE, filteredData.length)} of ${filteredData.length} records`}
          </span>
          <div className="flex items-center gap-2">
            <span className="mr-2">Page {currentPage} of {totalPages}</span>
            <button type="button" disabled={currentPage <= 1 || loading} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
            <button type="button" disabled={currentPage >= totalPages || loading} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>

      {/* 模态弹窗：全字段表单 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-3xl overflow-hidden">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
              <h3 className="text-base font-bold text-slate-900">{modalMode === 'edit' ? 'Edit Tender Record' : 'Add New Tender Opportunity'}</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-500"><X size={18} /></button>
            </div>

            <form onSubmit={handleFormSubmit}>
              <div className="p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 max-h-[560px] overflow-y-auto">
                {formError && (
                  <div role="alert" className="sm:col-span-3 sticky top-0 z-10 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-sm">
                    <span>{formError}</span>
                    <button type="button" onClick={() => setFormError(null)} className="shrink-0 font-semibold text-rose-700 hover:text-rose-900" aria-label="Dismiss error">
                      Dismiss
                    </button>
                  </div>
                )}

                {/* 1. Opportunity Details */}
                <div className="sm:col-span-3 border-b border-slate-100 pb-1">
                  <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider">1. Opportunity Details</span>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tender No. * (must be unique)</label>
                  <input required type="text" maxLength={100} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 bg-slate-50 disabled:opacity-70" value={formRecord.tenderNo} onChange={e => setFormRecord({...formRecord, tenderNo: e.target.value})} placeholder="QT25000000" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">End User</label>
                  <input
                    type="text"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                    value={formRecord.endUser || ''}
                    onChange={e => {
                      const formatted = e.target.value.replace(
                        /\w\S*/g,
                        txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase()
                      );
                      setCloseOpportunityIds([]);
                      setFormRecord({ ...formRecord, endUser: formatted });
                    }}
                  />
                </div>
                {matchingEndUserOpportunities.length > 0 && (
                  <div className="sm:col-span-3 rounded-lg border border-cyan-200 bg-cyan-50/60 p-3">
                    <div className="mb-3">
                      <p className="text-sm font-semibold text-cyan-950">Previous opportunities found for this End User</p>
                      <p className="mt-1 text-xs text-cyan-900">Review the matching records. Select only the previous opportunities that are no longer active; they will be closed after this new opportunity is saved. Their result and historical data will remain unchanged.</p>
                    </div>
                    <div className="space-y-2">
                      {matchingEndUserOpportunities.map((previous) => {
                        const closed = previous.opportunityLifecycle?.toLowerCase() === 'closed';
                        const checked = previous.id != null && closeOpportunityIds.includes(previous.id);
                        return (
                          <div key={previous.id ?? previous.tenderNo} className="rounded-md border border-cyan-100 bg-white p-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-semibold text-slate-800">{previous.endUser || 'Unnamed End User'} · {previous.tenderNo}</p>
                                <p className="mt-0.5 text-xs text-slate-500">{previous.state || 'No state'} · {previous.tenderCategory || 'No category'} · Result: {resultStatusLabel(previous.resultStatus || 'No result')}</p>
                              </div>
                              <label className={`inline-flex items-center gap-2 text-xs font-semibold ${closed ? 'text-slate-400' : 'text-slate-700'}`}>
                                <input
                                  type="checkbox"
                                  disabled={closed || previous.id == null}
                                  checked={closed ? false : checked}
                                  onChange={() => {
                                    if (previous.id == null) return;
                                    setCloseOpportunityIds((ids) => ids.includes(previous.id!) ? ids.filter((id) => id !== previous.id) : [...ids, previous.id!]);
                                  }}
                                  className="rounded border-slate-300 text-cyan-700 focus:ring-cyan-600 disabled:opacity-50"
                                />
                                {closed ? 'Already closed' : 'Close after new record is saved'}
                              </label>
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-xs text-slate-600 sm:grid-cols-4">
                              <span>Actual Open: {formatDate(previous.tenderOpenDate)}</span>
                              <span>Expected Open: {formatDate(previous.expectedTenderOpenDate)}</span>
                              <span>Contract End: {formatDate(previous.contractEndDate)}</span>
                              <span>Awarded Amt: {formatCurrency(previous.awardedAmount)}</span>
                              <span>Awarded Vendor: {previous.awardedVendor || '—'}</span>
                              <span>Awarded Brand: {previous.awardedBrand || '—'}</span>
                              <span>Budget: {formatCurrency(previous.budget)}</span>
                              <span>Lifecycle: {closed ? 'Closed' : 'Active'}</span>
                            </div>
                            <details className="mt-2 border-t border-slate-100 pt-2">
                              <summary className="cursor-pointer text-xs font-semibold text-indigo-700">View full previous record</summary>
                              <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 text-xs text-slate-600 sm:grid-cols-3">
                                <span>Area: {previous.area || '—'}</span>
                                <span>Marketing: {previous.marketing || '—'}</span>
                                <span>Sales: {previous.sales || '—'}</span>
                                <span>Category: {previous.tenderCategory || '—'}</span>
                                <span>Existing Vendor: {previous.existingVendor || '—'}</span>
                                <span>Existing Brand: {previous.existingBrand || '—'}</span>
                                <span>Existing Qty: {previous.existingQuantity ?? '—'}</span>
                                <span>Contract Duration: {previous.contractDuration || '—'}</span>
                                <span>Contract End (Next): {formatDate(previous.contractEndDateNext)}</span>
                                <span>Expected Open (Next): {formatDate(previous.expectedTenderOpenDate)}</span>
                                <span>Company: {previous.companyName || '—'}</span>
                                <span>Proposed Brand: {previous.proposedBrand || '—'}</span>
                                <span>Submission Price: {previous.submissionPrice == null ? '—' : formatCurrency(previous.submissionPrice)}</span>
                                <span>Remark (Submission): {previous.remarkSubmissionprice || '—'}</span>
                                <span>Update Remark: {previous.updateRemark || '—'}</span>
                                <span>Awarded Variance: {previous.awardedVariance ?? '—'}</span>
                                <span className="sm:col-span-3 break-words">Specs Requirement: {previous.specsRequirement || '—'}</span>
                              </div>
                            </details>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">State</label>
                  <select
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:ring-2 focus:ring-indigo-500 focus:outline-none text-slate-800"
                    value={formRecord.state || ''}
                    onChange={e => setFormRecord({ ...formRecord, state: e.target.value })}
                  >
                <option value="">Select a state</option>
                    <option value="Johor">Johor</option>
                    <option value="Kedah">Kedah</option>
                    <option value="Kelantan">Kelantan</option>
                    <option value="Melaka">Melaka</option>
                    <option value="Negeri Sembilan">Negeri Sembilan</option>
                    <option value="Pahang">Pahang</option>
                    <option value="Penang">Penang</option>
                    <option value="Perak">Perak</option>
                    <option value="Perlis">Perlis</option>
                    <option value="Sabah">Sabah</option>
                    <option value="Sarawak">Sarawak</option>
                    <option value="Selangor">Selangor</option>
                    <option value="Terengganu">Terengganu</option>
                    <option value="W.P. Kuala Lumpur">W.P. Kuala Lumpur</option>
                    <option value="W.P. Labuan">W.P. Labuan</option>
                    <option value="W.P. Putrajaya">W.P. Putrajaya</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Area</label>
                  <input
                    type="text"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                    value={formRecord.area || ''}
                    onChange={e => {
                      const formatted = e.target.value.replace(
                        /\w\S*/g,
                        txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase()
                      );
                      setFormRecord({ ...formRecord, area: formatted });
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Marketing Person</label>
                  <select
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:ring-2 focus:ring-indigo-500 focus:outline-none text-slate-800"
                    value={formRecord.marketing || ''}
                    onChange={e => setFormRecord({ ...formRecord, marketing: e.target.value })}
                  >
                    <option value="">Select Marketing Person</option>
                    {MARKETING_PERSONS.map(person => (
                      <option key={person} value={person}>{person}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Sales Person</label>
                  <select
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:ring-2 focus:ring-indigo-500 focus:outline-none text-slate-800"
                    value={formRecord.sales || ''}
                    onChange={e => setFormRecord({ ...formRecord, sales: e.target.value })}
                  >
                    <option value="">Select Sales Person</option>
                    {SALES_PERSONS.map(person => (
                      <option key={person} value={person}>{person}</option>
                    ))}
                  </select>
                </div>

                {/* 2. Category & Current Contract */}
                <div className="sm:col-span-3 border-b border-slate-100 pt-2 pb-1">
                  <span className="text-xs font-bold text-amber-600 uppercase tracking-wider">2. Category & Current Contract</span>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tender Category</label>
                  <select
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 bg-white"
                    value={formRecord.tenderCategory || ''}
                    onChange={e => setFormRecord({ ...formRecord, tenderCategory: e.target.value })}
                  >
                    <option value="">Select Category</option>
                    <option value="Copier">Copier</option>
                    <option value="Plotter">Plotter</option>
                    <option value="Smartboard">Smartboard</option>
                    <option value="Copier + Plotter">Copier + Plotter</option>
                    <option value="CCTV">CCTV</option>
                    <option value="Shredder">Shredder</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Existing Vendor</label>
                  <input
                    type="text"
                    list="existing-vendor-list"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                    value={formRecord.existingVendor || ''}
                    onChange={e => {
                      const formatted = e.target.value.replace(
                        /\w\S*/g,
                        txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase()
                      );
                      setFormRecord({ ...formRecord, existingVendor: formatted });
                    }}
                    autoComplete="off"
                  />
                  <datalist id="existing-vendor-list">
                    {existingVendors.map(vendor => (
                      <option key={vendor} value={vendor} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Existing Brand</label>
                  <select
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 bg-white"
                    value={formRecord.existingBrand || ''}
                    onChange={e => setFormRecord({ ...formRecord, existingBrand: e.target.value })}
                  >
                    <option value="">Select Brand</option>
                    <option value="Canon">Canon</option>
                    <option value="HP">HP</option>
                    <option value="Sharp">Sharp</option>
                    <option value="Fuji">Fuji</option>
                    <option value="Konica Minolta">Konica Minolta</option>
                    <option value="Toshiba">Toshiba</option>
                    <option value="Ricoh">Ricoh</option>
                    <option value="Kyocera">Kyocera</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Existing Qty</label>
                  <input type="number" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.existingQuantity ?? ''} onChange={e => setFormRecord({...formRecord, existingQuantity: e.target.value ? parseInt(e.target.value) : null})} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Contract Duration (Mths)</label>
                  <input type="text" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.contractDuration || ''} onChange={e => setFormRecord({...formRecord, contractDuration: e.target.value})} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Contract End Date</label>
                  <input type="date" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.contractEndDate || ''} onChange={e => setFormRecord({...formRecord, contractEndDate: e.target.value})} />
                </div>

                {/* 3. Planning & Requirements */}
                <div className="sm:col-span-3 border-b border-slate-100 pt-2 pb-1">
                  <span className="text-xs font-bold text-sky-600 uppercase tracking-wider">3. Planning & Requirements</span>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Actual Open Date</label>
                  <input type="date" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.tenderOpenDate || ''} onChange={e => setFormRecord({...formRecord, tenderOpenDate: e.target.value})} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Budget (RM)</label>
                  <MoneyInput className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.budget} onChange={budget => setFormRecord(previous => ({ ...previous, budget }))} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-rose-600 mb-1">
                    Expected Open Date (NEXT) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    type="date"
                    className="w-full px-3 py-2 border border-rose-200 rounded-lg text-sm focus:ring-2 focus:ring-rose-400 bg-rose-50/40"
                    value={formRecord.expectedTenderOpenDate || ''}
                    onChange={e => setFormRecord({ ...formRecord, expectedTenderOpenDate: e.target.value })}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Contract End Date (NEXT)
                  </label>
                  <input
                    type="date"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                    value={formRecord.contractEndDateNext || ''}
                    onChange={e => setFormRecord({ ...formRecord, contractEndDateNext: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Specs Requirement</label>
                  <textarea rows={3} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.specsRequirement || ''} onChange={e => setFormRecord({...formRecord, specsRequirement: e.target.value})} />
                </div>
                {/* 4. SUBMISSION INFO */}
                <div className="sm:col-span-3 border-b border-slate-100 pt-2 pb-1">
                  <span className="text-xs font-bold text-purple-600 uppercase tracking-wider">
                    4. Submission Info
                  </span>
                </div>

                {/* 第一行：将 Company Name 和 Proposed Brand 放在同一排，各占一半/自适应平衡 */}
                <div className="sm:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-4">
                  
                  {/* Company Name 多选组 */}
                  <div className="flex flex-col justify-between">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Company Name</label>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-2.5 min-h-[42px] bg-slate-50/80 rounded-lg border border-slate-200/80">
                      {['ATP', 'ASN', 'ARENA', 'SKY', 'GC', 'Others'].map(item => {
                        const currentValues = formRecord.companyName ? formRecord.companyName.split(',').map(s => s.trim()) : [];
                        const isChecked = currentValues.includes(item);

                        return (
                          <label key={item} className="inline-flex items-center space-x-1.5 cursor-pointer text-sm text-slate-700 hover:text-slate-900">
                            <input
                              type="checkbox"
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              checked={isChecked}
                              onChange={e => {
                                let updated;
                                if (e.target.checked) {
                                  updated = [...currentValues, item];
                                } else {
                                  updated = currentValues.filter(val => val !== item);
                                }
                                setFormRecord({ ...formRecord, companyName: updated.join(', ') });
                              }}
                            />
                            <span>{item}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Proposed Brand 多选组 */}
                  <div className="flex flex-col justify-between">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Proposed Brand</label>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-2.5 min-h-[42px] bg-slate-50/80 rounded-lg border border-slate-200/80">
                      {['KM', 'Canon', 'HP'].map(item => {
                        const currentValues = formRecord.proposedBrand ? formRecord.proposedBrand.split(',').map(s => s.trim()) : [];
                        const isChecked = currentValues.includes(item);

                        return (
                          <label key={item} className="inline-flex items-center space-x-1.5 cursor-pointer text-sm text-slate-700 hover:text-slate-900">
                            <input
                              type="checkbox"
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              checked={isChecked}
                              onChange={e => {
                                let updated;
                                if (e.target.checked) {
                                  updated = [...currentValues, item];
                                } else {
                                  updated = currentValues.filter(val => val !== item);
                                }
                                setFormRecord({ ...formRecord, proposedBrand: updated.join(', ') });
                              }}
                            />
                            <span>{item}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                </div>

                {/* 第二行：Remark 占满整行，并将 Sample 内嵌在 Label 右侧，干净整洁 */}
                <div className="sm:col-span-3">
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Remark (Submission Price)
                    </label>
                    <span className="text-[11px] text-slate-400">
                      Sample: <span className="text-slate-500 font-medium">ASN - RM xxx, ATP - RM xxx</span>
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-300"
                    placeholder="ASN - RM xxx, ATP - RM xxx"
                    value={formRecord.remarkSubmissionprice || ''}
                    onChange={e => setFormRecord({ ...formRecord, remarkSubmissionprice: e.target.value })}
                  />
                </div>
                {/* 5. Result Details */}
                <div className="sm:col-span-3 border-b border-slate-100 pt-2 pb-1">
                  <span className="text-xs font-bold text-emerald-600 uppercase tracking-wider">5. Result Details</span>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Result Status</label>
                  <select className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.resultStatus ?? ''} onChange={e => setFormRecord({...formRecord, resultStatus: e.target.value || null})}>
                    <option value="">Select Result Status</option>
                    <option value="Pending">Pending</option>
                    <option value="Not Participated">Not Participated</option>
                    <option value="Win">Win</option>
                    <option value="Lose">Lose</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Opportunity Lifecycle</label>
                  <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.opportunityLifecycle ?? 'Active'} onChange={e => setFormRecord({ ...formRecord, opportunityLifecycle: e.target.value })}>
                    <option value="Active">Active — still being followed up</option>
                    <option value="Closed">Closed — no further follow-up</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Awarded Vendor</label>
                  <input
                    type="text"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                    value={formRecord.awardedVendor || ''}
                    onChange={e => {
                      const formatted = e.target.value.replace(
                        /\w\S*/g,
                        txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase()
                      );
                      setFormRecord({ ...formRecord, awardedVendor: formatted });
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Awarded Brand</label>
                  <select
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 bg-white"
                    value={formRecord.awardedBrand || ''}
                    onChange={e => setFormRecord({ ...formRecord, awardedBrand: e.target.value })}
                  >
                    <option value="">Select Brand</option>
                    <option value="Canon">Canon</option>
                    <option value="HP">HP</option>
                    <option value="Sharp">Sharp</option>
                    <option value="Fuji">Fuji</option>
                    <option value="Konica Minolta">Konica Minolta</option>
                    <option value="Toshiba">Toshiba</option>
                    <option value="Ricoh">Ricoh</option>
                    <option value="Kyocera">Kyocera</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Awarded Amount (RM)</label>
                  <MoneyInput className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500" value={formRecord.awardedAmount} onChange={awardedAmount => setFormRecord(previous => ({ ...previous, awardedAmount }))} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Remark</label>
                  <textarea
                    rows={2}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                    value={formRecord.updateRemark || ''}
                    onChange={e => setFormRecord({ ...formRecord, updateRemark: e.target.value })}
                  />
                </div>
              </div>

              <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end space-x-2">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 transition">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium transition">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
