const API_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";

export type QuotationGenerateDto = {
  template: "ATP_RENT" | "ATP_PURCHASE" | "ARENA_RENT" | "ARENA_PURCHASE" | "SKYACTIVE_RENT" | "SKYACTIVE_PURCHASE" | "ASN_RENT" | "ASN_PURCHASE" | "ALLTIME_RENT" | "ALLTIME_PURCHASE" | "ATPKL_RENT" | "ATPKL_PURCHASE" | "GC_RENT" | "GC_PURCHASE" | "ATPLAN_COPY_RENT" | "ATPLAN_COPY_PURCHASE" | "ATPLAN_SDN_RENT" | "ATPLAN_SDN_PURCHASE";
  customerName: string;
  address: string;
  attention: string | null;
  tel: string | null;
  ref: string;
  date: string;
  salesPerson: string;
  items: {
    inventoryId: number;
    qty: number;
    months: string;
    remark: string;
    depositType: "none" | "fixed500" | "twoMonth";
    specialRateAfterDiscount: number | null;
  }[];
};

export type QuotationExportDestination = "download" | "synology";
export type QuotationExportResult =
  | { destination: "download"; blob: Blob; fileName: string }
  | { destination: "synology"; fileName: string };

export type QuotationReferenceState = {
  reference: string | null;
  sequenceNo: number | null;
};

export async function getLastQuotationReference(companyTemplate: string, referencePrefix: string): Promise<QuotationReferenceState> {
  const params = new URLSearchParams({ companyTemplate, referencePrefix });
  const response = await fetch(`${API_URL}/api/quotation/references/last?${params}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`Unable to load the last quotation reference (${response.status}).`);
  return response.json() as Promise<QuotationReferenceState>;
}

export async function reserveQuotationReference(input: {
  companyTemplate: string;
  referencePrefix: string;
  sequenceNo: number;
  fullReference: string;
  createdBy: string;
}) {
  const response = await fetch(`${API_URL}/api/quotation/references/reserve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (response.status === 409) throw new Error("This quotation reference was just used by another user. The latest number has been refreshed; please preview again.");
  if (!response.ok) {
    let message = `Unable to reserve the quotation reference (${response.status}).`;
    try {
      const body = await response.json();
      message = body.message ?? body.title ?? message;
    } catch { /* Keep the HTTP status message. */ }
    throw new Error(message);
  }
}

async function readFileResponse(response: Response, fallbackName: string, action: string) {
  if (!response.ok) {
    let message = `${action} failed (${response.status}).`;
    try {
      const body = await response.json();
      message = body.message ?? body.title ?? message;
    } catch {
      // Keep the HTTP status message when the server does not return JSON.
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  if (blob.type.includes("json")) {
    let message = `The server did not return a file for ${action.toLowerCase()}.`;
    try {
      const result = JSON.parse(await blob.text());
      message = result.message ?? message;
    } catch { /* Use the default response when the body is not valid JSON. */ }
    throw new Error(message);
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plainName = disposition.match(/filename="?([^";]+)"?/i)?.[1];
  const fileName = encodedName
    ? decodeURIComponent(encodedName)
    : plainName || fallbackName;

  return { blob, fileName };
}

async function postQuotation(url: string, dto: QuotationGenerateDto, fallbackName: string, action: string) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(dto),
  });
  return readFileResponse(response, fallbackName, action);
}

function safeReference(ref: string) {
  return ref.replace(/[\\/:*?"<>|]/g, "_");
}

export function previewQuotation(dto: QuotationGenerateDto) {
  return postQuotation(`${API_URL}/api/quotation/preview`, dto, `Quotation_${safeReference(dto.ref)}.pdf`, "Preview");
}

export async function generateQuotation(
  dto: QuotationGenerateDto,
  format: "pdf" | "docx",
  destination: QuotationExportDestination = "download",
  createdBy?: string
): Promise<QuotationExportResult> {
  const extension = format === "docx" ? "docx" : "pdf";
  const params = new URLSearchParams({ format });
  if (destination === "synology") {
    params.set("saveToSynology", "true");
    if (createdBy) params.set("createdBy", createdBy);
  }

  const url = `${API_URL}/api/quotation/generate?${params}`;
  const fallbackName = `Quotation_${safeReference(dto.ref)}.${extension}`;

  if (destination === "synology") {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dto),
    });
    if (!response.ok) {
      let message = `Quotation save failed (${response.status}).`;
      try {
        const body = await response.json();
        message = body.message ?? body.title ?? message;
      } catch { /* Keep the status-based error message. */ }
      throw new Error(message);
    }
    const body = await response.json();
    if (!body.fileName) throw new Error("The server did not confirm the Synology save.");
    return { destination, fileName: body.fileName as string };
  }

  const result = await postQuotation(url, dto, fallbackName, `Quotation export (${extension.toUpperCase()})`);
  return { destination, ...result };
}
