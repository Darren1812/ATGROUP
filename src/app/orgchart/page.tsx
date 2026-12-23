"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { FileImage, FileText, Network, Presentation, RefreshCw, Users, Rows3, Columns3 } from "lucide-react";
import ProtectedRoute from "@/components/ProtectedRoute";

type OrgPerson = {
  id: number;
  name: string;
  nameUse?: string;
  department?: string;
  position?: string;
  photo?: string;
};

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL;
const CHART_WIDTH = 1600;
const TILE_WIDTH = 230;
const USER_PHOTO_SIZE = 135;
const ADMIN_CENTER = 1334;
const DEPARTMENT_SECTIONS = [
  { title: "Sales & Marketing", color: "#d7ebdc", aliases: /sales|marketing/i },
  { title: "Finance & Administration", color: "#d9d9ef", aliases: /finance|admin|accounting|human resource|\bhr\b/i },
  { title: "Logistics", color: "#f1d8d4", aliases: /logistics/i },
  { title: "Software Engineering", color: "#eee9c2", aliases: /software/i },
  { title: "Technical & Engineering", color: "#d2e8ed", aliases: /technician/i },
];

const FIRST_TWO_LEVEL_POSITIONS = /(group\s+director|operations?\s+director|finance\s+manager|(administrative|admin)\s+manager)/i;
const FIRST_TWO_LEVEL_NAMES = /(cheong\s+yan\s+kiet|boon\s+yee\s+kuan|phang\s+yee\s+woon|wong\s+mei\s+jean)/i;
const SOFTWARE_ENGINEER_POSITION = /software\s+engineer/i;
const FINANCE_ADMIN_POSITIONS = /^(administrative\s+(executive|assistant)|assistant\s+administrative\s+executive)$/i;
const DISPLAY_ORDER: Record<string, string[]> = {
  "Sales & Marketing": ["KHLOE", "SONIA", "SYAFIQAH", "LIAH", "HANNAH", "IQLIAH", "HUSNA", "LILY", "AINA", "HUSNI", "KIT", "MICHAEL", "KEITH", "IKHWAN"],
  "Finance & Administration": ["MELISA", "ATIKAH", "ZATI", "ZIRA", "AQILAH", "SITI"],
  Logistics: ["DARWIN", "NAHFIZ", "AKMAL"],
  "Technical & Engineering": ["JAMES", "MIKE", "FAUZAN", "IRWAN", "ANIQ", "ILYAS", "RAZHAN", "KHAN", "ISMAIL", "REDHA", "SAFUAN", "ZAKARIA", "RAZIE", "ASYRAF", "SYAFIQ", "WAN", "AMIRUL", "RAZALI", "RAZIF", "HAIKAL", "LIM", "ALIFF", "RASHIED", "FAKRI"],
};

function departmentSection(department = "", position = "") {
  if (SOFTWARE_ENGINEER_POSITION.test(position.trim().replace(/\s+/g, " "))) return "Software Engineer";
  return DEPARTMENT_SECTIONS.find((section) => section.title !== "Software Engineer" && section.aliases.test(department))?.title ?? null;
}

function wrapWords(value: string, maxChars: number, maxLines = 2) {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.…]+$/, "")}…`;
  }
  return lines.length ? lines : ["Not set"];
}

function escapeXml(value: string) {
  const replacements: Record<string, string> = {
    "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;",
  };
  return value.replace(/[<>&'\"]/g, (character) => replacements[character]);
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read profile photo."));
    reader.readAsDataURL(blob);
  });
}

async function loadChartImage(svg: SVGSVGElement, horizontal = false) {
  const markup = new XMLSerializer().serializeToString(svg);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Could not render the organization chart."));
  });
  const viewBox = svg.viewBox.baseVal;
  const canvas = document.createElement("canvas");
  canvas.width = horizontal ? 3840 : 2480;
  canvas.height = horizontal ? 2160 : 3508;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image export is unavailable in this browser.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  const scale = Math.min(canvas.width / viewBox.width, canvas.height / viewBox.height);
  const drawWidth = viewBox.width * scale;
  const drawHeight = viewBox.height * scale;
  context.drawImage(image, (canvas.width - drawWidth) / 2, (canvas.height - drawHeight) / 2, drawWidth, drawHeight);
  return canvas;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function canvasPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not create the PNG file.")), "image/png");
  });
}

function makePdf(jpegDataUrl: string, pixelWidth: number, pixelHeight: number) {
  const base64 = jpegDataUrl.split(",")[1];
  const imageBytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const landscape = pixelWidth / pixelHeight > 1;
  // PDF page dimensions are points (1/72 inch): A4 is 595.28 × 841.89 pt.
  const pageWidth = landscape ? 960 : 595.28;
  const pageHeight = landscape ? 540 : 841.89;
  const ratio = Math.min(pageWidth / pixelWidth, pageHeight / pixelHeight);
  const drawWidth = pixelWidth * ratio;
  const drawHeight = pixelHeight * ratio;
  const offsetX = (pageWidth - drawWidth) / 2;
  const offsetY = (pageHeight - drawHeight) / 2;
  const content = `q\n${drawWidth.toFixed(2)} 0 0 ${drawHeight.toFixed(2)} ${offsetX.toFixed(2)} ${offsetY.toFixed(2)} cm\n/Im0 Do\nQ`;
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLength = 0;
  const append = (bytes: Uint8Array) => { chunks.push(bytes); byteLength += bytes.length; };
  const addObject = (id: number, body: Uint8Array) => {
    offsets[id] = byteLength;
    append(encoder.encode(`${id} 0 obj\n`));
    append(body);
    append(encoder.encode("\nendobj\n"));
  };
  append(encoder.encode("%PDF-1.4\n%âãÏÓ\n"));
  addObject(1, encoder.encode("<< /Type /Catalog /Pages 2 0 R >>"));
  addObject(2, encoder.encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"));
  addObject(3, encoder.encode(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
  append(encoder.encode("4 0 obj\n"));
  offsets[4] = byteLength - encoder.encode("4 0 obj\n").length;
  append(encoder.encode(`<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imageBytes.length} >>\nstream\n`));
  append(imageBytes);
  append(encoder.encode("\nendstream\nendobj\n"));
  addObject(5, encoder.encode(`<< /Length ${encoder.encode(content).length} >>\nstream\n${content}\nendstream`));
  const xrefOffset = byteLength;
  append(encoder.encode(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`));
  const pdfBytes = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    pdfBytes.set(chunk, cursor);
    cursor += chunk.length;
  }
  return new Blob([pdfBytes.buffer], { type: "application/pdf" });
}

async function makePowerPoint(png: Blob, pixelWidth: number, pixelHeight: number) {
  const zip = new JSZip();
  const landscape = pixelWidth > pixelHeight;
  const cx = landscape ? 12192000 : 7560000;
  const cy = landscape ? 6858000 : 10692000;
  const pngBytes = await png.arrayBuffer();
  const xml = (value: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${value}`;

  zip.file("[Content_Types].xml", xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>`));
  zip.folder("_rels")!.file(".rels", xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`));
  zip.folder("ppt")!.file("presentation.xml", xml(`<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}" type="custom"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`));
  zip.folder("ppt")!.folder("_rels")!.file("presentation.xml.rels", xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>`));
  zip.folder("ppt")!.folder("slides")!.file("slide1.xml", xml(`<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:pic><p:nvPicPr><p:cNvPr id="2" name="Organization chart"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`));
  zip.folder("ppt")!.folder("slides")!.folder("_rels")!.file("slide1.xml.rels", xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/orgchart.png"/></Relationships>`));
  zip.folder("ppt")!.folder("media")!.file("orgchart.png", pngBytes);
  const groupTree = `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`;
  zip.folder("ppt")!.folder("slideLayouts")!.file("slideLayout1.xml", xml(`<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${groupTree}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`));
  zip.folder("ppt")!.folder("slideLayouts")!.folder("_rels")!.file("slideLayout1.xml.rels", xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`));
  zip.folder("ppt")!.folder("slideMasters")!.file("slideMaster1.xml", xml(`<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree>${groupTree}</p:spTree></p:cSld><p:clrMap accent1="4F46E5" accent2="0F172A" accent3="D7EBDC" accent4="D9D9EF" accent5="F1D8D4" accent6="EEE9C2" bg1="lt1" bg2="lt2" tx1="dk1" tx2="dk2" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`));
  zip.folder("ppt")!.folder("slideMasters")!.folder("_rels")!.file("slideMaster1.xml.rels", xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`));
  zip.folder("ppt")!.folder("theme")!.file("theme1.xml", xml(`<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="AT Group"><a:themeElements><a:clrScheme name="AT Group"><a:dk1><a:srgbClr val="172554"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="334155"/></a:dk2><a:lt2><a:srgbClr val="F8FAFC"/></a:lt2><a:accent1><a:srgbClr val="4F46E5"/></a:accent1><a:accent2><a:srgbClr val="0F172A"/></a:accent2><a:accent3><a:srgbClr val="D7EBDC"/></a:accent3><a:accent4><a:srgbClr val="D9D9EF"/></a:accent4><a:accent5><a:srgbClr val="F1D8D4"/></a:accent5><a:accent6><a:srgbClr val="EEE9C2"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Arial"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface="Arial"/><a:cs typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface="Arial"/><a:cs typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="Simple"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:lumMod val="95000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:lumMod val="90000"/></a:schemeClr></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:lumMod val="95000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:lumMod val="90000"/></a:schemeClr></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`));
  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
}

export default function OrgChartPage() {
  const [people, setPeople] = useState<OrgPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState("");
  const [orientation, setOrientation] = useState<"vertical" | "horizontal">("vertical");
  const svgRef = useRef<SVGSVGElement>(null);

  const fetchPeople = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_BASE}/api/Account/org-chart`, { credentials: "include" });
      if (!response.ok) throw new Error(response.status === 401 ? "Please sign in to view the organization chart." : `Could not load people (HTTP ${response.status}).`);
      const payload = await response.json();
      const records: OrgPerson[] = Array.isArray(payload.users) ? payload.users : [];
      const chartPeople = records.filter((person) =>
        FIRST_TWO_LEVEL_POSITIONS.test((person.position ?? "").trim().replace(/\s+/g, " ")) ||
        FIRST_TWO_LEVEL_NAMES.test(person.name ?? "") ||
        SOFTWARE_ENGINEER_POSITION.test((person.position ?? "").trim().replace(/\s+/g, " ")) ||
        departmentSection(person.department ?? "", person.position ?? "") !== null
      );
      const withPhotos = await Promise.all(chartPeople.map(async (person) => {
        try {
          const photo = await fetch(`${API_BASE}/api/ProfilePhotos/${person.id}`, { credentials: "include" });
          if (photo.ok && photo.status !== 204) return { ...person, photo: await toBase64(await photo.blob()) };
        } catch { /* initials are used if a photo is missing */ }
        return person;
      }));
      setPeople(withPhotos);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Could not load the organization chart.");
      setPeople([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void fetchPeople(); }, [fetchPeople]);

  const chart = useMemo(() => {
    const matches = (person: OrgPerson, pattern: RegExp) => pattern.test((person.position ?? "").trim().replace(/\s+/g, " "));
    const named = (pattern: RegExp) => people.find((person) => pattern.test(person.name ?? "")) ?? null;
    const director = people.find((person) => matches(person, /group\s+director/i)) ?? named(/cheong\s+yan\s+kiet/i);
    const leadershipRoles = [
      { title: "Operations Director", match: /operations?\s+director/i, nameFallback: /boon\s+yee\s+kuan/i, center: 350 },
      { title: "Finance Manager", match: /finance\s+manager/i, nameFallback: /phang\s+ye(?:e)?\s+woon/i, center: 800 },
      { title: "Administrative Manager", match: /(administrative|admin)\s+manager/i, nameFallback: /wong\s+mei\s+jean/i, center: ADMIN_CENTER },
    ].map((role) => {
      const person = people.find((candidate) => matches(candidate, role.match)) ?? named(role.nameFallback);
      return { ...role, people: person ? [person] : [] };
    });
    const leadershipIds = new Set([director, ...leadershipRoles.flatMap((role) => role.people)].filter((person): person is OrgPerson => Boolean(person)).map((person) => person.id));
    const departments = DEPARTMENT_SECTIONS.map((section) => ({
      ...section,
      people: people.filter((person) => {
        if (leadershipIds.has(person.id)) return false;
        const position = (person.position ?? "").trim().replace(/\s+/g, " ");
        const displayName = (person.nameUse ?? "").trim();
        if (section.title === "Sales & Marketing" && /^marketing$/i.test(displayName)) return false;
        if (section.title === "Software Engineering") return SOFTWARE_ENGINEER_POSITION.test(position);
        if (section.title === "Finance & Administration") {
          return section.aliases.test(person.department ?? "") && FINANCE_ADMIN_POSITIONS.test(position);
        }
        return section.aliases.test(person.department ?? "");
      }).sort((a, b) => {
        const order = DISPLAY_ORDER[section.title] ?? [];
        const aName = (a.nameUse ?? "").trim().toLocaleUpperCase();
        const bName = (b.nameUse ?? "").trim().toLocaleUpperCase();
        const aIndex = order.indexOf(aName);
        const bIndex = order.indexOf(bName);
        if (aIndex !== -1 || bIndex !== -1) {
          if (aIndex === -1) return 1;
          if (bIndex === -1) return -1;
          if (aIndex !== bIndex) return aIndex - bIndex;
        }
        return aName.localeCompare(bName);
      }),
    })).filter((section) => section.people.length > 0);

    const renderPerson = (person: OrgPerson, x: number, y: number, tileWidth: number, photoSize: number, suffix: string, displayPosition?: string, compactHorizontal = false) => {
      const photoWidth = photoSize;
      const photoHeight = photoSize + 30;
      const photoX = (tileWidth - photoWidth) / 2;
      const displayName = (person.nameUse?.trim() || "Unnamed").toLocaleUpperCase();
      const nameLines = wrapWords(displayName, compactHorizontal ? 12 : 24, 2);
      const photo = person.photo
        ? `<clipPath id="clip-${person.id}-${suffix}"><rect x="${photoX}" y="0" width="${photoWidth}" height="${photoHeight}"/></clipPath><image href="${person.photo}" x="${photoX}" y="0" width="${photoWidth}" height="${photoHeight}" preserveAspectRatio="none" clip-path="url(#clip-${person.id}-${suffix})"/>`
        : `<rect x="${photoX}" y="0" width="${photoWidth}" height="${photoHeight}" fill="#e6e6e6"/><text x="${tileWidth / 2}" y="${photoHeight / 2 + 13}" text-anchor="middle" font-size="36" font-weight="700" fill="#555" font-family="Arial, sans-serif">${escapeXml(displayName.trim().charAt(0).toUpperCase() || "?")}</text>`;
      const nameY = photoHeight + 21;
      const nameFontSize = compactHorizontal ? 16 : 15;
      const name = nameLines.map((line, index) => `<text x="${tileWidth / 2}" y="${nameY + index * 19}" text-anchor="middle" font-size="${nameFontSize}" font-weight="700" fill="#172554" font-family="Arial, sans-serif">${escapeXml(line)}</text>`).join("");
      const positionMaxChars = tileWidth >= 200 ? 24 : Math.max(10, Math.floor(tileWidth / 12));
      const positionFontSize = compactHorizontal ? 15 : 16;
      const positionLines = displayPosition ? wrapWords(displayPosition.trim().toLocaleUpperCase(), positionMaxChars, 2) : [];
      const position = positionLines.map((line, index) => `<text x="${tileWidth / 2}" y="${nameY + nameLines.length * 19 + 3 + index * 19}" text-anchor="middle" font-size="${positionFontSize}" font-weight="700" fill="#3730a3" font-family="Arial, sans-serif">${escapeXml(line)}</text>`).join("");
      return `<g transform="translate(${x} ${y})"><rect x="${photoX}" y="0" width="${photoWidth}" height="${photoHeight}" fill="#e6e6e6"/>${photo}${name}${position}</g>`;
    };

    const isHorizontal = orientation === "horizontal";
    const leaderPhotoSize = isHorizontal ? 150 : USER_PHOTO_SIZE;
    const technicalMemberCount = departments.find((section) => section.title === "Technical & Engineering")?.people.length ?? 0;
    const horizontalTechnicalColumns = 9 + Math.ceil(Math.max(0, technicalMemberCount - 18) / 2);
    const horizontalTechnicalContentWidth = horizontalTechnicalColumns * 125 + (horizontalTechnicalColumns - 1) * 35;
    const horizontalTechnicalWidth = horizontalTechnicalContentWidth + 25;
    const chartWidth = isHorizontal ? Math.max(2970, horizontalTechnicalWidth + 975) : CHART_WIDTH;
    const headingOffsetY = isHorizontal ? 40 : 24; // Keep the title lower with balanced portrait-page padding.
    const heading = `<path d="M 20 ${18 + headingOffsetY} V ${(isHorizontal ? 90 : 78) + headingOffsetY}" stroke="#ef1b13" stroke-width="${isHorizontal ? 20 : 16}"/><text x="46" y="${(isHorizontal ? 60 : 57) + headingOffsetY}" font-size="${isHorizontal ? 60 : 48}" font-weight="700" fill="#e62118" font-family="Georgia, serif">MEET OUR TEAM</text><text x="48" y="${(isHorizontal ? 96 : 88) + headingOffsetY}" font-size="${isHorizontal ? 26 : 22}" fill="#d5221b" font-family="Arial, sans-serif">Meet the people who built the company’s success</text>`;
    const topY = isHorizontal ? 80 : 110;
    const secondPhotoY = isHorizontal ? 350 : 380;
    const leaderCenters = isHorizontal ? [650, chartWidth / 2, chartWidth - 650] : [350, 800, ADMIN_CENTER];
    const directorCenter = chartWidth / 2;
    const adminCenter = leaderCenters[2];
    const leaderRailY = secondPhotoY - 15;
    const topPhotoBottom = topY + leaderPhotoSize + 30;
    const directorStemY = topPhotoBottom + 21 + 19 + 3 + 20;
    const leadersEndY = secondPhotoY + leaderPhotoSize + 30 + 21 + 38;
    const directorSvg = director
      ? renderPerson(director, directorCenter - TILE_WIDTH / 2, topY, TILE_WIDTH, leaderPhotoSize, "group-director", "Group Director", isHorizontal)
      : `<text x="${directorCenter}" y="200" text-anchor="middle" font-size="18" fill="#64748b" font-family="Arial, sans-serif">Group Director not found</text>`;
    const connectors = `<path d="M ${directorCenter} ${directorStemY} V ${leaderRailY} H ${leaderCenters[0]} M ${directorCenter} ${leaderRailY} H ${adminCenter} M ${leaderCenters[0]} ${leaderRailY} V ${secondPhotoY - 5} M ${leaderCenters[1]} ${leaderRailY} V ${secondPhotoY - 5} M ${adminCenter} ${leaderRailY} V ${secondPhotoY - 5}" fill="none" stroke="#333" stroke-width="2"/>`;
    const roleSvg = leadershipRoles.map((role, roleIndex) => {
      const cards = role.people.length
        ? role.people.map((person, index) => renderPerson(person, leaderCenters[roleIndex] - 115, secondPhotoY + index * 220, TILE_WIDTH, leaderPhotoSize, `lead-${roleIndex}-${index}`, role.title.toUpperCase(), isHorizontal)).join("")
        : `<text x="${leaderCenters[roleIndex]}" y="${secondPhotoY + 70}" text-anchor="middle" font-size="13" fill="#64748b" font-family="Arial, sans-serif">${escapeXml(role.title)}</text>`;
      return cards;
    }).join("");
    const sales = departments.find((section) => section.title === "Sales & Marketing");
    const finance = departments.find((section) => section.title === "Finance & Administration");
    const logistics = departments.find((section) => section.title === "Logistics");
    const software = departments.find((section) => section.title === "Software Engineering");
    const technical = departments.find((section) => section.title === "Technical & Engineering");
    const sectionSvg = (section: typeof DEPARTMENT_SECTIONS[number] & { people: OrgPerson[] } | undefined, x: number, y: number, width: number, columns: number, tileWidth: number, photoSize: number, suffix: string, titleCenterX?: number, alignMembersLeft = false, rowStepOverride?: number, firstRowColumns = columns, memberGap = 1, centerFirstRow = false, appendToRightAfter?: number) => {
      if (!section?.people.length) return { svg: "", height: 0 };
      const contentWidth = columns * tileWidth + (columns - 1) * memberGap;
      const startX = alignMembersLeft ? x : x + (width - contentWidth) / 2;
      const appendRows = isHorizontal ? 2 : 3;
      const rows = appendToRightAfter
        ? Math.min(appendRows, Math.max(1, Math.ceil(section.people.length / 9)))
        : section.people.length <= firstRowColumns
          ? 1
          : 1 + Math.ceil((section.people.length - firstRowColumns) / columns);
      const titleY = y + 22;
      const titleFontSize = isHorizontal && section.title === "Software Engineering" ? 17 : isHorizontal ? 20 : 18;
      const heading = `<path d="M ${x} ${titleY + 8} H ${x + width}" stroke="#444" stroke-width="1.5"/><rect x="${x}" y="${titleY - 12}" width="${width}" height="26" fill="#fff"/><text x="${titleCenterX ?? x + width / 2}" y="${titleY + 8}" text-anchor="middle" font-size="${titleFontSize}" font-weight="700" fill="#35358b" font-family="Arial, sans-serif">${escapeXml(section.title.toUpperCase())}</text>`;
      const rowStep = rowStepOverride ?? Math.max(260, photoSize + 125);
      const firstRowWidth = firstRowColumns * tileWidth + (firstRowColumns - 1) * memberGap;
      const firstRowStartX = (titleCenterX ?? x + width / 2) - firstRowWidth / 2;
      const cards = section.people.map((person, index) => {
        const row = appendToRightAfter
          ? index < appendToRightAfter ? Math.floor(index / 9) : (index - appendToRightAfter) % appendRows
          : index < firstRowColumns ? 0 : 1 + Math.floor((index - firstRowColumns) / columns);
        const column = appendToRightAfter
          ? index < appendToRightAfter ? index % 9 : 9 + Math.floor((index - appendToRightAfter) / appendRows)
          : index < firstRowColumns ? index : (index - firstRowColumns) % columns;
        const cardX = (centerFirstRow && row === 0 ? firstRowStartX : startX) + column * (tileWidth + memberGap);
        const cardY = y + 45 + row * rowStep;
        return renderPerson(person, cardX, cardY, tileWidth, photoSize, `${suffix}-${index}`, person.position || "", isHorizontal);
      }).join("");
      return { svg: `${heading}${cards}`, height: 45 + rows * rowStep };
    };
    if (isHorizontal) {
      const firstY = 600;
      const compactPhoto = 145;
      const rowStep = 250;
      const salesX = 130;
      const salesWidth = 1565;
      const financeWidth = 950;
      const financeX = leaderCenters[2] - financeWidth / 2;
      const lowerY = firstY + 45 + rowStep + 285;
      const lowerTitleY = lowerY + 10;
      const salesSvg = sectionSvg(sales, salesX, firstY, salesWidth, 10, 125, compactPhoto, "h-sales", leaderCenters[0], false, rowStep, 4, 35, true);
      const financeSvg = sectionSvg(finance, financeX, firstY, financeWidth, 6, 125, compactPhoto, "h-finance", undefined, false, rowStep, 6, 35);
      const technicalWidth = horizontalTechnicalWidth;
      const technicalX = chartWidth - 140 - technicalWidth;
      const softwareX = technicalX - 300;
      const logisticsX = softwareX - 485;
      const logisticsWidth = 460;
      const softwareWidth = 270;
      const logisticsSvg = sectionSvg(logistics, logisticsX, lowerY, logisticsWidth, 3, 125, compactPhoto, "h-logistics", undefined, false, rowStep, 3, 42);
      const softwareSvg = sectionSvg(software, softwareX, lowerY, softwareWidth, 1, 125, compactPhoto, "h-software", undefined, false, rowStep);
      const technicalSvg = sectionSvg(technical, technicalX, lowerY, technicalWidth, horizontalTechnicalColumns, 125, compactPhoto, "h-technical", undefined, false, rowStep, horizontalTechnicalColumns, 35, false, 18);
      const departmentsSvg = `${salesSvg.svg}${financeSvg.svg}${logisticsSvg.svg}${softwareSvg.svg}${technicalSvg.svg}`;
      const leaderEndY = secondPhotoY + leaderPhotoSize + 30 + 21 + 38;
      const opCenter = leaderCenters[0];
      const financeCenter = financeX + financeWidth / 2;
      const logisticsCenter = logisticsX + logisticsWidth / 2;
      const softwareCenter = softwareX + softwareWidth / 2;
      const technicalCenter = technicalX + technicalWidth / 2;
      const lowerRailY = lowerY - 10;
      const upperTitleY = firstY + 10;
      const lowerBranchX = salesX + salesWidth + 50;
      const lowerBranchStartY = leaderEndY + 15;
      const deptConnectors = `<path d="M ${opCenter} ${leaderEndY + 10} V ${upperTitleY} M ${opCenter} ${lowerBranchStartY} H ${lowerBranchX} V ${lowerRailY} H ${logisticsCenter} M ${lowerBranchX} ${lowerRailY} H ${technicalCenter} M ${logisticsCenter} ${lowerRailY} V ${lowerTitleY} M ${softwareCenter} ${lowerRailY} V ${lowerTitleY} M ${technicalCenter} ${lowerRailY} V ${lowerTitleY} M ${adminCenter} ${leaderEndY + 10} V ${upperTitleY}" fill="none" stroke="#333" stroke-width="1.5"/>`;
      const lowerSectionsHeight = Math.max(logisticsSvg.height, softwareSvg.height, technicalSvg.height);
      const verticalPadding = 42;
      const contentHeight = lowerY + lowerSectionsHeight + 20;
      const height = contentHeight + verticalPadding * 2;
      return { width: chartWidth, height, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${chartWidth}" height="${height}" viewBox="0 0 ${chartWidth} ${height}"><rect width="100%" height="100%" fill="#fff"/><g transform="translate(0 ${verticalPadding})">${heading}${directorSvg}${connectors}${roleSvg}${deptConnectors}${departmentsSvg}</g></svg>` };
    }

    const firstY = 620;
    const salesSvg = sectionSvg(sales, 55, firstY, 900, 5, 170, USER_PHOTO_SIZE, "sales", 350, true, undefined, 4);
    const financeX = 1061.5; // Align the member-card right edge with the Technician grid.
    const financeSvg = sectionSvg(finance, financeX, firstY, 545, 3, 175, USER_PHOTO_SIZE, "finance", ADMIN_CENTER);
    const secondY = firstY + Math.max(salesSvg.height, financeSvg.height, 185) + 30;
    const logisticsSvg = sectionSvg(logistics, 35, secondY, 145, 1, 145, USER_PHOTO_SIZE, "logistics", undefined, true);
    const softwareSvg = sectionSvg(software, 225, secondY, 150, 1, 150, USER_PHOTO_SIZE, "software");
    const verticalTechnicalColumns = Math.max(6, Math.ceil((technical?.people.length ?? 0) / 3));
    const verticalTechnicalWidth = verticalTechnicalColumns * 145 + (verticalTechnicalColumns - 1);
    const technicalSvg = sectionSvg(technical, 425, secondY, verticalTechnicalWidth, verticalTechnicalColumns, 145, USER_PHOTO_SIZE, "technical");
    const contentHeight = Math.max(secondY + Math.max(logisticsSvg.height, softwareSvg.height, technicalSvg.height, 0) + 45, leadersEndY + 40);
    const topPadding = 42;
    const bottomPadding = topPadding;
    const height = contentHeight + topPadding + bottomPadding;
    const departmentHeaderTop = firstY + 10;
    const lowerBranchX = (55 + 900 + financeX) / 2;
    const logisticsCenter = 35 + 145 / 2;
    const softwareCenter = 225 + 150 / 2;
    const technicalCenter = 425 + verticalTechnicalWidth / 2;
    const lowerBranchStartY = leadersEndY + 20;
    const departmentConnectors = `<path d="M 350 ${leadersEndY + 4} V ${departmentHeaderTop} M ${ADMIN_CENTER} ${leadersEndY + 4} V ${departmentHeaderTop} M 350 ${lowerBranchStartY} H ${lowerBranchX} V ${secondY} M ${logisticsCenter} ${secondY} H ${technicalCenter} M ${logisticsCenter} ${secondY} V ${secondY + 10} M ${softwareCenter} ${secondY} V ${secondY + 10} M ${technicalCenter} ${secondY} V ${secondY + 10}" fill="none" stroke="#333" stroke-width="1.5"/>`;
    const departmentSvg = `${salesSvg.svg}${financeSvg.svg}${logisticsSvg.svg}${softwareSvg.svg}${technicalSvg.svg}`;
    return { width: chartWidth, height, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${chartWidth}" height="${height}" viewBox="0 0 ${chartWidth} ${height}"><rect width="100%" height="100%" fill="#fff"/>${heading}<g transform="translate(-25 ${topPadding})">${directorSvg}${connectors}${roleSvg}${departmentConnectors}${departmentSvg}</g></svg>` };
  }, [people, orientation]);

  const exportChart = async (format: "png" | "pdf" | "pptx") => {
    if (!svgRef.current) return;
    setExporting(format);
    try {
      const canvas = await loadChartImage(svgRef.current, orientation === "horizontal");
      if (format === "png") {
        saveBlob(await canvasPng(canvas), "AT_Group_Organization_Chart.png");
      } else if (format === "pdf") {
        saveBlob(makePdf(canvas.toDataURL("image/jpeg", 0.98), canvas.width, canvas.height), "AT_Group_Organization_Chart.pdf");
      } else {
        const png = await canvasPng(canvas);
        const file = await makePowerPoint(png, canvas.width, canvas.height);
        saveBlob(file, "AT_Group_Organization_Chart.pptx");
      }
    } catch (exportError) {
      window.alert(exportError instanceof Error ? exportError.message : "Could not export the chart.");
    } finally {
      setExporting("");
    }
  };

  return (
    <ProtectedRoute>
      <main className="min-h-screen bg-slate-100 px-4 py-6 text-slate-800 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1600px] space-y-5">
          <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-indigo-600"><Network size={15}/> People & Structure</div>
              <h1 className="mt-1 text-2xl font-bold text-slate-900">Organization Chart</h1>
              <p className="mt-1 text-sm text-slate-500">Horizontal exports use 1920 × 1080 (16:9); vertical exports use A4 portrait.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-1" aria-label="Organization chart layout">
                <button type="button" onClick={() => setOrientation("vertical")} aria-pressed={orientation === "vertical"} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold ${orientation === "vertical" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-white"}`}><Rows3 size={15}/>Vertical</button>
                <button type="button" onClick={() => setOrientation("horizontal")} aria-pressed={orientation === "horizontal"} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold ${orientation === "horizontal" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-white"}`}><Columns3 size={15}/>Horizontal</button>
              </div>
              <button onClick={() => void fetchPeople()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={15} className={loading ? "animate-spin" : ""}/>Refresh</button>
              <button onClick={() => void exportChart("png")} disabled={loading || !people.length || !!exporting} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"><FileImage size={15}/>{exporting === "png" ? "Creating image…" : "PNG"}</button>
              <button onClick={() => void exportChart("pptx")} disabled={loading || !people.length || !!exporting} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"><Presentation size={15}/>{exporting === "pptx" ? "Creating PPT…" : "PowerPoint"}</button>
              <button onClick={() => void exportChart("pdf")} disabled={loading || !people.length || !!exporting} className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"><FileText size={15}/>{exporting === "pdf" ? "Creating PDF…" : "PDF"}</button>
            </div>
          </header>

          <div className="flex items-center gap-2 text-sm text-slate-500"><Users size={16}/>{people.length} people shown in the organization chart</div>
          {loading ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-slate-500">Loading organization chart…</div> : error ? <div className="rounded-xl border border-amber-200 bg-white p-8 text-center"><p className="font-semibold text-slate-800">Could not load the organization chart</p><p className="mt-2 text-sm text-slate-600">{error}</p><button onClick={() => void fetchPeople()} className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Try again</button></div> : !people.length ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-slate-500">No staff records found.</div> : (
            <div className="overflow-auto rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
              <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" width={chart.width} height={chart.height} viewBox={`0 0 ${chart.width} ${chart.height}`} className={`block h-auto min-w-[1000px] max-w-none ${orientation === "horizontal" ? "w-[2970px]" : "w-full"}`} dangerouslySetInnerHTML={{ __html: chart.svg.replace(/^<svg[^>]*>|<\/svg>$/g, "") }} />
            </div>
          )}
          <p className="text-xs text-slate-400">Chart data uses each user’s saved Job Position and Department. Exported files are static snapshots.</p>
        </div>
      </main>
    </ProtectedRoute>
  );
}
