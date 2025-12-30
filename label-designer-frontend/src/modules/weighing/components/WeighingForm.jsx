import { useEffect, useState } from "react";

export default function WeighingForm({ mode, initialValue, onSubmit, onCancel }) {
  const [name, setName] = useState("");
  const [scale, setScale] = useState("");
  const [port, setPort] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setName(String(initialValue?.name || "").toUpperCase());
    setScale(String(initialValue?.scale || "").toUpperCase());
    setPort(String(initialValue?.port || "").toUpperCase());
    setError("");
  }, [initialValue]);

  const submit = (e) => {
    e.preventDefault();
    setError("");
    try {
      onSubmit({ name, scale, port });
    } catch (err) {
      setError(err?.message || "No se pudo guardar");
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="card-title">{mode === "edit" ? "Modificar pesaje" : "Agregar pesaje"}</div>

      <div className="form-row">
        <label className="form-label">
          Nombre
          <input
            className="form-input"
            type="text"
            value={name}
            onChange={(e) => setName(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. Báscula Empaque"
          />
        </label>

        <label className="form-label">
          Báscula/Modelo (opcional)
          <input
            className="form-input"
            type="text"
            value={scale}
            onChange={(e) => setScale(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. Toledo"
          />
        </label>

        <label className="form-label">
          Puerto/Conexión (opcional)
          <input
            className="form-input"
            type="text"
            value={port}
            onChange={(e) => setPort(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. COM3 / TCP 192.168.1.50"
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
