import React, { useState, useRef, useEffect } from "react";
import { Stage, Layer, Rect, Text, Transformer, Group } from "react-konva";
import BarcodeElement from "../components/BarcodeElement";
import ImageElement from "../components/ImageElement";
import RectElement from "../components/RectElement";
import { fetchAllProducts } from "../../products/api/productsApi";
import { BASE_URL } from "../../../shared/api/baseUrl";
import "../../../shared/styles/global.css";

const dpi = 8; // pixels per mm (conversion factor)
// margen interno dentro del lienzo (en milímetros)
// 0 mm para permitir llegar exactamente al borde del lienzo
const PAGE_MARGIN_MM = 0;
// ángulos de snap de rotación (cada 15°)
const ROTATION_SNAP_ANGLES = Array.from({ length: 24 }, (_, i) => i * 15);
// dpi de impresión por defecto para el backend (puedes ajustarlo según tu impresora)
const DEFAULT_PRINTER_DPI = 300;

const PRODUCTS_STORAGE_KEY = "label-designer.products.v1";

const BASE_TEXT_FIELD_BINDINGS = [
  { value: "", label: "Texto fijo" },
  { value: "PRODUCT_NAME", label: "Producto: Nombre" },
  { value: "PRODUCT_CODE", label: "Producto: Código" },
  { value: "WEIGHT", label: "Pesaje: Peso" },
  { value: "WEIGHT_UNIT", label: "Pesaje: Unidad" },
];

const BASE_BARCODE_FIELD_BINDINGS = [
  { value: "", label: "Valor fijo" },
  { value: "PRODUCT_CODE", label: "Producto: Código" },
  { value: "PRODUCT_NAME", label: "Producto: Nombre" },
  { value: "WEIGHT", label: "Pesaje: Peso" },
];

function safeParseJson(text, fallback) {
  try {
    const parsed = JSON.parse(text);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function extractCustomFieldKeysFromProducts(products) {
  const list = Array.isArray(products) ? products : [];
  const keys = new Set();

  for (const p of list) {
    const cf = p?.customFields;
    if (!cf || typeof cf !== "object" || Array.isArray(cf)) continue;
    Object.keys(cf)
      .map((k) => String(k || "").trim())
      .filter(Boolean)
      .forEach((k) => keys.add(k));
  }

  return Array.from(keys).sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
}


export default function CanvasEditor() {
  // defaults in millimeters
  const defaultWidthMm = 100;
  const defaultHeightMm = 50;

  // canvas size in millimeters (editable via modal)
  const [canvasSizeMm, setCanvasSizeMm] = useState({ width: defaultWidthMm, height: defaultHeightMm });
  const canvasWidth = canvasSizeMm.width * dpi;
  const canvasHeight = canvasSizeMm.height * dpi;
  const SAFE_MARGIN = PAGE_MARGIN_MM * dpi; // pixels

  // modal state for page configuration
  const [isPageConfigOpen, setIsPageConfigOpen] = useState(false);
  const [pageWidthInput, setPageWidthInput] = useState(defaultWidthMm);
  const [pageHeightInput, setPageHeightInput] = useState(defaultHeightMm);
  const [elements, setElements] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [editingText, setEditingText] = useState(null);
  const [deleteButtonPos, setDeleteButtonPos] = useState(null);
  // undo history: store previous states of `elements` (we only need setter)
  const [, setHistory] = useState([]);
  const isUndoing = useRef(false);

  const pushHistory = (prev) => {
    // keep history length bounded (e.g., 50)
    setHistory((h) => {
      const next = [...h, prev];
      if (next.length > 50) next.shift();
      return next;
    });
  };

  const setElementsWithHistory = React.useCallback((updater) => {
    setElements((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (!isUndoing.current && !isLiveDragging.current) pushHistory(prev);
      return next;
    });
  }, []);

  const undo = React.useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      isUndoing.current = true;
  setElements(prev);
  setSelectedIds([]);
      setEditingText(null);
      setDeleteButtonPos(null);
      setFrontId(null);
      isUndoing.current = false;
      return h.slice(0, -1);
    });
  }, []);
  const [frontId, setFrontId] = useState(null); // id of element temporarily brought to front

  const [productCustomFieldOptions, setProductCustomFieldOptions] = useState([]);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    const refresh = async () => {
      // 1) Intentar desde API (fuente de verdad: base de datos)
      try {
        const apiProducts = await fetchAllProducts({ signal: controller.signal });
        const keys = extractCustomFieldKeysFromProducts(apiProducts);
        const opts = keys.map((k) => ({ value: k, label: `Producto: ${k}` }));
        if (isMounted) setProductCustomFieldOptions(opts);
        return;
      } catch {
        // fallback abajo
      }

      // 2) Fallback: localStorage (por si la API no está disponible)
      try {
        const raw = typeof localStorage !== "undefined" ? localStorage.getItem(PRODUCTS_STORAGE_KEY) : null;
        const parsed = raw ? safeParseJson(raw, []) : [];
        const keys = extractCustomFieldKeysFromProducts(parsed);
        const opts = keys.map((k) => ({ value: k, label: `Producto: ${k}` }));
        if (isMounted) setProductCustomFieldOptions(opts);
      } catch {
        if (isMounted) setProductCustomFieldOptions([]);
      }
    };

    refresh();
    const onFocus = () => {
      refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      isMounted = false;
      controller.abort();
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  // controla qué herramienta activó el usuario (para mostrar controles horizontales)
  const [activeTool, setActiveTool] = useState(null);

  const stageRef = useRef();
  const layerRef = useRef();
  const transformerRef = useRef();
  const wrapperRef = useRef();
  const imageFileInputRef = useRef(null);
  // group drag state
  const isGroupDraggingRef = useRef(false);
  const groupDragStartRef = useRef(null);
  const groupInitialPositionsRef = useRef(null);
  const groupBBoxStartRef = useRef(null);
  const isLiveDragging = useRef(false);
  // store a stable stage layout (left/top/shift) computed once after mount
  const [stageLayout, setStageLayout] = useState(null);
  // marquee selection state
  const selectionStartRef = useRef(null);
  const [selectionRect, setSelectionRect] = useState(null); // {x,y,width,height}
  const isSelectingRef = useRef(false);
  // modal de guardado
  const [isSaveOpen, setIsSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  // modal de abrir etiquetas
  const [isOpenLabelsOpen, setIsOpenLabelsOpen] = useState(false);
  const [isLoadingLabels, setIsLoadingLabels] = useState(false);
  const [labelsError, setLabelsError] = useState("");
  const [labelsList, setLabelsList] = useState([]);
  const [currentLabelId, setCurrentLabelId] = useState(null); // id etiqueta abierta
  const [currentLabelMeta, setCurrentLabelMeta] = useState(null); // {name, createdAt, updatedAt, version, dpi, units, widthMm, heightMm}
  const [currentLabelVariables, setCurrentLabelVariables] = useState([]);
  const [currentLabelAssets, setCurrentLabelAssets] = useState([]);

  const addTextElement = (type = "line") => {
    const id = `text-${elements.length + 1}`;
    const isParagraph = type === "paragraph";

    const newElement = {
      id,
      text: isParagraph ? "Nuevo párrafo" : "Nueva línea",
      labelVariableName: "",
      x: 20,
      y: 20 + elements.length * 40,
      width: isParagraph ? 300 : canvasWidth - 40,
      height: isParagraph ? 60 : 40,
      fontSize: 22,
      fontFamily: "Arial",
      fontStyle: "normal",
      inverse: false,
  bgPadding: 0,
      draggable: true,
      align: "left",
      wrap: isParagraph,
      type,
    };

    setElementsWithHistory((prev) => [...prev, newElement]);
    setSelectedIds([id]);
    setActiveTool("text");
  };

  const addBarcodeElement = () => {
    const id = `barcode-${elements.length + 1}`;
    const newBarcode = {
      id,
      type: "barcode",
      value: "7501031311309",
      labelVariableName: "",
      format: "CODE128",
      x: 40,
      y: 40,
      width: 260,
      height: 100,
      barWidth: 2,
      barHeight: 80,
      displayValue: true,
      fontFamily: "Arial",
      fontSize: 16,
      draggable: true,
      align: "center",
    };
    setElementsWithHistory((prev) => [...prev, newBarcode]);
    setSelectedIds([id]);
    setActiveTool("barcode");
  };

  const addImageElement = () => {
    const id = `image-${elements.length + 1}`;
    const newImage = {
      id,
      type: "image",
      src: "",
      x: 40,
      y: 40,
      width: 180,
      height: 120,
      fit: "contain",
      lockAspect: true,
      draggable: true,
    };
    setElementsWithHistory((prev) => [...prev, newImage]);
    setSelectedIds([id]);
    setActiveTool("image");
  };

  const addRectElement = () => {
    const id = `rect-${elements.length + 1}`;
    const newRect = {
      id,
      type: "rect",
      x: 30,
      y: 30,
      width: 120,
      height: 60,
      noFill: true,       // sin relleno por defecto
      fill: "#ffffff",    // se usa si noFill = false
      stroke: "#000000",
      strokeWidth: 1,
      cornerRadius: 0,
      draggable: true,
    };
    // place rect at the bottom so it doesn't block other elements
    setElementsWithHistory((prev) => [newRect, ...prev]);
    setSelectedIds([id]);
    setActiveTool("rect");
  };

  // add a graphical horizontal line element (thin filled rect used as line)
  const addLineElement = () => {
    const id = `shape-line-${elements.length + 1}`;
    const newLine = {
      id,
      type: "shape-line",
      x: 30,
      y: 40,
      width: 180,
      height: 2, // thickness
      fill: "#000000",
      draggable: true,
    };
    // same insertion strategy as rect so it doesn't block other elements
    setElementsWithHistory((prev) => [newLine, ...prev]);
    setSelectedIds([id]);
    setActiveTool("shape-line");
  };

  const updateSelected = (updates) => {
    const firstId = selectedIds[0];
    if (!firstId) return;
    setElementsWithHistory((prev) =>
      prev.map((el) => {
        if (el.id !== firstId) return el;
        return typeof updates === "function" ? { ...el, ...updates(el) } : { ...el, ...updates };
      })
    );
  };

  const handleSelect = (id) => {
    setSelectedIds([id]);
    setFrontId(id);
    const el = elements.find((e) => e.id === id);
    if (el) {
      // normalize text-like types to 'text' so controls persist for line/paragraph
      const normalized = el.type === 'line' || el.type === 'paragraph' ? 'text' : el.type;
      setActiveTool(normalized);
    }
    const node = layerRef.current?.findOne(`#${id}`);
    if (node && stageRef.current) {
      const rect = node.getClientRect({ relativeTo: stageRef.current });
      const stageBox = stageRef.current.container().getBoundingClientRect();
      setDeleteButtonPos({
        top: stageBox.top + rect.y - 10,
        left: stageBox.left + rect.x + rect.width + 10,
      });
    }
  };

  const handleAlign = (alignment) => {
    updateSelected({ align: alignment });
  };

  const handleFontStyleToggle = (style) => {
    const current = elements.find((el) => el.id === selectedIds[0])?.fontStyle || "normal";
    const styles = new Set(current.split(" "));
    styles.has(style) ? styles.delete(style) : styles.add(style);
    if (styles.size === 0) styles.add("normal");
    updateSelected({ fontStyle: Array.from(styles).join(" ") });
  };

  useEffect(() => {
        if (transformerRef.current && selectedIds.length) {
      if (selectedIds.length === 1) {
        const node = layerRef.current.findOne(`#${selectedIds[0]}`);
        if (node) {
          const el = elements.find((e) => e.id === selectedIds[0]);
  const isParagraph = el?.type === "paragraph";
  const isLineText = el?.type === "line";
          const isBarcode = el?.type === "barcode";
          const isImage = el?.type === "image";
          const isRect = el?.type === "rect";
          const isShapeLine = el?.type === "shape-line";

          transformerRef.current.nodes([node]);
          // Si es un código QR, bloquear proporción durante el arrastre
          const isQR = el?.type === "barcode" && (el?.format || "").toUpperCase() === "QR";
          if (typeof transformerRef.current.keepRatio === 'function') {
            transformerRef.current.keepRatio(!!isQR);
          }
          // Restricciones generales de tamaño/posición dentro del lienzo respetando márgenes
          const boundWithinSafeArea = (oldBox, newBox) => {
            const MIN_W = 1;
            const MIN_H = 1;
            const maxWByPos = (canvasWidth - SAFE_MARGIN) - Math.max(SAFE_MARGIN, newBox.x);
            const maxHByPos = (canvasHeight - SAFE_MARGIN) - Math.max(SAFE_MARGIN, newBox.y);
            let nx = Math.max(SAFE_MARGIN, newBox.x);
            let ny = Math.max(SAFE_MARGIN, newBox.y);
            let nw = Math.max(MIN_W, Math.min(newBox.width, maxWByPos));
            let nh = Math.max(MIN_H, Math.min(newBox.height, maxHByPos));
            // asegurar que no exceda el borde derecho/inferior tras mover el x/y
            if (nx + nw > canvasWidth - SAFE_MARGIN) nw = Math.max(MIN_W, (canvasWidth - SAFE_MARGIN) - nx);
            if (ny + nh > canvasHeight - SAFE_MARGIN) nh = Math.max(MIN_H, (canvasHeight - SAFE_MARGIN) - ny);

            // Si es QR, aplicar además min/max y cuadrar
            if (isQR) {
              const MIN = 50;
              const MAX_SIDE = Math.max(canvasWidth, canvasHeight);
              let side = Math.max(nw, nh);
              side = Math.max(MIN, Math.min(MAX_SIDE, side));
              // también limitado por espacio disponible desde (nx, ny)
              const allowW = (canvasWidth - SAFE_MARGIN) - nx;
              const allowH = (canvasHeight - SAFE_MARGIN) - ny;
              side = Math.min(side, allowW, allowH);
              nw = side;
              nh = side;
            }

            return { ...newBox, x: nx, y: ny, width: nw, height: nh };
          };

          transformerRef.current.boundBoxFunc(boundWithinSafeArea);

          // Para rect permitimos anchors laterales para modificar ancho/alto por separado
          if (isRect) {
            transformerRef.current.enabledAnchors([
              "top-left",
              "top-right",
              "bottom-left",
              "bottom-right",
              "middle-left",   // ancho
              "middle-right",  // ancho
              "top-center",    // alto
              "bottom-center", // alto
            ]);
          } else if (isShapeLine) {
            // para la línea permitir ajuste horizontal y vertical (grosor)
            transformerRef.current.enabledAnchors([
              "middle-left",
              "middle-right",
              "top-center",
              "bottom-center",
            ]);
          } else if (isParagraph || isLineText || isBarcode || isImage) {
            transformerRef.current.enabledAnchors([
              "top-left",
              "top-right",
              "bottom-left",
              "bottom-right",
              "middle-left",   // ancho
              "middle-right",  // ancho
              "top-center",    // alto
              "bottom-center", // alto
            ]);
          } else {
            transformerRef.current.enabledAnchors([]);
          }

          transformerRef.current.getLayer().batchDraw();
        }
      } else if (selectedIds.length > 1) {
        // multi-selección: adjuntar múltiples nodos y limitar a anchors de esquina
        const nodes = selectedIds
          .map((id) => layerRef.current?.findOne(`#${id}`))
          .filter(Boolean);
        transformerRef.current.nodes(nodes);
        if (typeof transformerRef.current.keepRatio === 'function') {
          transformerRef.current.keepRatio(false);
        }
        transformerRef.current.boundBoxFunc(null);
        transformerRef.current.enabledAnchors([
          "top-left",
          "top-right",
          "bottom-left",
          "bottom-right",
        ]);
        transformerRef.current.getLayer().batchDraw();
      }
    }
  }, [selectedIds, elements, canvasWidth, canvasHeight, SAFE_MARGIN]);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === "Delete" && selectedIds.length) {
        const toDelete = new Set(selectedIds);
        setElementsWithHistory((prev) => prev.filter((el) => !toDelete.has(el.id)));
        setSelectedIds([]);
        setEditingText(null);
        setDeleteButtonPos(null);
        setFrontId(null);
        setActiveTool(null);
        if (transformerRef.current) transformerRef.current.nodes([]);
      }

      // Ctrl+Z / Cmd+Z -> undo
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [selectedIds, setElementsWithHistory, undo]);

  const singleSelectedId = selectedIds[0] || null;
  const selectedEl = elements.find((e) => e.id === singleSelectedId);

  // Ayuda para mostrar controles: prioridad activeTool, si no hay activeTool usar selectedEl.type
  // normalize selected element types: 'line' and 'paragraph' share the 'text' controls
  const selectedTypeNormalized = selectedEl ? (selectedEl.type === 'line' || selectedEl.type === 'paragraph' ? 'text' : selectedEl.type) : null;
  const controlsType = selectedIds.length === 1 ? (activeTool || selectedTypeNormalized) : null;

  // helpers para reglas (rulers) - SVG-based for performance
  const mmToPx = (mm) => (mm * dpi);
  const pxToMm = (px) => Number((px / dpi).toFixed(2));

  // Helpers para serializar elementos al formato del API
  const mapElementForElementsJson = (el) => {
    if (el.type === "line" || el.type === "paragraph") {
      return {
        type: "text",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        value: el.text || "",
        labelVariableName: el.labelVariableName || "",
        fontSize: el.fontSize || 12,
        fontFamily: el.fontFamily || "Arial",
        fontStyle: el.fontStyle || "normal",
        align: el.align || "left",
        widthMm: pxToMm(el.width || 0),
        heightMm: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        wrap: !!el.wrap,
        inverse: !!el.inverse,
        bgPadding: el.bgPadding || 0,
      };
    }
    if (el.type === "barcode") {
      return {
        type: "barcode",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        value: el.value || "",
        labelVariableName: el.labelVariableName || "",
        format: (el.format || "CODE128"),
        widthMm: pxToMm(el.width || 0),
        heightMm: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        barWidth: el.barWidth || 2,
        barHeight: el.barHeight || 80,
        displayValue: el.displayValue !== false,
        fontFamily: el.fontFamily || "Arial",
        fontSize: el.fontSize || 16,
      };
    }
    if (el.type === "image") {
      return {
        type: "image",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        widthMm: pxToMm(el.width || 0),
        heightMm: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        src: el.src || "",
        fit: el.fit || "contain",
        lockAspect: el.lockAspect !== false,
      };
    }
    if (el.type === "rect") {
      return {
        type: "rect",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        widthMm: pxToMm(el.width || 0),
        heightMm: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        strokeWidth: el.strokeWidth || 1,
        cornerRadius: el.cornerRadius || 0,
        noFill: !!el.noFill,
        fill: el.fill || "#ffffff",
        stroke: el.stroke || "#000000",
      };
    }
    if (el.type === "shape-line") {
      return {
        type: "line",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        widthMm: pxToMm(el.width || 0),
        heightMm: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        fill: el.fill || "#000000",
      };
    }
    return null;
  };

  const mapElementForRawJson = (el) => {
    if (el.type === "line" || el.type === "paragraph") {
      return {
        type: "text",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        width: pxToMm(el.width || 0),
        height: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        value: el.text || "",
        labelVariableName: el.labelVariableName || "",
        fontSize: el.fontSize || 12,
        fontFamily: el.fontFamily || "Arial",
        fontStyle: el.fontStyle || "normal",
        align: el.align || "left",
        wrap: !!el.wrap,
        inverse: !!el.inverse,
        bgPadding: el.bgPadding || 0,
      };
    }
    if (el.type === "barcode") {
      return {
        type: "barcode",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        width: pxToMm(el.width || 0),
        height: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        value: el.value || "",
        labelVariableName: el.labelVariableName || "",
        format: (el.format || "CODE128"),
        barWidth: el.barWidth || 2,
        barHeight: el.barHeight || 80,
        displayValue: el.displayValue !== false,
        fontFamily: el.fontFamily || "Arial",
        fontSize: el.fontSize || 16,
      };
    }
    if (el.type === "image") {
      return {
        type: "image",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        width: pxToMm(el.width || 0),
        height: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        src: el.src || "",
        fit: el.fit || "contain",
        lockAspect: el.lockAspect !== false,
      };
    }
    if (el.type === "rect") {
      return {
        type: "rect",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        width: pxToMm(el.width || 0),
        height: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        noFill: !!el.noFill,
        fill: el.fill || "#ffffff",
        stroke: el.stroke || "#000000",
        strokeWidth: el.strokeWidth || 1,
        cornerRadius: el.cornerRadius || 0,
      };
    }
    if (el.type === "shape-line") {
      return {
        type: "line",
        x: pxToMm(el.x),
        y: pxToMm(el.y),
        width: pxToMm(el.width || 0),
        height: pxToMm(el.height || 0),
        rotation: el.rotation || 0,
        fill: el.fill || "#000000",
      };
    }
    return null;
  };

  const handleSave = async () => {
    setSaveError("");
    const name = (saveName || currentLabelMeta?.name || '').trim();
    if (!name) {
      setSaveError("Escribe un nombre para la etiqueta.");
      return;
    }

    const printerDpi = DEFAULT_PRINTER_DPI;
    const widthMm = canvasSizeMm.width;
    const heightMm = canvasSizeMm.height;

    // helper para dataURL → { mimeType, base64 }
    const parseDataUrl = (dataUrl) => {
      try {
        const m = /^data:([^;]+);base64,(.*)$/i.exec(dataUrl || '');
        if (!m) return null;
        return { mimeType: m[1], base64: m[2] };
      } catch { return null; }
    };

    const elementsJsonArr = elements.map(mapElementForElementsJson).filter(Boolean);
    const rawJsonObj = {
      templateName: name,
      width: widthMm,
      height: heightMm,
      dpi: printerDpi,
      elements: elements.map(mapElementForRawJson).filter(Boolean),
    };

    const elementsForApi = elements.map((el, idx) => {
      const base = {
        xmm: pxToMm(el.x),
        ymm: pxToMm(el.y),
        widthMm: pxToMm(el.width || 0),
        heightMm: pxToMm(el.height || 0),
        rotationDeg: el.rotation || 0,
        zIndex: idx,
        labelVariableName: "",
        assetId: '00000000-0000-0000-0000-000000000000',
      };
      if (el.type === 'line' || el.type === 'paragraph') {
        const props = {
          value: el.text || '',
          fontFamily: el.fontFamily || 'Arial',
          fontSize: el.fontSize || 12,
          fontStyle: el.fontStyle || 'normal',
          align: el.align || 'left',
          wrap: !!el.wrap,
          inverse: !!el.inverse,
          bgPadding: el.bgPadding || 0,
        };
        const payloadItem = { type: 'text', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) payloadItem.id = el.srcId;
        return payloadItem;
      }
      if (el.type === 'barcode') {
        const props = {
          value: el.value || '',
          format: (el.format || 'CODE128'),
          barWidth: el.barWidth || 2,
          barHeight: el.barHeight || Math.max(20, (el.height || 0) - 20),
          displayValue: el.displayValue !== false,
          fontFamily: el.fontFamily || 'Arial',
          fontSize: el.fontSize || 16,
        };
        const payloadItem = { type: 'barcode', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) payloadItem.id = el.srcId;
        return payloadItem;
      }
      if (el.type === 'image') {
        const props = {
          fit: el.fit || 'contain',
          lockAspect: el.lockAspect !== false,
          src: el.src || '',
        };
        const payloadItem = { type: 'image', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) payloadItem.id = el.srcId;
        return payloadItem;
      }
      if (el.type === 'rect') {
        const props = {
          noFill: !!el.noFill,
          fill: el.fill || '#ffffff',
          stroke: el.stroke || '#000000',
          strokeWidth: el.strokeWidth || 1,
          cornerRadius: el.cornerRadius || 0,
        };
        const payloadItem = { type: 'rect', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) payloadItem.id = el.srcId;
        return payloadItem;
      }
      if (el.type === 'shape-line') {
        const props = { fill: el.fill || '#000000' };
        const payloadItem = { type: 'line', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) payloadItem.id = el.srcId;
        return payloadItem;
      }
      return null;
    }).filter(Boolean);

    const createdBy = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : '00000000-0000-0000-0000-000000000000';
    const assetsForApi = [];
    elements.forEach((el, idx) => {
      if (el.type === 'image' && el.src) {
        const parsed = parseDataUrl(el.src);
        if (parsed) {
          assetsForApi.push({
            type: 'image',
            name: `image-${idx + 1}`,
            mimeType: parsed.mimeType,
            storageUrl: '',
            binaryData: parsed.base64,
            checksum: '',
            createdByUserId: createdBy,
          });
        }
      }
    });

    const variablesForApi = [];

    const payload = {
      labelName: name,
      name,
      description: '',
      dpi: printerDpi,
      units: 'mm',
      widthMm,
      heightMm,
      rawJson: JSON.stringify(rawJsonObj),
      elementsJson: JSON.stringify(elementsJsonArr),
      isActive: true,
      createdByUserId: createdBy,
      variables: variablesForApi,
      elements: elementsForApi,
      assets: assetsForApi,
    };

    setIsSaving(true);
    try {
      console.debug(`[CreateLabel] POST to ${BASE_URL}/CreateLabel`);
      console.debug('[CreateLabel] Payload object:', payload);
      try { console.debug('[CreateLabel] Payload JSON:', JSON.stringify(payload, null, 2)); } catch { /* noop */ }
      const res = await fetch(`${BASE_URL}/CreateLabel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', accept: '*/*' },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      console.debug('[CreateLabel] Response status:', res.status, 'ok:', res.ok);
      try { console.debug('[CreateLabel] Response body:', text); } catch { /* noop */ }
      if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);

      // Marcar la etiqueta recién creada como abierta, para que el siguiente guardado sea actualización.
      // Intentar obtener el id desde la respuesta (puede venir como JSON o string GUID).
      let createdId = null;
      try {
        const parsed = JSON.parse(text);
        if (typeof parsed === 'string') {
          createdId = parsed;
        } else if (parsed && typeof parsed === 'object') {
          createdId = parsed.id || parsed.labelId || parsed.templateId || parsed?.data?.id || parsed?.result?.id || null;
        }
      } catch {
        // no-op
      }
      if (!createdId) {
        const raw = String(text || '').trim().replace(/^"|"$/g, '');
        const guidMatch = raw.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/);
        if (guidMatch) createdId = guidMatch[0];
      }

      setCurrentLabelId(createdId || null);
      setCurrentLabelMeta({
        name,
        dpi: printerDpi,
        units: 'mm',
        widthMm,
        heightMm,
        description: '',
        createdByUserId: createdBy,
      });

      // Recargar desde el backend para traer ids reales (variables/assets/elements) y quedar igual que "Abrir etiqueta".
      try { await handleOpenLabel(name); } catch { /* ignore */ }

      setIsSaveOpen(false);
      setIsSaving(false);
      alert('Etiqueta guardada correctamente.');
    } catch (err) {
      setIsSaving(false);
      console.error('[CreateLabel] Error:', err);
      setSaveError(err?.message || 'Error al guardar');
    }
  };

  // Actualizar etiqueta abierta en el backend (POST /UpdateLabelTemplate)
  const handleUpdateLabelTemplate = async () => {
    setSaveError("");
    const name = (currentLabelMeta?.name || '').trim();
    if (!name || !currentLabelId) {
      setSaveError("No hay etiqueta abierta para actualizar.");
      return;
    }

    const printerDpi = DEFAULT_PRINTER_DPI;
    const widthMm = canvasSizeMm.width;
    const heightMm = canvasSizeMm.height;

    const elementsJsonArr = elements.map(mapElementForElementsJson).filter(Boolean);
    const rawJsonObj = {
      templateName: name,
      width: widthMm,
      height: heightMm,
      dpi: printerDpi,
      elements: elements.map(mapElementForRawJson).filter(Boolean),
    };

    const elementsForApi = elements.map((el, idx) => {
      const base = {
        xmm: pxToMm(el.x),
        ymm: pxToMm(el.y),
        widthMm: pxToMm(el.width || 0),
        heightMm: pxToMm(el.height || 0),
        rotationDeg: el.rotation || 0,
        zIndex: idx,
        labelVariableName: "",
        assetId: '00000000-0000-0000-0000-000000000000',
      };
      if (el.type === 'line' || el.type === 'paragraph') {
        const props = {
          value: el.text || '',
          fontFamily: el.fontFamily || 'Arial',
          fontSize: el.fontSize || 12,
          fontStyle: el.fontStyle || 'normal',
          align: el.align || 'left',
          wrap: !!el.wrap,
          inverse: !!el.inverse,
          bgPadding: el.bgPadding || 0,
        };
        const item = { type: 'text', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) item.id = el.srcId;
        return item;
      }
      if (el.type === 'barcode') {
        const props = {
          value: el.value || '',
          format: (el.format || 'CODE128'),
          barWidth: el.barWidth || 2,
          barHeight: el.barHeight || Math.max(20, (el.height || 0) - 20),
          displayValue: el.displayValue !== false,
          fontFamily: el.fontFamily || 'Arial',
          fontSize: el.fontSize || 16,
        };
        const item = { type: 'barcode', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) item.id = el.srcId;
        return item;
      }
      if (el.type === 'image') {
        const props = {
          fit: el.fit || 'contain',
          lockAspect: el.lockAspect !== false,
          src: el.src || '',
        };
        const item = { type: 'image', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) item.id = el.srcId;
        return item;
      }
      if (el.type === 'rect') {
        const props = {
          noFill: !!el.noFill,
          fill: el.fill || '#ffffff',
          stroke: el.stroke || '#000000',
          strokeWidth: el.strokeWidth || 1,
          cornerRadius: el.cornerRadius || 0,
        };
        const item = { type: 'rect', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) item.id = el.srcId;
        return item;
      }
      if (el.type === 'shape-line') {
        const props = { fill: el.fill || '#000000' };
        const item = { type: 'line', ...base, propsJson: JSON.stringify(props) };
        if (el.srcId) item.id = el.srcId;
        return item;
      }
      return null;
    }).filter(Boolean);

    // variables y assets provenientes del detalle
    const variablesForApi = (currentLabelVariables || []).map((v) => ({
      id: v.id,
      name: v.name,
      displayName: v.displayName,
      dataType: v.dataType,
      sourceType: v.sourceType,
      defaultValue: v.defaultValue,
      isRequired: !!v.isRequired,
      validationRuleJson: v.validationRuleJson,
      calculationExpr: v.calculationExpr,
      dataBinding: v.dataBinding ? {
        id: v.dataBinding.id,
        connectionName: v.dataBinding.connectionName,
        queryType: v.dataBinding.queryType,
        tableName: v.dataBinding.tableName,
        columnName: v.dataBinding.columnName,
        sqlQuery: v.dataBinding.sqlQuery,
        keyMappingJson: v.dataBinding.keyMappingJson,
        cacheTtlSeconds: v.dataBinding.cacheTtlSeconds,
      } : null,
    }));

    const assetsForApi = (currentLabelAssets || []).map((a) => ({
      id: a.id,
      type: a.type,
      name: a.name,
      mimeType: a.mimeType,
      storageUrl: a.storageUrl,
      binaryData: a.binaryData,
      checksum: a.checksum,
      createdByUserId: a.createdByUserId,
    }));

    const payload = {
      labelName: name,
      name,
      description: currentLabelMeta?.description || '',
      dpi: printerDpi,
      units: currentLabelMeta?.units || 'mm',
      widthMm,
      heightMm,
      rawJson: JSON.stringify(rawJsonObj),
      elementsJson: JSON.stringify(elementsJsonArr),
      isActive: true,
      createdByUserId: currentLabelMeta?.createdByUserId || '00000000-0000-0000-0000-000000000000',
      variables: variablesForApi,
      elements: elementsForApi,
      assets: assetsForApi,
      id: currentLabelId,
    };

    setIsSaving(true);
    try {
      console.debug(`[UpdateLabelTemplate] POST to ${BASE_URL}/UpdateLabelTemplate`);
      console.debug('[UpdateLabelTemplate] Payload JSON:', JSON.stringify(payload, null, 2));
      const res = await fetch(`${BASE_URL}/UpdateLabelTemplate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', accept: '*/*' },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      console.debug('[UpdateLabelTemplate] Response status:', res.status, 'ok:', res.ok);
      try { console.debug('[UpdateLabelTemplate] Response body:', text); } catch { /* noop */ }
      if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);
      setIsSaveOpen(false);
      setIsSaving(false);
      alert('Etiqueta actualizada correctamente.');
    } catch (err) {
      setIsSaving(false);
      console.error('[UpdateLabelTemplate] Error:', err);
      setSaveError(err?.message || 'Error al actualizar');
    }
  };

  

  const fetchLabels = async () => {
    setLabelsError("");
    setIsLoadingLabels(true);
    try {
      const res = await fetch(`${BASE_URL}/GetLabelTemplates?onlyActive=true`, {
        method: "GET",
        headers: { accept: "*/*" },
      });
      const text = await res.text();
      if (!res.ok) throw new Error(text || `Error HTTP ${res.status}`);
      let data = { items: [] };
      try { data = JSON.parse(text); } catch { data = { items: [] }; }
      const items = Array.isArray(data.items) ? data.items : [];
      // ordenar por nombre asc para UX consistente
      items.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      setLabelsList(items);
      setIsLoadingLabels(false);
    } catch (err) {
      setIsLoadingLabels(false);
      setLabelsError(err?.message || "Error al cargar etiquetas");
    }
  };

  // util para medir ancho de texto según fuente
  const measureTextWidth = (text, fontSize = 22, fontFamily = 'Arial', fontStyle = 'normal') => {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const isBold = fontStyle.includes('bold');
      const isItalic = fontStyle.includes('italic');
      ctx.font = `${isItalic ? 'italic ' : ''}${isBold ? 'bold ' : ''}${fontSize}px ${fontFamily}`;
      const metrics = ctx.measureText(text || '');
      return metrics.width || 0;
    } catch {
      return (fontSize || 22) * (String(text || '').length * 0.6);
    }
  };

  const mapFromElementsJson = (arr) => {
    if (!Array.isArray(arr)) return [];
    const elementsPx = arr.map((it, idx) => {
      const t = (it.type || '').toLowerCase();
      const id = `${t || 'el'}-${idx + 1}`;
      const x = mmToPx(Number(it.x || 0));
      const y = mmToPx(Number(it.y || 0));
      if (t === 'text') {
        const fontSize = Number(it.fontSize || 22);
        const fontFamily = it.fontFamily || 'Arial';
        const fontStyle = it.fontStyle || 'normal';
        // Si viene widthMm/heightMm, respetar; si no, medir
        const providedW = it.widthMm != null ? mmToPx(Number(it.widthMm)) : null;
        const providedH = it.heightMm != null ? mmToPx(Number(it.heightMm)) : null;
        const measuredW = measureTextWidth(it.value || '', fontSize, fontFamily, fontStyle) + 2; // pequeño padding
        const lineHeight = Math.max(fontSize, Math.round(fontSize * 1.2));
        const wPx = Math.max(1, providedW ?? measuredW);
        const hPx = Math.max(1, providedH ?? lineHeight);
        return {
          id,
          type: 'line',
          text: it.value || '',
          labelVariableName: String(it.labelVariableName || ''),
          x, y,
          width: wPx,
          height: hPx,
          fontSize,
          fontFamily,
          fontStyle,
          inverse: false,
          bgPadding: 0,
          draggable: true,
          align: it.align || 'left',
          wrap: false,
        };
      }
      if (t === 'barcode') {
        const isQR = (it.format || '').toUpperCase() === 'QR';
        let w = it.widthMm != null ? mmToPx(Number(it.widthMm)) : undefined;
        let h = it.heightMm != null ? mmToPx(Number(it.heightMm)) : undefined;
        if (w === undefined || h === undefined) {
          // defaults conservadores; no exceder borde desde x,y
          const maxW = (canvasWidth - SAFE_MARGIN) - x;
          const maxH = (canvasHeight - SAFE_MARGIN) - y;
          w = Math.min(mmToPx(isQR ? 30 : 30), maxW);
          h = Math.min(mmToPx(isQR ? 30 : 20), maxH);
        }
        if (isQR) { const side = Math.max(w, h); w = side; h = side; }
        return {
          id,
          type: 'barcode',
          x, y,
          width: Math.max(10, w),
          height: Math.max(10, h),
          value: it.value || '',
          labelVariableName: String(it.labelVariableName || ''),
          format: it.format || 'CODE128',
          barWidth: it.barWidth != null ? Number(it.barWidth) : 2,
          barHeight: it.barHeight != null ? Number(it.barHeight) : Math.max(20, h - 20),
          displayValue: it.displayValue !== false,
          fontFamily: it.fontFamily || 'Arial',
          fontSize: it.fontSize != null ? Number(it.fontSize) : 16,
          draggable: true,
          align: 'center',
        };
      }
      if (t === 'image') {
        const w = mmToPx(Number(it.widthMm || it.width || 20));
        const h = mmToPx(Number(it.heightMm || it.height || 20));
        return {
          id,
          type: 'image',
          x, y,
          width: Math.max(10, w),
          height: Math.max(10, h),
          src: it.src || '',
          fit: it.fit || 'contain',
          lockAspect: it.lockAspect !== false,
          draggable: true,
        };
      }
      if (t === 'rect') {
        const w = mmToPx(Number(it.widthMm || it.width || 20));
        const h = mmToPx(Number(it.heightMm || it.height || 10));
        return {
          id,
          type: 'rect',
          x, y,
          width: Math.max(1, w),
          height: Math.max(1, h),
          noFill: !!it.noFill,
          fill: it.fill || '#ffffff',
          stroke: it.stroke || '#000000',
          strokeWidth: Number(it.strokeWidth || 1),
          cornerRadius: Number(it.cornerRadius || 0),
          draggable: true,
        };
      }
      if (t === 'line') {
        const w = mmToPx(Number(it.widthMm || it.width || 20));
        const h = mmToPx(Number(it.heightMm || it.height || 2));
        return {
          id,
          type: 'shape-line',
          x, y,
          width: Math.max(1, w),
          height: Math.max(1, h),
          fill: it.fill || '#000000',
          rotation: Number(it.rotation || 0),
          draggable: true,
        };
      }
      return null;
    }).filter(Boolean);
    return elementsPx;
  };

  // Mapear elementos desde el esquema del API GetLabelByName (type, xmm/ymm, propsJson)
  const mapFromApiElements = (arr) => {
    if (!Array.isArray(arr)) return [];
    const sorted = [...arr].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    return sorted.map((it, idx) => {
      const t = String(it.type || '').toLowerCase();
      const id = String(it.id || `${t || 'el'}-${idx + 1}`);
      const x = mmToPx(Number(it.xmm || 0));
      const y = mmToPx(Number(it.ymm || 0));
      const w = mmToPx(Number(it.widthMm || 0));
      const h = mmToPx(Number(it.heightMm || 0));
      let props = {};
      try { props = it.propsJson ? JSON.parse(it.propsJson) : {}; } catch { props = {}; }

      if (t === 'text') {
        const fontFamily = props.fontFamily || 'Arial';
        const fontSize = Number(props.fontSize || 12);
        const align = props.align || 'left';
        const isBold = !!props.bold;
        const isItalic = !!props.italic;
        const fontStyle = `${isItalic ? 'italic' : 'normal'}${isBold ? ' bold' : ''}`.trim();
        return {
          id,
          type: 'line',
          srcId: it.id || null,
          text: String(props.value || ''),
          x, y,
          width: Math.max(1, w || 1),
          height: Math.max(1, h || Math.round(fontSize * 1.2)),
          rotation: Number(it.rotationDeg || 0),
          fontSize,
          fontFamily,
          fontStyle,
          align,
          wrap: false,
          inverse: false,
          bgPadding: 0,
          draggable: true,
        };
      }
      if (t === 'barcode' || t === 'qrcode') {
        const isQR = t === 'qrcode';
        const format = isQR ? 'QR' : (props.format || 'CODE128');
        let ww = Math.max(10, w || mmToPx(isQR ? 30 : 30));
        let hh = Math.max(10, h || mmToPx(isQR ? 30 : 20));
        if (isQR) { const side = Math.max(ww, hh); ww = side; hh = side; }
        return {
          id,
          type: 'barcode',
          srcId: it.id || null,
          x, y,
          width: ww,
          height: hh,
          rotation: Number(it.rotationDeg || 0),
          value: String(props.value || ''),
          format,
          barWidth: Number(props.barWidth || 2),
          barHeight: Number(props.barHeight || Math.max(20, hh - 20)),
          displayValue: props.displayValue !== false,
          fontFamily: props.fontFamily || 'Arial',
          fontSize: Number(props.fontSize || 16),
          draggable: true,
          align: 'center',
        };
      }
      if (t === 'image') {
        return {
          id,
          type: 'image',
          srcId: it.id || null,
          x, y,
          width: Math.max(10, w || mmToPx(20)),
          height: Math.max(10, h || mmToPx(20)),
          rotation: Number(it.rotationDeg || 0),
          src: props.src || '',
          fit: props.fit || 'contain',
          lockAspect: props.lockAspect !== false,
          draggable: true,
        };
      }
      if (t === 'rect') {
        return {
          id,
          type: 'rect',
          srcId: it.id || null,
          x, y,
          width: Math.max(1, w || mmToPx(20)),
          height: Math.max(1, h || mmToPx(10)),
          rotation: Number(it.rotationDeg || 0),
          noFill: !!props.noFill,
          fill: props.fill || '#ffffff',
          stroke: props.stroke || '#000000',
          strokeWidth: Number(props.strokeWidth || 1),
          cornerRadius: Number(props.cornerRadius || 0),
          draggable: true,
        };
      }
      if (t === 'line') {
        return {
          id,
          type: 'shape-line',
          srcId: it.id || null,
          x, y,
          width: Math.max(1, w || mmToPx(20)),
          height: Math.max(1, h || mmToPx(2)),
          rotation: Number(it.rotationDeg || 0),
          fill: props.fill || '#000000',
          draggable: true,
        };
      }
      return null;
    }).filter(Boolean);
  };

  const handleOpenLabel = (label) => {
    const tryOpen = async () => {
      try {
        const name = label?.name || label; // permitir pasar directamente el string nombre
        const url = `${BASE_URL}/GetLabelByName?templateName=${encodeURIComponent(name)}`;
        const res = await fetch(url, { method: 'GET', headers: { accept: '*/*' } });
        if (!res.ok) throw new Error(await res.text());
        const detail = await res.json();

        const widthMm = Number(detail?.widthMm || 100);
        const heightMm = Number(detail?.heightMm || 50);

        let nextElements = [];
        // 1) intentar rawJson si viene con elementos
        let rawObj = null;
        try { rawObj = detail?.rawJson ? JSON.parse(detail.rawJson) : null; } catch { rawObj = null; }
        if (rawObj && Array.isArray(rawObj.elements) && rawObj.elements.length) {
          nextElements = rawObj.elements.map((el, idx) => {
            const t = (el.type || '').toLowerCase();
            const id = `${t || 'el'}-${idx + 1}`;
            const x = mmToPx(Number(el.x || 0));
            const y = mmToPx(Number(el.y || 0));
            if (t === 'text') {
              return {
                id,
                type: 'line',
                text: el.value || '',
                labelVariableName: String(el.labelVariableName || ''),
                x, y,
                width: mmToPx(Number(el.width || el.widthMm || 0)),
                height: mmToPx(Number(el.height || el.heightMm || Math.max(1, (el.fontSize || 22) * 1.2 / dpi))),
                rotation: el.rotation || 0,
                fontSize: Number(el.fontSize || 22),
                fontFamily: el.fontFamily || 'Arial',
                fontStyle: el.fontStyle || 'normal',
                align: el.align || 'left',
                wrap: !!el.wrap,
                inverse: !!el.inverse,
                bgPadding: Number(el.bgPadding || 0),
                draggable: true,
              };
            }
            if (t === 'barcode') {
              const isQR = (el.format || '').toUpperCase() === 'QR';
              let wpx = mmToPx(Number(el.width || el.widthMm || (isQR ? 30 : 30)));
              let hpx = mmToPx(Number(el.height || el.heightMm || (isQR ? 30 : 20)));
              if (isQR) { const s = Math.max(wpx, hpx); wpx = s; hpx = s; }
              return {
                id,
                type: 'barcode',
                x, y,
                width: Math.max(10, wpx),
                height: Math.max(10, hpx),
                rotation: el.rotation || 0,
                value: el.value || '',
                labelVariableName: String(el.labelVariableName || ''),
                format: el.format || 'CODE128',
                barWidth: Number(el.barWidth || 2),
                barHeight: Number(el.barHeight || Math.max(20, hpx - 20)),
                displayValue: el.displayValue !== false,
                fontFamily: el.fontFamily || 'Arial',
                fontSize: Number(el.fontSize || 16),
                draggable: true,
                align: 'center',
              };
            }
            if (t === 'image') {
              return {
                id,
                type: 'image',
                x, y,
                width: mmToPx(Number(el.width || el.widthMm || 20)),
                height: mmToPx(Number(el.height || el.heightMm || 20)),
                rotation: el.rotation || 0,
                src: el.src || '',
                fit: el.fit || 'contain',
                lockAspect: el.lockAspect !== false,
                draggable: true,
              };
            }
            if (t === 'rect') {
              return {
                id,
                type: 'rect',
                x, y,
                width: mmToPx(Number(el.width || el.widthMm || 20)),
                height: mmToPx(Number(el.height || el.heightMm || 10)),
                rotation: el.rotation || 0,
                noFill: !!el.noFill,
                fill: el.fill || '#ffffff',
                stroke: el.stroke || '#000000',
                strokeWidth: Number(el.strokeWidth || 1),
                cornerRadius: Number(el.cornerRadius || 0),
                draggable: true,
              };
            }
            if (t === 'line') {
              return {
                id,
                type: 'shape-line',
                x, y,
                width: mmToPx(Number(el.width || el.widthMm || 20)),
                height: mmToPx(Number(el.height || el.heightMm || 2)),
                rotation: el.rotation || 0,
                fill: el.fill || '#000000',
                draggable: true,
              };
            }
            return null;
          }).filter(Boolean);
        } else if (Array.isArray(detail?.elements) && detail.elements.length) {
          nextElements = mapFromApiElements(detail.elements);
        } else {
          // 3) fallback: elementsJson string
          let arr = [];
          try { arr = detail?.elementsJson ? JSON.parse(detail.elementsJson) : []; } catch { arr = []; }
          nextElements = mapFromElementsJson(arr);
        }

        setCanvasSizeMm({ width: widthMm, height: heightMm });
        setElements(nextElements);
        setCurrentLabelId(detail.id || null);
        setCurrentLabelMeta({
          name: detail.name,
          dpi: detail.dpi || DEFAULT_PRINTER_DPI,
          units: detail.units || 'mm',
          widthMm,
          heightMm,
          createdAt: detail.createdAt,
          updatedAt: detail.updatedAt,
          description: detail.description || '',
          createdByUserId: detail.createdByUserId || '00000000-0000-0000-0000-000000000000',
        });
        setCurrentLabelVariables(Array.isArray(detail.variables) ? detail.variables : []);
        setCurrentLabelAssets(Array.isArray(detail.assets) ? detail.assets : []);
        setSelectedIds([]);
        setActiveTool(null);
        setDeleteButtonPos(null);
        setFrontId(null);
        if (transformerRef.current) transformerRef.current.nodes([]);
        setIsOpenLabelsOpen(false);
      } catch {
        setLabelsError('No se pudo abrir la etiqueta seleccionada.');
      }
    };
    return tryOpen();
  };

  const renderRulersSVG = () => {
    const totalMmX = Math.ceil(canvasWidth / dpi);
    const totalMmY = Math.ceil(canvasHeight / dpi);

    // avoid too many DOM nodes for extremely large canvases
    const minorStepX = totalMmX > 1500 ? 2 : 1;
    const minorStepY = totalMmY > 1500 ? 2 : 1;

    const topTicks = [];
    for (let i = 0; i <= totalMmX; i += minorStepX) {
      const x = mmToPx(i);
      const isMajor = i % 10 === 0;
      const h = isMajor ? 14 : 8;
      topTicks.push(
        <g key={`tx-${i}`}>
          <line x1={x} y1={28 - h} x2={x} y2={28} stroke="#333" strokeWidth={1} />
          {isMajor && <text x={x + 2} y={10} fontSize={10} fill="#333">{i}</text>}
        </g>
      );
    }

    const leftTicks = [];
    for (let i = 0; i <= totalMmY; i += minorStepY) {
      const y = mmToPx(i);
      const isMajor = i % 10 === 0;
      const w = isMajor ? 14 : 8;
      leftTicks.push(
        <g key={`ly-${i}`}>
          <line x1={0} y1={y} x2={w} y2={y} stroke="#333" strokeWidth={1} />
          {isMajor && <text x={18} y={y + 4} fontSize={10} fill="#333">{i}</text>}
        </g>
      );
    }

    // ruler sizes
    const rulerTopHeight = 28;
    const rulerLeftWidth = 44;

  // vertical offset is 0 because we reserve space in CSS for properties area
  const EXTRA_TOP = 0;

    // use a precomputed stable layout if available; otherwise compute fallback
    const defaultStageLeft = 16;
    const defaultStageTop = 8;
    const stageLeft = stageLayout?.stageLeft ?? defaultStageLeft;
    const stageTop = stageLayout?.stageTop ?? defaultStageTop;
    const stageShift = stageLayout?.stageShift ?? Math.max(0, rulerLeftWidth - stageLeft);
    const adjustedLeft = stageLeft + stageShift;

    return (
      <>
        {/* top ruler positioned above the stage left/top */}
        <svg
          className="ruler-svg-top"
          width={canvasWidth}
          height={rulerTopHeight}
          style={{ left: `${adjustedLeft}px`, top: `${stageTop - rulerTopHeight + EXTRA_TOP}px` }}
        >
          {topTicks}
        </svg>

        {/* left ruler positioned to the left of the stage */}
        <svg
          className="ruler-svg-left"
          width={rulerLeftWidth}
          height={canvasHeight}
          style={{ left: `${adjustedLeft - rulerLeftWidth}px`, top: `${stageTop + EXTRA_TOP}px` }}
        >
          {leftTicks}
        </svg>
      </>
    );
  };

  // compute stage shift using wrapper padding for stability
  const computeStageShift = () => {
    const rulerLeftWidth = 44;
    if (stageLayout) return stageLayout.stageShift;
    let stageLeft = 16; // default padding-left from CSS
    if (wrapperRef.current) {
      try {
        const style = window.getComputedStyle(wrapperRef.current);
        stageLeft = Math.round(parseFloat(style.paddingLeft) || 16);
      } catch {
        // ignore
      }
    }
    return Math.max(0, rulerLeftWidth - stageLeft);
  };

  // compute bounding box of selected nodes (stage coordinates)
  const computeSelectedBBox = () => {
    if (!stageRef.current || selectedIds.length < 2) return null;
    const stage = stageRef.current;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    selectedIds.forEach((id) => {
      const node = layerRef.current?.findOne(`#${id}`);
      if (!node) return;
      const rect = node.getClientRect({ relativeTo: stage });
      minX = Math.min(minX, rect.x);
      minY = Math.min(minY, rect.y);
      maxX = Math.max(maxX, rect.x + rect.width);
      maxY = Math.max(maxY, rect.y + rect.height);
    });
    if (!isFinite(minX) || !isFinite(minY) || !isFinite(maxX) || !isFinite(maxY)) return null;
    return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
  };

  const startGroupDrag = () => {
    if (!stageRef.current || selectedIds.length < 2) return;
    const pointer = stageRef.current.getPointerPosition();
    if (!pointer) return;
    // push a snapshot once before moving
    pushHistory(elements);
    isLiveDragging.current = true;
  isGroupDraggingRef.current = true;
  groupDragStartRef.current = { x: pointer.x, y: pointer.y };
  groupBBoxStartRef.current = computeSelectedBBox();
    const init = {};
    elements.forEach((el) => {
      if (selectedIds.includes(el.id)) init[el.id] = { x: el.x, y: el.y };
    });
    groupInitialPositionsRef.current = init;
    // visual hint
    const container = stageRef.current?.container();
    if (container) container.style.cursor = 'grabbing';
  };

  const updateGroupDrag = () => {
    if (!stageRef.current || !isGroupDraggingRef.current) return;
    const pointer = stageRef.current.getPointerPosition();
    if (!pointer || !groupDragStartRef.current || !groupInitialPositionsRef.current) return;
    let dx = pointer.x - groupDragStartRef.current.x;
    let dy = pointer.y - groupDragStartRef.current.y;
    const bbox = groupBBoxStartRef.current;
    if (bbox) {
      const dxMin = SAFE_MARGIN - bbox.x;
      const dxMax = (canvasWidth - SAFE_MARGIN) - (bbox.x + bbox.width);
      const dyMin = SAFE_MARGIN - bbox.y;
      const dyMax = (canvasHeight - SAFE_MARGIN) - (bbox.y + bbox.height);
      dx = Math.max(dxMin, Math.min(dx, dxMax));
      dy = Math.max(dyMin, Math.min(dy, dyMax));
    }
    const init = groupInitialPositionsRef.current;
    setElementsWithHistory((prev) => prev.map((el) => {
      if (!selectedIds.includes(el.id)) return el;
      const base = init[el.id] || { x: el.x, y: el.y };
      return { ...el, x: Math.round(base.x + dx), y: Math.round(base.y + dy) };
    }));
  };

  const endGroupDrag = () => {
    isGroupDraggingRef.current = false;
    isLiveDragging.current = false;
  groupDragStartRef.current = null;
  groupInitialPositionsRef.current = null;
  groupBBoxStartRef.current = null;
    const container = stageRef.current?.container();
    if (container) container.style.cursor = 'default';
  };

  // compute and lock the initial stage layout once (after mount) so the
  // position that appears after interacting (adding first element) becomes
  // the initial fixed position. We run it after a microtask to ensure CSS
  // is applied and wrapperRef is available.
  useEffect(() => {
    const computeAndSet = () => {
      const rulerLeftWidth = 44;
      let stageLeft = 16;
      let stageTop = 8;
      if (wrapperRef.current) {
        try {
          const style = window.getComputedStyle(wrapperRef.current);
          stageLeft = Math.round(parseFloat(style.paddingLeft) || 16);
          stageTop = Math.round(parseFloat(style.paddingTop) || 8);
        } catch {
          // ignore
        }
      }
      const stageShift = Math.max(0, rulerLeftWidth - stageLeft);
      setStageLayout({ stageLeft, stageTop, stageShift });
    };

    // schedule after paint
    const t = setTimeout(computeAndSet, 0);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="canvas-container">
      {/* Barra superior del área principal: pestañas + acciones */}
      <div className="main-topbar" role="navigation" aria-label="Secciones">
        <div className="main-left">
          <button
            type="button"
            className="main-secondary-btn"
            onClick={() => {
              // inicializar inputs con tamaño actual
              setPageWidthInput(canvasSizeMm.width);
              setPageHeightInput(canvasSizeMm.height);
              setIsPageConfigOpen(true);
            }}
          >
            Configurar Página
          </button>
        </div>

        <div className="main-actions">
          <button
            type="button"
            className="main-action-btn"
            onClick={() => {
              setLabelsError("");
              setIsOpenLabelsOpen(true);
              fetchLabels();
            }}
          >
            Abrir etiqueta
          </button>
          <button
            type="button"
            className="main-action-btn"
            onClick={() => {
              setSaveName("");
              setSaveError("");
              // si hay etiqueta abierta, precargar nombre y bloquear edición
              setSaveName(currentLabelMeta?.name || "");
              setIsSaveOpen(true);
            }}
          >
            Guardar etiqueta
          </button>
        </div>
      </div>

      {/* Barra superior con botones principales (horizontal) */}
      <div className="top-toolbar">
        <div className="toolbar-buttons">
          <button
            onClick={() => {
              addTextElement("line");
              setActiveTool("text");
            }}
          >
            Agregar línea
          </button>
          <button
            onClick={() => {
              addTextElement("paragraph");
              setActiveTool("text");
            }}
          >
            Agregar párrafo
          </button>
          <button
            onClick={() => {
              addBarcodeElement();
              setActiveTool("barcode");
            }}
          >
            Agregar código de barras
          </button>
          <button
            onClick={() => {
              addImageElement();
              setActiveTool("image");
            }}
          >
            Agregar imagen
          </button>
          <button
            onClick={() => {
              addRectElement();
              setActiveTool("rect");
            }}
          >
            Agregar rectángulo
          </button>
          <button
            onClick={() => {
              addLineElement();
              setActiveTool("shape-line");
            }}
          >
            Agregar línea (forma)
          </button>
        </div>
      </div>

      {/* Barra de controles dinámica — horizontal y encima del canvas */}
      <div className="top-controls" role="toolbar" aria-label="Controles del elemento">
        {/* Mostrar nombre de etiqueta abierta */}
        {currentLabelMeta?.name && (
          <div style={{ marginRight: 12, fontSize: 12, color: '#444' }}>
            Etiqueta abierta: <strong>{currentLabelMeta.name}</strong>
          </div>
        )}
        {controlsType === "text" && (
          <div className="controls-row">
            <label style={{ marginRight: 8 }}>
              Campo
              <select
                style={{ marginLeft: 6 }}
                value={String(selectedEl?.labelVariableName || '').trim().toUpperCase()}
                onChange={(e) => updateSelected({ labelVariableName: String(e.target.value || '').trim().toUpperCase() })}
              >
                {BASE_TEXT_FIELD_BINDINGS.concat(productCustomFieldOptions).map((opt) => (
                  <option key={opt.value || "fixed"} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>

            <select
              onChange={(e) => updateSelected({ fontFamily: e.target.value })}
              value={(selectedEl && selectedEl.fontFamily) || ""}
            >
              <option value="">Font</option>
              <option value="Arial">Arial</option>
              <option value="Verdana">Verdana</option>
              <option value="Georgia">Georgia</option>
              <option value="Times New Roman">Times New Roman</option>
            </select>

            <button onClick={() => handleFontStyleToggle("bold")}>B</button>
            <button onClick={() => handleFontStyleToggle("italic")}>I</button>

            <button onClick={() => handleAlign("left")}>Izquierda</button>
            <button onClick={() => handleAlign("center")}>Centro</button>
            <button onClick={() => handleAlign("right")}>Derecha</button>

            <button onClick={() => updateSelected((prev) => ({ fontSize: (prev?.fontSize || 12) + 2 }))}>A+</button>
            <button onClick={() => updateSelected((prev) => ({ fontSize: Math.max(6, (prev?.fontSize || 12) - 2) }))}>A-</button>

            <label style={{ marginLeft: 8 }}>
              <input
                type="checkbox"
                checked={!!(selectedEl && selectedEl.inverse)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  updateSelected((prev) => {
                    if (!checked) return { inverse: false };
                    const pad = Math.max(0, Number(prev?.bgPadding || 0));
                    const minX = SAFE_MARGIN + pad;
                    const maxX = (canvasWidth - SAFE_MARGIN) - ((prev?.width || 0) + pad);
                    const minY = SAFE_MARGIN + pad;
                    const maxY = (canvasHeight - SAFE_MARGIN) - ((prev?.height || 0) + pad);
                    const nx = Math.max(minX, Math.min(prev?.x ?? 0, maxX));
                    const ny = Math.max(minY, Math.min(prev?.y ?? 0, maxY));
                    return { inverse: true, x: nx, y: ny };
                  });
                }}
              />{" "}
              Inverso
            </label>

            <label style={{ marginLeft: 8 }}>
              Padding fondo (px)
              <input
                type="number"
                min={0}
                value={(selectedEl && (selectedEl.bgPadding ?? 0)) || 0}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value || 0));
                  updateSelected((prev) => {
                    if (!prev) return { bgPadding: val };
                    if (!prev.inverse) return { bgPadding: val };
                    const pad = val;
                    const minX = SAFE_MARGIN + pad;
                    const maxX = (canvasWidth - SAFE_MARGIN) - ((prev.width || 0) + pad);
                    const minY = SAFE_MARGIN + pad;
                    const maxY = (canvasHeight - SAFE_MARGIN) - ((prev.height || 0) + pad);
                    const nx = Math.max(minX, Math.min(prev.x, maxX));
                    const ny = Math.max(minY, Math.min(prev.y, maxY));
                    return { bgPadding: val, x: nx, y: ny };
                  });
                }}
                style={{ width: 64, marginLeft: 4 }}
              />
            </label>
          </div>
        )}

        {controlsType === "barcode" && (
          <div className="controls-row">
            <label style={{ marginRight: 8 }}>
              Campo
              <select
                style={{ marginLeft: 6 }}
                value={String(selectedEl?.labelVariableName || '').trim().toUpperCase()}
                onChange={(e) => updateSelected({ labelVariableName: String(e.target.value || '').trim().toUpperCase() })}
              >
                {BASE_BARCODE_FIELD_BINDINGS.concat(productCustomFieldOptions).map((opt) => (
                  <option key={opt.value || "fixed"} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
            <input
              type="text"
              placeholder="Valor del código"
              value={(selectedEl && selectedEl.value) || ""}
              disabled={!!String(selectedEl?.labelVariableName || '').trim()}
              onChange={(e) => updateSelected({ value: String(e.target.value || "").toUpperCase() })}
            />
            {selectedEl?.format !== "QR" && (
              <label>
                <input
                  type="checkbox"
                  checked={!!(selectedEl && selectedEl.displayValue)}
                  onChange={(e) => updateSelected({ displayValue: e.target.checked })}
                /> Mostrar texto
              </label>
            )}
            <select
              value={(selectedEl && selectedEl.format) || "CODE128"}
              onChange={(e) => {
                const fmt = e.target.value;
                if (fmt === "QR") {
                  // clamp a [50, MAX] y cuadrar (MAX depende de orientación)
                  const MAX = canvasHeight > canvasWidth ? canvasHeight : canvasWidth;
                  const raw = Math.max(selectedEl?.width || 0, selectedEl?.height || 0);
                  let side = Math.max(50, Math.min(MAX, raw || 50));
                  // además, limitar por espacio restante desde su posición respetando márgenes
                  const allowW = (canvasWidth - SAFE_MARGIN) - Math.max(SAFE_MARGIN, selectedEl?.x || 0);
                  const allowH = (canvasHeight - SAFE_MARGIN) - Math.max(SAFE_MARGIN, selectedEl?.y || 0);
                  side = Math.min(side, allowW, allowH);
                  updateSelected({ format: fmt, width: side, height: side, displayValue: false });
                } else {
                  updateSelected({ format: fmt });
                }
              }}
            >
              <option value="CODE128">CODE128</option>
              <option value="EAN13">EAN13</option>
              <option value="EAN8">EAN8</option>
              <option value="CODE39">CODE39</option>
              <option value="QR">QR</option>
            </select>
            {selectedEl?.format !== "QR" && (
              <>
                <button onClick={() => updateSelected((prev) => ({ barWidth: Math.max(1, (prev?.barWidth || 2) - 1) }))}>- grosor</button>
                <button onClick={() => updateSelected((prev) => ({ barWidth: (prev?.barWidth || 2) + 1 }))}>+ grosor</button>
                {selectedEl?.displayValue !== false && (
                  <>
                    <button onClick={() => updateSelected((prev) => ({ fontSize: (prev?.fontSize || 16) + 2 }))}>A+</button>
                    <button onClick={() => updateSelected((prev) => ({ fontSize: Math.max(6, (prev?.fontSize || 16) - 2) }))}>A-</button>
                    <button onClick={() => handleFontStyleToggle("bold")} title="Negrita">B</button>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {controlsType === "image" && (
          <div className="controls-row">
            <input
              type="text"
              placeholder="URL o DataURL de la imagen"
              value={(selectedEl && selectedEl.src) || ""}
              readOnly
            />
            <input
              ref={imageFileInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => updateSelected({ src: reader.result });
                reader.readAsDataURL(file);
                e.target.value = "";
              }}
            />
            <button type="button" onClick={() => imageFileInputRef.current?.click()}>
              Buscar Imagen
            </button>
            <select value={(selectedEl && selectedEl.fit) || "contain"} onChange={(e) => updateSelected({ fit: e.target.value })}>
              <option value="contain">contain</option>
              <option value="cover">cover</option>
              <option value="stretch">stretch</option>
            </select>
            <label>
              <input
                type="checkbox"
                checked={(selectedEl && selectedEl.lockAspect) !== false}
                onChange={(e) => updateSelected({ lockAspect: e.target.checked })}
              /> Mantener proporción
            </label>
          </div>
        )}

        {controlsType === "shape-line" && (
          <div className="controls-row">
            <label>
              Borde
              <input
                type="number"
                min={1}
                value={(selectedEl && (selectedEl.height || 1)) || 1}
                onChange={(e) => updateSelected({ height: Math.max(1, Number(e.target.value || 1)) })}
              />
            </label>
            <label>
              Rotación (°)
              <input
                type="number"
                step={1}
                value={(selectedEl && (selectedEl.rotation || 0)) || 0}
                onChange={(e) => updateSelected({ rotation: Number(e.target.value || 0) })}
              />
            </label>
          </div>
        )}

        {controlsType === "rect" && (
          <div className="controls-row">
            <label>
              Ancho
              <input
                type="number"
                min={1}
                value={(selectedEl && selectedEl.width) || 50}
                onChange={(e) => updateSelected({ width: Math.max(1, Number(e.target.value || 1)) })}
              />
            </label>
            <label>
              Alto
              <input
                type="number"
                min={1}
                value={(selectedEl && selectedEl.height) || 20}
                onChange={(e) => updateSelected({ height: Math.max(1, Number(e.target.value || 1)) })}
              />
            </label>
            <label>
              Borde
              <input
                type="number"
                min={0}
                value={(selectedEl && selectedEl.strokeWidth) || 1}
                onChange={(e) => updateSelected({ strokeWidth: Math.max(0, Number(e.target.value || 0)) })}
              />
            </label>
            <label>
              Radio
              <input
                type="number"
                min={0}
                value={(selectedEl && selectedEl.cornerRadius) || 0}
                onChange={(e) => updateSelected({ cornerRadius: Math.max(0, Number(e.target.value || 0)) })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!(selectedEl && selectedEl.noFill)}
                onChange={(e) => updateSelected({ noFill: e.target.checked })}
              /> Sin relleno
            </label>
          </div>
        )}
      </div>

      {/* Modal simple para configurar página */}
      {isPageConfigOpen && (
        <div className="page-config-overlay">
          <div className="page-config-dialog">
            <h3>Configurar Página</h3>
            <div className="page-config-row">
              <label className="page-config-label">
                Ancho (mm)
                <input
                  className="page-config-input"
                  type="number"
                  min={1}
                  value={pageWidthInput}
                  onChange={(e) => setPageWidthInput(Number(e.target.value || 0))}
                />
              </label>
              <label className="page-config-label">
                Alto (mm)
                <input
                  className="page-config-input"
                  type="number"
                  min={1}
                  value={pageHeightInput}
                  onChange={(e) => setPageHeightInput(Number(e.target.value || 0))}
                />
              </label>
            </div>
            <div className="page-config-actions">
              <button
                onClick={() => {
                  // cancelar
                  setIsPageConfigOpen(false);
                }}
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  // guardar: actualizar tamaño del canvas en mm
                  const w = Math.max(1, Number(pageWidthInput) || defaultWidthMm);
                  const h = Math.max(1, Number(pageHeightInput) || defaultHeightMm);
                  setCanvasSizeMm({ width: w, height: h });
                  setIsPageConfigOpen(false);
                }}
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para guardar etiqueta */}
      {isSaveOpen && (
        <div className="page-config-overlay">
          <div className="page-config-dialog">
            <h3>{currentLabelId ? 'Actualizar etiqueta' : 'Guardar etiqueta'}</h3>
            <div className="page-config-row" style={{ flexDirection: 'column', gap: 8 }}>
              <label className="page-config-label" style={{ width: '100%' }}>
                Nombre de la etiqueta
                <input
                  className="page-config-input"
                  type="text"
                  value={currentLabelId ? (currentLabelMeta?.name || '') : saveName}
                  onChange={(e) => !currentLabelId && setSaveName(String(e.target.value || "").toUpperCase())}
                  placeholder="Ej. Etiqueta Pollo Congelado"
                  disabled={!!currentLabelId}
                />
              </label>
              {saveError && (
                <div style={{ color: '#b00020', fontSize: 12 }}>{saveError}</div>
              )}
            </div>
            <div className="page-config-actions">
              <button disabled={isSaving} onClick={() => setIsSaveOpen(false)}>Cancelar</button>
              {!currentLabelId && (
                <button disabled={isSaving} onClick={handleSave}>{isSaving ? 'Guardando…' : 'Guardar'}</button>
              )}
              {currentLabelId && (
                <button disabled={isSaving} onClick={() => handleUpdateLabelTemplate()}>{isSaving ? 'Actualizando…' : 'Actualizar'}</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal para abrir etiqueta */}
      {isOpenLabelsOpen && (
        <div className="page-config-overlay">
          <div className="page-config-dialog">
            <h3>Abrir etiqueta</h3>
            <div className="page-config-row" style={{ flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button onClick={() => fetchLabels()}>Refrescar</button>
                {isLoadingLabels && <span>Cargando…</span>}
                {labelsError && <span style={{ color: '#b00020', fontSize: 12 }}>{labelsError}</span>}
              </div>
              <div style={{ maxHeight: 280, overflow: 'auto', width: '100%', border: '1px solid #ddd', borderRadius: 4, padding: 8 }}>
                {(!labelsList || labelsList.length === 0) && !isLoadingLabels ? (
                  <div style={{ color: '#555' }}>No hay etiquetas.</div>
                ) : (
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {labelsList.map((lbl) => (
                      <li key={lbl.name}>
                        <button
                          style={{ width: '100%', textAlign: 'left' }}
                          onClick={() => handleOpenLabel(lbl.name)}
                          title={lbl.description || ''}
                        >
                          {lbl.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <div className="page-config-actions">
              <button onClick={() => setIsOpenLabelsOpen(false)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {/* Area del canvas - no se modifica la lógica interna */}
      <div className="canvas-stage-wrapper" ref={wrapperRef}>
        {renderRulersSVG()}
        <Stage
          ref={stageRef}
          width={canvasWidth}
          height={canvasHeight}
          className="stage-border"
          style={{ marginLeft: `${computeStageShift()}px` }}
          onMouseDown={(e) => {
            const stage = stageRef.current;
            if (!stage) return;

            const pointer = stage.getPointerPosition();
            if (!pointer) return;

            // use Konva to get all shapes under pointer (topmost first)
            const shapes = stage.getAllIntersections(pointer) || [];

            // si el click ocurrió sobre el Transformer (incluyendo el handle de rotación),
            // no limpiamos la selección ni iniciamos marquee; dejamos que el Transformer maneje el evento
            const isInTransformer = shapes.some((node) => {
              let cur = node;
              while (cur) {
                if (cur.getClassName && cur.getClassName() === 'Transformer') return true;
                cur = cur.getParent ? cur.getParent() : null;
              }
              return false;
            });
            if (isInTransformer) return;

            // helper to resolve an element id from a node by walking up to an ancestor with id
            const resolveNodeId = (node) => {
              let cur = node;
              while (cur) {
                if (cur.attrs && cur.attrs.id) return cur.attrs.id;
                cur = cur.getParent ? cur.getParent() : null;
              }
              return null;
            };

            // if clicked empty area (no element id under pointer) start marquee selection
            const hasElementHit = shapes.some((n) => !!resolveNodeId(n));
            if (!hasElementHit) {
              isSelectingRef.current = true;
              selectionStartRef.current = { x: pointer.x, y: pointer.y };
              setSelectionRect({ x: pointer.x, y: pointer.y, width: 0, height: 0 });
              // clear current selection visually
              setSelectedIds([]);
              setDeleteButtonPos(null);
              setEditingText(null);
              setFrontId(null);
              setActiveTool(null);
              // limpiar transformer para ocultar recuadro azul
              if (transformerRef.current) transformerRef.current.nodes([]);
              return;
            }

            // if overlay for group-drag is hit, start group dragging
            for (const node of shapes) {
              const id = resolveNodeId(node);
              if (id === 'group-drag-overlay') {
                // start group drag and stop further processing
                startGroupDrag();
                return;
              }
            }

            // map shapes to items with id and area
            const seen = new Set();
            const hits = [];
            for (const node of shapes) {
              const id = resolveNodeId(node);
              if (!id || seen.has(id)) continue;
              seen.add(id);
              // measure using the node with that id (prefer ancestor with id)
              const ownerNode = layerRef.current?.findOne(`#${id}`) || node;
              let area = 1;
              try {
                const rect = ownerNode.getClientRect ? ownerNode.getClientRect({ relativeTo: stage }) : null;
                if (rect && Number.isFinite(rect.width) && Number.isFinite(rect.height)) {
                  area = Math.max(1, rect.width) * Math.max(1, rect.height);
                } else {
                  const w = ownerNode.width ? ownerNode.width() : (ownerNode.attrs?.width || 0);
                  const h = ownerNode.height ? ownerNode.height() : (ownerNode.attrs?.height || 0);
                  area = Math.max(1, w) * Math.max(1, h);
                }
              } catch {
                const w = ownerNode.width ? ownerNode.width() : (ownerNode.attrs?.width || 0);
                const h = ownerNode.height ? ownerNode.height() : (ownerNode.attrs?.height || 0);
                area = Math.max(1, w) * Math.max(1, h);
              }
              hits.push({ id, node: ownerNode, area });
            }

            // pick smallest area to prefer inner elements
            if (hits.length) {
              hits.sort((a, b) => a.area - b.area);
              const topId = hits[0].id;
              const isShift = !!(e.evt && e.evt.shiftKey);
              if (isShift) {
                setSelectedIds((prev) => {
                  const exists = prev.includes(topId);
                  const next = exists ? prev.filter((id) => id !== topId) : [...prev, topId];
                  if (next.length === 0 && transformerRef.current) transformerRef.current.nodes([]);
                  return next;
                });
                setFrontId(topId);
                setDeleteButtonPos(null);
                setActiveTool(null);
              } else {
                handleSelect(topId);
              }
            }
          }}
          onMouseMove={() => {
            // update group drag if active
            if (isGroupDraggingRef.current) {
              updateGroupDrag();
              return;
            }
            if (!isSelectingRef.current) return;
            const stage = stageRef.current;
            if (!stage) return;
            const pointer = stage.getPointerPosition();
            if (!pointer) return;
            const start = selectionStartRef.current;
            const x = Math.min(start.x, pointer.x);
            const y = Math.min(start.y, pointer.y);
            const w = Math.abs(pointer.x - start.x);
            const h = Math.abs(pointer.y - start.y);
            setSelectionRect({ x, y, width: w, height: h });
          }}
          onMouseUp={() => {
            // end group drag if active
            if (isGroupDraggingRef.current) {
              endGroupDrag();
              return;
            }
            if (!isSelectingRef.current) return;
            isSelectingRef.current = false;
            const sel = selectionRect;
            setSelectionRect(null);
            if (!sel) return;

            // find elements fully contained inside sel
            const stage = stageRef.current;
            if (!stage) return;
            const candidates = [];
            elements.forEach((el) => {
              const node = layerRef.current?.findOne(`#${el.id}`);
              if (!node) return;
              // get client rect in stage coords
              const rect = node.getClientRect({ relativeTo: stage });
              // compute intersection area between sel and rect
              const ax1 = rect.x;
              const ay1 = rect.y;
              const ax2 = rect.x + rect.width;
              const ay2 = rect.y + rect.height;
              const bx1 = sel.x;
              const by1 = sel.y;
              const bx2 = sel.x + sel.width;
              const by2 = sel.y + sel.height;
              const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
              const iy = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
              const interArea = ix * iy;
              const elArea = Math.max(1, rect.width) * Math.max(1, rect.height);
              // select if at least 50% of element area is inside selection
              if (interArea >= 0.5 * elArea) {
                candidates.push({ id: el.id, area: elArea });
              }
            });

            if (candidates.length === 0) {
              setSelectedIds([]);
              setActiveTool(null);
              // limpiar transformer para ocultar recuadro azul
              if (transformerRef.current) transformerRef.current.nodes([]);
              return;
            }

            // multi-select: select all candidates meeting threshold
            const ids = candidates.map((c) => c.id);
            setSelectedIds(ids);
            setActiveTool(null);
            setDeleteButtonPos(null);
          }}
        >
          <Layer ref={layerRef}>
            <Rect width={canvasWidth} height={canvasHeight} fill="#fff" />

            {(() => {
              // order elements so frontId (if any) is rendered last
              const ordered = [...elements.filter(e => e.id !== frontId), ...elements.filter(e => e.id === frontId)];
              return ordered.map((el) => {
              if (el.type === "line" || el.type === "paragraph") {
                return (
                  <Group
                    key={el.id}
                    id={el.id}
                    x={el.x}
                    y={el.y}
                    rotation={el.rotation || 0}
                    draggable={el.draggable}
                    dragBoundFunc={(pos) => {
                      const pad = el.inverse ? (el.bgPadding || 0) : 0;
                      const minX = SAFE_MARGIN + pad;
                      const maxX = (canvasWidth - SAFE_MARGIN) - (el.width + pad);
                      const minY = SAFE_MARGIN + pad;
                      const maxY = (canvasHeight - SAFE_MARGIN) - (el.height + pad);
                      return {
                        x: Math.max(minX, Math.min(pos.x, maxX)),
                        y: Math.max(minY, Math.min(pos.y, maxY)),
                      };
                    }}
                    onDragStart={() => handleSelect(el.id)}
                    onClick={() => handleSelect(el.id)}
                    onDragEnd={(e) => {
                      const pad = el.inverse ? (el.bgPadding || 0) : 0;
                      const minX = SAFE_MARGIN + pad;
                      const maxX = (canvasWidth - SAFE_MARGIN) - (el.width + pad);
                      const minY = SAFE_MARGIN + pad;
                      const maxY = (canvasHeight - SAFE_MARGIN) - (el.height + pad);
                      const nx = Math.max(minX, Math.min(e.target.x(), maxX));
                      const ny = Math.max(minY, Math.min(e.target.y(), maxY));
                      setElementsWithHistory((prev) =>
                        prev.map((item) => (item.id === el.id ? { ...item, x: nx, y: ny } : item))
                      );
                      const rect = e.target.getClientRect({ relativeTo: stageRef.current });
                      const stageBox = stageRef.current.container().getBoundingClientRect();
                      setDeleteButtonPos({
                        top: stageBox.top + rect.y - 10,
                        left: stageBox.left + rect.x + rect.width + 10,
                      });
                    }}
                    onTransformEnd={(e) => {
                      const node = e.target;
                      // calcular nuevos tamaños usando el scale aplicado al grupo
                      const scaleX = node.scaleX();
                      const scaleY = node.scaleY();
                      const newRot = node.rotation();
                      node.scaleX(1);
                      node.scaleY(1);
                      let w = Math.max(1, Math.round((el.width || 1) * scaleX));
                      let h = Math.max(1, Math.round((el.height || 1) * scaleY));
                      // clamp al área segura considerando padding del fondo si aplica
                      const pad = el.inverse ? (el.bgPadding || 0) : 0;
                      const leftmost = node.x() - pad;
                      const topmost = node.y() - pad;
                      const totalMaxW = (canvasWidth - SAFE_MARGIN) - leftmost; // incluye padding a la derecha
                      const totalMaxH = (canvasHeight - SAFE_MARGIN) - topmost; // incluye padding abajo
                      w = Math.min(w, totalMaxW - pad * 2);
                      h = Math.min(h, totalMaxH - pad * 2);
                      const snappedRot = Math.round((newRot || 0) / 15) * 15;
                      setElementsWithHistory((prev) =>
                        prev.map((item) => (item.id === el.id ? { ...item, width: w, height: h, rotation: snappedRot } : item))
                      );
                      const rect = node.getClientRect({ relativeTo: stageRef.current });
                      const stageBox = stageRef.current.container().getBoundingClientRect();
                      setDeleteButtonPos({
                        top: stageBox.top + rect.y - 10,
                        left: stageBox.left + rect.x + rect.width + 10,
                      });
                    }}
                  >
                    {el.inverse && (
                      <Rect
                        x={0}
                        y={0}
                        width={el.width + (el.bgPadding || 0) * 2}
                        height={el.height + (el.bgPadding || 0) * 2}
                        offsetX={(el.bgPadding || 0)}
                        offsetY={(el.bgPadding || 0)}
                        fill="#000000"
                        listening={false}
                      />
                    )}
                    <Text
                      text={String(el.labelVariableName || '').trim() ? `{{${String(el.labelVariableName).trim().toUpperCase()}}}` : el.text}
                      x={0}
                      y={0}
                      width={el.width}
                      height={el.height}
                      fontSize={el.fontSize}
                      fontFamily={el.fontFamily}
                      fontStyle={el.fontStyle}
                      align={el.align}
                      wrap={el.wrap ? "word" : "none"}
                      ellipsis={!el.wrap}
                      fill={el.inverse ? "#ffffff" : "#000000"}
                      onDblClick={(e) => {
                        if (String(el.labelVariableName || '').trim()) return;
                        const absPos = e.target.getAbsolutePosition();
                        setEditingText({ id: el.id, x: absPos.x, y: absPos.y, text: el.text });
                      }}
                      listening={true}
                    />
                  </Group>
                );
              }

              if (el.type === "barcode") {
                return (
                  <BarcodeElement
                    key={el.id}
                    item={el}
                    canvasWidth={canvasWidth}
                    canvasHeight={canvasHeight}
                    safeMargin={SAFE_MARGIN}
                    onSelect={() => handleSelect(el.id)}
                    onChange={(partial) => {
                      setElementsWithHistory((prev) =>
                        prev.map((it) => (it.id === el.id ? { ...it, ...partial } : it))
                      );
                    }}
                    onDragEndPos={(absX, absY, nodeW) => {
                      const stageBox = stageRef.current.container().getBoundingClientRect();
                      setDeleteButtonPos({
                        top: stageBox.top + absY - 10,
                        left: stageBox.left + absX + nodeW + 10,
                      });
                    }}
                  />
                );
              }

              if (el.type === "image") {
                return (
                  <ImageElement
                    key={el.id}
                    item={el}
                    canvasWidth={canvasWidth}
                    canvasHeight={canvasHeight}
                    safeMargin={SAFE_MARGIN}
                    onSelect={() => handleSelect(el.id)}
                    onChange={(partial) => {
                      setElementsWithHistory((prev) =>
                        prev.map((it) => (it.id === el.id ? { ...it, ...partial } : it))
                      );
                    }}
                    onDragEndPos={(absX, absY, nodeW) => {
                      const stageBox = stageRef.current.container().getBoundingClientRect();
                      setDeleteButtonPos({
                        top: stageBox.top + absY - 10,
                        left: stageBox.left + absX + nodeW + 10,
                      });
                    }}
                  />
                );
              }

              if (el.type === "shape-line") {
                return (
                  <Rect
                    key={el.id}
                    id={el.id}
                    x={el.x}
                    y={el.y}
                    width={el.width}
                      height={el.height}
                      fill={el.fill || '#000'}
                      rotation={el.rotation || 0}
                    draggable={el.draggable}
                    dragBoundFunc={(pos) => {
                      const maxX = (canvasWidth - SAFE_MARGIN) - el.width;
                      const maxY = (canvasHeight - SAFE_MARGIN) - el.height;
                      return {
                        x: Math.max(SAFE_MARGIN, Math.min(pos.x, maxX)),
                        y: Math.max(SAFE_MARGIN, Math.min(pos.y, maxY)),
                      };
                    }}
                    onClick={() => handleSelect(el.id)}
                    onDragEnd={(e) => {
                      const nx = Math.max(SAFE_MARGIN, Math.min(e.target.x(), (canvasWidth - SAFE_MARGIN) - el.width));
                      const ny = Math.max(SAFE_MARGIN, Math.min(e.target.y(), (canvasHeight - SAFE_MARGIN) - el.height));
                      setElementsWithHistory((prev) =>
                        prev.map((item) => (item.id === el.id ? { ...item, x: nx, y: ny } : item))
                      );
                      const abs = e.target.getAbsolutePosition();
                      const stageBox = stageRef.current.container().getBoundingClientRect();
                      setDeleteButtonPos({
                        top: stageBox.top + abs.y - 10,
                        left: stageBox.left + abs.x + e.target.width() + 10,
                      });
                    }}
                    onTransformEnd={(e) => {
                      const node = e.target;
                      const newW = node.width() * node.scaleX();
                      const newH = node.height() * node.scaleY();
                      const newRot = node.rotation();
                      node.scaleX(1);
                      node.scaleY(1);
                      let w = Math.max(1, Math.round(newW));
                      let h = Math.max(1, Math.round(newH));
                      w = Math.min(w, (canvasWidth - SAFE_MARGIN) - el.x);
                      h = Math.min(h, (canvasHeight - SAFE_MARGIN) - el.y);
                      const snappedRot = Math.round((newRot || 0) / 15) * 15;
                      setElementsWithHistory((prev) => prev.map((it) => (it.id === el.id ? { ...it, width: w, height: h, rotation: snappedRot } : it)));
                    }}
                  />
                );
              }

              if (el.type === "rect") {
                return (
                  <RectElement
                    key={el.id}
                    item={el}
                    canvasWidth={canvasWidth}
                    canvasHeight={canvasHeight}
                    safeMargin={SAFE_MARGIN}
                    onSelect={() => handleSelect(el.id)}
                    onChange={(partial) => {
                      setElementsWithHistory((prev) =>
                        prev.map((it) => (it.id === el.id ? { ...it, ...partial } : it))
                      );
                    }}
                    onDragEndPos={(absX, absY, nodeW) => {
                      const stageBox = stageRef.current.container().getBoundingClientRect();
                      setDeleteButtonPos({
                        top: stageBox.top + absY - 10,
                        left: stageBox.left + absX + nodeW + 10,
                      });
                    }}
                  />
                );
              }

              return null;
              });
            })()}

            {/* marquee selection rectangle (purple translucent) */}
            {selectionRect && (
              <Rect
                x={selectionRect.x}
                y={selectionRect.y}
                width={selectionRect.width}
                height={selectionRect.height}
                fill="rgba(128,0,128,0.12)"
                stroke="#800080"
                dash={[4, 4]}
                listening={false}
              />
            )}

            {/* group drag overlay for multi-selection (transparent but clickable), under Transformer */}
            {selectedIds.length > 1 && (() => {
              const bbox = computeSelectedBBox();
              if (!bbox) return null;
              return (
                <Rect
                  id="group-drag-overlay"
                  x={bbox.x}
                  y={bbox.y}
                  width={bbox.width}
                  height={bbox.height}
                  fill="rgba(0,0,0,0.01)"
                  listening={true}
                  onMouseDown={(e) => {
                    e.cancelBubble = true;
                    startGroupDrag();
                  }}
                  onMouseEnter={() => {
                    const c = stageRef.current?.container();
                    if (c) c.style.cursor = 'move';
                  }}
                  onMouseLeave={() => {
                    const c = stageRef.current?.container();
                    if (c) c.style.cursor = 'default';
                  }}
                />
              );
            })()}

            <Transformer ref={transformerRef} rotationSnaps={ROTATION_SNAP_ANGLES} />
          </Layer>
        </Stage>

        {editingText && (
          <textarea
            className="text-editor"
            value={editingText.text}
            autoFocus
            onChange={(e) => setEditingText({ ...editingText, text: String(e.target.value || "").toUpperCase() })}
            onBlur={() => {
              setElementsWithHistory((prev) =>
                prev.map((el) => (el.id === editingText.id ? { ...el, text: editingText.text } : el))
              );
              setEditingText(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setElementsWithHistory((prev) =>
                  prev.map((el) => (el.id === editingText.id ? { ...el, text: editingText.text } : el))
                );
                setEditingText(null);
              }
            }}
            style={{
              top: stageRef.current.container().getBoundingClientRect().top + editingText.y,
              left: stageRef.current.container().getBoundingClientRect().left + editingText.x,
            }}
          />
        )}

        {deleteButtonPos && selectedIds.length === 1 && (
          <button
            className="delete-button"
            style={{ top: `${deleteButtonPos.top}px`, left: `${deleteButtonPos.left}px` }}
            onClick={() => {
              const toDelete = new Set(selectedIds);
              setElementsWithHistory((prev) => prev.filter((el) => !toDelete.has(el.id)));
              setSelectedIds([]);
              setDeleteButtonPos(null);
              setEditingText(null);
              setFrontId(null);
              setActiveTool(null);
              if (transformerRef.current) transformerRef.current.nodes([]);
            }}
            title="Eliminar"
          >
            ✖
          </button>
        )}
      </div>
    </div>
  );
}
