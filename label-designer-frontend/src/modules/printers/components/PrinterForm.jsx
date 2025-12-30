import { useEffect, useState } from "react";

export default function PrinterForm({ mode, initialValue, onSubmit, onCancel }) {
  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const [ip, setIp] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setName(String(initialValue?.name || "").toUpperCase());
    setModel(String(initialValue?.model || "").toUpperCase());
    setIp(String(initialValue?.ip || "").toUpperCase());
    setError("");
  }, [initialValue]);

  const submit = (e) => {
    e.preventDefault();
    setError("");
    try {
      onSubmit({ name, model, ip });
    } catch (err) {
      setError(err?.message || "No se pudo guardar");
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="card-title">{mode === "edit" ? "Modificar impresora" : "Agregar impresora"}</div>

      <div className="form-row">
        <label className="form-label">
          Nombre
          <input
            className="form-input"
            type="text"
            value={name}
            onChange={(e) => setName(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. Zebra 1"
          />
        </label>

        <label className="form-label">
          Modelo (opcional)
          <input
            className="form-input"
            type="text"
            value={model}
            onChange={(e) => setModel(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. ZT231"
          />
        </label>

        <label className="form-label">
          IP (opcional)
          <input
            className="form-input"
            type="text"
            value={ip}
            onChange={(e) => setIp(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. 192.168.1.10"
          />
        </label>
      </div>

      {error && <div className="form-error">{error}</div>}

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
