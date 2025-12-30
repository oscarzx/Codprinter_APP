import JsBarcode from "jsbarcode";
import QRCode from "qrcode";

function clampInt(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function mmToDots(mm, dpi) {
  const dotsPerMm = (Number(dpi) || 203) / 25.4;
  return Math.max(0, Math.round((Number(mm) || 0) * dotsPerMm));
}

function degToOrientation(deg) {
  const d = ((Number(deg) || 0) % 360 + 360) % 360;
  const candidates = [0, 90, 180, 270];
  let best = 0;
  let bestDist = Infinity;
  for (const c of candidates) {
    const dist = Math.min(Math.abs(d - c), 360 - Math.abs(d - c));
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  // ZPL orientations: N=0, R=90, I=180, B=270
  if (best === 90) return "R";
  if (best === 180) return "I";
  if (best === 270) return "B";
  return "N";
}

function alignToJustification(align) {
  const a = String(align || "").toLowerCase();
  if (a === "center") return "C";
  if (a === "right") return "R";
  if (a === "justify") return "J";
  return "L";
}

function toUtf8Bytes(str) {
  try {
    return new TextEncoder().encode(String(str ?? ""));
  } catch {
    // Fallback: best-effort ASCII
    const s = String(str ?? "");
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  }
}

function byteToHex2(b) {
  return b.toString(16).toUpperCase().padStart(2, "0");
}

function zplEncodeFieldData(value) {
  // Uses ^CI28 (UTF-8) + ^FH_ for hex escape sequences.
  // We emit ASCII bytes as-is except reserved bytes and non-printables.
  const bytes = toUtf8Bytes(value);
  let out = "";
  for (const b of bytes) {
    const ch = String.fromCharCode(b);
    const isPrintableAscii = b >= 32 && b <= 126;
    const isReserved = ch === "^" || ch === "~" || ch === "\\" || ch === "_";
    if (isPrintableAscii && !isReserved) {
      out += ch;
    } else {
      out += "_" + byteToHex2(b);
    }
  }
  return out;
}

function splitLinesForWidth(ctx, text, maxWidth) {
  const raw = String(text ?? "");
  if (!raw) return [""];

  const hardLines = raw.split(/\r\n|\r|\n/);
  const out = [];

  for (const hl of hardLines) {
    const line = String(hl ?? "");
    if (!maxWidth || maxWidth <= 0) {
      out.push(line);
      continue;
    }

    const words = line.split(/(\s+)/);
    let cur = "";
    for (const w of words) {
      const next = cur + w;
      if (!cur) {
        cur = w;
        continue;
      }
      if (ctx.measureText(next).width <= maxWidth) {
        cur = next;
      } else {
        out.push(cur);
        cur = w.trimStart();
      }
    }
    out.push(cur);
  }

  return out.length ? out : [""];
}

function renderTextToDataUrl({
  text,
  widthPx,
  heightPx,
  fontFamily,
  fontSizePx,
  fontStyle,
  align,
  inverse,
  bgPaddingPx,
  wrap,
}) {
  const w = clampInt(widthPx, 1, 4096);
  const h = clampInt(heightPx, 1, 4096);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo preparar canvas texto");

  const pad = Math.max(0, Math.round(Number(bgPaddingPx) || 0));
  const family = String(fontFamily || "Arial");
  const styleStr = String(fontStyle || "normal").toLowerCase();
  const isBold = styleStr.includes("bold");
  const isItalic = styleStr.includes("italic");
  const size = Math.max(6, Number(fontSizePx) || 12);

  ctx.clearRect(0, 0, w, h);

  if (inverse) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
  }

  ctx.textBaseline = "top";
  ctx.fillStyle = inverse ? "#fff" : "#000";
  ctx.font = `${isItalic ? "italic " : ""}${isBold ? "bold " : ""}${size}px ${family}`;

  const innerW = Math.max(1, w - pad * 2);
  const lines = wrap ? splitLinesForWidth(ctx, text, innerW) : [String(text ?? "")];
  const lineHeight = Math.max(size, Math.round(size * 1.2));

  let y = pad;
  for (const line of lines) {
    if (y > h - pad - 1) break;
    const metricsW = ctx.measureText(line).width;
    let x = pad;
    const a = String(align || "left").toLowerCase();
    if (a === "center") x = Math.max(pad, pad + (innerW - metricsW) / 2);
    if (a === "right") x = Math.max(pad, pad + (innerW - metricsW));
    ctx.fillText(line, x, y);
    y += lineHeight;
  }

  return canvas.toDataURL("image/png");
}

async function loadImageFromDataUrl(dataUrl) {
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo cargar la imagen"));
    img.src = String(dataUrl || "");
  });
}

function drawWithFit(ctx, img, width, height, { fit = "contain", lockAspect = true } = {}) {
  const w = clampInt(width, 1, 4096);
  const h = clampInt(height, 1, 4096);
  const f0 = String(fit || "contain").toLowerCase();
  const f = f0 === "stretch" ? "fill" : f0;

  if (!lockAspect || f === "fill") {
    ctx.drawImage(img, 0, 0, w, h);
    return;
  }

  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const scale = f === "cover" ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);

  const dw = iw * scale;
  const dh = ih * scale;
  // El diseñador (Konva) ancla la imagen en 0,0 y ajusta el tamaño del elemento;
  // centrar aquí introduce un corrimiento visual al imprimir.
  ctx.drawImage(img, 0, 0, dw, dh);
}

function rotateCanvasNearest90(sourceCanvas, orientation) {
  const o = String(orientation || "N");
  if (o === "N") return sourceCanvas;

  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  const dstCanvas = document.createElement("canvas");
  const ctx = dstCanvas.getContext("2d");

  if (!ctx) return sourceCanvas;

  if (o === "R" || o === "B") {
    dstCanvas.width = srcH;
    dstCanvas.height = srcW;
  } else {
    dstCanvas.width = srcW;
    dstCanvas.height = srcH;
  }

  ctx.save();
  if (o === "R") {
    ctx.translate(dstCanvas.width, 0);
    ctx.rotate(Math.PI / 2);
  } else if (o === "I") {
    ctx.translate(dstCanvas.width, dstCanvas.height);
    ctx.rotate(Math.PI);
  } else if (o === "B") {
    ctx.translate(0, dstCanvas.height);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(sourceCanvas, 0, 0);
  ctx.restore();

  return dstCanvas;
}

function imageDataToZplGfaHex(imageData, { threshold = 128 } = {}) {
  // Monochrome 1bpp, packed MSB first per byte.
  const { width, height, data } = imageData;
  const bytesPerRow = Math.ceil(width / 8);
  const totalBytes = bytesPerRow * height;

  let hex = "";
  for (let y = 0; y < height; y += 1) {
    for (let xByte = 0; xByte < bytesPerRow; xByte += 1) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        const x = xByte * 8 + bit;
        const on = (() => {
          if (x >= width) return 0;
          const idx = (y * width + x) * 4;
          const r = data[idx + 0];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const a = data[idx + 3];
          // Transparent -> white
          if (a < 10) return 0;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          return lum < threshold ? 1 : 0;
        })();
        byte = (byte << 1) | on;
      }
      hex += byteToHex2(byte);
    }
  }

  return { hex, bytesPerRow, totalBytes };
}

export async function dataUrlToZplGfa(
  dataUrl,
  { widthDots, heightDots, rotationDeg = 0, threshold = 128, fit = "contain", lockAspect = true } = {}
) {
  const w = clampInt(widthDots, 1, 4096);
  const h = clampInt(heightDots, 1, 4096);

  const img = await loadImageFromDataUrl(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo preparar canvas para imagen");

  ctx.clearRect(0, 0, w, h);
  drawWithFit(ctx, img, w, h, { fit, lockAspect });

  const orientation = degToOrientation(rotationDeg);
  const rotated = rotateCanvasNearest90(canvas, orientation);
  const rctx = rotated.getContext("2d");
  if (!rctx) throw new Error("No se pudo leer imagen rotada");

  const imageData = rctx.getImageData(0, 0, rotated.width, rotated.height);
  const { hex, bytesPerRow, totalBytes } = imageDataToZplGfaHex(imageData, { threshold });

  // ^GFA: totalBytes, bytesUsed, bytesPerRow, data
  // For our case: totalBytes == bytesUsed
  return {
    gfa: `^GFA,${totalBytes},${totalBytes},${bytesPerRow},${hex}`,
    widthDots: rotated.width,
    heightDots: rotated.height,
    orientation,
  };
}

export function generateZplFromRawJson(rawJsonObj, { product = null, resolveVariableValue } = {}) {
  const raw = rawJsonObj && typeof rawJsonObj === "object" ? rawJsonObj : {};

  const dpi = Number(raw.dpi) || 203;
  const widthMm = Number(raw.width) || 50;
  const heightMm = Number(raw.height) || 30;
  const elements = Array.isArray(raw.elements) ? raw.elements : [];

  const widthDots = mmToDots(widthMm, dpi);
  const heightDots = mmToDots(heightMm, dpi);

  const lines = [];
  lines.push("^XA");
  lines.push("^CI28");
  lines.push("^LH0,0");
  lines.push("^LS0");
  lines.push("^LT0");
  lines.push(`^PW${widthDots}`);
  lines.push(`^LL${heightDots}`);

  const getValue = (el) => {
    const varName = String(el?.labelVariableName || "").trim();
    if (!varName) return String(el?.value ?? "");
    if (typeof resolveVariableValue === "function") {
      const v = resolveVariableValue(varName, { product, element: el });
      return String(v ?? "");
    }
    return "";
  };

  for (const el of elements) {
    if (!el || !el.type) continue;

    const t = String(el.type).toLowerCase();
    const xDots = mmToDots(el.x ?? el.xmm ?? 0, dpi);
    const yDots = mmToDots(el.y ?? el.ymm ?? 0, dpi);
    const wDots = mmToDots(el.width ?? el.widthMm ?? 0, dpi);
    const hDots = mmToDots(el.height ?? el.heightMm ?? 0, dpi);
    const orientation = degToOrientation(el.rotation ?? el.rotationDeg ?? 0);

    if (t === "text") {
      const fontPx = Number(el.fontSize) || 12;
      const fontHeightDots = Math.max(6, Math.round((fontPx * dpi) / 96));
      const fontWidthDots = Math.max(4, Math.round(fontHeightDots * 0.6));
      const inverse = !!el.inverse;
      const wrap = !!el.wrap;
      const justify = alignToJustification(el.align);

      const value = getValue(el);
      const encoded = zplEncodeFieldData(value);

      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`^A0${orientation},${fontHeightDots},${fontWidthDots}`);
      if (wDots > 0) {
        // En el diseñador el alineado aplica siempre, haya wrap o no.
        // Si no hay wrap, limitar a 1 línea.
        const maxLines = wrap ? 10 : 1;
        lines.push(`^FB${wDots},${maxLines},0,${justify},0`);
      }
      if (inverse) lines.push("^FR");
      lines.push("^FH_");
      lines.push(`^FD${encoded}^FS`);
      continue;
    }

    if (t === "barcode") {
      const fmt = String(el.format || "CODE128").toUpperCase();
      const displayValue = el.displayValue !== false;
      const barWidthDots = Math.max(1, Math.round(Number(el.barWidth) || 2));
      const barHeightDots = Math.max(10, Math.round(Number(el.barHeight) || Math.max(10, hDots - 20)));

      const value = getValue(el);
      const encoded = zplEncodeFieldData(value);

      lines.push(`^FO${xDots},${yDots}`);

      if (fmt === "QR") {
        const minDim = Math.max(1, Math.min(wDots || 0, hDots || 0) || 200);
        const magnification = clampInt(Math.round(minDim / 40), 2, 10);
        lines.push(`^BQN,2,${magnification}`);
        lines.push("^FH_");
        lines.push(`^FDLA,${encoded}^FS`);
        continue;
      }

      // 1D barcodes
      lines.push(`^BY${barWidthDots},2,${barHeightDots}`);
      if (fmt === "EAN13") {
        lines.push(`^BE${orientation},${barHeightDots},${displayValue ? "Y" : "N"},N`);
      } else if (fmt === "EAN8") {
        lines.push(`^B8${orientation},${barHeightDots},${displayValue ? "Y" : "N"},N`);
      } else if (fmt === "CODE39") {
        lines.push(`^B3${orientation},N,${barHeightDots},${displayValue ? "Y" : "N"},N`);
      } else {
        // CODE128 default
        lines.push(`^BC${orientation},${barHeightDots},${displayValue ? "Y" : "N"},N,N`);
      }
      lines.push("^FH_");
      lines.push(`^FD${encoded}^FS`);
      continue;
    }

    if (t === "rect") {
      const strokeWidthDots = Math.max(1, Math.round(Number(el.strokeWidth) || 1));
      const cornerRadiusDots = Math.max(0, Math.round(Number(el.cornerRadius) || 0));
      const noFill = !!el.noFill;

      // In ZPL ^GB: thickness=0 => filled rectangle.
      const thickness = noFill ? strokeWidthDots : 0;
      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`^GB${Math.max(1, wDots)},${Math.max(1, hDots)},${thickness},B,${cornerRadiusDots}^FS`);
      continue;
    }

    if (t === "line") {
      // Stored as a filled rectangle with small height/width.
      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`^GB${Math.max(1, wDots)},${Math.max(1, hDots)},0,B,0^FS`);
      continue;
    }

    // image is not handled here because it requires async bitmap conversion.
    // The caller can post-process and insert ^GFA commands.
  }

  lines.push("^XZ");
  return lines.join("\n");
}

async function renderBarcodeDataUrl({ format, value, widthPx, heightPx, barWidth, barHeight, displayValue, fontFamily, fontSize }) {
  const fmt = String(format || "CODE128").toUpperCase();
  const w = clampInt(widthPx, 1, 4096);
  const h = clampInt(heightPx, 1, 4096);

  if (fmt === "QR") {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    // QRCode lib doesn't easily support non-square; render square then scale.
    const tmp = document.createElement("canvas");
    const size = Math.max(64, Math.min(1024, Math.max(w, h)));
    tmp.width = size;
    tmp.height = size;
    await QRCode.toCanvas(tmp, String(value || ""), {
      errorCorrectionLevel: "M",
      margin: 2,
      width: size,
    });
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No se pudo preparar canvas QR");
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(tmp, 0, 0, w, h);
    return canvas.toDataURL("image/png");
  }

  // Mimic designer: generate barcode bars into an auto-sized canvas, then scale to element box.
  const barcodeCanvas = document.createElement("canvas");
  JsBarcode(barcodeCanvas, String(value || ""), {
    format: format || "CODE128",
    width: barWidth || 2,
    height: barHeight || Math.max(10, Math.floor(h * 0.75)),
    displayValue: displayValue !== false,
    font: fontFamily || "Arial",
    fontSize: Number(fontSize) || 16,
    textMargin: 2,
    margin: 10,
  });

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo preparar canvas barcode");
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(barcodeCanvas, 0, 0, w, h);
  return canvas.toDataURL("image/png");
}

export async function generateZplFromRawJsonAsync(rawJsonObj, {
  product = null,
  resolveVariableValue,
  includeBarcodesAsBitmap = true,
  includeTextAsBitmap = true,
  dpiOverride = null,
} = {}) {
  const raw = rawJsonObj && typeof rawJsonObj === "object" ? rawJsonObj : {};

  const dpi = Number(dpiOverride) || Number(raw.dpi) || 203;
  const widthMm = Number(raw.width) || 50;
  const heightMm = Number(raw.height) || 30;
  const elements = Array.isArray(raw.elements) ? raw.elements : [];

  const widthDots = mmToDots(widthMm, dpi);
  const heightDots = mmToDots(heightMm, dpi);

  const getValue = (el) => {
    const varName = String(el?.labelVariableName || "").trim();
    if (!varName) return String(el?.value ?? "");
    if (typeof resolveVariableValue === "function") {
      const v = resolveVariableValue(varName, { product, element: el });
      return String(v ?? "");
    }
    return "";
  };

  const lines = [];
  lines.push("^XA");
  lines.push("^CI28");
  lines.push("^LH0,0");
  lines.push("^LS0");
  lines.push("^LT0");
  lines.push(`^PW${widthDots}`);
  lines.push(`^LL${heightDots}`);

  for (const el of elements) {
    if (!el || !el.type) continue;
    const t = String(el.type).toLowerCase();

    const xDots = mmToDots(el.x ?? el.xmm ?? 0, dpi);
    const yDots = mmToDots(el.y ?? el.ymm ?? 0, dpi);
    const wDots = mmToDots(el.width ?? el.widthMm ?? 0, dpi);
    const hDots = mmToDots(el.height ?? el.heightMm ?? 0, dpi);
    const rotationDeg = el.rotation ?? el.rotationDeg ?? 0;
    const orientation = degToOrientation(rotationDeg);

    if (t === "text" && includeTextAsBitmap) {
      const value = getValue(el);

      // Escalar tamaños en px del diseñador (8px/mm) a dots del dpi de salida.
      const scaleFromDesignerPx = ((Number(dpi) || 203) / 25.4) / 8;
      const fontPx = Number(el.fontSize) || 12;
      const fontSizePx = Math.max(6, fontPx * scaleFromDesignerPx);
      const bgPaddingPx = (Number(el.bgPadding) || 0) * scaleFromDesignerPx;

      const wPx = clampInt(wDots || Math.round(fontSizePx * String(value || "").length * 0.6) + 2, 1, 4096);
      const hPx = clampInt(hDots || Math.round(fontSizePx * 1.4) + 2, 1, 4096);

      const dataUrl = renderTextToDataUrl({
        text: value,
        widthPx: wPx,
        heightPx: hPx,
        fontFamily: el.fontFamily || "Arial",
        fontSizePx,
        fontStyle: el.fontStyle || "normal",
        align: el.align || "left",
        inverse: !!el.inverse,
        bgPaddingPx,
        wrap: !!el.wrap,
      });

      const { gfa } = await dataUrlToZplGfa(dataUrl, {
        widthDots: wPx,
        heightDots: hPx,
        rotationDeg,
        fit: "fill",
        lockAspect: false,
        threshold: 200,
      });

      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`${gfa}^FS`);
      continue;
    }

    if (t === "image") {
      const src = String(el.src || "");
      if (!src) continue;
      const { gfa } = await dataUrlToZplGfa(src, {
        widthDots: Math.max(1, wDots),
        heightDots: Math.max(1, hDots),
        rotationDeg,
        fit: el.fit || "contain",
        lockAspect: el.lockAspect !== false,
      });
      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`${gfa}^FS`);
      continue;
    }

    if (t === "barcode" && includeBarcodesAsBitmap) {
      const value = getValue(el);
      const wPx = clampInt(wDots, 1, 4096);
      const hPx = clampInt(hDots, 1, 4096);
      const dataUrl = await renderBarcodeDataUrl({
        format: el.format,
        value,
        widthPx: wPx,
        heightPx: hPx,
        barWidth: el.barWidth,
        barHeight: el.barHeight,
        displayValue: el.displayValue !== false,
        fontFamily: el.fontFamily,
        fontSize: el.fontSize,
      });
      const { gfa } = await dataUrlToZplGfa(dataUrl, {
        widthDots: wPx,
        heightDots: hPx,
        rotationDeg,
        fit: "fill",
        lockAspect: false,
      });
      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`${gfa}^FS`);
      continue;
    }

    // Fallback to sync generator for non-image elements.
    // We append one element at a time by calling the sync generator over a mini rawJson.
    if (t === "barcode") {
      const fmt = String(el.format || "CODE128").toUpperCase();
      const displayValue = el.displayValue !== false;
      const barWidthDots = Math.max(1, Math.round(Number(el.barWidth) || 2));
      const barHeightDots = Math.max(10, Math.round(Number(el.barHeight) || Math.max(10, hDots - 20)));
      const value = getValue(el);
      const encoded = zplEncodeFieldData(value);

      lines.push(`^FO${xDots},${yDots}`);
      if (fmt === "QR") {
        const minDim = Math.max(1, Math.min(wDots || 0, hDots || 0) || 200);
        const magnification = clampInt(Math.round(minDim / 40), 2, 10);
        lines.push(`^BQN,2,${magnification}`);
        lines.push("^FH_");
        lines.push(`^FDLA,${encoded}^FS`);
        continue;
      }

      lines.push(`^BY${barWidthDots},2,${barHeightDots}`);
      if (fmt === "EAN13") {
        lines.push(`^BE${orientation},${barHeightDots},${displayValue ? "Y" : "N"},N`);
      } else if (fmt === "EAN8") {
        lines.push(`^B8${orientation},${barHeightDots},${displayValue ? "Y" : "N"},N`);
      } else if (fmt === "CODE39") {
        lines.push(`^B3${orientation},N,${barHeightDots},${displayValue ? "Y" : "N"},N`);
      } else {
        lines.push(`^BC${orientation},${barHeightDots},${displayValue ? "Y" : "N"},N,N`);
      }
      lines.push("^FH_");
      lines.push(`^FD${encoded}^FS`);
      continue;
    }

    if (t === "text") {
      const fontPx = Number(el.fontSize) || 12;
      const fontHeightDots = Math.max(6, Math.round((fontPx * dpi) / 96));
      const fontWidthDots = Math.max(4, Math.round(fontHeightDots * 0.6));
      const inverse = !!el.inverse;
      const wrap = !!el.wrap;
      const justify = alignToJustification(el.align);

      const value = getValue(el);
      const encoded = zplEncodeFieldData(value);

      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`^A0${orientation},${fontHeightDots},${fontWidthDots}`);
      if (wDots > 0) {
        const maxLines = wrap ? 10 : 1;
        lines.push(`^FB${wDots},${maxLines},0,${justify},0`);
      }
      if (inverse) lines.push("^FR");
      lines.push("^FH_");
      lines.push(`^FD${encoded}^FS`);
      continue;
    }

    if (t === "rect") {
      const strokeWidthDots = Math.max(1, Math.round(Number(el.strokeWidth) || 1));
      const cornerRadiusDots = Math.max(0, Math.round(Number(el.cornerRadius) || 0));
      const noFill = !!el.noFill;
      const thickness = noFill ? strokeWidthDots : 0;
      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`^GB${Math.max(1, wDots)},${Math.max(1, hDots)},${thickness},B,${cornerRadiusDots}^FS`);
      continue;
    }

    if (t === "line") {
      lines.push(`^FO${xDots},${yDots}`);
      lines.push(`^GB${Math.max(1, wDots)},${Math.max(1, hDots)},0,B,0^FS`);
      continue;
    }
  }

  lines.push("^XZ");
  return lines.join("\n");
}
