"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, Eye, FileText, LoaderCircle, PackagePlus, Search, Trash2, X } from "lucide-react";
import { listInventory, QuotationInventory } from "@/lib/quotationInventoryApi";
import { generateQuotation, getLastQuotationReference, previewQuotation, reserveQuotationReference, type QuotationGenerateDto } from "@/lib/quotationApi";
import { useAuth } from "@/context/AuthContext";

type QuotationLine = {
  inventoryId: number;
  qty: number;
  months: string;
  remark: string;
  useRentalRateTemplate: boolean;
  renewalMonths: string;
  includeNormalPrice: boolean;
  normalPrice: string;
  includeSpecialRate: boolean;
  specialRate: string;
  includeTotalMonthlyRental: boolean;
  depositType: "none" | "fixed500" | "twoMonth";
};

const fieldClass = "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-orange-400 focus:ring-4 focus:ring-orange-100";

function todayAsInputValue() {
  const date = new Date();
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

function money(value: number | null | undefined) {
  if (value == null) return "Price not set";
  return `RM ${value.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function monthlyRentalWithSst(specialRate: string) {
  const rate = Number(specialRate);
  if (!specialRate.trim() || !Number.isFinite(rate)) return null;
  return Math.round((rate * 1.06 + Number.EPSILON) * 100) / 100;
}

function twoMonthDeposit(specialRate: string) {
  const rate = Number(specialRate);
  if (!specialRate.trim() || !Number.isFinite(rate) || rate < 0) return null;
  return Math.round((rate * 2 + Number.EPSILON) * 100) / 100;
}

function buildLineRemark(line: QuotationLine, isRental: boolean) {
  const rateLines: string[] = [];
  if (isRental && line.useRentalRateTemplate) {
    rateLines.push(`Yearly Renewal (${line.renewalMonths.trim()} months)`);
    if (line.includeNormalPrice) rateLines.push(`- Normal Price : ${money(Number(line.normalPrice))}/month`);
    if (line.includeSpecialRate) rateLines.push(`- Special Rate After Discount : ${money(Number(line.specialRate))}/month`);
    if (line.includeTotalMonthlyRental) {
      const totalWithSst = monthlyRentalWithSst(line.specialRate);
      if (totalWithSst != null) rateLines.push(`- Total Monthly Rental (Inclusive of 6% SST) : ${money(totalWithSst)}/month`);
    }
  }
  const templateRemark = rateLines.join("\n");
  const customRemark = line.remark.trim();
  return [templateRemark, customRemark].filter(Boolean).join("\n\n");
}

function getReferenceCompany(template: QuotationGenerateDto["template"]) {
  return template.replace(/_(RENT|PURCHASE)$/, "");
}

function getReferencePrefix(template: QuotationGenerateDto["template"], date: string): string | null {
  const [year = "", month = ""] = date.split("-");
  const yy = year.slice(-2);
  const mm = month.padStart(2, "0");

  if (template.startsWith("ATP_")) return `QUC${yy}/`;
  if (template.startsWith("ASN_")) return `K${yy}${mm}/`;
  if (template.startsWith("GC_")) return `GCM${yy}${mm}/`;
  if (template.startsWith("ARENA_")) return `QA${yy}`;
  if (template.startsWith("SKYACTIVE_")) return `SQ${yy}`;
  if (template.startsWith("ALLTIME_")) return `ALL${yy}${mm}.`;
  if (template.startsWith("ATPLAN_")) return `QUO.${mm}`;
  return null;
}

export default function QuotationPage() {
  const { user } = useAuth();
  const [inventory, setInventory] = useState<QuotationInventory[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [template, setTemplate] = useState<QuotationGenerateDto["template"]>("ATP_RENT");
  const [customerName, setCustomerName] = useState("");
  const [address, setAddress] = useState("");
  const [attention, setAttention] = useState("");
  const [tel, setTel] = useState("");
  const [referenceSequence, setReferenceSequence] = useState("");
  const [lastUsedReference, setLastUsedReference] = useState<string | null>(null);
  const [manualReference, setManualReference] = useState("");
  const [date, setDate] = useState(todayAsInputValue);
  const [salesPerson, setSalesPerson] = useState("");
  const [lines, setLines] = useState<QuotationLine[]>([]);
  const [syncMonthsFromFirst, setSyncMonthsFromFirst] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [exporting, setExporting] = useState<"pdf" | "docx" | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewPayload, setPreviewPayload] = useState<QuotationGenerateDto | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportDestination, setExportDestination] = useState<"download" | "synology">("download");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadInventory() {
      setInventoryLoading(true);
      setInventoryError(null);
      try {
        const firstPage = await listInventory({ page: 1, pageSize: 200 });
        let allItems = firstPage.items;
        const pageCount = Math.ceil(firstPage.total / firstPage.pageSize);
        if (pageCount > 1) {
          const remainingPages = await Promise.all(
            Array.from({ length: pageCount - 1 }, (_, index) =>
              listInventory({ page: index + 2, pageSize: firstPage.pageSize })
            )
          );
          allItems = allItems.concat(...remainingPages.map((page) => page.items));
        }
        if (active) setInventory(allItems);
      } catch (err) {
        if (active) setInventoryError(err instanceof Error ? err.message : "Unable to load inventory.");
      } finally {
        if (active) setInventoryLoading(false);
      }
    }
    loadInventory();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const filteredInventory = useMemo(() => {
    const query = productSearch.trim().toLocaleLowerCase();
    if (!query) return inventory.slice(0, 80);
    return inventory.filter((item) =>
      [item.productCode, item.productName, item.itemType]
        .some((value) => value?.toLocaleLowerCase().includes(query))
    ).slice(0, 80);
  }, [inventory, productSearch]);

  const selectedItems = useMemo(() => lines.map((line) => ({
    ...line,
    item: inventory.find((candidate) => candidate.id === line.inventoryId),
  })), [inventory, lines]);

  const isRental = template.endsWith("RENT");
  const isAsn = template.startsWith("ASN_");
  const referencePrefix = getReferencePrefix(template, date);
  const quotationReference = referencePrefix === null
    ? manualReference.trim()
    : `${referencePrefix}${referenceSequence.trim()}`;
  const total = selectedItems.reduce((sum, line) => {
    const months = Number.parseInt(line.months, 10);
    const monthMultiplier = isRental && Number.isInteger(months) && months > 0 ? months : 1;
    const depositTotal = !isRental ? 0
      : line.depositType === "fixed500" ? 500
        : line.depositType === "twoMonth" ? twoMonthDeposit(line.specialRate) ?? 0
          : 0;
    return sum + (line.item?.listPrice ?? 0) * line.qty * monthMultiplier + depositTotal;
  }, 0);

  useEffect(() => {
    if (referencePrefix === null) {
      setLastUsedReference(null);
      return;
    }
    let active = true;
    getLastQuotationReference(getReferenceCompany(template), referencePrefix)
      .then((saved) => {
        if (!active) return;
        setLastUsedReference(saved.reference);
        setReferenceSequence(saved.sequenceNo == null ? "" : String(Math.min(saved.sequenceNo + 1, 999)).padStart(3, "0"));
      })
      .catch((err) => {
        if (active) setExportError(err instanceof Error ? err.message : "Unable to load shared quotation numbering.");
      });
    return () => { active = false; };
  }, [template, date, referencePrefix]);

  function addItem(item: QuotationInventory) {
    setLines((current) => [...current, {
      inventoryId: item.id,
      qty: 1,
      months: syncMonthsFromFirst && current.length > 0 ? current[0].months : "-",
      remark: "",
      useRentalRateTemplate: false,
      renewalMonths: "12",
      includeNormalPrice: false,
      normalPrice: "",
      includeSpecialRate: false,
      specialRate: "",
      includeTotalMonthlyRental: false,
      depositType: "none",
    }]);
    setError(null);
  }

  function updateQty(index: number, qty: number) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, qty } : line));
  }

  function updateMonths(index: number, months: string) {
    setLines((current) => current.map((line, lineIndex) => {
      if ((syncMonthsFromFirst && index === 0) || lineIndex === index) return { ...line, months };
      return line;
    }));
  }

  function updateRemark(index: number, remark: string) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, remark } : line));
  }

  function updateRentalTemplate(index: number, values: Partial<Pick<QuotationLine,
    "useRentalRateTemplate" | "renewalMonths" | "includeNormalPrice" | "normalPrice"
    | "includeSpecialRate" | "specialRate" | "includeTotalMonthlyRental" | "depositType"
  >>) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...values } : line));
  }

  function normalizeMonths(index: number) {
    setLines((current) => {
      if (syncMonthsFromFirst && index === 0) {
        const normalizedFirstMonth = current[0]?.months.trim() || "-";
        return current.map((line) => ({ ...line, months: normalizedFirstMonth }));
      }
      return current.map((line, lineIndex) => lineIndex === index && !line.months.trim() ? { ...line, months: "-" } : line);
    });
  }

  function toggleMonthSync(enabled: boolean) {
    setSyncMonthsFromFirst(enabled);
    if (enabled && lines.length > 0) {
      const firstMonth = lines[0].months;
      setLines((current) => current.map((line) => ({ ...line, months: firstMonth })));
    }
  }

  function removeLine(index: number) {
    setLines((current) => current.filter((_, lineIndex) => lineIndex !== index));
  }

  function changeTemplate(nextTemplate: QuotationGenerateDto["template"]) {
    if (getReferenceCompany(nextTemplate) !== getReferenceCompany(template)) {
      setReferenceSequence("");
      setManualReference("");
    }
    if (!nextTemplate.endsWith("RENT")) {
      setSyncMonthsFromFirst(false);
      setLines((current) => current.map((line) => ({ ...line, depositType: "none" })));
    }
    setTemplate(nextTemplate);
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (lines.length === 0) {
      setError("Add at least one product to the quotation.");
      return;
    }
    if (!quotationReference.trim() || (referencePrefix !== null && !referenceSequence.trim())) {
      setError(referencePrefix === null ? "Enter the quotation reference." : "Enter the quotation sequence number.");
      return;
    }
    const invalidRateTemplateIndex = isRental ? lines.findIndex((line) =>
      line.useRentalRateTemplate
      && !line.includeNormalPrice
      && !line.includeSpecialRate
      && !line.includeTotalMonthlyRental
    ) : -1;
    if (invalidRateTemplateIndex >= 0) {
      setError(`Item ${invalidRateTemplateIndex + 1}: select at least one rental price line or turn off the rental template.`);
      return;
    }
    const invalidDepositIndex = isRental ? lines.findIndex((line) =>
      line.depositType === "twoMonth" && twoMonthDeposit(line.specialRate) == null
    ) : -1;
    if (invalidDepositIndex >= 0) {
      setError(`Item ${invalidDepositIndex + 1}: enter a valid Special Rate After Discount for the two-month deposit.`);
      return;
    }
    const payload: QuotationGenerateDto = {
      template,
      customerName: customerName.trim(),
      address: address.trim(),
      attention: attention.trim() || null,
      tel: tel.trim() || null,
      ref: quotationReference,
      date,
      salesPerson: salesPerson.trim(),
      items: lines.map((line) => ({
        inventoryId: line.inventoryId,
        qty: line.qty,
        months: line.months.trim() || "-",
        remark: buildLineRemark(line, isRental),
        depositType: isRental ? line.depositType : "none",
        specialRateAfterDiscount: line.depositType === "twoMonth" ? Number(line.specialRate) : null,
      })),
    };

    setPreviewing(true);
    try {
      const result = await previewQuotation(payload);
      setPreviewPayload(payload);
      setPreviewUrl(URL.createObjectURL(result.blob));
      setExportError(null);
      setExportMessage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to preview the quotation.");
    } finally {
      setPreviewing(false);
    }
  }

  async function handleExport(format: "pdf" | "docx") {
    if (!previewPayload) return;
    setExportError(null);
    setExportMessage(null);
    setExporting(format);
    try {
      const reservePrefix = getReferencePrefix(previewPayload.template, previewPayload.date);
      if (reservePrefix !== null) {
        const match = previewPayload.ref.match(/(\d{1,3})$/);
        if (!match) throw new Error("Enter a valid 1–3 digit quotation sequence number.");
        await reserveQuotationReference({
          companyTemplate: getReferenceCompany(previewPayload.template),
          referencePrefix: reservePrefix,
          sequenceNo: Number(match[1]),
          fullReference: previewPayload.ref,
          createdBy: user?.nameUse || user?.name || "Unknown user",
        });
        setLastUsedReference(previewPayload.ref);
        setReferenceSequence(String(Math.min(Number(match[1]) + 1, 999)).padStart(3, "0"));
      }
      const result = await generateQuotation(
        previewPayload,
        format,
        exportDestination,
        user?.nameUse || user?.name || "Unknown user"
      );
      if (result.destination === "synology") {
        setExportMessage(`${result.fileName} saved to the Synology Quotation folder.`);
        return;
      }
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      const reservePrefix = getReferencePrefix(previewPayload.template, previewPayload.date);
      if (reservePrefix !== null) {
        try {
          const latest = await getLastQuotationReference(getReferenceCompany(previewPayload.template), reservePrefix);
          setLastUsedReference(latest.reference);
          setReferenceSequence(latest.sequenceNo == null ? "" : String(Math.min(latest.sequenceNo + 1, 999)).padStart(3, "0"));
        } catch { /* Keep the original export/reservation error visible. */ }
      }
      setExportError(err instanceof Error ? err.message : "Unable to export the quotation.");
    } finally {
      setExporting(null);
    }
  }

  function closePreview() {
    setPreviewUrl(null);
    setPreviewPayload(null);
    setExportError(null);
    setExportMessage(null);
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Quotation generator</h1>
            <p className="mt-1 text-sm text-slate-500">Enter customer details, select products and preview the quotation before exporting.</p>
          </div>
          <Link href="/quotation/inventory" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-orange-300 hover:text-orange-700">
            <PackagePlus size={16} /> Manage inventory
          </Link>
        </header>

        <form onSubmit={handlePreview} className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-700"><FileText size={19} /></div>
                <div>
                  <h2 className="font-semibold text-slate-900">Quotation details</h2>
                  <p className="text-sm text-slate-500">Choose a template and enter the quotation header.</p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="quotation-template" className="text-sm font-medium text-slate-700">Template</label>
                  <select id="quotation-template" value={template} onChange={(e) => changeTemplate(e.target.value as QuotationGenerateDto["template"])} className={fieldClass}>
                    <optgroup label="ATP">
                      <option value="ATP_RENT">Rental</option>
                      <option value="ATP_PURCHASE">Purchase</option>
                    </optgroup>
                    <optgroup label="Arena">
                      <option value="ARENA_RENT">Rental</option>
                      <option value="ARENA_PURCHASE">Purchase</option>
                    </optgroup>
                    <optgroup label="SkyActive">
                      <option value="SKYACTIVE_RENT">Rental</option>
                      <option value="SKYACTIVE_PURCHASE">Purchase</option>
                    </optgroup>
                    <optgroup label="ASN">
                      <option value="ASN_RENT">Rental</option>
                      <option value="ASN_PURCHASE">Purchase</option>
                    </optgroup>
                    <optgroup label="AllTime">
                      <option value="ALLTIME_RENT">Rental</option>
                      <option value="ALLTIME_PURCHASE">Purchase</option>
                    </optgroup>
                    <optgroup label="ATPKL">
                      <option value="ATPKL_RENT">Rental</option>
                      <option value="ATPKL_PURCHASE">Purchase</option>
                    </optgroup>
                    <optgroup label="GC">
                      <option value="GC_RENT">Rental</option>
                      <option value="GC_PURCHASE">Purchase</option>
                    </optgroup>
                    <optgroup label="A.T. PLAN COPY CENTRE & STATIONERY">
                      <option value="ATPLAN_COPY_RENT">Rental</option>
                      <option value="ATPLAN_COPY_PURCHASE">Purchase</option>
                    </optgroup>
                    <optgroup label="ATPLAN.SDN.BHD">
                      <option value="ATPLAN_SDN_RENT">Rental</option>
                      <option value="ATPLAN_SDN_PURCHASE">Purchase</option>
                    </optgroup>
                  </select>
                </div>
                <label className="text-sm font-medium text-slate-700">Quotation reference
                  {referencePrefix !== null ? (
                    <div className="mt-1.5 flex min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white transition focus-within:border-orange-400 focus-within:ring-4 focus-within:ring-orange-100">
                      <span className="flex shrink-0 items-center bg-slate-50 px-3.5 text-sm font-semibold text-slate-600">{referencePrefix}</span>
                      <input required maxLength={3} inputMode="numeric" pattern="[0-9]{1,3}" value={referenceSequence} onChange={(e) => { if (/^\d{0,3}$/.test(e.target.value)) setReferenceSequence(e.target.value); }} placeholder="001" aria-label="Quotation sequence number" className="min-w-0 flex-1 px-3.5 py-2.5 text-sm text-slate-800 outline-none" />
                    </div>
                  ) : (
                    <input required maxLength={50} value={manualReference} onChange={(e) => setManualReference(e.target.value)} placeholder="Enter quotation reference" className={fieldClass} />
                  )}
                  <span className="mt-1 block text-xs font-normal text-slate-400">{referencePrefix === null ? "Enter the complete reference manually for this template." : "The date-based prefix is automatic; enter the 3-digit sequence."}</span>
                  {lastUsedReference && <span className="mt-1 block text-xs font-medium text-slate-500">Last used for this company: <span className="font-semibold text-slate-700">{lastUsedReference}</span></span>}
                </label>
                <label className="text-sm font-medium text-slate-700">Customer name
                  <input required maxLength={200} value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Company or customer name" className={fieldClass} />
                </label>
                <label className="text-sm font-medium text-slate-700">Quotation date
                  <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldClass} />
                </label>
                <label className="text-sm font-medium text-slate-700 sm:col-span-2 lg:col-span-2">Address
                  <textarea required rows={3} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Enter the customer's billing address" className={fieldClass} />
                </label>
                <label className="text-sm font-medium text-slate-700">Attention
                  <input value={attention} onChange={(e) => setAttention(e.target.value)} placeholder="Contact person (optional)" className={fieldClass} />
                </label>
                <label className="text-sm font-medium text-slate-700">Telephone
                  <input value={tel} onChange={(e) => setTel(e.target.value)} placeholder="Phone number (optional)" className={fieldClass} />
                </label>
                <label className="text-sm font-medium text-slate-700 sm:col-span-2 lg:col-span-1">Salesperson
                  <select required value={salesPerson} onChange={(e) => setSalesPerson(e.target.value)} className={fieldClass}>
                    <option value="" disabled>Select a salesperson</option>
                    {[
                      "Keith",
                      "Michael",
                      "Husna",
                      "Hannah",
                      "Husni",
                      "Ikhwan",
                      "Lily",
                      "Aina",
                      "Khloe",
                      "Sonia",
                      "Syafiqah",
                      "Iqliah",
                      "Boon",
                      "Cheong",
                    ].map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </label>
              </div>
            </section>

          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-5 sm:p-6">
                <h2 className="font-semibold text-slate-900">Products and quantities</h2>
                <p className="mt-1 text-sm text-slate-500">Search inventory and add each product to the quotation.</p>
                <div className="relative mt-4">
                  <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input value={productSearch} onChange={(e) => setProductSearch(e.target.value)} placeholder="Search product name, code or type" className={`${fieldClass} mt-0 pl-10`} />
                </div>
              </div>
              <div className="max-h-[440px] divide-y divide-slate-100 overflow-y-auto">
                {inventoryLoading && <div className="px-5 py-12 text-center text-sm text-slate-500">Loading inventory…</div>}
                {!inventoryLoading && inventoryError && <div role="alert" className="m-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{inventoryError}</div>}
                {!inventoryLoading && !inventoryError && filteredInventory.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-50">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{item.productName || item.productCode || "Unnamed product"}</p>
                      <p className="mt-1 truncate text-xs text-slate-500">{[item.itemType, item.productCode].filter(Boolean).join(" · ") || "No product code"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-sm font-medium tabular-nums text-slate-700">{money(item.listPrice)}</span>
                      <button type="button" onClick={() => addItem(item)} aria-label={`Add ${item.productName || item.productCode || "product"}`} className="flex h-9 w-9 items-center justify-center rounded-lg border border-orange-200 bg-orange-50 text-orange-700 transition hover:bg-orange-100"><PackagePlus size={17} /></button>
                    </div>
                  </div>
                ))}
                {!inventoryLoading && !inventoryError && filteredInventory.length === 0 && <div className="px-5 py-12 text-center text-sm text-slate-500">{inventory.length === 0 ? "No inventory items available." : "No matching products found."}</div>}
                {!inventoryLoading && !inventoryError && !productSearch && inventory.length > filteredInventory.length && <p className="border-t border-slate-100 px-5 py-3 text-center text-xs text-slate-400">Showing the first 80 products. Search to find more.</p>}
              </div>
            </section>

          <aside className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-900">Selected products</h2>
                  <p className="mt-1 text-sm text-slate-500">{lines.length} {lines.length === 1 ? "line" : "lines"} in this quotation</p>
                  {isRental && (
                    <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                      <input
                        type="checkbox"
                        checked={syncMonthsFromFirst}
                        onChange={(event) => toggleMonthSync(event.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 accent-orange-600 focus:ring-orange-500"
                      />
                      Sync months from the first item
                    </label>
                  )}
                </div>
                <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">{template.endsWith("RENT") ? "Rental" : "Purchase"}</span>
              </div>
            </div>

            <div className="min-h-36 divide-y divide-slate-100">
              {selectedItems.map((line, index) => (
                <div key={`${line.inventoryId}-${index}`} className="p-4 sm:px-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="whitespace-pre-line text-sm font-medium leading-5 text-slate-800">{line.item?.productName || line.item?.productCode || "Unnamed product"}</p>
                      {line.item?.productCode && <p className="mt-1 text-xs text-slate-500">{line.item.productCode}</p>}
                    </div>
                    <button type="button" onClick={() => removeLine(index)} aria-label="Remove item" className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"><Trash2 size={16} /></button>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-500">{isAsn ? "Unit" : "Qty"}
                        <input type="number" min={1} max={1000000} value={line.qty} onChange={(e) => updateQty(index, Math.max(1, Number(e.target.value) || 1))} className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100" />
                      </label>
                      {isRental && <label className="flex items-center gap-2 text-xs font-medium text-slate-500">{isAsn ? "Month" : "Months"}
                        <input type="text" inputMode="numeric" maxLength={4} placeholder="-" value={line.months} disabled={syncMonthsFromFirst && index !== 0} onChange={(e) => { const value = e.target.value.trim(); if (value === "" || value === "-" || (/^\d{1,4}$/.test(value) && Number(value) <= 1200)) updateMonths(index, value); }} onBlur={() => normalizeMonths(index)} className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500" />
                      </label>}
                    </div>
                    {(() => { const months = Number.parseInt(line.months, 10); const multiplier = isRental && Number.isInteger(months) && months > 0 ? months : 1; return <span className="text-sm font-semibold tabular-nums text-slate-800">{money(line.item?.listPrice == null ? null : line.item.listPrice * line.qty * multiplier)}</span>; })()}
                  </div>
                  {isRental && (
                    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={line.useRentalRateTemplate}
                          onChange={(event) => updateRentalTemplate(index, { useRentalRateTemplate: event.target.checked })}
                          className="h-4 w-4 rounded border-slate-300 accent-orange-600 focus:ring-orange-500"
                        />
                        Use rental pricing template
                      </label>
                      {line.useRentalRateTemplate && (
                        <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
                          <label className="block text-xs font-semibold text-slate-600">
                            Yearly Renewal
                            <span className="mt-1.5 flex items-center gap-2 font-normal">
                              <input
                                type="number"
                                min={1}
                                max={1200}
                                step={1}
                                required
                                value={line.renewalMonths}
                                onChange={(event) => updateRentalTemplate(index, { renewalMonths: event.target.value })}
                                className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100"
                              />
                              <span>months</span>
                            </span>
                          </label>

                          <div className="space-y-2">
                            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                                <input type="checkbox" checked={line.includeNormalPrice} onChange={(event) => updateRentalTemplate(index, { includeNormalPrice: event.target.checked })} className="h-4 w-4 rounded border-slate-300 accent-orange-600 focus:ring-orange-500" />
                                Normal Price
                              </label>
                              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                                <span>RM</span>
                                <input type="number" min={0} step="0.01" required={line.includeNormalPrice} disabled={!line.includeNormalPrice} value={line.normalPrice} onChange={(event) => updateRentalTemplate(index, { normalPrice: event.target.value })} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100 disabled:bg-slate-50 disabled:text-slate-400" />
                                <span>/month</span>
                              </div>
                            </div>

                            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                                <input type="checkbox" checked={line.includeSpecialRate} onChange={(event) => updateRentalTemplate(index, { includeSpecialRate: event.target.checked, ...(event.target.checked ? {} : { includeTotalMonthlyRental: false }) })} className="h-4 w-4 rounded border-slate-300 accent-orange-600 focus:ring-orange-500" />
                                Special Rate After Discount
                              </label>
                              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                                <span>RM</span>
                                <input type="number" min={0} step="0.01" required={line.includeSpecialRate} disabled={!line.includeSpecialRate} value={line.specialRate} onChange={(event) => updateRentalTemplate(index, { specialRate: event.target.value })} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100 disabled:bg-slate-50 disabled:text-slate-400" />
                                <span>/month</span>
                              </div>
                            </div>

                            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                                <input type="checkbox" checked={line.includeTotalMonthlyRental} disabled={!line.includeSpecialRate} onChange={(event) => updateRentalTemplate(index, { includeTotalMonthlyRental: event.target.checked })} className="h-4 w-4 rounded border-slate-300 accent-orange-600 focus:ring-orange-500 disabled:cursor-not-allowed disabled:opacity-50" />
                                Total Monthly Rental (Inclusive of 6% SST)
                              </label>
                              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                                <span>RM</span>
                                <input type="text" readOnly disabled={!line.includeTotalMonthlyRental} value={line.includeTotalMonthlyRental ? (monthlyRentalWithSst(line.specialRate)?.toFixed(2) ?? "") : ""} aria-label="Calculated total monthly rental including 6% SST" className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm text-slate-700 outline-none disabled:text-slate-400" />
                                <span>/month</span>
                              </div>
                              {line.includeTotalMonthlyRental && <p className="mt-1.5 text-[11px] text-slate-400">Calculated from Special Rate After Discount + 6% SST.</p>}
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                        <p className="text-xs font-semibold text-slate-700">Deposit</p>
                        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={line.depositType === "fixed500"}
                            onChange={(event) => updateRentalTemplate(index, { depositType: event.target.checked ? "fixed500" : "none" })}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-orange-600 focus:ring-orange-500"
                          />
                          <span><span className="font-medium">Deposit: RM500.00 (Refundable)</span><span className="mt-0.5 block text-slate-400">Adds a separate DEPOSIT row to the quotation.</span></span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={line.depositType === "twoMonth"}
                            onChange={(event) => updateRentalTemplate(index, event.target.checked
                              ? { depositType: "twoMonth" }
                              : { depositType: "none" })}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-orange-600 focus:ring-orange-500"
                          />
                          <span>
                            <span className="font-medium">2 Months Refundable Rental Deposit</span>
                            <span className="mt-0.5 block text-slate-500">{twoMonthDeposit(line.specialRate) == null ? "Enter Special Rate After Discount to calculate." : `${money(twoMonthDeposit(line.specialRate))} (No 6% SST)`}</span>
                            <span className="mt-0.5 block text-slate-400">Uses Special Rate After Discount × 2; unit price is the monthly rate and quantity is 2.</span>
                          </span>
                        </label>
                        {line.depositType === "twoMonth" && (!line.useRentalRateTemplate || !line.includeSpecialRate) && (
                          <label className="block text-xs font-medium text-slate-600">
                            Special Rate After Discount (RM/month)
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              required
                              value={line.specialRate}
                              onChange={(event) => updateRentalTemplate(index, { specialRate: event.target.value })}
                              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-800 outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  )}
                  <label className="mt-3 block text-xs font-medium text-slate-500">
                    Additional remark (optional)
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={line.remark}
                      onChange={(event) => updateRemark(index, event.target.value)}
                      placeholder="Enter the remark text. Line breaks will be kept in the quotation."
                      className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-orange-400 focus:ring-4 focus:ring-orange-100"
                    />
                  </label>
                </div>
              ))}
              {selectedItems.length === 0 && <div className="flex min-h-36 flex-col items-center justify-center px-6 text-center"><PackagePlus size={22} className="text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-600">Your quotation is empty</p><p className="mt-1 text-xs text-slate-400">Add products from the inventory list.</p></div>}
            </div>

            <div className="border-t border-slate-100 bg-slate-50/70 p-5 sm:p-6">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500">Estimated total</span>
                <span className="text-lg font-semibold tabular-nums text-slate-900">{money(total)}</span>
              </div>
              <p className="mt-1 text-xs text-slate-400">Final totals are calculated in the generated document.</p>
              {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>}
              <button type="submit" disabled={previewing || inventoryLoading} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50">
                {previewing ? <><LoaderCircle size={17} className="animate-spin" /> Preparing preview…</> : <><Eye size={17} /> Preview quotation</>}
              </button>
            </div>
          </aside>
          </div>
        </form>
      </div>
      {previewUrl && previewPayload && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 p-2 backdrop-blur-sm sm:p-5">
          <section role="dialog" aria-modal="true" aria-labelledby="quotation-preview-title" className="mx-auto flex h-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 sm:px-6">
              <div className="min-w-0">
                <h2 id="quotation-preview-title" className="font-semibold text-slate-900">Quotation preview</h2>
                <p className="truncate text-xs text-slate-500">{previewPayload.ref} · {previewPayload.template.replaceAll("_", " ")}</p>
              </div>
              <button type="button" onClick={closePreview} aria-label="Close preview" className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"><X size={19} /></button>
            </header>
            <div className="min-h-0 flex-1 bg-slate-100">
              <iframe src={previewUrl} title="Generated quotation PDF preview" className="h-full w-full border-0" />
            </div>
            <footer className="flex flex-col gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-800">Looks good?</p>
                <label className="mt-2 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
                  <span>Save location</span>
                  <select value={exportDestination} onChange={(event) => setExportDestination(event.target.value as "download" | "synology")} disabled={!!exporting} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100">
                    <option value="download">Download to this computer</option>
                    <option value="synology">Synology — /volume1/Marketing_Folder/Quotation</option>
                  </select>
                </label>
                <p className="mt-1 text-xs text-slate-500">Choose PDF for sharing or Word if you want to edit the document.</p>
                {exportError && <p role="alert" className="mt-1 text-xs text-red-600">{exportError}</p>}
                {exportMessage && <p role="status" className="mt-1 text-xs text-emerald-700">{exportMessage}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <button type="button" onClick={closePreview} disabled={!!exporting} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50">Back to edit</button>
                <button type="button" onClick={() => handleExport("docx")} disabled={!!exporting} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50">
                  {exporting === "docx" ? <LoaderCircle size={16} className="animate-spin" /> : <FileText size={16} />} {exportDestination === "synology" ? "Save Word" : "Export Word"}
                </button>
                <button type="button" onClick={() => handleExport("pdf")} disabled={!!exporting} className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:opacity-50">
                  {exporting === "pdf" ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowDownToLine size={16} />} {exportDestination === "synology" ? "Save PDF" : "Export PDF"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
