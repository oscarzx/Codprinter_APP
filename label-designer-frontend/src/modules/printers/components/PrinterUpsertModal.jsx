import { useEffect, useRef, useState } from "react";
import { useAlert } from "../../alerts/useAlert";

export default function PrinterUpsertModal({ open, mode, initialValue, onClose, onSubmit }) {
  const { showError, showSuccess } = useAlert();
  const [name, setName] = useState("");
  const [ip, setIp] = useState("");
  const [port, setPort] = useState("");

  const nameRef = useRef(null);
  const ipRef = useRef(null);
  const portRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setName(String(initialValue?.name || "").toUpperCase());
    setIp(String(initialValue?.ip || "").toUpperCase());
    setPort(String(initialValue?.port ?? ""));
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

  const title = mode === "edit" ? "Modificar impresora" : "Agregar impresora";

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
              placeholder="Ej. ZEBRA 1"
            />
          </label>
        </div>

        <div className="page-config-row">
          <label className="page-config-label">
            IP (opcional)
            <input
              className="page-config-input"
              type="text"
              value={ip}
              ref={ipRef}
              onChange={setUpperPreserveCaret(ipRef, setIp)}
              placeholder="Ej. 192.168.1.10"
            />
          </label>
        </div>

        <div className="page-config-row">
          <label className="page-config-label">
            Puerto (opcional)
            <input
              className="page-config-input"
              type="number"
              inputMode="numeric"
              value={port}
              ref={portRef}
              onChange={(e) => setPort(String(e.target.value ?? ""))}
              placeholder="Ej. 9100"
            />
          </label>
        </div>

        <div className="page-config-actions">
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                const parsedPort = String(port || "").trim() === "" ? null : Number(port);
                await onSubmit({ name, ip, port: parsedPort });
                showSuccess(mode === "edit" ? "Impresora actualizada" : "Impresora creada");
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
