import { BASE_URL } from "../../../shared/api/baseUrl";

function normalizeScale(apiItem) {
  return {
    id: apiItem.id,
    name: apiItem.name ?? apiItem.weighingScaleName ?? "",
    ip: apiItem.ip ?? apiItem.weighingScaleIp ?? "",
    port: apiItem.port ?? apiItem.weighingScalePort ?? null,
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

export async function createWeighingScale(
  { weighingScaleName = "", weighingScaleIp = "", weighingScalePort = 0 },
  { signal } = {}
) {
  const payload = {
    weighingScaleName: String(weighingScaleName ?? ""),
    weighingScaleIp: String(weighingScaleIp ?? ""),
    weighingScalePort: Number.isFinite(Number(weighingScalePort)) ? Number(weighingScalePort) : 0,
  };

  const res = await fetch(`${BASE_URL}/CreateWeighingScale`, {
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
      (parsed.item || parsed.data || parsed.result || parsed.scale || parsed.weighingScale)) ||
    parsed;

  if (
    candidate &&
    typeof candidate === "object" &&
    (candidate.id || candidate.weighingScaleName || candidate.weighingScaleIp || candidate.name || candidate.ip)
  ) {
    const normalized = normalizeScale(candidate);
    return normalized.id ? normalized : { ...normalized, id: normalized.id || null };
  }

  return null;
}

export async function updateWeighingScale({ id, name = "", ip = "", port = 0 }, { signal } = {}) {
  if (!id) throw new Error("El id es obligatorio");

  const payload = {
    id,
    name: String(name ?? ""),
    ip: String(ip ?? ""),
    port: Number.isFinite(Number(port)) ? Number(port) : 0,
  };

  const res = await fetch(`${BASE_URL}/UpdateWeighingScale`, {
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
      (parsed.item || parsed.data || parsed.result || parsed.scale || parsed.weighingScale)) ||
    parsed;

  if (candidate && typeof candidate === "object" && (candidate.id || candidate.name || candidate.ip)) {
    const normalized = normalizeScale(candidate);
    return normalized.id ? normalized : { ...normalized, id: normalized.id || id };
  }

  return null;
}

export async function fetchAllWeighingScales({ signal } = {}) {
  const res = await fetch(`${BASE_URL}/GetAllWeighingScales`, {
    method: "GET",
    headers: { accept: "*/*" },
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  const parsed = tryParseJson(text) || {};
  const items = Array.isArray(parsed?.items) ? parsed.items : [];
  return items.map(normalizeScale).filter((s) => s.id);
}
