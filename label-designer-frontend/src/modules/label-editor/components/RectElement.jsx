import React, { useRef } from "react";
import { Rect } from "react-konva";

export default function RectElement({
  item,
  onSelect,
  onChange,
  onDragEndPos,
  canvasWidth,
  canvasHeight,
  safeMargin,
}) {
  const rectRef = useRef(null);

  return (
    <Rect
      ref={rectRef}
      id={item.id}
      x={item.x}
      y={item.y}
      width={item.width}
      height={item.height}
      rotation={item.rotation || 0}
      // Si noFill es true, no dibuja relleno (se ve lo que está debajo)
      fill={item.noFill ? null : (item.fill ?? "transparent")}
      stroke={item.stroke ?? "#000"}
      strokeWidth={item.strokeWidth ?? 1}
      cornerRadius={item.cornerRadius ?? 0}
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
      onTap={onSelect}
      onDragEnd={(e) => {
        const margin = typeof safeMargin === 'number' ? safeMargin : 0;
        const maxX = (canvasWidth - margin) - (item.width || 0);
        const maxY = (canvasHeight - margin) - (item.height || 0);
        const x = Math.max(margin, Math.min(e.target.x(), maxX));
        const y = Math.max(margin, Math.min(e.target.y(), maxY));
        onChange?.({ x, y });

        const abs = e.target.getAbsolutePosition();
        onDragEndPos?.(abs.x, abs.y, e.target.width());
      }}
      onTransformEnd={(e) => {
        const node = e.target;
        const scaleX = node.scaleX();
        const scaleY = node.scaleY();

        let newWidth = Math.max(1, Math.round(node.width() * scaleX));
        let newHeight = Math.max(1, Math.round(node.height() * scaleY));
  const newRot = Math.round((node.rotation() || 0) / 15) * 15;

        node.scaleX(1);
        node.scaleY(1);

        // clamp to safe area based on current x,y
        const margin = typeof safeMargin === 'number' ? safeMargin : 0;
        newWidth = Math.min(newWidth, (canvasWidth - margin) - (node.x() || 0));
        newHeight = Math.min(newHeight, (canvasHeight - margin) - (node.y() || 0));

        onChange?.({ x: node.x(), y: node.y(), width: newWidth, height: newHeight, rotation: newRot });
      }}
    />
  );
}
