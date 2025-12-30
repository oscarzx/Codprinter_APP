import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "../../../shared/styles/global.css";
import "../styles/weighing.css";
import { usePrinters } from "../../printers/hooks/usePrinters";
import { useProducts } from "../../products/hooks/useProducts";
import { useScales } from "../../scales/hooks/useScales";
import ProductSearchModal from "../../products/components/ProductSearchModal";
import { generateZplFromRawJsonAsync } from "../../label-editor/utils/zplUtils";
import { printZpl } from "../api/printApi";
import { BASE_URL } from "../../../shared/api/baseUrl";

const STORAGE_KEY_SELECTED_PRINTER = "label-designer.weighing.selectedPrinterId.v1";
const STORAGE_KEY_SELECTED_LABEL = "label-designer.weighing.selectedLabelName.v1";
const STORAGE_KEY_SELECTED_SCALE = "label-designer.weighing.selectedScaleId.v1";

function readSelectedPrinterId() {
  try {
    return typeof localStorage !== "undefined" ? String(localStorage.getItem(STORAGE_KEY_SELECTED_PRINTER) || "") : "";
  } catch {
    return "";
  }
}

function writeSelectedPrinterId(id) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY_SELECTED_PRINTER, String(id || ""));
  } catch {
    // ignore storage errors
  }
}

function readSelectedLabelName() {
  try {
    return typeof localStorage !== "undefined" ? String(localStorage.getItem(STORAGE_KEY_SELECTED_LABEL) || "") : "";
  } catch {
    return "";
  }
}

function writeSelectedLabelName(name) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY_SELECTED_LABEL, String(name || ""));
  } catch {
    // ignore storage errors
  }
}

function readSelectedScaleId() {
  try {
    return typeof localStorage !== "undefined" ? String(localStorage.getItem(STORAGE_KEY_SELECTED_SCALE) || "") : "";
  } catch {
    return "";
  }
}

function writeSelectedScaleId(id) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY_SELECTED_SCALE, String(id || ""));
  } catch {
    // ignore storage errors
  }
}

export default function WeighingPage() {
  // Sin lógica todavía: placeholders para UI.
  const { printers, isLoading: printersLoading, loadError: printersError, loadFromApi: loadPrinters } = usePrinters();
  const { isLoading: productsLoading, loadError: productsError, searchByName, searchByCode } = useProducts();
  const { scales, isLoading: scalesLoading, loadError: scalesError, loadFromApi: loadScales } = useScales();

  // Config de conexión a balanza (alineado con el proyecto WMS, pero configurable por env)
  const SCALE_API_URL = String(import.meta?.env?.VITE_SCALE_API_URL || "http://localhost:3000");
  const SCALE_WS_URL = String(import.meta?.env?.VITE_SCALE_WS_URL || "ws://localhost:8080");

  const wsRef = useRef(null);
  const isScaleConnectedRef = useRef(false);
  const [isScaleConnected, setIsScaleConnected] = useState(false);
  const [scaleStatus, setScaleStatus] = useState("DESCONECTADA");
  const [scaleStability, setScaleStability] = useState("—");
  const [scaleWeight, setScaleWeight] = useState("0.00");
  const [scaleUnit] = useState("KG");
  const [lastReadingAt, setLastReadingAt] = useState(null);

  // Detección de PRINT (misma idea que d1-front): una ventana corta de líneas Net
  const PRINT_SINCE_GROSS_TARE_MS = 120;
  const PRINT_COOLDOWN_MS = 550;
  const NET_CANDIDATE_WINDOW_MS = 70;
  const lastGrossOrTareAtRef = useRef(Date.now());
  const lastPrintSentAtRef = useRef(0);
  const printCandidateTimeoutRef = useRef(null);
  const netCandidateLinesRef = useRef(0);
  const scaleWeightRef = useRef("0.00");
  const isPrintingRef = useRef(false);
  const handlePrintRef = useRef(null);

  const formatWeight2Decimals = useCallback((raw) => {
    const text = String(raw ?? "").trim();
    if (!text) return null;
    const normalized = text.replace(",", ".");
    const num = Number(normalized);
    if (!Number.isFinite(num)) return null;
    return num.toFixed(2);
  }, []);

  const [selectedScaleId, setSelectedScaleId] = useState(() => readSelectedScaleId());

  const selectedScale = useMemo(() => {
    const list = Array.isArray(scales) ? scales : [];
    return list.find((s) => s.id === selectedScaleId) || null;
  }, [scales, selectedScaleId]);

  const scaleOptions = useMemo(() => {
    const base = [{ id: "", name: scalesLoading ? "CARGANDO BÁSCULAS…" : "SELECCIONA UNA BÁSCULA" }];
    const list = Array.isArray(scales) ? scales : [];

    const hasSelected = !!selectedScaleId;
    const selectedExists = hasSelected ? list.some((s) => s.id === selectedScaleId) : false;
    const missingSelected = hasSelected && !selectedExists;
    const missingOption = missingSelected
      ? [{ id: selectedScaleId, name: `BÁSCULA NO DISPONIBLE (${selectedScaleId})` }]
      : [];

    return base
      .concat(missingOption)
      .concat(list.map((s) => ({ id: s.id, name: s.name || "—" })));
  }, [scales, scalesLoading, selectedScaleId]);

  const disconnectScale = useCallback(async () => {
    try {
      await fetch(`${SCALE_API_URL}/detener-balanza`, { method: "GET" });
    } catch {
      // ignore
    }

    try {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    } finally {
      setIsScaleConnected(false);
      isScaleConnectedRef.current = false;
      setScaleStatus("DESCONECTADA");
      setScaleWeight("0.00");
      setScaleStability("—");
      setLastReadingAt(null);

      scaleWeightRef.current = "0.00";
      lastGrossOrTareAtRef.current = Date.now();
      lastPrintSentAtRef.current = 0;
      if (printCandidateTimeoutRef.current) {
        clearTimeout(printCandidateTimeoutRef.current);
        printCandidateTimeoutRef.current = null;
      }
      netCandidateLinesRef.current = 0;
    }
  }, [SCALE_API_URL]);

  const connectScale = useCallback(async () => {
    const ip = String(selectedScale?.ip || "").trim();
    const port = selectedScale?.port == null ? null : Number(selectedScale.port);

    if (!ip) {
      setScaleStatus("SIN BÁSCULA");
      return;
    }
    if (!Number.isFinite(port) || port <= 0) {
      setScaleStatus("PUERTO INVÁLIDO");
      return;
    }

    setScaleStatus("CONECTANDO");
    setScaleStability("—");

    try {
      await fetch(`${SCALE_API_URL}/iniciar-balanza`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip, puerto: port }),
      });

      const ws = new WebSocket(SCALE_WS_URL);

      ws.onopen = () => {
        setIsScaleConnected(true);
        isScaleConnectedRef.current = true;
        setScaleStatus("CONECTADA");
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const tipo = payload?.tipo;
          const mensaje = String(payload?.mensaje ?? "");

          if (tipo === "peso") {
            // Ejemplo: 'Gross 0.030 kg Tare 0.000 kg Net 0.030 kg' o 'Net 1.50 kg'
            const rawMsg = mensaje.trim();
            const isGross = rawMsg.startsWith("Gross");
            const isTare = rawMsg.startsWith("Tare");
            const isNet = rawMsg.startsWith("Net");

            if (isGross || isTare) {
              lastGrossOrTareAtRef.current = Date.now();
              if (printCandidateTimeoutRef.current) {
                clearTimeout(printCandidateTimeoutRef.current);
                printCandidateTimeoutRef.current = null;
              }
              netCandidateLinesRef.current = 0;
            }

            const match = rawMsg.match(/Net\s+([\d.,]+)/);
            if (match) {
              const formatted = formatWeight2Decimals(match[1]);
              if (formatted != null) {
                scaleWeightRef.current = formatted;
                setScaleWeight(formatted);
                setLastReadingAt(new Date());
              }
            }

            // Detección de PRINT (net-only). El servidor unificado normaliza modo Print a 'Net X.XX kg'.
            if (isNet) {
              const sinceLastPrintSent = Date.now() - lastPrintSentAtRef.current;
              const canAttempt = sinceLastPrintSent > PRINT_COOLDOWN_MS;

              if (printCandidateTimeoutRef.current) {
                netCandidateLinesRef.current += 1;
              } else if (canAttempt) {
                netCandidateLinesRef.current = 1;
                printCandidateTimeoutRef.current = setTimeout(() => {
                  const lines = netCandidateLinesRef.current;
                  printCandidateTimeoutRef.current = null;
                  netCandidateLinesRef.current = 0;

                  const sinceGrossOrTareNow = Date.now() - lastGrossOrTareAtRef.current;
                  const stillSinceLastPrint = Date.now() - lastPrintSentAtRef.current;

                  if (lines >= 1 && sinceGrossOrTareNow > PRINT_SINCE_GROSS_TARE_MS && stillSinceLastPrint > PRINT_COOLDOWN_MS) {
                    if (isPrintingRef.current) return;
                    if (!handlePrintRef.current) return;
                    if (String(scaleWeightRef.current || "0.00") === "0.00") return;

                    lastPrintSentAtRef.current = Date.now();
                    try {
                      handlePrintRef.current();
                    } catch {
                      // noop
                    }
                  }
                }, NET_CANDIDATE_WINDOW_MS);
              }
            }
            return;
          }

          if (tipo === "error") {
            setScaleStatus("ERROR");
            return;
          }

          if (tipo === "desconexion") {
            setIsScaleConnected(false);
            isScaleConnectedRef.current = false;
            setScaleStatus("DESCONECTADA");
          }
        } catch {
          // ignore parse errors
        }
      };

      ws.onerror = () => {
        setScaleStatus("ERROR");
      };

      ws.onclose = () => {
        setIsScaleConnected(false);
        isScaleConnectedRef.current = false;
        setScaleStatus("DESCONECTADA");
      };

      wsRef.current = ws;
    } catch {
      setScaleStatus("ERROR");
    }
  }, [SCALE_API_URL, SCALE_WS_URL, formatWeight2Decimals, selectedScale?.ip, selectedScale?.port]);

  const toggleScaleConnection = useCallback(() => {
    if (isScaleConnectedRef.current) {
      disconnectScale();
      return;
    }
    connectScale();
  }, [connectScale, disconnectScale]);

  useEffect(() => {
    loadPrinters();
  }, [loadPrinters]);

  useEffect(() => {
    loadScales();
  }, [loadScales]);

  useEffect(() => {
    writeSelectedScaleId(selectedScaleId);
  }, [selectedScaleId]);

  useEffect(() => {
    if (selectedScaleId) return;
    if (!Array.isArray(scales) || scales.length === 0) return;
    setSelectedScaleId(scales[0].id);
  }, [scales, selectedScaleId]);

  // Al salir, si estaba conectada, desconectar.
  useEffect(() => {
    return () => {
      if (isScaleConnectedRef.current) disconnectScale();
    };
  }, [disconnectScale]);

  // Validaciones/handlers (copiado en intención desde WMS): detener balanza si la pestaña se oculta o se cierra
  useEffect(() => {
    const detenerBalanza = async () => {
      try {
        await fetch(`${SCALE_API_URL}/detener-balanza`, { method: "GET" });
      } catch {
        // ignore
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && isScaleConnectedRef.current) {
        detenerBalanza();
      }
    };

    const handleBeforeUnload = () => {
      if (!isScaleConnectedRef.current) return;
      try {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${SCALE_API_URL}/detener-balanza`, false);
        xhr.setRequestHeader("Content-Type", "application/json");
        xhr.send();
      } catch {
        // ignore
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [SCALE_API_URL]);

  const [selectedPrinterId, setSelectedPrinterId] = useState(() => readSelectedPrinterId());
  const [selectedLabelName, setSelectedLabelName] = useState(() => readSelectedLabelName());
  const [labelsList, setLabelsList] = useState([]);
  const [labelsLoading, setLabelsLoading] = useState(false);
  const [labelsError, setLabelsError] = useState("");
  const [isPrinting, setIsPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const [productCodeInput, setProductCodeInput] = useState("");
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [productUiError, setProductUiError] = useState("");
  const [isProductSearchOpen, setIsProductSearchOpen] = useState(false);

  const printerOptions = useMemo(() => {
    const base = [{ id: "", name: printersLoading ? "CARGANDO IMPRESORAS…" : "SELECCIONA UNA IMPRESORA" }];
    const list = Array.isArray(printers) ? printers : [];

    const hasSelected = !!selectedPrinterId;
    const selectedExists = hasSelected ? list.some((p) => p.id === selectedPrinterId) : false;
    const missingSelected = hasSelected && !selectedExists;

    const missingOption = missingSelected
      ? [{ id: selectedPrinterId, name: `IMPRESORA NO DISPONIBLE (${selectedPrinterId})` }]
      : [];

    return base
      .concat(missingOption)
      .concat(list.map((p) => ({ id: p.id, name: p.name || "—" })));
  }, [printers, printersLoading, selectedPrinterId]);

  useEffect(() => {
    writeSelectedPrinterId(selectedPrinterId);
  }, [selectedPrinterId]);

  useEffect(() => {
    writeSelectedLabelName(selectedLabelName);
  }, [selectedLabelName]);

  useEffect(() => {
    let isMounted = true;
    const loadLabels = async () => {
      setLabelsError("");
      setLabelsLoading(true);
      try {
        const res = await fetch(`${BASE_URL}/GetLabelTemplates?onlyActive=true`, {
          method: "GET",
          headers: { accept: "*/*" },
        });
        const text = await res.text();
        if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);
        let data = { items: [] };
        try {
          data = JSON.parse(text);
        } catch {
          data = { items: [] };
        }
        const items = Array.isArray(data.items) ? data.items : [];
        items.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
        if (!isMounted) return;
        setLabelsList(items);
        setLabelsLoading(false);
      } catch (err) {
        if (!isMounted) return;
        setLabelsLoading(false);
        setLabelsError(err?.message || "No se pudieron cargar etiquetas");
      }
    };
    loadLabels();
    return () => {
      isMounted = false;
    };
  }, []);

  const labelOptions = useMemo(() => {
    const base = [{ name: "", label: labelsLoading ? "CARGANDO ETIQUETAS…" : "SELECCIONA UNA ETIQUETA" }];
    const list = Array.isArray(labelsList) ? labelsList : [];

    const hasSelected = !!selectedLabelName;
    const selectedExists = hasSelected ? list.some((t) => String(t.name || "") === String(selectedLabelName)) : false;
    const missingSelected = hasSelected && !selectedExists;

    const missingOption = missingSelected
      ? [{ name: selectedLabelName, label: `ETIQUETA NO DISPONIBLE (${selectedLabelName})` }]
      : [];

    return base
      .concat(missingOption)
      .concat(list.map((t) => ({ name: String(t.name || ""), label: String(t.name || "—") })));
  }, [labelsList, labelsLoading, selectedLabelName]);

  useEffect(() => {
    if (!productsError) return;
    setProductUiError(String(productsError || ""));
  }, [productsError]);

  const upsertSelectedProduct = useCallback((product) => {
    if (!product || !product.id) return;
    setSelectedProducts((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p]));
      const existing = byId.get(product.id);
      byId.set(product.id, {
        ...existing,
        ...product,
        name: product.name ?? existing?.name ?? "",
        code: product.code ?? existing?.code ?? "",
        customFields: product.customFields ?? existing?.customFields ?? {},
      });
      return Array.from(byId.values());
    });
  }, []);

  const findByCode = useCallback(async () => {
    const code = String(productCodeInput || "").trim();
    if (!code) return;
    setProductUiError("");

    try {
      const matches = await searchByCode(code);
      if (!Array.isArray(matches) || matches.length === 0) {
        setProductUiError("No se encontró un producto con ese código.");
        return;
      }
      upsertSelectedProduct(matches[0]);
      setProductCodeInput("");
    } catch (err) {
      setProductUiError(err?.message || "No se pudo buscar el producto");
    }
  }, [productCodeInput, searchByCode, upsertSelectedProduct]);

  const placeholderWeight = scaleWeight;
  const placeholderUnit = scaleUnit;
  const placeholderStatus = scaleStatus;
  const placeholderStability = scaleStability;

  const selectedProductForPrint = selectedProducts.length > 0 ? selectedProducts[0] : null;

  const selectedPrinter = useMemo(() => {
    const list = Array.isArray(printers) ? printers : [];
    return list.find((p) => p.id === selectedPrinterId) || null;
  }, [printers, selectedPrinterId]);

  const resolveProductField = useCallback((varName, product) => {
    const key = String(varName || "").trim().toUpperCase();
    if (!key) return "";
    if (key === "PRODUCT_NAME") return String(product?.name || "");
    if (key === "PRODUCT_CODE") return String(product?.code || "");

    const cf = product?.customFields;
    if (!cf || typeof cf !== "object" || Array.isArray(cf)) return "";

    const matchKey = Object.keys(cf).find((k) => String(k || "").trim().toUpperCase() === key);
    if (!matchKey) return "";

    const value = cf[matchKey];
    if (value == null) return "";

    const parseLooseNumber = (raw) => {
      const input = String(raw ?? "").trim();
      if (!input) return null;
      const cleaned = input.replace(/\s+/g, "");
      const lastComma = cleaned.lastIndexOf(",");
      const lastDot = cleaned.lastIndexOf(".");
      const commaCount = (cleaned.match(/,/g) || []).length;
      const dotCount = (cleaned.match(/\./g) || []).length;

      let normalized = cleaned;
      if (commaCount > 1 && dotCount === 0) {
        normalized = normalized.split(",").join("");
      } else if (dotCount > 1 && commaCount === 0) {
        normalized = normalized.split(".").join("");
      } else if (lastComma !== -1 || lastDot !== -1) {
        const decimalIndex = Math.max(lastComma, lastDot);
        const decimalSep = decimalIndex === lastComma ? "," : ".";
        const thousandSep = decimalSep === "," ? "." : ",";
        normalized = normalized.split(thousandSep).join("");
        if (decimalSep === ",") normalized = normalized.replace(",", ".");
      }

      const num = Number(normalized);
      return Number.isFinite(num) ? num : null;
    };

    if (key === "PRECIO") {
      const num = typeof value === "number" ? value : parseLooseNumber(value);
      if (num == null) return "";
      const rounded = Math.round(num);
      const formatted = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 }).format(rounded);
      return `$${formatted}`;
    }

    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }, []);
  const resolveVariableValue = useCallback(
    (varName, { product }) => {
      const key = String(varName || "").trim().toUpperCase();
      if (key === "WEIGHT" || key === "PESO") return String(scaleWeightRef.current || "0.00");
      if (key === "WEIGHT_UNIT" || key === "UNIDAD_PESO") return String(scaleUnit || "KG");
      return resolveProductField(varName, product);
    },
    [resolveProductField, scaleUnit]
  );

  const handlePrint = useCallback(async () => {
    setPrintError("");
    if (!selectedLabelName) {
      setPrintError("Selecciona una etiqueta.");
      return;
    }
    if (!selectedPrinterId) {
      setPrintError("Selecciona una impresora.");
      return;
    }
    if (!selectedPrinter?.ip) {
      setPrintError("La impresora seleccionada no tiene IP.");
      return;
    }
    if (!Number.isFinite(Number(selectedPrinter?.port)) || Number(selectedPrinter?.port) <= 0) {
      setPrintError("La impresora seleccionada no tiene un puerto válido.");
      return;
    }
    if (!selectedProductForPrint) {
      setPrintError("Selecciona un producto.");
      return;
    }

    setIsPrinting(true);
    isPrintingRef.current = true;
    try {
      const url = `${BASE_URL}/GetLabelByName?templateName=${encodeURIComponent(selectedLabelName)}`;
      const res = await fetch(url, { method: "GET", headers: { accept: "*/*" } });
      const text = await res.text();
      if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

      let detail = null;
      try {
        detail = JSON.parse(text);
      } catch {
        detail = null;
      }
      if (!detail) throw new Error("No se pudo leer la respuesta de la etiqueta.");

      let raw = null;
      try {
        raw = detail?.rawJson ? JSON.parse(detail.rawJson) : null;
      } catch {
        raw = null;
      }

      if (!raw || typeof raw !== "object") throw new Error("La etiqueta no tiene rawJson válido.");

      const templateDpi = Number(raw?.dpi);
      const outputDpi =
        Number(raw?.printDpi) ||
        Number(raw?.outputDpi) ||
        (Number.isFinite(templateDpi) && templateDpi > 250 ? 203 : templateDpi) ||
        203;

      // Generar ZPL completo (incluye imágenes y, por defecto, barcodes como bitmap para igualar el diseñador)
      const zpl = await generateZplFromRawJsonAsync(raw, {
        product: selectedProductForPrint,
        resolveVariableValue,
        includeBarcodesAsBitmap: true,
        includeTextAsBitmap: true,
        dpiOverride: outputDpi,
      });

      // 3) Enviar al backend para imprimir.
      await printZpl(
        {
          printerIp: selectedPrinter.ip,
          printerPort: Number(selectedPrinter.port),
          zpl,
        },
        {}
      );
    } catch (err) {
      setPrintError(err?.message || "No se pudo imprimir");
    } finally {
      setIsPrinting(false);
      isPrintingRef.current = false;
    }
  }, [resolveVariableValue, selectedLabelName, selectedPrinter, selectedPrinterId, selectedProductForPrint]);

  useEffect(() => {
    handlePrintRef.current = handlePrint;
  }, [handlePrint]);

  useEffect(() => {
    scaleWeightRef.current = scaleWeight;
  }, [scaleWeight]);

  return (
    <div className="page weighing-page">
      <div className="page-header">
        <h2 className="page-title">Pesaje</h2>
        <div className="page-subtitle">Visualiza el peso y selecciona un producto para continuar.</div>
      </div>

      <div className="weighing-grid">
        <section className="card weighing-card">
          <div className="card-title">Display de báscula</div>

          <div className="scale-display" role="group" aria-label="Display de báscula">
            <div className="scale-display-top">
              <div className="scale-pill">
                <span className="scale-pill-label">ESTADO</span>
                <span className="scale-pill-value">{placeholderStatus}</span>
              </div>
              <div className="scale-pill">
                <span className="scale-pill-label">ESTABILIDAD</span>
                <span className="scale-pill-value">{placeholderStability}</span>
              </div>
            </div>

            <div className="scale-display-main">
              <div className="scale-weight" aria-label="Peso actual">
                {placeholderWeight}
              </div>
              <div className="scale-unit" aria-label="Unidad">
                {placeholderUnit}
              </div>
            </div>

            <div className="scale-display-footer">
              <div className="scale-meta">
                <div>
                    <span className="muted">Báscula:</span> {selectedScale?.name || "—"}
                </div>
                <div>
                    <span className="muted">Conexión:</span>{" "}
                    {selectedScale?.ip
                      ? selectedScale?.port != null
                        ? `${selectedScale.ip}:${selectedScale.port}`
                        : selectedScale.ip
                      : "—"}
                </div>
              </div>
              <div className="scale-meta">
                <div>
                    <span className="muted">Última lectura:</span> {lastReadingAt ? lastReadingAt.toLocaleString() : "—"}
                </div>
              </div>
            </div>
          </div>

          <div className="weighing-controls">
            <label className="form-label">
              Báscula
              <select
                className="form-input"
                value={selectedScaleId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (isScaleConnectedRef.current) disconnectScale();
                  setSelectedScaleId(nextId);
                  setScaleStatus("DESCONECTADA");
                }}
                disabled={scalesLoading}
              >
                {scaleOptions.map((s) => (
                  <option key={s.id || "__empty"} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="muted weighing-hint">
              {scalesError
                ? `No se pudieron cargar básculas: ${scalesError}`
                : scalesLoading
                  ? "Cargando básculas…"
                  : selectedScaleId
                    ? "Báscula seleccionada."
                    : "Selecciona una báscula para conectar."}
            </div>

            <div className="form-actions" style={{ marginTop: 8 }}>
              <button
                className={isScaleConnected ? "btn btn-secondary" : "btn btn-primary"}
                type="button"
                onClick={toggleScaleConnection}
                disabled={scalesLoading || !selectedScaleId}
              >
                {isScaleConnected ? "Desconectar Báscula" : "Conectar Báscula"}
              </button>
            </div>

            <label className="form-label">
              Impresora
              <select
                className="form-input"
                value={selectedPrinterId}
                onChange={(e) => setSelectedPrinterId(e.target.value)}
                disabled={printersLoading}
              >
                {printerOptions.map((p) => (
                  <option key={p.id || "__empty"} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="form-label">
              Etiqueta
              <select
                className="form-input"
                value={selectedLabelName}
                onChange={(e) => setSelectedLabelName(e.target.value)}
                disabled={labelsLoading}
              >
                {labelOptions.map((t) => (
                  <option key={t.name || "__empty"} value={t.name}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="muted weighing-hint">
              {labelsError
                ? `No se pudieron cargar etiquetas: ${labelsError}`
                : labelsLoading
                  ? "Cargando etiquetas…"
                  : selectedLabelName
                    ? `Etiqueta seleccionada: ${selectedLabelName}`
                    : "Selecciona una etiqueta para imprimir (implementación pendiente)."}
            </div>

            <div className="muted weighing-hint">
              {printersError
                ? `No se pudieron cargar impresoras: ${printersError}`
                : printersLoading
                  ? "Cargando impresoras…"
                  : selectedPrinterId
                    ? "Impresora seleccionada."
                    : "Selecciona una impresora para la salida de etiquetas."}
            </div>

            <div className="form-actions" style={{ marginTop: 8 }}>
              <button
                className="btn btn-primary"
                type="button"
                onClick={handlePrint}
                disabled={isPrinting || !!printersLoading || !!labelsLoading}
              >
                {isPrinting ? "Imprimiendo…" : "Imprimir"}
              </button>
            </div>

            {printError ? <div className="form-error">{printError}</div> : null}
          </div>
        </section>

        <section className="card weighing-card">
          <div className="card-title">Producto</div>

          <div className="weighing-product">
            <label className="form-label">
              Código de producto
              <div className="weighing-input-wrap">
                <input
                  className="form-input weighing-input"
                  type="text"
                  inputMode="text"
                  value={productCodeInput}
                  onChange={(e) => setProductCodeInput(e.target.value)}
                  placeholder="Escribe el código y presiona Enter"
                  autoComplete="off"
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    findByCode();
                  }}
                />
                <button
                  className="btn btn-secondary weighing-search-btn"
                  type="button"
                  aria-label="Buscar producto"
                  title="Buscar producto"
                  onClick={() => {
                    setProductUiError("");
                    setIsProductSearchOpen(true);
                  }}
                  disabled={!!productsLoading}
                  style={{ padding: "8px 10px" }}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                  >
                    <path
                      d="M10.5 18.5a8 8 0 1 1 0-16 8 8 0 0 1 0 16Z"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M21 21l-4.35-4.35"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </label>

            {productUiError ? <div className="form-error">{productUiError}</div> : null}

            <div className="product-card" role="region" aria-label="Lista de productos">
              <div className="card-title" style={{ marginBottom: 10 }}>
                Lista
              </div>

              {selectedProducts.length === 0 ? (
                <div className="product-empty">
                  <div className="product-empty-title">Sin producto</div>
                  <div className="muted">
                    Escribe un código y presiona Enter, o usa la lupa para buscar por nombre o código.
                  </div>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="table" style={{ margin: 0 }}>
                    <thead>
                      <tr>
                        <th style={{ width: 160 }}>Código</th>
                        <th>Nombre</th>
                        <th style={{ width: 140 }}>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedProducts.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <input
                              className="form-input weighing-inline-input"
                              type="text"
                              value={p.code || ""}
                              onChange={(e) => {
                                const next = String(e.target.value || "");
                                setSelectedProducts((prev) =>
                                  prev.map((x) => (x.id === p.id ? { ...x, code: next } : x))
                                );
                              }}
                            />
                          </td>
                          <td>
                            <input
                              className="form-input weighing-inline-input"
                              type="text"
                              value={p.name || ""}
                              onChange={(e) => {
                                const next = String(e.target.value || "");
                                setSelectedProducts((prev) =>
                                  prev.map((x) => (x.id === p.id ? { ...x, name: next } : x))
                                );
                              }}
                            />
                          </td>
                          <td>
                            <div className="row-actions">
                              <button
                                className="btn btn-danger"
                                type="button"
                                onClick={() => setSelectedProducts((prev) => prev.filter((x) => x.id !== p.id))}
                              >
                                Quitar
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      <ProductSearchModal
        open={isProductSearchOpen}
        isBusy={!!productsLoading}
        onClose={() => setIsProductSearchOpen(false)}
        searchByName={async (q) => {
          try {
            return await searchByName(q);
          } catch (err) {
            setProductUiError(err?.message || "No se pudo buscar");
            return [];
          }
        }}
        searchByCode={async (q) => {
          try {
            return await searchByCode(q);
          } catch (err) {
            setProductUiError(err?.message || "No se pudo buscar");
            return [];
          }
        }}
        onAccept={(product) => {
          upsertSelectedProduct(product);
          setIsProductSearchOpen(false);
        }}
      />
    </div>
  );
}
