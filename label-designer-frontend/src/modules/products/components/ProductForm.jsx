import { useEffect, useRef, useState } from "react";
import { useAlert } from "../../alerts/useAlert";

export default function ProductForm({
  mode,
  initialValue,
  onSubmit,
  onCancel,
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const { showError, showSuccess } = useAlert();
  const nameRef = useRef(null);
  const codeRef = useRef(null);

  const setUpperPreserveCaret = (ref, setter) => (e) => {
    const el = ref.current;
    const start = el ? el.selectionStart : null;
    const end = el ? el.selectionEnd : null;
    const upper = String(e.target.value || "").toUpperCase();

    setter(upper);

    // React re-render puede mover el cursor al final; restauramos selección.
    if (el && start != null && end != null) {
      requestAnimationFrame(() => {
        const cur = ref.current;
        if (!cur) return;
        const max = String(cur.value || "").length;
        cur.setSelectionRange(Math.min(start, max), Math.min(end, max));
      });
    }
  };

  useEffect(() => {
    setName(String(initialValue?.name || "").toUpperCase());
    setCode(String(initialValue?.code || "").toUpperCase());
  }, [initialValue]);

  const submit = async (e) => {
    e.preventDefault();
    try {
      await onSubmit({ name, code });
      showSuccess(mode === "edit" ? "Producto actualizado" : "Producto creado");
    } catch (err) {
      showError(err?.message || "No se pudo guardar");
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="card-title">{mode === "edit" ? "Modificar producto" : "Agregar producto"}</div>

      <div className="form-row">
        <label className="form-label">
          Nombre
          <input
            className="form-input"
            type="text"
            value={name}
            ref={nameRef}
            onChange={setUpperPreserveCaret(nameRef, setName)}
            placeholder="Ej. Pollo congelado"
          />
        </label>

        <label className="form-label">
          Código
          <input
            className="form-input"
            type="text"
            value={code}
            ref={codeRef}
            onChange={setUpperPreserveCaret(codeRef, setCode)}
            placeholder="Ej. PROD-001"
          />
        </label>
      </div>

      <div className="form-actions">
        <button className="btn btn-primary" type="submit">
          {mode === "edit" ? "Guardar cambios" : "Agregar"}
        </button>
        {mode === "edit" && (
          <button className="btn btn-secondary" type="button" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}
