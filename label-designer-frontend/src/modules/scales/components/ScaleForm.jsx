import { useEffect, useState } from "react";

export default function ScaleForm({ mode, initialValue, onSubmit, onCancel }) {
  const [name, setName] = useState("");
  const [ip, setIp] = useState("");
  const [port, setPort] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setName(String(initialValue?.name || "").toUpperCase());
    setIp(String(initialValue?.ip || "").toUpperCase());
    setPort(String(initialValue?.port || "").toUpperCase());
    setError("");
  }, [initialValue]);

  const submit = (e) => {
    e.preventDefault();
    setError("");
    try {
      onSubmit({ name, ip, port });
    } catch (err) {
      setError(err?.message || "No se pudo guardar");
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="card-title">{mode === "edit" ? "Modificar báscula" : "Agregar báscula"}</div>

      <div className="form-row">
        <label className="form-label">
          Nombre
          <input
            className="form-input"
            type="text"
            value={name}
            onChange={(e) => setName(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. Báscula 1"
          />
        </label>

        <label className="form-label">
          IP
          <input
            className="form-input"
            type="text"
            value={ip}
            onChange={(e) => setIp(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. 192.168.1.20"
          />
        </label>

        <label className="form-label">
          Puerto
          <input
            className="form-input"
            type="text"
            value={port}
            onChange={(e) => setPort(String(e.target.value || "").toUpperCase())}
            placeholder="Ej. 4000"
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
