"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Sidebar, { CompanyCategory } from "./components/Sidebar";
import { SelectedTemplateItem } from "./types";
import ASNBrochureView from "./components/companies/asn/ASNBrochureView";
import ASNMyHijauView from "./components/companies/asn/ASNMyHijauView";
import ArenaCanonBrochureView from "./components/companies/arena/ArenaCanonBrochureView";

const BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
const API = `${BASE_URL}/api/Brochure`;

const COMPANY_CONFIG: CompanyCategory[] = [
  {
    company: "ASN",
    files: ["ASN CANON"],
  },
  {
    company: "ARENA",
    files: ["ARENA CANON"],
  },
  {
    company: "ATP",
    files: ["brochure compressed"],
  },
  {
    company: "SKY",
    files: ["brochure compressed"],
  },
];

interface FolderGroup {
  folder: string;
  templates: string[];
}

// 标准化字符串：去掉空格/下划线/特殊字符，转大写。
const normalize = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

export default function BrochurePage() {
  const [selectedCompany, setSelectedCompany] = useState<string>("ASN");
  const [selectedFile, setSelectedFile] = useState<string>("ASN CANON");

  const [templateGroups, setTemplateGroups] = useState<FolderGroup[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloadingZip, setDownloadingZip] = useState<boolean>(false);

  const [selectedItems, setSelectedItems] = useState<SelectedTemplateItem[]>([]);
  const [sharedCustomerName, setSharedCustomerName] = useState("");

  // 用于预览 JSON 的状态与 Tab 切换状态
  const [jsonModalOpen, setJsonModalOpen] = useState<boolean>(false);
  const [activeJsonTab, setActiveJsonTab] = useState<"format1" | "format2" | "zipFormat">("format1");
  const [previewData, setPreviewData] = useState<{
    endpoint: string;
    zipEndpoint: string;
    format1: any;
    format2: any;
    zipFormat: any;
  } | null>(null);

  useEffect(() => {
    async function loadTemplates() {
      try {
        const res = await fetch(`${API}/templates`);
        if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);

        const data: FolderGroup[] = await res.json();
        setTemplateGroups(data);
      } catch (err) {
        console.error("Failed to fetch templates:", err);
      } finally {
        setLoading(false);
      }
    }

    loadTemplates();
  }, []);

  const handleSelectFolder = (company: string, file: string) => {
    setSelectedCompany(company);
    setSelectedFile(file);
    setSelectedItems([]);
    setSharedCustomerName("");
  };

  const currentFolderData = templateGroups.find((g) => {
    if (!g.folder) return false;
    const folderNorm = normalize(g.folder);
    const fileNorm = normalize(selectedFile);
    const companyNorm = normalize(selectedCompany);

    return folderNorm === fileNorm || folderNorm === companyNorm;
  });

  const currentTemplates = currentFolderData?.templates || [];

  const getFolderPrefix = () => currentFolderData?.folder || selectedCompany;

  const handleAddItem = (folderPrefix: string, templateName: string) => {
    const fullPath = templateName.includes("/")
      ? templateName
      : `${folderPrefix}/${templateName}`;

    const newItem: SelectedTemplateItem = {
      instanceId: `${fullPath}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      templateName: fullPath,
      data: /nilaiTambahan|sla/i.test(fullPath)
        ? { customername: sharedCustomerName, customerName: sharedCustomerName }
        : {},
      modelConfigs: [],
      modelCodes: [],
    };
    setSelectedItems((prev) => [...prev, newItem]);
  };

  const handleSharedCustomerNameChange = (value: string) => {
    setSharedCustomerName(value);
    setSelectedItems((prev) =>
      prev.map((item) =>
        /nilaiTambahan|sla/i.test(item.templateName)
          ? {
              ...item,
              data: { ...item.data, customername: value, customerName: value },
            }
          : item,
      ),
    );
  };

  const handleRemoveItem = (instanceId: string) => {
    setSelectedItems((prev) =>
      prev.filter((item) => item.instanceId !== instanceId)
    );
  };

  const handleFieldChange = (
    instanceId: string,
    fieldKey: string,
    value: any
  ) => {
    setSelectedItems((prev) =>
      prev.map((item) => {
        if (item.instanceId === instanceId) {
          if (fieldKey === "modelCode") {
            return { ...item, modelCode: value };
          }
          if (fieldKey === "modelConfigs") {
            return { ...item, modelConfigs: value };
          }
          if (fieldKey === "modelCodes" || fieldKey === "ModelCodes") {
            return { ...item, modelCodes: value };
          }
          return {
            ...item,
            data: { ...item.data, [fieldKey]: value },
          };
        }
        return item;
      })
    );
  };

  const isMyHijau =
    selectedCompany.toUpperCase() === "ASN" &&
    (selectedFile.toLowerCase().includes("sijil_my_hijau") ||
      selectedFile.toLowerCase().includes("sijil my hijau"));

  const isArena = selectedCompany.toUpperCase() === "ARENA";

  const getArenaSlaData = () => {
    const slaItem = selectedItems.find((item) =>
      item.templateName.includes("SLA")
    );
    return {
      customerName:
        slaItem?.data["customername"] || slaItem?.data["customerName"] || sharedCustomerName,
      titleGanttChart: slaItem?.data["titleGanttChart"] || "",
      noSH: slaItem?.data["noSH"] || "",
      startDate: slaItem?.data["startDate"] || "",
      durationMonths: slaItem?.data["durationMonths"] || "12",
    };
  };

  // 核心：组装所有 Payload (Format 1, Format 2, ZIP Request)
  const buildPayloads = () => {
    let endpoint = `${API}/generate-pdf`;
    let documentType =
      selectedFile.trim().toUpperCase().includes("BROCHURE") ||
      selectedFile.trim().includes("Brosur")
        ? "BROCHURE"
        : selectedFile.trim().toUpperCase();

    if (isMyHijau) {
      endpoint = `${BASE_URL}/api/MyHijau/generate-sijil`;
      documentType = "SIJIL_MY_HIJAU";
    }

    if (isArena) {
      endpoint = `${BASE_URL}/api/ArenaCanon/generate-pdf`;
      documentType = "BROCHURE";
    }

    if (selectedItems.length === 0 && !isMyHijau) {
      return { error: "Please select at least one template.", endpoint: "", zipEndpoint: "" };
    }

    const allCollectedModelCodes = Array.from(
      new Set(
        selectedItems.flatMap((item) => [
          ...(item.modelCodes || []),
          ...(item.modelCode ? [item.modelCode] : []),
          ...(item.modelConfigs?.map((c) => c.modelCode) || []),
        ]).filter(Boolean)
      )
    );

    const format1Templates = selectedItems.map((item) => {
      const itemModelCodes = Array.from(
        new Set(
          [
            ...(item.modelCodes || []),
            ...(item.modelCode ? [item.modelCode] : []),
            ...(item.modelConfigs?.map((c) => c.modelCode) || []),
          ].filter(Boolean)
        )
      );

      return {
        templateName: item.templateName,
        modelCodes: itemModelCodes,
        data: item.data,
      };
    });

    const format1Payload = {
      documentType: documentType,
      templates: format1Templates,
    };

    const mergedData = selectedItems.reduce((acc, item) => {
      return { ...acc, ...item.data };
    }, {});

    const format2Payload = {
      documentType: documentType,
      templates: [
        {
          templateName: selectedItems[0]?.templateName || `${getFolderPrefix()}`,
          data: mergedData,
          modelCode: allCollectedModelCodes[0] || "",
          modelCodes: allCollectedModelCodes,
        },
      ],
    };

    let zipEndpoint = `${BASE_URL}/api/ZipDownload/download-zip`;
    let zipPayload: any;

    if (isArena) {
      zipEndpoint = `${BASE_URL}/api/ZipDownloadArenaCanon/download-zip`;
      const arenaSla = getArenaSlaData();

      zipPayload = {
        brochureTemplates: format1Templates,
        sijilData: {
          allModelCodes: allCollectedModelCodes,
          includeMyHijau: true,
          includeSecurityCert: true,
          includeLampiranTeknikal: true,
        },
        customerName: arenaSla.customerName,
        titleGanttChart: arenaSla.titleGanttChart,
        noSH: arenaSla.noSH,
        startDate: arenaSla.startDate,
        durationMonths: arenaSla.durationMonths,
      };
    } else {
      zipPayload = {
        brochureTemplates: format1Templates,
        sijilData: {
          allModelCodes: allCollectedModelCodes,
          includeMyHijau: true,
          includeSecurityCert: true,
        },
      };
    }

    return {
      endpoint,
      zipEndpoint,
      error: null,
      format1: format1Payload,
      format2: format2Payload,
      zipFormat: zipPayload,
    };
  };

  const handlePreviewJson = () => {
    const res = buildPayloads();
    if (res.error) {
      alert(res.error);
      return;
    }

    setPreviewData({
      endpoint: res.endpoint,
      zipEndpoint: res.zipEndpoint,
      format1: res.format1,
      format2: res.format2,
      zipFormat: res.zipFormat,
    });
    setJsonModalOpen(true);
  };

  // 生成 ZIP 逻辑
  const handleDownloadZip = async () => {
    const resPayload = buildPayloads();
    if (resPayload.error) {
      alert(resPayload.error);
      return;
    }

    setDownloadingZip(true);

    try {
      const res = await fetch(resPayload.zipEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(resPayload.zipFormat),
      });

      if (!res.ok) throw new Error("Failed to generate ZIP package.");

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = isArena
        ? `ARENACanon_Document_Package_${Date.now()}.zip`
        : `Document_Package_${Date.now()}.zip`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Error downloading ZIP:", err);
      alert("Error downloading ZIP package.");
    } finally {
      setDownloadingZip(false);
    }
  };

  const renderCompanyView = () => {
    if (loading)
      return <div className="text-slate-400 text-sm">Loading templates...</div>;

    const viewKey = `${selectedCompany.toUpperCase()}_${selectedFile.toLowerCase().replace(/\s+/g, "_")}`;

    switch (viewKey) {
      case "ASN_asn_canon":
        if (currentTemplates.length === 0) {
          return (
            <div className="text-slate-400 text-sm italic">
              No templates found for &quot;{selectedCompany} / {selectedFile}&quot;.
            </div>
          );
        }
        return (
          <ASNBrochureView
            templates={currentTemplates}
            selectedItems={selectedItems}
            customerName={sharedCustomerName}
            onCustomerNameChange={handleSharedCustomerNameChange}
            onAddItem={(tpl: string) => handleAddItem(getFolderPrefix(), tpl)}
            onRemoveItem={handleRemoveItem}
            onFieldChange={handleFieldChange}
          />
        );

      case "ASN_2._sijil_my_hijau":
        return (
          <ASNMyHijauView
            templates={currentTemplates}
            selectedItems={selectedItems}
            onAddItem={(tpl: string) => handleAddItem(getFolderPrefix(), tpl)}
            onRemoveItem={handleRemoveItem}
            onFieldChange={handleFieldChange}
          />
        );

      case "ARENA_arena_canon":
        if (currentTemplates.length === 0) {
          return (
            <div className="text-slate-400 text-sm italic">
              No templates found for &quot;{selectedCompany} / {selectedFile}&quot;.
            </div>
          );
        }
        return (
          <ArenaCanonBrochureView
            templates={currentTemplates}
            selectedItems={selectedItems}
            customerName={sharedCustomerName}
            onCustomerNameChange={handleSharedCustomerNameChange}
            onAddItem={(tpl: string) => handleAddItem(getFolderPrefix(), tpl)}
            onRemoveItem={handleRemoveItem}
            onFieldChange={handleFieldChange}
          />
        );

      default:
        return (
          <div className="text-slate-400 text-sm">
            View for &quot;{selectedCompany} - {selectedFile}&quot; is under development.
          </div>
        );
    }
  };

  const activeCount = isMyHijau
    ? selectedItems[0]?.modelCodes?.length || 0
    : selectedItems.length;

  return (
    <div className="flex h-[100dvh] min-h-0 overflow-hidden bg-gradient-to-br from-slate-50 via-white to-indigo-50/40 font-sans">
      <Sidebar
        categories={COMPANY_CONFIG}
        selectedCompany={selectedCompany}
        selectedFile={selectedFile}
        onSelectFolder={handleSelectFolder}
      />

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 flex-col gap-4 border-b border-slate-200/80 bg-white/95 px-5 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold tracking-wide text-indigo-700 ring-1 ring-inset ring-indigo-100">
                {selectedCompany}
              </span>
              <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                {selectedFile}
              </h1>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {isMyHijau
                ? "Select printer models to generate merged MyHijau certificate package."
                : "Select templates and fill in required data to generate PDF."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 跳转 Model Management 页面按钮 */}
            <Link
              href="/brochure/model-management"
              className="flex items-center rounded-xl bg-violet-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-violet-700"
            >
              <span>Model Management</span>
            </Link>

            {/* 预览 JSON 按钮 */}
            <button
              onClick={handlePreviewJson}
              disabled={activeCount === 0}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              Preview JSON Data
            </button>

            {/* 一键打包下载全部 ZIP 按钮 */}
            <button
              onClick={handleDownloadZip}
              disabled={downloadingZip || activeCount === 0}
              className="flex items-center rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:bg-slate-300"
            >
              <span>{downloadingZip ? "Zipping..." : "Download All (.zip)"}</span>
            </button>
          </div>
        </header>

        <section className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-4 sm:p-6 xl:p-8">
          {renderCompanyView()}
        </section>
      </main>

      {/* 支持切换 JSON Format 1 / JSON Format 2 / ZIP Format 的 Modal 弹窗 */}
      {jsonModalOpen && previewData && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-6">
          <div className="bg-slate-900 text-slate-100 rounded-xl shadow-2xl border border-slate-700 w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            {/* 弹窗 Header */}
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
              <div className="flex items-center space-x-4">
                <div className="flex items-center space-x-2">
                  <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span>
                  <h2 className="text-sm font-bold font-mono text-slate-200">
                    JSON Output Preview
                  </h2>
                </div>

                {/* Format 切换选项卡 */}
                <div className="flex bg-slate-800 p-1 rounded-lg text-xs font-medium">
                  <button
                    onClick={() => setActiveJsonTab("format1")}
                    className={`px-3 py-1 rounded-md transition-all ${
                      activeJsonTab === "format1"
                        ? "bg-blue-600 text-white shadow"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    JSON Format 1
                  </button>
                  <button
                    onClick={() => setActiveJsonTab("format2")}
                    className={`px-3 py-1 rounded-md transition-all ${
                      activeJsonTab === "format2"
                        ? "bg-blue-600 text-white shadow"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    JSON Format 2
                  </button>
                  <button
                    onClick={() => setActiveJsonTab("zipFormat")}
                    className={`px-3 py-1 rounded-md transition-all ${
                      activeJsonTab === "zipFormat"
                        ? "bg-emerald-600 text-white shadow"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    ZIP Package Request
                  </button>
                </div>
              </div>

              <button
                onClick={() => setJsonModalOpen(false)}
                className="text-slate-400 hover:text-white text-sm font-bold px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 transition-colors"
              >
                ✕ Close
              </button>
            </div>

            {/* 弹窗内容 */}
            <div className="p-6 overflow-y-auto space-y-4 font-mono text-xs">
              <div>
                <span className="text-slate-400 uppercase tracking-wider text-[10px]">Target Endpoint:</span>
                <div className="text-emerald-400 font-semibold mt-0.5">
                  {activeJsonTab === "zipFormat"
                    ? previewData.zipEndpoint
                    : previewData.endpoint}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-slate-400 uppercase tracking-wider text-[10px]">
                    {activeJsonTab === "format1" && "JSON Format 1 Output:"}
                    {activeJsonTab === "format2" && "JSON Format 2 Output:"}
                    {activeJsonTab === "zipFormat" && "Zip Package API Output:"}
                  </span>
                  <button
                    onClick={() =>
                      navigator.clipboard.writeText(
                        JSON.stringify(
                          activeJsonTab === "format1"
                            ? previewData.format1
                            : activeJsonTab === "format2"
                            ? previewData.format2
                            : previewData.zipFormat,
                          null,
                          2
                        )
                      )
                    }
                    className="text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-1 rounded hover:text-white transition-colors"
                  >
                    Copy JSON
                  </button>
                </div>

                <pre className="p-4 bg-slate-950 rounded-lg text-blue-300 overflow-x-auto border border-slate-800 leading-relaxed">
                  {JSON.stringify(
                    activeJsonTab === "format1"
                      ? previewData.format1
                      : activeJsonTab === "format2"
                      ? previewData.format2
                      : previewData.zipFormat,
                    null,
                    2
                  )}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
