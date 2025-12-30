import { BASE_URL } from "../../../shared/api/baseUrl";

function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Envía ZPL al backend para que éste lo mande a la impresora (TCP/9100 u otro driver).
 * El backend NO recibe más datos del negocio (producto/plantilla/etc).
 *
 * Endpoint: POST /PrintLabel
 * Payload:
 * { zplCommand: string, printerIp: string, printerPort: number }
 */
export async function printZpl({ printerIp = "", printerPort = 0, zpl }, { signal } = {}) {
  const payload = {
    zplCommand: String(zpl || ""),
    printerIp: String(printerIp || ""),
    printerPort: Number.isFinite(Number(printerPort)) ? Number(printerPort) : 0,
  };

  const res = await fetch(`${BASE_URL}/PrintLabel`, {
    method: "POST",
    headers: { "Content-Type": "application/json", accept: "*/*" },
    body: JSON.stringify(payload),
    signal,
  });

  const text = await res.text();
  if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

  // Ser tolerantes: el backend puede devolver string o JSON.
  return tryParseJson(text) ?? text;
}
