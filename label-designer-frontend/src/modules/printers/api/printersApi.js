import { BASE_URL } from "../../../shared/api/baseUrl";

function normalizePrinter(apiItem) {
  return {
    id: apiItem.id,
    name: apiItem.printerName ?? "",
    ip: apiItem.printerIp ?? "",
    port: apiItem.printerPort ?? null,
    createdAt: apiItem.createdAt ?? null,
    createdBy: apiItem.createdBy ?? null,
    source: "api",
  };
}

function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function fetchPrintersByName(searchText, { signal } = {}) {
  const q = String(searchText || "").trim();
  if (!q) return [];

  const res = await fetch(`${BASE_URL}/GetPrinterByName?searchText=${encodeURIComponent(q)}`, {
    method: "GET",
    headers: { accept: "*/*" },
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  const parsed = tryParseJson(text) || {};
  const items = Array.isArray(parsed?.items) ? parsed.items : [];
  return items.map(normalizePrinter).filter((p) => p.id);
}

export async function fetchAllPrinters({ signal } = {}) {
  const res = await fetch(`${BASE_URL}/GetAllPrinters`, {
    method: "GET",
    headers: { accept: "*/*" },
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  const parsed = tryParseJson(text) || {};
  const items = Array.isArray(parsed?.items) ? parsed.items : [];
  return items.map(normalizePrinter).filter((p) => p.id);
}

export async function createPrinter(
  { printerIp = "", printerPort = 0, printerName = "" },
  { signal } = {}
) {
  const payload = {
    printerIp: String(printerIp ?? ""),
    printerPort: Number.isFinite(Number(printerPort)) ? Number(printerPort) : 0,
    printerName: String(printerName ?? ""),
  };

  const res = await fetch(`${BASE_URL}/CreatePrinter`, {
    method: "POST",
    headers: { "Content-Type": "application/json", accept: "*/*" },
    body: JSON.stringify(payload),
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  const parsed = tryParseJson(text);
  const candidate =
    (parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      (parsed.item || parsed.data || parsed.result || parsed.printer)) ||
    parsed;

  if (candidate && typeof candidate === "object" && (candidate.id || candidate.printerName || candidate.printerIp)) {
    const normalized = normalizePrinter(candidate);
    return normalized.id ? normalized : { ...normalized, id: normalized.id || null };
  }

  return null;
}

export async function updatePrinter(
  { id, printerIp = "", printerPort = 0, printerName = "" },
  { signal } = {}
) {
  if (!id) throw new Error("El id es obligatorio");

  const payload = {
    id,
    printerIp: String(printerIp ?? ""),
    printerPort: Number.isFinite(Number(printerPort)) ? Number(printerPort) : 0,
    printerName: String(printerName ?? ""),
  };

  const res = await fetch(`${BASE_URL}/UpdatePrinter`, {
    method: "POST",
    headers: { "Content-Type": "application/json", accept: "*/*" },
    body: JSON.stringify(payload),
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  const parsed = tryParseJson(text);
  const candidate =
    (parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      (parsed.item || parsed.data || parsed.result || parsed.printer)) ||
    parsed;

  if (candidate && typeof candidate === "object" && (candidate.id || candidate.printerName || candidate.printerIp)) {
    const normalized = normalizePrinter(candidate);
    return normalized.id ? normalized : { ...normalized, id: normalized.id || id };
  }

  return null;
}
