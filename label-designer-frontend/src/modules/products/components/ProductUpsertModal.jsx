import { useEffect, useRef, useState } from "react";
import { useAlert } from "../../alerts/useAlert";

export default function ProductUpsertModal({ open, mode, initialValue, isBusy, onClose, onSubmit }) {
  const { showError, showSuccess } = useAlert();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [lot, setLot] = useState("");
  const [price, setPrice] = useState("");
  const nameRef = useRef(null);
  const codeRef = useRef(null);

  const parsePrice = (raw) => {
    const input = String(raw ?? "").trim();
    if (!input) return null;

    // Aceptar formatos comunes: 1234.56, 1,234.56, 1.234,56, 1234,56
    // Regla: el último separador (.,) se considera decimal; el resto son miles.
    const cleaned = input.replace(/\s+/g, "");
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    const commaCount = (cleaned.match(/,/g) || []).length;
    const dotCount = (cleaned.match(/\./g) || []).length;

    let normalized = cleaned;
    // Caso: múltiples separadores del mismo tipo (ej. 1.234.567) => asumir miles, sin decimales.
    if (commaCount > 1 && dotCount === 0) {
      normalized = normalized.split(",").join("");
    } else if (dotCount > 1 && commaCount === 0) {
      normalized = normalized.split(".").join("");
    } else if (lastComma !== -1 || lastDot !== -1) {
      const decimalIndex = Math.max(lastComma, lastDot);
      const decimalSep = decimalIndex === lastComma ? "," : ".";
      const thousandSep = decimalSep === "," ? "." : ",";

      // No usar replaceAll por compatibilidad; reemplazar globalmente con split/join.
      normalized = normalized.split(thousandSep).join("");
      if (decimalSep === ",") normalized = normalized.replace(",", ".");
    }

    const num = Number(normalized);
    if (!Number.isFinite(num)) {
      throw new Error("Precio inválido");
    }
    return num;
  };

  useEffect(() => {
    if (!open) return;
    setName(String(initialValue?.name || "").toUpperCase());
    setCode(String(initialValue?.code || "").toUpperCase());
    setLot(String(initialValue?.customFields?.lote ?? initialValue?.customFields?.lot ?? ""));
    const rawPrice = initialValue?.customFields?.precio ?? initialValue?.customFields?.price;
    setPrice(rawPrice == null || rawPrice === "" ? "" : String(rawPrice));
  }, [open, initialValue]);

  const setUpperPreserveCaret = (ref, setter) => (e) => {
    const el = ref.current;
    const start = el ? el.selectionStart : null;
    const end = el ? el.selectionEnd : null;
    const upper = String(e.target.value || "").toUpperCase();

    setter(upper);

    if (el && start != null && end != null) {
      requestAnimationFrame(() => {
        const cur = ref.current;
        if (!cur) return;
        const max = String(cur.value || "").length;
        cur.setSelectionRange(Math.min(start, max), Math.min(end, max));
      });
    }
  };

  if (!open) return null;

  const title = mode === "edit" ? "Modificar producto" : "Agregar producto";

  return (
    <div className="page-config-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="page-config-dialog" style={{ width: 520 }}>
        <h3 style={{ marginTop: 0 }}>{title}</h3>

        <div className="page-config-row">
          <label className="page-config-label">
            Nombre
            <input
              className="page-config-input"
              type="text"
              value={name}
              ref={nameRef}
              onChange={setUpperPreserveCaret(nameRef, setName)}
              placeholder="Ej. POLLO CONGELADO"
            />
          </label>
        </div>

        <div className="page-config-row">
          <label className="page-config-label">
            Código
            <input
              className="page-config-input"
              type="text"
              value={code}
              ref={codeRef}
              onChange={setUpperPreserveCaret(codeRef, setCode)}
              placeholder="Ej. PROD-001"
            />
          </label>
        </div>

        <div className="page-config-row">
          <label className="page-config-label">
            Lote
            <input
              className="page-config-input"
              type="text"
              value={lot}
              onChange={(e) => setLot(e.target.value)}
              placeholder="Ej. LOTE-2025-001"
            />
          </label>
        </div>

        <div className="page-config-row">
          <label className="page-config-label">
            Precio
            <input
              className="page-config-input"
              type="number"
              inputMode="decimal"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Ej. 1250.50"
            />
          </label>
        </div>

        <div className="page-config-actions">
          <button type="button" disabled={!!isBusy} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            disabled={!!isBusy}
            onClick={async () => {
              try {
                const trimmedLot = String(lot || "").trim();
                const parsedPrice = parsePrice(price);

                const customFields = {};
                if (trimmedLot) customFields.lote = trimmedLot;
                // Enviar como string para compatibilidad con APIs que modelan customFields como Dictionary<string,string>
                if (parsedPrice != null) customFields.precio = String(parsedPrice);

                await onSubmit({ name, code, customFields });
                showSuccess(mode === "edit" ? "Producto actualizado" : "Producto creado");
                onClose();
              } catch (err) {
                showError(err?.message || "No se pudo guardar");
              }
            }}
          >
            {mode === "edit" ? "Guardar cambios" : "Agregar"}
          </button>
        </div>
      </div>
    </div>
  );
}
