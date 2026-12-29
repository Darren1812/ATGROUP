"use client";

import React, {
  useState,
  useEffect,
  ChangeEvent,
  useRef,
  useCallback,
} from "react";
import {
  Plus,
  X,
  Edit,
  Trash2,
  Calendar,
  DollarSign,
  FileText,
  User,
  Hash,
  Briefcase,
  FileDown,
  ChevronDown,
  SlidersHorizontal,
  FileSpreadsheet,
  Upload,
  Eye,
  ChevronRight,
  Files,
  FileArchive,
  Package,
} from "lucide-react";
import { useToast } from "@/components/ToastProvider"; // Make sure ToastProvider is wrapped in layout

interface Contract {
  id: number; // added for backend sync
  serviceName: string;
  contractValue: string;
  contactOfficer: string;
  contractNumber: string;
  contractDuration: string;
  startDate: string;
  endDate: string;
  agencyName: string;
  company: string;
  progress: string;
  pdfDocument: null;
}

const splitCompanyValue = (company: string | null | undefined) => {
  const value = company ?? "";
  const match = value.match(/^(.*?)(\(state\)|\(federal\))$/i);
  return {
    base: match ? match[1] : value,
    jurisdiction: match?.[2]?.toLowerCase() ?? "",
  };
};

interface MissingPdfNotice {
  exportLabel: string;
  message: string;
  contractNames: string[];
}

const parseMissingPdfNames = (message: string): string[] | null => {
  const marker = /no uploaded PDF:\s*/i.exec(message);
  if (!marker) return null;

  const rawNames = message
    .slice(marker.index + marker[0].length)
    .replace(/[\s}"'\]]+$/, "");
  const names = rawNames
    .split(/,\s*|\r?\n/)
    .map((name) => name.trim().replace(/^['"]|['"]$/g, ""))
    .filter(Boolean);

  return names.length > 0 ? names : null;
};

const readResponseMessage = async (response: Response) => {
  const body = await response.text();
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "string") return parsed;
    if (parsed && typeof parsed === "object" && "message" in parsed) {
      const message = (parsed as { message?: unknown }).message;
      if (typeof message === "string") return message;
    }
  } catch {
    // Plain text responses are expected from the contract export endpoints.
  }
  return body;
};

// --- InputField component (for single-line inputs) ---
const InputField: React.FC<{
  name: keyof Contract;
  placeholder: string;
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  colSpan?: string;
  icon?: React.ReactNode;
  label: string;
  helperText?: string;
  type?: string;
  className?: string; // 👈 Add this line!
}> = ({
  name,
  placeholder,
  value,
  onChange,
  onBlur,
  colSpan = "col-span-1",
  icon,
  label,
  helperText,
  type = "text",
}) => (
  <div className={`${colSpan} flex flex-col space-y-1`}>
    <label htmlFor={name} className='text-sm font-semibold text-gray-700'>
      {label}
    </label>
    <div className='relative'>
      {icon && (
        <div className='absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-gray-400'>
          {icon}
        </div>
      )}
      <input
        id={name}
        type={type}
        name={name}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        placeholder={placeholder}
        className={`w-full border border-gray-300 p-2 rounded-lg bg-white text-gray-800 focus:ring-indigo-500 focus:border-indigo-500 shadow-sm transition duration-150 ease-in-out ${
          icon ? "pl-10" : ""
        }`}
      />
    </div>
    {helperText && <p className='text-xs text-gray-500 mt-1'>{helperText}</p>}
  </div>
);

// --- Progress bar ---
const ProgressBar: React.FC<{ progress: string | number }> = ({ progress }) => {
  // Convert to number safely
  const numericProgress = Math.min(
    Math.max(
      typeof progress === "number"
        ? progress
        : parseFloat((progress || "0").toString().replace("%", "")),
      0,
    ),
    100,
  );

  // Determine bar color and text color
  let barColor = "bg-indigo-500";
  let textColor = "text-indigo-700";
  if (numericProgress >= 100) {
    barColor = "bg-green-500";
    textColor = "text-green-700";
  } else if (numericProgress < 50) {
    barColor = "bg-yellow-400";
    textColor = "text-yellow-700";
  }

  return (
    <div className='w-full bg-gray-200 rounded-full h-4'>
      <div
        className={`${barColor} h-4 rounded-full transition-all duration-300`}
        style={{ width: `${numericProgress}%` }}
      />
      <p className={`text-xs mt-1 text-right ${textColor}`}>
        {numericProgress.toFixed(0)}%
      </p>
    </div>
  );
};

// --- Main Component ---
export default function Page() {
  const addToast = useToast();
  const startDatePickerRef = useRef<HTMLInputElement>(null);
  const endDatePickerRef = useRef<HTMLInputElement>(null);

  const [contracts, setContracts] = useState<Contract[]>([]);
  const [missingPdfNotice, setMissingPdfNotice] = useState<MissingPdfNotice | null>(null);
  const [formData, setFormData] = useState<Contract>({
    id: 0,
    serviceName: "",
    contractValue: "",
    contactOfficer: "",
    contractNumber: "",
    contractDuration: "",
    startDate: "",
    endDate: "",
    agencyName: "",
    company: "",
    progress: "0%",
    pdfDocument: null,
  });

  const openDatePicker = (input: HTMLInputElement | null) => {
    if (!input) return;
    const picker = input as HTMLInputElement & { showPicker?: () => void };
    try {
      if (picker.showPicker) picker.showPicker();
      else picker.click();
    } catch {
      picker.click();
    }
  };
  const [showForm, setShowForm] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);

  const API_URL = `${process.env.NEXT_PUBLIC_API_BASE_URL}/api/Contracts`;

  // Fetch all contracts on load

  const calculateProgress = useCallback(
    (startDate: string, endDate: string) => {
      if (!startDate || !endDate) return "0%";

      const parseDate = (dateStr: string): Date | null => {
        if (dateStr.includes("/")) {
          // Parse dd/mm/yyyy
          const [d, m, y] = dateStr.split("/").map(Number);
          if (d && m && y) {
            return new Date(y, m - 1, d);
          }
        } else if (dateStr.includes("-")) {
          // Parse ISO format (YYYY-MM-DD or YYYY-MM-DDT...)
          return new Date(dateStr);
        }
        return new Date(NaN);
      };

      const start = parseDate(startDate) as Date;
      const end = parseDate(endDate) as Date;

      if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        console.error(
          "Invalid date parsing for progress calculation:",
          startDate,
          endDate,
        );
        return "0%";
      }

      const today = new Date();

      // Normalize dates to start of day
      today.setHours(0, 0, 0, 0);
      start.setHours(0, 0, 0, 0);
      end.setHours(0, 0, 0, 0);

      // Include final day
      const finalEnd = new Date(end.getTime());
      finalEnd.setDate(finalEnd.getDate() + 1);

      if (today < start) return "0%";

      const total = finalEnd.getTime() - start.getTime();
      if (today >= finalEnd) return "100%";

      const elapsed = today.getTime() - start.getTime();
      if (total <= 0) return "100%";

      return `${Math.round((elapsed / total) * 100)}%`;
    },
    [],
  );

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;
    const normalizedValue =
      name === "serviceName" || name === "agencyName"
        ? value.toUpperCase()
        : value;
    setFormData((previous) => ({ ...previous, [name]: normalizedValue }));
  };

  const handleContractValueBlur = () => {
    if (!formData.contractValue) return;
    const rawValue = formData.contractValue.replace(/[RM,\s]/g, "");
    const amount = parseFloat(rawValue);
    if (isNaN(amount)) return;
    const formatted = amount.toLocaleString("en-MY", {
      style: "currency",
      currency: "MYR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    setFormData({
      ...formData,
      contractValue: formatted.replace("MYR", "RM").trim(),
    });
  };
  const calculateDuration = (startDate: string, endDate: string) => {
    const [sd, sm, sy] = startDate.split("/").map(Number);
    const [ed, em, ey] = endDate.split("/").map(Number);
    if (!sd || !sm || !sy || !ed || !em || !ey) return "0";

    const start = new Date(sy, sm - 1, sd);
    const end = new Date(ey, em - 1, ed);

    // Calculate complete months between dates (Excel DATEDIF with "m" parameter)
    let months =
      (end.getFullYear() - start.getFullYear()) * 12 +
      (end.getMonth() - start.getMonth());

    // Adjust if end day is less than start day (Excel DATEDIF behavior)
    if (end.getDate() < start.getDate()) {
      months--;
    }

    // Add 1 (to match your Excel formula)
    return Math.max(months + 1, 0).toString();
  };
// 修复后支持 DD/MM/YYYY、YYYY-MM-DD 或 ISO 格式安全转换
const formatToMidnightISO = (dateStr?: string) => {
  if (!dateStr || typeof dateStr !== 'string') return '';

  let day = '', month = '', year = '';

  if (dateStr.includes('/')) {
    // 处理 DD/MM/YYYY
    const parts = dateStr.split('/').map((p) => p.trim());
    if (parts.length === 3) [day, month, year] = parts;
  } else if (dateStr.includes('-')) {
    // 处理 YYYY-MM-DD
    const parts = dateStr.split('-').map((p) => p.trim());
    if (parts.length === 3) {
      if (parts[0].length === 4) {
        [year, month, day] = parts;
      } else {
        [day, month, year] = parts;
      }
    }
  }

  // 关键防错：如果拆不出来，直接回退原值或空串，避免 padStart 崩溃
  if (!day || !month || !year) return dateStr;

  const formattedDay = day.padStart(2, '0');
  const formattedMonth = month.padStart(2, '0');
  const formattedYear = year.length === 2 ? `20${year}` : year;

  // 返回后台需要的 ISO 格式 (或按你需要调整)
  return `${formattedYear}-${formattedMonth}-${formattedDay}T00:00:00`;
};
  const handleSave = async () => {
    const isEditing = editIndex !== null;

    if (!isEditing && !formData.company.trim()) {
      alert("Please select a company before saving.");
      return;
    }

    // 1. 验证日期是否存在
    if (!formData.startDate || !formData.endDate) {
      alert("Please select both Start Date and End Date.");
      return;
    }

    // 辅助函数：将 dd/mm/yyyy 转换为 yyyy-mm-dd
    const formatToStandardDate = (dateStr: string) => {
      if (dateStr.includes("/")) {
        const [day, month, year] = dateStr.split("/");
        return `${year}-${month}-${day}`;
      }
      return dateStr;
    };

    try {
      const stdStartDate = formatToStandardDate(formData.startDate);
      const stdEndDate = formatToStandardDate(formData.endDate);

      const startD = new Date(stdStartDate);
      const endD = new Date(stdEndDate);

      if (isNaN(startD.getTime()) || isNaN(endD.getTime())) {
        throw new Error("Date format is invalid. Please use dd/mm/yyyy.");
      }

      // 🔥 修复：确保 duration 在这里被重新计算
      const duration = calculateDuration(formData.startDate, formData.endDate);

      // 2. 构造 Payload (键名首字母大写，与你的 C# DTO 一致)
      const payload = {
        Id: formData.id || 0,
        ServiceName: formData.serviceName.toUpperCase(),
        ContractValue: formData.contractValue,
        ContactOfficer: formData.contactOfficer, // 🔥 修复 Officer 映射
        ContractNumber: formData.contractNumber,
        ContractDuration: duration, // 🔥 修复 Duration 映射
        StartDate: formatToMidnightISO(formData.startDate),
        EndDate: formatToMidnightISO(formData.endDate),
        AgencyName: formData.agencyName.toUpperCase(),
        Company: formData.company.trim(),
        PdfDocument: null,
      };

      const url = isEditing ? `${API_URL}/${formData.id}` : API_URL;
      const method = isEditing ? "PUT" : "POST";

const response = await fetch(url, {
        method: method,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      });

      // 💡 针对重复的 Contract Number 进行精确捕获
      if (response.status === 409) {
        const errorData = await response.json();
        alert(errorData.message || "Contract Number already exists!");
        return; // 终止保存，让用户修改
      }

      if (!response.ok) {
        const errorData = await response.json();
        console.error("Backend Error:", errorData);
        throw new Error(errorData.message || "Server rejected the data.");
      }
      // 3. 🔥 修复：即时更新本地 UI 列表
      if (isEditing) {
        setContracts((prev: any[]) =>
          prev.map((c) => {
            if (c.id === formData.id) {
              // 将后端返回的格式转换回前端显示的格式
              return {
                ...c,
                id: formData.id,
                serviceName: payload.ServiceName,
                contractValue: payload.ContractValue,
                contactOfficer: payload.ContactOfficer,
                contractNumber: payload.ContractNumber,
                contractDuration: payload.ContractDuration,
                startDate: payload.StartDate,
                endDate: payload.EndDate,
                agencyName: payload.AgencyName,
                company: payload.Company,
              };
            }
            return c;
          }),
        );
      } else {
        // 新增模式：按当前的公司 / Agency 筛选重新加载第一页
        await fetchContracts(baseCompany + jurisdiction, selectedAgency, 0);
      }

      alert(isEditing ? "Updated successfully!" : "Saved successfully!");

      // 4. 重置状态
      setShowForm(false);
      setEditIndex(null);
    } catch (err: any) {
      console.error("Save failed:", err);
      alert(`保存失败: ${err.message || err}`);
    }
  };
  // ✅ Edit contract
  const handleEdit = (index: number) => {
    const selected = contracts[index];
    
    setFormData({
      ...selected,
      startDate: formatToSlashDate(selected.startDate),
      endDate: formatToSlashDate(selected.endDate),
    });
    
    setEditIndex(index);
    setShowForm(true);
  };
  // ✅ Delete contract
  const handleDelete = async (index: number) => {
    const item = contracts[index];
    if (!item.id) return;
    if (confirm("Are you sure you want to delete this record?")) {
      await fetch(`${API_URL}/${item.id}`, { method: "DELETE" });
      await fetchContracts(baseCompany + jurisdiction, selectedAgency, 0);
    }
  };

  const renderTableHeader = (label: string, className?: string) => (
    <th
      className={`px-4 py-3 text-left font-bold text-gray-600 uppercase tracking-wider text-xs align-top ${className}`}
    >
      {label}
    </th>
  );

  const renderTableCell = (content: React.ReactNode, className?: string) => (
    <td className={`px-4 py-3 text-sm text-gray-800 align-top ${className}`}>
      {content}
    </td>
  );

  const showExportFailure = (exportLabel: string, message: string) => {
    const contractNames = parseMissingPdfNames(message);
    if (contractNames) {
      setMissingPdfNotice({ exportLabel, message, contractNames });
      return;
    }
    addToast(`${exportLabel}: ${message || "Please try again."}`, "error");
  };

  const handleExportExcel = async () => {
    try {
      // Use the same filters that are currently active
      const query = new URLSearchParams();

      if (selectedCompany && selectedCompany.toLowerCase() !== "all")
        query.append("company", selectedCompany);

      if (selectedAgency && selectedAgency.toLowerCase() !== "all")
        query.append("agency", selectedAgency);

      // Make the API call
      const res = await fetch(`${API_URL}/export-excel?${query.toString()}`, {
        method: "GET",
      });

      if (!res.ok) {
        showExportFailure("Failed to export Excel", await readResponseMessage(res));
        return;
      }

      // Convert response to a Blob
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);

      // Create a temporary <a> element for download
      const a = document.createElement("a");
      a.href = url;
      a.download = "ContractsExport.xlsx";
      document.body.appendChild(a);
      a.click();

      // Clean up
      a.remove();
      window.URL.revokeObjectURL(url);
      addToast("✅ Excel exported successfully!", "success");
    } catch (err) {
      console.error("Error exporting Excel:", err);
      addToast("⚠️ Error exporting Excel. Check console.", "error");
    }
  };

  const handleExport = async (company: string) => {
    const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
    const endpointPath = `/api/Contracts/export-pdf?company=${encodeURIComponent(company)}`;
    const apiUrl = `${apiBaseUrl}${endpointPath}`;

    try {
      const response = await fetch(apiUrl, {
        method: "GET",
        headers: {
          Accept: "application/pdf",
        },
      });

      if (!response.ok) {
        showExportFailure("Failed to export PDF", await readResponseMessage(response));
        return;
      }

      // 3. Extract the Filename
      let filename = `contracts_export_${new Date().toISOString().slice(0, 10)}.pdf`;
      const contentDisposition = response.headers.get("Content-Disposition");
      if (contentDisposition) {
        const match = contentDisposition.match(/filename\*?=['"]?(.*)['"]?$/i);
        if (match && match[1]) {
          filename = decodeURIComponent(match[1]);
        }
      }

      // 4. Create a Download Link and Trigger Download
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = filename;

      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      addToast("✅ Data exported successfully!", "success");

      console.log(`Successfully downloaded ${filename}`);
    } catch (error) {
      console.error("Error during PDF export:", error);
      addToast(
        "An unexpected error occurred while trying to download the file. Check your API URL and network connection.",
      );
    }
  };
  const [showExportDropdown, setShowExportDropdown] = useState(false);
  // Assuming you already have 'companies' array available from somewhere,
  // but for this example, we'll list them out.

  // Helper function to close the dropdown when clicking outside
  const dropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setShowExportDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [dropdownRef]);

  const [selectedDocumentRow, setSelectedDocumentRow] = useState<number | null>(
    null,
  );
  const handlePreview = (id: number) => {
    const url = `${API_URL}/preview-pdf?id=${id}`;
    window.open(url, "_blank");
  };

  const handleUpload = async (id: number) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf";

    input.onchange = async (e: Event) => {
      const target = e.target as HTMLInputElement;
      const file = target.files?.[0];
      if (!file) return;

      const formData = new FormData();
      formData.append("file", file);

      try {
        const res = await fetch(`${API_URL}/upload-pdf?id=${id}`, {
          method: "POST",
          body: formData,
        });

        if (res.ok) {
          addToast(`✅ PDF uploaded successfully for ID "${id}"`);
        } else {
          const msg = await res.text();
          addToast(`❌ Upload failed: ${msg}`);
        }
      } catch (err) {
        console.error("Upload error:", err);
        addToast("Error uploading file. Check console for details.");
      }
    };

    input.click();
  };
  const handleExportDocuments = async (company: string) => {
    try {
      if (!company) {
        addToast("⚠️ Please select a company first.");
        return;
      }

      const queryParams = new URLSearchParams();
      queryParams.append("company", company);

      const res = await fetch(
        `${API_URL}/merge-pdfs?${queryParams.toString()}`,
        {
          method: "GET",
        },
      );

      if (!res.ok) {
        showExportFailure("Failed to export documents", await readResponseMessage(res));
        return;
      }

      // ✅ Convert response to blob (PDF)
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);

      // ✅ Automatically download the merged PDF
      const a = document.createElement("a");
      a.href = url;
      a.download = `${company}_MergedContracts.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();

      // Optional: revoke the URL after download
      setTimeout(() => window.URL.revokeObjectURL(url), 1000);
      addToast("✅ Document exported successfully!", "success");
    } catch (err) {
      console.error("Error exporting documents:", err);
      addToast("⚠️ Error exporting documents. Check console for details.");
    }
  };
  const handleExportSst = async (company: string) => {
    try {
      const res = await fetch(`${API_URL}/final-sst-pdf?company=${company}`);
      if (!res.ok) {
        showExportFailure("Failed to generate Final SST", await readResponseMessage(res));
        return;
      }

      // Convert to blob and trigger download
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${company}_SST_Final.pdf`;
      a.click();
      a.remove();
      addToast("✅ SST exported successfully!", "success");
    } catch (err) {
      console.error("Error exporting SST PDF:", err);
      addToast("⚠️ Error exporting SST PDF. Check console for details.");
    }
  };

  // ───────── 列表加载（统一入口）─────────
  // 一次只拿 PAGE_SIZE 笔，后端负责过滤 / 排序 / 分页；Load More 继续沿用当前筛选条件
  const PAGE_SIZE = 100;

  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [baseCompany, setBaseCompany] = useState("");
  const [jurisdiction, setJurisdiction] = useState("");
  const [selectedAgency, setSelectedAgency] = useState<string>("");
  const selectedCompany = baseCompany + jurisdiction; // 不需要再单独存 state
  const formCompanyParts = splitCompanyValue(formData.company);
  const latestRequest = useRef(0);

  const fetchContracts = useCallback(
    async (company: string, agency: string, pageToLoad: number) => {
      // 快速切换筛选时，较早发出的请求不会覆盖较新的结果
      const requestId = ++latestRequest.current;
      setLoading(true);
      try {
        const q = new URLSearchParams({
          page: String(pageToLoad),
          pageSize: String(PAGE_SIZE),
        });
        if (company) q.append("company", company);
        if (agency.trim()) q.append("agency", agency.trim());

        const res = await fetch(`${API_URL}/filter?${q.toString()}`);
        if (requestId !== latestRequest.current) return;

        if (!res.ok) {
          setContracts([]);
          setHasMore(false);
          return;
        }

        const data: Contract[] = await res.json();
        const withProgress = data.map((c) => ({
          ...c,
          serviceName: (c.serviceName ?? "").toUpperCase(),
          agencyName: (c.agencyName ?? "").toUpperCase(),
          progress: calculateProgress(c.startDate, c.endDate),
        }));

        setContracts((prev) =>
          pageToLoad === 0 ? withProgress : [...prev, ...withProgress],
        );
        setHasMore(data.length === PAGE_SIZE);
        setPage(pageToLoad);
      } catch (err) {
        if (requestId === latestRequest.current) {
          console.error("Failed to fetch contracts:", err);
          addToast("Error fetching contracts. Check console for details.");
        }
      } finally {
        if (requestId === latestRequest.current) setLoading(false);
      }
    },
    [API_URL, calculateProgress, addToast],
  );

  const handleBaseCompanyChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setBaseCompany(e.target.value);
  };

  const handleJurisdictionChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setJurisdiction(e.target.value);
  };

  const handleClearJurisdiction = () => {
    setJurisdiction("");
  };

  const handleFormCompanyChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextBaseCompany = e.target.value;
    setFormData((previous) => {
      const { jurisdiction: currentJurisdiction } = splitCompanyValue(previous.company);
      return { ...previous, company: `${nextBaseCompany}${currentJurisdiction}` };
    });
  };

  const handleFormJurisdictionChange = (nextJurisdiction: string) => {
    setFormData((previous) => {
      const { base } = splitCompanyValue(previous.company);
      return { ...previous, company: `${base}${nextJurisdiction}` };
    });
  };

  // 公司 / 州属变化时重新加载（包含第一次进入页面，只会发 1 次请求）
  // Agency 不放进依赖：输入时不请求，按 Enter 或点 Filter 才套用
  useEffect(() => {
    fetchContracts(baseCompany + jurisdiction, selectedAgency, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseCompany, jurisdiction]);
// 1. 转给 <input type="date" /> 使用 (需输出 YYYY-MM-DD)
const convertToInputDate = (dateStr?: string) => {
  if (!dateStr || typeof dateStr !== 'string') return '';
  
  // 兼容 ISO 格式 (例如 "2026-12-12T00:00:00")
  const date = new Date(dateStr);
  if (!isNaN(date.getTime())) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // 兼容 DD/MM/YYYY 格式
  if (dateStr.includes('/')) {
    const parts = dateStr.split('/').map((p) => p.trim());
    if (parts.length === 3) {
      const [day, month, year] = parts;
      return `${year.length === 2 ? '20' + year : year}-${(month || '').padStart(2, '0')}-${(day || '').padStart(2, '0')}`;
    }
  }

  return '';
};

// 2. 转回存入 formData 使用 (强制输出 DD/MM/YYYY)
const convertToDisplayDate = (dateStr?: string) => {
  if (!dateStr || typeof dateStr !== 'string') return '';

  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr; // 非 YYYY-MM-DD 格式则原样返回

  const [year, month, day] = parts;
  if (!year || !month || !day) return ''; // 避免出现空段导致报错

  // 强制生成带斜杠的 DD/MM/YYYY
  return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
};
// 专门负责将后台/状态里的各种日期格式（如 "2026-02-01T00:00:00"）转为 "01/02/2026" 显示
const formatToSlashDate = (dateStr?: string) => {
  if (!dateStr || typeof dateStr !== 'string') return '';

  // 如果已经包含斜杠，说明已经是 DD/MM/YYYY
  if (dateStr.includes('/')) return dateStr;

  // 使用 Date 对象解析（能完美处理 ISO 字符串如 "2026-02-01T00:00:00" 或 "2026-02-01"）
  const date = new Date(dateStr);
  if (!isNaN(date.getTime())) {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  }

  return dateStr;
};
  return (
    <main className='p-4 md:p-8 bg-gray-100 min-h-screen'>
      <div className='flex flex-col h-screen'>
        <header className='flex justify-between items-center mb-6 p-6 bg-white shadow-xl rounded-2xl border-t-4 border-emerald-600'>
          {/* ===== LEFT: COMPANY TITLE & FILTER ===== */}
          <h1 className='text-3xl font-extrabold text-gray-900 flex items-center space-x-3'>
            <FileText size={32} className='text-emerald-600' />
            <span>{selectedCompany || "All Companies"}</span>

            {/* Company Filter Dropdown */}
            <div className='flex items-center space-x-6'>
              {/* 1. Base Company Dropdown (New State & Handler) */}
              <select
                value={baseCompany} // New local state variable for the base company (e.g., "ATP")
                onChange={handleBaseCompanyChange} // New local handler
                className='border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white text-gray-800 shadow-sm focus:ring-emerald-500 focus:border-emerald-500'
              >
                <option value=''>All Companies</option>
                <option value='ATP'>ATP</option>
                <option value='ATPLAN'>ATPLAN</option>
                <option value='ARENA'>ARENA</option>
                <option value='ASN'>ASN</option>
                <option value='SKY ACTIVE'>SKY ACTIVE</option>
                <option value='CHIPSOFT'>CHIPSOFT</option>
                <option value='ALLTIME'>ALLTIME</option>
                <option value='GEMILANG CETAK'>GEMILANG CETAK</option>
                <option value='FASTROCOM'>FASTROCOM</option>
              </select>

              {/* 2. Jurisdiction Checkboxes (New State & Handler) */}
              <div className='flex items-center space-x-4'>
                {/* State Checkbox */}
                <label className='flex items-center text-sm text-gray-700 cursor-pointer'>
                  <input
                    type='radio'
                    name='jurisdiction'
                    value='(state)'
                    checked={jurisdiction === "(state)"} // New local state for jurisdiction
                    onChange={handleJurisdictionChange} // New local handler
                    className='form-radio h-4 w-4 text-emerald-600 border-gray-300 focus:ring-emerald-500'
                  />
                  <span className='ml-2'>State</span>
                </label>

                {/* Federal Checkbox */}
                <label className='flex items-center text-sm text-gray-700 cursor-pointer'>
                  <input
                    type='radio'
                    name='jurisdiction'
                    value='(federal)'
                    checked={jurisdiction === "(federal)"} // New local state for jurisdiction
                    onChange={handleJurisdictionChange} // New local handler
                    className='form-radio h-4 w-4 text-emerald-600 border-gray-300 focus:ring-emerald-500'
                  />
                  <span className='ml-2'>Federal</span>
                </label>

                {/* Optional: Clear Filter */}
                {jurisdiction !== "" && (
                  <button
                    // CHANGED: Now calls the dedicated handler
                    onClick={handleClearJurisdiction}
                    className='text-xs text-red-500 hover:text-red-700 underline'
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </h1>

          {/* ===== RIGHT: ACTION BUTTONS (SIDE BY SIDE) ===== */}
          <div className='flex items-center space-x-3' ref={dropdownRef}>
            {/* 🔽 EXPORT DATA DROPDOWN */}
            <div className='relative'>
              <button
                onClick={() => setShowExportDropdown(!showExportDropdown)}
                className='
                                    flex items-center space-x-2
                                    px-6 py-2
                                    text-sm font-semibold
                                    rounded-lg
                                    transition-all duration-200
                                    border-2 border-gray-300
                                    bg-white text-gray-700
                                    shadow-sm
                                    hover:bg-emerald-50 hover:border-emerald-400 hover:text-emerald-600 hover:shadow-md
                                    focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-opacity-50
                                    '
              >
                <FileDown size={20} className='text-emerald-600' />
                <span>Export</span>
                <ChevronDown
                  size={16}
                  className={`ml-2 transform transition-transform ${showExportDropdown ? "rotate-180" : "rotate-0"}`}
                />
              </button>

              {/* 🧾 DROPDOWN MENU */}
              <div
                className={`
                                    absolute right-0 mt-2 w-64 bg-white border border-gray-200 rounded-lg shadow-xl
                                    z-50 transition-all duration-300 origin-top-right
                                    ${showExportDropdown ? "opacity-100 scale-y-100" : "opacity-0 scale-y-0 pointer-events-none"}
                                    `}
              >
                <div className='py-2'>
                  <button
                    onClick={() => handleExportSst(selectedCompany)} // ⬅️ You’ll connect this to your SST API function
                    className='flex items-center w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-emerald-50 hover:text-emerald-600 transition-colors duration-150'
                  >
                    <Package size={18} className='text-emerald-600 mr-2' />
                    <span>Export Document</span>
                  </button>
                  {/* 📄 Export Document */}
                  <button
                    onClick={() => {
                      handleExportDocuments(selectedCompany);
                      setShowExportDropdown(false);
                    }}
                    className='flex items-center w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-emerald-50 hover:text-emerald-600 transition-colors duration-150'
                  >
                    <Files size={18} className='text-emerald-600 mr-2' />
                    Export Final SST
                  </button>

                  {/* 📊 Export Excel */}
                  <button
                    onClick={() => {
                      handleExportExcel();
                      setShowExportDropdown(false);
                    }}
                    className='flex items-center w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-emerald-50 hover:text-emerald-600 transition-colors duration-150'
                  >
                    <FileSpreadsheet
                      size={18}
                      className='text-emerald-600 mr-2'
                    />
                    Export Excel
                  </button>

                  <div className='border-t border-gray-100 my-2'></div>

                  {/* 📚 Sub-dropdown trigger */}
                  <div className='relative group'>
                    <button className='flex items-center w-full px-4 py-2 text-sm text-gray-700 hover:bg-emerald-50 hover:text-emerald-600 transition-colors duration-150'>
                      <FileArchive
                        size={18}
                        className='text-emerald-600 mr-2'
                      />
                      More Data
                      <ChevronRight size={16} className='ml-3' />
                    </button>

                    {/* ➡️ Nested Submenu */}
                    <div
                      className='
                                                absolute top-0 left-full ml-1 w-60 bg-white border border-gray-200 rounded-lg shadow-lg
                                                opacity-0 group-hover:opacity-100 group-hover:translate-x-0 translate-x-2
                                                transition-all duration-200 ease-in-out pointer-events-none group-hover:pointer-events-auto
                                            '
                    >
                      <div className='py-1'>
                        <button
                          onClick={() => {
                            handleExport("All Companies");
                            setShowExportDropdown(false);
                          }}
                          className='w-full text-left px-4 py-2 text-sm font-medium text-gray-900 bg-emerald-50 hover:bg-emerald-100 transition-colors duration-150'
                        >
                          📄 Export All Contracts
                        </button>

                        <div className='border-t border-gray-100 my-1'></div>

                        {[
                          "ALL",
                          "ATP",
                          "ATP(state)",
                          "ATP(federal)",
                          "ATPLAN",
                          "ATPLAN(state)",
                          "ATPLAN(federal)",
                          "ARENA",
                          "ARENA(state)",
                          "ARENA(federal)",
                          "ASN",
                          "ASN(state)",
                          "ASN(federal)",
                          "SKY ACTIVE",
                          "SKY ACTIVE(state)",
                          "SKY ACTIVE(federal)",
                          "CHIPSOFT",
                          "CHIPSOFT(state)",
                          "CHIPSOFT(federal)",
                          "ALLTIME",
                          "ALLTIME(state)",
                          "ALLTIME(federal)",
                          "GEMILANG CETAK",
                          "GEMILANG CETAK(state)",
                          "GEMILANG CETAK(federal)",
                          "FASTROCOM",
                          "FASTROCOM(state)",
                          "FASTROCOM(federal)"
                        ].map((company) => (
                          <button
                            key={company}
                            onClick={() => {
                              handleExport(company);
                              setShowExportDropdown(false);
                            }}
                            className='w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-emerald-50 hover:text-emerald-600 transition-colors duration-150'
                          >
                            Export {company}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ➕ ADD NEW CONTRACT BUTTON */}
            <button
              onClick={() => {
                const isOpeningForm = !showForm;
                setShowForm(isOpeningForm);
                setEditIndex(null);
                if (isOpeningForm) {
                  setFormData((prevData) => ({
                    id: 0,
                    serviceName: "",
                    contractValue: "",
                    contactOfficer: "",
                    contractNumber: "",
                    contractDuration: "",
                    startDate: prevData.startDate || "",
                    endDate: "",
                    agencyName: "",
                    company: baseCompany ? `${baseCompany}${jurisdiction}` : "",
                    progress: "0%",
                    pdfDocument: null,
                  }));
                }
              }}
              className={`
                                flex items-center space-x-2
                                px-6 py-2
                                text-sm font-semibold
                                rounded-lg
                                transition-all duration-200
                                border-2
                                ${
                                  showForm
                                    ? "bg-indigo-600 text-white border-indigo-600 shadow-md hover:bg-indigo-700 hover:border-indigo-700 hover:shadow-lg"
                                    : "bg-white text-gray-700 border-gray-300 shadow-sm hover:bg-indigo-50 hover:border-indigo-400 hover:text-indigo-600 hover:shadow-md"
                                }
                            `}
            >
              {showForm ? (
                <>
                  <X size={20} />
                  <span>Cancel</span>
                </>
              ) : (
                <>
                  <Plus size={20} />
                  <span>Add New Contract</span>
                </>
              )}
            </button>
          </div>
        </header>

        {showForm && (
          <div className='mb-8 p-6 bg-white border border-gray-200 rounded-2xl shadow-2xl'>
            <h2 className='text-2xl font-bold mb-6 text-gray-800 border-b pb-2'>
              {editIndex !== null ? "Edit Contract Record" : "Add New Contract"}
            </h2>
            <div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6'>
              <InputField
  name='serviceName'
  value={formData.serviceName}
  // ✅ 1. 换回通用的 handleChange 逻辑
  onChange={
    handleChange as (e: ChangeEvent<HTMLInputElement>) => void
  } 
  placeholder='Enter Nama Perkhidmatan...'
  label='NAMA PERKHIDMATAN'
  icon={<Briefcase size={20} />}
  // ✅ 2. 删掉了 className={duplicateError ? "border-red-500" : ""}
/>

{/* ✅ 3. 删掉了原本在这里的 {duplicateError && (...)} 警告提示 */}

<InputField
  name='contractValue'
  value={formData.contractValue}
                onChange={
                  handleChange as (e: ChangeEvent<HTMLInputElement>) => void
                }
                onBlur={handleContractValueBlur}
                placeholder='Enter Nilai Kontrak (RM)...'
                label='NILAI KONTRAK (RM)'
                icon={<DollarSign size={20} />}
              />
              <InputField
                name='contractNumber'
                value={formData.contractNumber}
                onChange={
                  handleChange as (e: ChangeEvent<HTMLInputElement>) => void
                }
                placeholder='Enter No. Kontrak...'
                label='NO.KONTRAK'
                icon={<Hash size={20} />}
              />
              <InputField
                name='contactOfficer'
                value={formData.contactOfficer}
                onChange={
                  handleChange as (e: ChangeEvent<HTMLInputElement>) => void
                }
                placeholder='Enter Pengawai Untuk Dihubungi...'
                label='PEGAWAI UNTUK DIHUBUNGI'
                icon={<User size={20} />}
              />
              {/* Start Date Field */}
<div className='flex flex-col space-y-1'>
  <label
    htmlFor='startDate'
    className='text-sm font-semibold text-gray-700'
  >
    TARIKH TEMPOH KONTRAK MULA
  </label>
  <div className='relative flex items-center'>
    <button
      type='button'
      aria-label='Choose contract start date'
      onClick={() => openDatePicker(startDatePickerRef.current)}
      className='absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400 z-10 cursor-pointer hover:text-indigo-600'
    >
      <Calendar size={20} />
    </button>
    {/* 显示用 Input：通过 formatToSlashDate 格式化为 DD/MM/YYYY */}
    <input
      type='text'
      id='startDate'
      name='startDate'
      placeholder='dd/mm/yyyy'
      value={formatToSlashDate(formData.startDate)}
      onChange={handleChange}
      className='w-full border border-gray-300 p-2 pl-10 pr-10 rounded-lg bg-white text-gray-800 focus:ring-indigo-500 focus:border-indigo-500 shadow-sm transition duration-150 ease-in-out'
    />
    {/* 原生 Date Picker：由可见的日历按钮打开 */}
    <input
      ref={startDatePickerRef}
      type='date'
      aria-label='Choose contract start date'
      value={convertToInputDate(formData.startDate)}
      onChange={(e) => {
        const formattedDate = convertToDisplayDate(e.target.value);
        handleChange({
          target: {
            name: 'startDate',
            value: formattedDate,
          },
        } as React.ChangeEvent<HTMLInputElement>);
      }}
      className='absolute right-2 opacity-0 w-8 h-8 cursor-pointer z-20'
    />
  </div>
</div>

{/* End Date Field */}
<div className='flex flex-col space-y-1'>
  <label
    htmlFor='endDate'
    className='text-sm font-semibold text-gray-700'
  >
    TARIKH TEMPOH KONTRAK TAMAT
  </label>
  <div className='relative flex items-center'>
    <button
      type='button'
      aria-label='Choose contract end date'
      onClick={() => openDatePicker(endDatePickerRef.current)}
      className='absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400 z-10 cursor-pointer hover:text-indigo-600'
    >
      <Calendar size={20} />
    </button>
    {/* 显示用 Input：通过 formatToSlashDate 格式化为 DD/MM/YYYY */}
    <input
      type='text'
      id='endDate'
      name='endDate'
      placeholder='dd/mm/yyyy'
      value={formatToSlashDate(formData.endDate)}
      onChange={handleChange}
      className='w-full border border-gray-300 p-2 pl-10 pr-10 rounded-lg bg-white text-gray-800 focus:ring-indigo-500 focus:border-indigo-500 shadow-sm transition duration-150 ease-in-out'
    />
    {/* 原生 Date Picker：由可见的日历按钮打开 */}
    <input
      ref={endDatePickerRef}
      type='date'
      aria-label='Choose contract end date'
      value={convertToInputDate(formData.endDate)}
      onChange={(e) => {
        const formattedDate = convertToDisplayDate(e.target.value);
        handleChange({
          target: {
            name: 'endDate',
            value: formattedDate,
          },
        } as React.ChangeEvent<HTMLInputElement>);
      }}
      className='absolute right-2 opacity-0 w-8 h-8 cursor-pointer z-20'
    />
  </div>
</div>
              {/* NEW: Textarea for multi-line Agency Name/Address */}
              <div className='md:col-span-2 lg:col-span-3 flex flex-col space-y-1'>
                <label
                  htmlFor='agencyName'
                  className='text-sm font-semibold text-gray-700'
                >
                  NAMA & ALAMAT AGENSI
                </label>
                <div className='relative'>
                  <div className='absolute top-3 left-0 flex items-center pl-3 text-gray-400'>
                    <Briefcase size={20} />
                  </div>
                  <textarea
                    id='agencyName'
                    name='agencyName'
                    rows={5}
                    value={formData.agencyName}
                    onChange={handleChange}
                    placeholder='Enter Nama & Alamat Agensi...'
                    className='w-full border border-gray-300 p-2 pl-10 rounded-lg bg-white text-gray-800 focus:ring-indigo-500 focus:border-indigo-500 shadow-sm transition duration-150 ease-in-out'
                  />
                </div>
              </div>
              {/* END NEW TEXTAREA */}
              {/* NEW: Company Dropdown */}
              <div className='flex flex-col space-y-1'>
                <label
                  htmlFor='company'
                  className='text-sm font-semibold text-gray-700'
                >
                  Syarikat (Company)
                </label>
                <div className='relative'>
                  <div className='absolute top-3 left-0 flex items-center pl-3 text-gray-400'>
                    <Briefcase size={20} />
                  </div>
                  <select
                    value={formCompanyParts.base}
                    onChange={handleFormCompanyChange}
                    className='w-full border border-gray-300 p-2 pl-10 rounded-lg bg-white text-gray-800 focus:ring-indigo-500 focus:border-indigo-500 shadow-sm transition duration-150 ease-in-out'
                  >
                    <option value=''>-- Select Company --</option>
                    <option value='ATP'>ATP</option>
                    <option value='ATPLAN'>ATPLAN</option>
                    <option value='ARENA'>ARENA</option>
                    <option value='ASN'>ASN</option>
                    <option value='SKY ACTIVE'>SKY ACTIVE</option>
                    <option value='CHIPSOFT'>CHIPSOFT</option>
                    <option value='ALLTIME'>ALLTIME</option>
                    <option value='GEMILANG CETAK'>GEMILANG CETAK</option>
                    <option value='FASTROCOM'>FASTROCOM</option>
                  </select>

                  <div className='flex space-x-6 mt-2'>
                    {/* 1. State Radio Button */}
                    <label
                      htmlFor='state-jurisdiction'
                      className='flex items-center cursor-pointer p-2 rounded-lg transition duration-150 ease-in-out hover:bg-indigo-50'
                    >
                      <input
                        type='radio'
                        id='state-jurisdiction'
                        name='add_jurisdiction'
                        value='(state)'
                        checked={formCompanyParts.jurisdiction === "(state)"}
                        onChange={() => handleFormJurisdictionChange("(state)")}
                        // Tailwind class for radio button styling
                        className='form-radio h-4 w-4 text-indigo-600 border-gray-300 focus:ring-indigo-500'
                      />
                      <span className='ml-2 text-gray-700 font-medium'>
                        State
                      </span>
                    </label>

                    {/* 2. Federal Radio Button */}
                    <label
                      htmlFor='federal-jurisdiction'
                      className='flex items-center cursor-pointer p-2 rounded-lg transition duration-150 ease-in-out hover:bg-indigo-50'
                    >
                      <input
                        type='radio'
                        id='federal-jurisdiction'
                        name='add_jurisdiction'
                        value='(federal)'
                        checked={formCompanyParts.jurisdiction === "(federal)"}
                        onChange={() => handleFormJurisdictionChange("(federal)")}
                        // Tailwind class for radio button styling
                        className='form-radio h-4 w-4 text-indigo-600 border-gray-300 focus:ring-indigo-500'
                      />
                      <span className='ml-2 text-gray-700 font-medium'>
                        Federal
                      </span>
                    </label>
                  </div>
                </div>
                <p className='text-xs text-gray-500 mt-1'>
                  Choose the company associated with this contract.
                </p>
              </div>
              {/* END NEW DROPDOWN */}
            </div>

            <div className='flex justify-end mt-8 pt-4 border-t border-gray-200'>
              <button
                onClick={handleSave}
                className={`
                                    // Base Styling
                                    flex items-center space-x-2
                                    px-6 py-2
                                    text-sm font-semibold
                                    rounded-lg
                                    transition-all duration-200
                                    w-auto
                                    border-2
                                                                                        
                                    ${
                                      editIndex !== null
                                        ? `
                                            // Update Contract State (Modification/Caution color)
                                            bg-amber-500 hover:bg-amber-600 border-indigo-600
                                            focus:ring-amber-300
                                        `
                                        : `
                                        bg-white text-gray-700 border-gray-300
                                        shadow-sm
                                        // Hover Effect (Inherited from Add Another Item)
                                        hover:bg-indigo-50 hover:border-indigo-400 hover:text-indigo-600 hover:shadow-md
                                        // Focus Ring (Inherited from Add Another Item)
                                        focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-opacity-50                                        `
                                    }
                                `}
              >
                {editIndex !== null ? "💾 Update Contract" : "➕ Save Contract"}
              </button>
            </div>
          </div>
        )}
        <div className='flex justify-end mb-4'>
          <div className='flex items-center w-80 border-2 border-gray-300 rounded-lg overflow-hidden shadow-sm transition-all duration-200'>
            {/* 🏢 Agency Input */}
            <input
              type='text'
              placeholder='Filter by agency...'
              value={selectedAgency}
              onChange={(e) => setSelectedAgency(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter")
                  fetchContracts(selectedCompany, selectedAgency, 0);
              }}
              className='
                                flex-grow px-3 py-2 text-sm text-gray-700
                                focus:outline-none focus:ring-0
                                placeholder-gray-400
                                bg-white
                            '
            />

            {/* 🎚 Filter Button (styled like Export Data) */}
            <button
              onClick={() => fetchContracts(selectedCompany, selectedAgency, 0)}
              className='
                                flex items-center space-x-2
                                px-4 py-2
                                text-sm font-semibold
                                text-gray-700
                                bg-white
                                border-l-2 border-gray-300
                                transition-all duration-200

                                hover:bg-emerald-50 hover:text-emerald-600 hover:border-emerald-400
                                focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-opacity-50
                            '
            >
              <SlidersHorizontal size={18} />
              <span>Filter</span>
            </button>
          </div>
        </div>

        {/* Table section */}
        {contracts.length > 0 ? (
          <div className='overflow-x-auto bg-white rounded-2xl shadow-2xl'>
            <table className='min-w-full divide-y divide-gray-200'>
              <thead className='bg-gray-50 sticky top-0 z-10'>
                <tr>
                  {renderTableHeader("No.", "text-center")}
                  {renderTableHeader("Nama Perkhidmatan")}
                  {renderTableHeader("Nilai (RM)")}
                  {renderTableHeader("Pegawai")}
                  {renderTableHeader("No. Kontrak")}
                  {renderTableHeader("Tempoh (Bln)")}
                  {renderTableHeader("Mula")}
                  {renderTableHeader("Tamat")}
                  {renderTableHeader("Agensi")}
                  {renderTableHeader("Progres")}
                  {renderTableHeader("Tindakan", "text-center")}
                </tr>
              </thead>
              <tbody className='divide-y divide-gray-100'>
                {contracts.map((item, i) => (
                  <tr
                    key={i}
                    className='hover:bg-indigo-50 transition duration-150 ease-in-out'
                  >
                    {renderTableCell(
                      i + 1,
                      "text-center font-semibold text-gray-500",
                    )}

                    {renderTableCell(item.serviceName, "font-medium")}
                    {renderTableCell(
                      item.contractValue,
                      "font-mono text-green-700 font-bold text-right",
                    )}
                    {renderTableCell(item.contactOfficer)}
                    {renderTableCell(item.contractNumber)}
                    {renderTableCell(item.contractDuration, "text-center")}
                    {renderTableCell(item.startDate)}
                    {renderTableCell(item.endDate)}

                    {/* NEW: Formatted Agency Name/Address Cell */}
                    {renderTableCell(
                      <div>
                        {(item.agencyName ?? "").split("\n").map((line, idx) => (
                          <React.Fragment key={idx}>
                            {idx === 0 ? <strong>{line}</strong> : line}
                            <br />
                          </React.Fragment>
                        ))}
                      </div>,
                    )}
                    {/* END NEW CELL */}

                    {renderTableCell(<ProgressBar progress={item.progress} />)}
                    {
                      <td className='px-4 py-3 align-top text-center'>
                        <div className='flex items-start justify-center'>
                          {/* Main Action Buttons Group */}
                          <div className='flex items-center space-x-1'>
                            <button
                              onClick={() => handleEdit(i)}
                              className='p-1 rounded-full text-indigo-600 hover:bg-indigo-100'
                            >
                              <Edit size={16} />
                            </button>
                            <button
                              onClick={() => handleDelete(i)}
                              className='p-1 rounded-full text-red-600 hover:bg-red-100'
                            >
                              <Trash2 size={16} />
                            </button>

                            {/* 📄 Document button (toggle) */}
                            <button
                              onClick={() =>
                                setSelectedDocumentRow(
                                  selectedDocumentRow === i ? null : i,
                                )
                              }
                              className='p-1 rounded-full text-emerald-600 hover:bg-emerald-100'
                              title='Manage Document'
                            >
                              <FileText size={16} />
                            </button>
                          </div>

                          {/* 🟢 Conditionally rendered icons (upload/preview) */}
                          {selectedDocumentRow === i && (
                            <div className='flex items-center space-x-1 ml-2 animate-fade-in'>
                              {/* 👁 Preview */}
                              <button
                                onClick={() => handlePreview(item.id)}
                                className='p-1 rounded-full text-blue-600 hover:bg-blue-100'
                                title='Preview PDF'
                              >
                                <Eye size={16} />
                              </button>

                              {/* ⬆ Upload */}
                              <button
                                onClick={() => handleUpload(item.id)}
                                className='p-1 rounded-full text-amber-600 hover:bg-amber-100'
                                title='Upload PDF'
                              >
                                <Upload size={16} />
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    }
                  </tr>
                ))}
              </tbody>
            </table>
            {hasMore && (
              <div className='flex justify-center py-8 border-t border-gray-100 bg-gray-50/50'>
                <button
                  onClick={() =>
                    fetchContracts(selectedCompany, selectedAgency, page + 1)
                  }
                  disabled={loading} // Assuming you have a loading state
                  className='group relative flex items-center justify-center px-8 py-3 
                                            bg-white border border-gray-200 text-slate-600 font-semibold text-sm 
                                            rounded-full shadow-sm transition-all duration-300
                                            hover:border-green-500 hover:text-green-600 hover:shadow-md hover:-translate-y-0.5
                                            active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed'
                >
                  {loading ? (
                    <svg
                      className='animate-spin h-5 w-5 text-blue-600'
                      viewBox='0 0 24 24'
                    >
                      <circle
                        className='opacity-25'
                        cx='12'
                        cy='12'
                        r='10'
                        stroke='currentColor'
                        strokeWidth='4'
                        fill='none'
                      />
                      <path
                        className='opacity-75'
                        fill='currentColor'
                        d='M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z'
                      />
                    </svg>
                  ) : (
                    <>
                      <span className='tracking-wider uppercase text-[11px]'>
                        Load More Contracts
                      </span>
                      <ChevronDown
                        size={16}
                        className='ml-2 group-hover:translate-y-1 transition-transform'
                      />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className='p-16 bg-white rounded-2xl shadow-xl text-center border-2 border-dashed border-gray-300'>
            <p className='text-xl text-gray-500 italic'>
              No contract records found. Click &ldquo;Add New Contract&rdquo; to
              begin!
            </p>
          </div>
        )}
      </div>

      {missingPdfNotice && (
        <div className='fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4' role='presentation'>
          <section
            role='alertdialog'
            aria-modal='true'
            aria-labelledby='missing-pdf-title'
            className='flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-2xl'
          >
            <header className='flex items-start justify-between gap-4 border-b border-amber-100 bg-amber-50 px-5 py-4'>
              <div>
                <h2 id='missing-pdf-title' className='text-lg font-bold text-amber-950'>Some contract PDFs are missing</h2>
                <p className='mt-1 text-sm text-amber-900/80'>
                  {missingPdfNotice.exportLabel} could not continue. Upload a PDF for each contract below, then export again.
                </p>
              </div>
              <button
                type='button'
                onClick={() => setMissingPdfNotice(null)}
                aria-label='Close missing PDF list'
                className='rounded-lg p-2 text-amber-900/70 hover:bg-amber-100 hover:text-amber-950'
              >
                <X size={18} />
              </button>
            </header>

            <div className='min-h-0 overflow-y-auto p-5'>
              <p className='mb-3 text-sm font-semibold text-slate-700'>Contracts needing an uploaded PDF:</p>
              <ul className='space-y-2'>
                {missingPdfNotice.contractNames.map((name, index) => {
                  const matchingContracts = contracts.filter(
                    (contract) => contract.serviceName.trim().toLowerCase() === name.trim().toLowerCase(),
                  );
                  const matchedContract = matchingContracts.length === 1 ? matchingContracts[0] : null;

                  return (
                    <li key={`${name}-${index}`} className='flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5'>
                      <span className='min-w-0 break-words text-sm font-medium text-slate-800'>{name}</span>
                      {matchedContract ? (
                        <button
                          type='button'
                          onClick={() => {
                            setMissingPdfNotice(null);
                            handleUpload(matchedContract.id);
                          }}
                          className='inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700'
                        >
                          <Upload size={14} />
                          Upload PDF
                        </button>
                      ) : (
                        <span className='shrink-0 text-right text-xs text-slate-500'>Use the document menu on its table row</span>
                      )}
                    </li>
                  );
                })}
              </ul>

              <p className='mt-4 text-xs leading-relaxed text-slate-500'>
                If a contract is not on the current loaded page, find its row in the table and choose the document icon, then Upload PDF.
              </p>
              <details className='mt-4 rounded-lg border border-slate-200 px-3 py-2'>
                <summary className='cursor-pointer text-xs font-semibold text-slate-600'>Show full export response</summary>
                <pre className='mt-2 whitespace-pre-wrap break-words text-xs text-slate-500'>{missingPdfNotice.message}</pre>
              </details>
            </div>

            <footer className='flex justify-end border-t border-slate-200 bg-white px-5 py-3'>
              <button
                type='button'
                onClick={() => setMissingPdfNotice(null)}
                className='rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700'
              >
                Close
              </button>
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
