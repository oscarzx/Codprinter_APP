import React, { useEffect, useMemo, useRef, useState } from "react";
import { Group, Image as KonvaImage, Text, Rect as KonvaRect } from "react-konva";
import JsBarcode from "jsbarcode";
import QRCode from "qrcode";

/**
 * Componente de código de barras para Konva.
 * Props:
 * - item: { id, x, y, width, height, value, barWidth, barHeight, displayValue, fontFamily, fontSize, format, draggable, align, type }
 * - onSelect: () => void
 * - onChange: (partial) => void
 * - onDragEndPos: (absX, absY, nodeWidth) => void
 */
export default function BarcodeElement({ item, onSelect, onChange, onDragEndPos, canvasWidth, canvasHeight, safeMargin }) {
  const [img, setImg] = useState(null);
  const groupRef = useRef(null);

  const boundVar = String(item.labelVariableName || '').trim().toUpperCase();
  const placeholderText = boundVar ? `{{${boundVar}}}` : String(item.value || '');

  const effectiveBarcodeValue = useMemo(() => {
    if (!boundVar) return String(item.value || '');
    const fmt = String(item.format || 'CODE128').toUpperCase();
    // EAN requiere dígitos con longitud específica
    if (fmt === 'EAN13') return '7501031311309';
    if (fmt === 'EAN8') return '12345670';
    // Para QR/CODE128/CODE39 puede ser texto
    return placeholderText;
  }, [boundVar, item.format, item.value, placeholderText]);

  useEffect(() => {
    let isMounted = true;
    let canvas = document.createElement("canvas");
    let image = new window.Image();

    const generate = async () => {
      try {
        if ((item.format || "CODE128").toUpperCase() === "QR") {
          // Generar QR con la librería 'qrcode'
          const val = effectiveBarcodeValue || "";
          // tamaño base del canvas (se escalará después con Konva a item.width/height)
          const size = Math.max(64, Math.min(1024, Math.max(item.barHeight || 200, item.barWidth ? (item.barWidth * 40) : 200)));
          canvas.width = size;
          canvas.height = size;
          await QRCode.toCanvas(canvas, val, {
            errorCorrectionLevel: "M",
            margin: 2,
            width: size,
          });
        } else {
          // Generar 1D (incluye CODE128, EAN13, EAN8, CODE39) SOLO BARRAS (texto se dibuja aparte)
          JsBarcode(canvas, effectiveBarcodeValue || "", {
            format: item.format || "CODE128",
            width: item.barWidth || 2,
            height: item.barHeight || 80,
            displayValue: false,
            margin: 10,
          });
        }

        image.onload = () => {
          if (isMounted) setImg(image);
        };
        image.src = canvas.toDataURL("image/png");
      } catch (e) {
        console.error("Error generando código de barras:", e);
        if (isMounted) setImg(null);
      }
    };

    generate();

    return () => {
      isMounted = false;
      canvas = null;
      image = null;
    };
  }, [
    item.value,
    item.labelVariableName,
    item.format,
    item.barWidth,
    item.barHeight,
    item.displayValue,
    item.fontFamily,
    item.fontSize,
    item.align,
    effectiveBarcodeValue,
  ]);

  const { drawWidth, drawHeight, scaleX, scaleY, textHeight } = useMemo(() => {
    if (!img) return { drawWidth: item.width, drawHeight: item.height, scaleX: 1, scaleY: 1, textHeight: 0 };
    const natW = img.width || 1; // barras naturales
    const natH = img.height || 1; // altura de barras naturales (incluye margen)
    const desiredTextH = item.displayValue === false ? 0 : Math.max(0, (item.fontSize || 16) + 6);
    const barsTargetH = Math.max(10, (item.height || natH) - desiredTextH);
    const sx = (item.width || natW) / natW;
    const sy = barsTargetH / natH;
    return { drawWidth: natW, drawHeight: natH, scaleX: sx, scaleY: sy, textHeight: desiredTextH };
  }, [img, item.width, item.height, item.displayValue, item.fontSize]);

  return (
    <Group
      ref={groupRef}
      id={item.id}
      x={item.x}
      y={item.y}
      rotation={item.rotation || 0}
      draggable={item.draggable}
      dragBoundFunc={(pos) => {
        const margin = typeof safeMargin === 'number' ? safeMargin : 0;
        const maxX = (canvasWidth - margin) - (item.width || 0);
        const maxY = (canvasHeight - margin) - (item.height || 0);
        return {
          x: Math.max(margin, Math.min(pos.x, maxX)),
          y: Math.max(margin, Math.min(pos.y, maxY)),
        };
      }}
      onClick={onSelect}
      onDragStart={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => {
        const margin = typeof safeMargin === 'number' ? safeMargin : 0;
        const maxX = (canvasWidth - margin) - (item.width || 0);
        const maxY = (canvasHeight - margin) - (item.height || 0);
        const nx = Math.max(margin, Math.min(e.target.x(), maxX));
        const ny = Math.max(margin, Math.min(e.target.y(), maxY));
        onChange({ x: nx, y: ny });
        if (onDragEndPos && groupRef.current) {
          const abs = groupRef.current.getAbsolutePosition();
          onDragEndPos(abs.x, abs.y, item.width);
        }
      }}
      onTransformEnd={() => {
        const node = groupRef.current;
        if (!node) return;
        const margin = typeof safeMargin === 'number' ? safeMargin : 0;
        const newWidth = Math.max(40, node.width() * node.scaleX());
        const newHeight = Math.max(40, node.height() * node.scaleY());
        const newRot = node.rotation();
        node.scaleX(1);
        node.scaleY(1);
        if ((item.format || "CODE128").toUpperCase() === "QR") {
          const MIN = 50;
          const maxDim = (canvasHeight && canvasWidth) ? (canvasHeight > canvasWidth ? canvasHeight : canvasWidth) : canvasWidth;
          const MAX = Math.max(MIN, maxDim || Number.POSITIVE_INFINITY);
          let side = Math.max(MIN, Math.min(MAX, Math.max(newWidth, newHeight)));
          // además, limitar por espacio disponible desde su posición
          const allowW = (canvasWidth - margin) - (item.x || 0);
          const allowH = (canvasHeight - margin) - (item.y || 0);
          side = Math.min(side, allowW, allowH);
          const snapped = Math.round((newRot || 0) / 15) * 15;
          onChange({ width: side, height: side, rotation: snapped });
        } else {
          // limitar por espacio disponible desde (x,y)
          const allowW = (canvasWidth - margin) - (item.x || 0);
          const allowH = (canvasHeight - margin) - (item.y || 0);
          const w = Math.min(newWidth, allowW);
          const h = Math.min(newHeight, allowH);
          const snapped = Math.round((newRot || 0) / 15) * 15;
          onChange({ width: w, height: h, rotation: snapped });
        }
      }}
      width={item.width}
      height={item.height}
    >
      {/* hit-area para selección y bbox único del Transformer */}
      <KonvaRect
        x={0}
        y={0}
        width={item.width}
        height={item.height}
        fill="rgba(0,0,0,0.01)"
        listening={true}
      />
      {img && (
        <KonvaImage
          image={img}
          width={drawWidth}
          height={drawHeight}
          scaleX={scaleX}
          scaleY={scaleY}
          listening={false}
        />
      )}
      {item.displayValue !== false && (
        <Text
          x={0}
          y={Math.max(0, (item.height || 0) - textHeight)}
          width={item.width}
          height={textHeight}
          text={placeholderText}
          align={item.align || 'center'}
          fontFamily={item.fontFamily || 'Arial'}
          fontSize={item.fontSize || 16}
          fontStyle={item.fontStyle || 'normal'}
          fill="#000"
          listening={false}
        />
      )}
    </Group>
  );
}
