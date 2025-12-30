import React, { useRef, useEffect, useMemo } from "react";
import { Group, Image as KonvaImage } from "react-konva";
import useImage from "use-image";

/**
 * ImageElement
 * Props esperadas en item:
 *  - id, type: "image"
 *  - src: string (URL o DataURL), optional
 *  - x, y, width, height, draggable
 *  - fit: "contain" | "cover" | "stretch" (default: "contain")
 *  - lockAspect: boolean (default: true)
 *  - naturalWidth, naturalHeight (se guardan al cargar para mantener ratio)
 *
 * Callbacks:
 *  - onSelect(): notifica selección
 *  - onChange(partial): cambios de propiedades (x, y, width, height, src, etc.)
 *  - onDragEndPos(absX, absY, nodeW): para posicionar botón eliminar (como BarcodeElement)
 */
export default function ImageElement({
  item,
  onSelect,
  onChange,
  onDragEndPos,
  canvasWidth,
  canvasHeight,
  safeMargin,
}) {
  const { id, x, y, width, height, draggable = true } = item;
  const [img] = useImage(item.src || "", "anonymous");
  const groupRef = useRef();
  const imageRef = useRef();

  // Ratio natural de la imagen (se guarda en item al cargar la primera vez)
  useEffect(() => {
    if (img && (!item.naturalWidth || !item.naturalHeight)) {
      onChange({
        naturalWidth: img.naturalWidth || img.width,
        naturalHeight: img.naturalHeight || img.height,
      });
    }
  }, [img]); // eslint-disable-line

  // Cálculo de tamaño según "fit"
  const renderedSize = useMemo(() => {
    const iw = item.naturalWidth || img?.width || width || 100;
    const ih = item.naturalHeight || img?.height || height || 100;
    const ratio = iw / ih;

    // Medidas base (si no hay width/height aún)
    let w = width || Math.min(200, iw);
    let h = height || w / ratio;

    // Ajustar por modo de encaje
    if (item.fit === "stretch") {
      // respetar width/height tal cual
    } else if (item.fit === "cover") {
      // cubrir el cuadro (w x h) manteniendo ratio
      const scale = Math.max(w / iw, h / ih);
      w = iw * scale;
      h = ih * scale;
    } else {
      // "contain" por defecto: contener dentro del cuadro manteniendo ratio
      const scale = Math.min(w / iw, h / ih);
      w = iw * scale;
      h = ih * scale;
    }

    // Limitar al ancho del canvas
    const maxW = Math.max(20, (canvasWidth || 800) - 10);
    if (w > maxW) {
      const scale = maxW / w;
      w = maxW;
      h = h * scale;
    }

    return { w, h };
  }, [img, width, height, item.fit, item.naturalWidth, item.naturalHeight, canvasWidth]);

  // Asegurar que el Group tenga el tamaño visible esperado
  useEffect(() => {
    if (!imageRef.current) return;
    imageRef.current.width(renderedSize.w);
    imageRef.current.height(renderedSize.h);
    imageRef.current.getLayer()?.batchDraw();
  }, [renderedSize]);

  // Drag end -> actualizar posición + ubicar botón eliminar
  const handleDragEnd = () => {
    const node = groupRef.current;
    const abs = node.getAbsolutePosition();
    const nodeW = node.width();
    const margin = typeof safeMargin === 'number' ? safeMargin : 0;
    const maxX = (canvasWidth - margin) - (item.width || nodeW || 0);
    const maxY = (canvasHeight - margin) - (item.height || 0);
    const nx = Math.max(margin, Math.min(node.x(), maxX));
    const ny = Math.max(margin, Math.min(node.y(), maxY));
    onChange({ x: nx, y: ny });
    onDragEndPos?.(abs.x, abs.y, nodeW);
  };

  // Transform end -> guardar dimensiones nuevas, con candado de aspecto opcional
  const handleTransformEnd = () => {
    // const node = groupRef.current; // el Group (no usado directamente)
    const imgNode = imageRef.current;

    // konva usa escala sobre el node; convertimos a width/height y reseteamos escala
    const newWidth = Math.max(10, imgNode.width() * imgNode.scaleX());
    const newHeight = Math.max(10, imgNode.height() * imgNode.scaleY());

    imgNode.scaleX(1);
    imgNode.scaleY(1);

  let finalW = newWidth;
  let finalH = newHeight;

    const iw = item.naturalWidth || img?.width || newWidth;
    const ih = item.naturalHeight || img?.height || newHeight;
    const ratio = iw / ih;

    if (item.lockAspect !== false && item.fit !== "stretch") {
      // Mantener proporción si lockAspect activo (por defecto true)
      if (newWidth / newHeight > ratio) {
        finalW = newHeight * ratio;
        finalH = newHeight;
      } else {
        finalW = newWidth;
        finalH = newWidth / ratio;
      }
    }

    // Limitar por el área segura disponible desde (x,y)
    const margin = typeof safeMargin === 'number' ? safeMargin : 0;
    const allowW = Math.max(10, (canvasWidth - margin) - (item.x || 0));
    const allowH = Math.max(10, (canvasHeight - margin) - (item.y || 0));
    if (finalW > allowW || finalH > allowH) {
      const scale = Math.min(allowW / finalW, allowH / finalH);
      if (isFinite(scale) && scale > 0) {
        finalW = finalW * scale;
        finalH = finalH * scale;
      } else {
        finalW = Math.min(finalW, allowW);
        finalH = Math.min(finalH, allowH);
      }
    }

    onChange({ width: finalW, height: finalH });
  };

  return (
    <Group
      id={id}
      ref={groupRef}
      x={x}
      y={y}
      rotation={item.rotation || 0}
      draggable={draggable}
      dragBoundFunc={(pos) => {
        const margin = typeof safeMargin === 'number' ? safeMargin : 0;
        const maxX = (canvasWidth - margin) - (width || 0);
        const maxY = (canvasHeight - margin) - (height || 0);
        return {
          x: Math.max(margin, Math.min(pos.x, maxX)),
          y: Math.max(margin, Math.min(pos.y, maxY)),
        };
      }}
      onClick={onSelect}
      onDragStart={onSelect}
      onDragEnd={handleDragEnd}
      onTransformEnd={() => {
        handleTransformEnd();
        const raw = groupRef.current?.rotation() || 0;
        const rot = Math.round(raw / 15) * 15;
        if (!Number.isNaN(rot)) onChange({ rotation: rot });
      }}
    >
      <KonvaImage
        ref={imageRef}
        image={img || null}
        // Fallback visual mientras carga
        fill={!img ? "#f2f2f2" : undefined}
        strokeEnabled
        stroke="#ccc"
        listening
      />
    </Group>
  );
}
