import { BASE_URL } from "../../../shared/api/baseUrl";

function normalizeProduct(apiItem) {
  return {
    id: apiItem.id,
    name: apiItem.productName ?? "",
    code: apiItem.productCode ?? "",
    customFields: apiItem.customFields ?? {},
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

export async function fetchAllProducts({ signal } = {}) {
  const res = await fetch(`${BASE_URL}/GetAllProducts`, {
    method: "GET",
    headers: { accept: "*/*" },
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { items: [] };
  }

  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map(normalizeProduct).filter((p) => p.id);
}

export async function fetchProductsByName(searchText, { signal } = {}) {
  const q = String(searchText || "").trim();
  if (!q) return [];

  const res = await fetch(`${BASE_URL}/GetProductByName?searchText=${encodeURIComponent(q)}`, {
    method: "GET",
    headers: { accept: "*/*" },
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  const parsed = tryParseJson(text) || {};
  const items = Array.isArray(parsed?.items) ? parsed.items : [];
  return items.map(normalizeProduct).filter((p) => p.id);
}

export async function fetchProductByCode(productCode, { signal } = {}) {
  const code = String(productCode || "").trim();
  if (!code) return null;

  const res = await fetch(`${BASE_URL}/GetProductByCode?productCode=${encodeURIComponent(code)}`, {
    method: "GET",
    headers: { accept: "*/*" },
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  const parsed = tryParseJson(text);
  const candidate =
    (parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      (parsed.item || parsed.data || parsed.result || parsed.product)) ||
    parsed;

  if (candidate && typeof candidate === "object") {
    const normalized = normalizeProduct(candidate);
    return normalized.id ? normalized : null;
  }

  return null;
}

export async function createProduct(
  { productName, productCode, customFields = {} },
  { signal } = {}
) {
  const payload = {
    productName,
    productCode,
    customFields: customFields || {},
  };

  const res = await fetch(`${BASE_URL}/CreateProduct`, {
    method: "POST",
    headers: { "Content-Type": "application/json", accept: "*/*" },
    body: JSON.stringify(payload),
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  // La API puede devolver el producto creado o un wrapper; ser tolerantes.
  const parsed = tryParseJson(text);
  const candidate =
    (parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      (parsed.item || parsed.data || parsed.result || parsed.product)) ||
    parsed;

  if (candidate && typeof candidate === "object" && (candidate.id || candidate.productName || candidate.productCode)) {
    const normalized = normalizeProduct(candidate);
    return normalized.id ? normalized : { ...normalized, id: normalized.id || null };
  }

  // Si no viene entidad, devolver null (el caller puede refrescar lista).
  return null;
}

export async function updateProduct(
  { id, productName, productCode, customFields = {} },
  { signal } = {}
) {
  if (!id) throw new Error("El id es obligatorio");

  const payload = {
    id,
    productName,
    productCode,
    customFields: customFields || {},
  };

  const res = await fetch(`${BASE_URL}/UpdateProduct`, {
    method: "POST",
    headers: { "Content-Type": "application/json", accept: "*/*" },
    body: JSON.stringify(payload),
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  // La API puede devolver el producto actualizado o un wrapper; ser tolerantes.
  const parsed = tryParseJson(text);
  const candidate =
    (parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      (parsed.item || parsed.data || parsed.result || parsed.product)) ||
    parsed;

  if (
    candidate &&
    typeof candidate === "object" &&
    (candidate.id || candidate.productName || candidate.productCode)
  ) {
    const normalized = normalizeProduct(candidate);
    return normalized.id ? normalized : { ...normalized, id: normalized.id || id };
  }

  return null;
}
