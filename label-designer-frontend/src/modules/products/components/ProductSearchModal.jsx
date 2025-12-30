import { useEffect, useMemo, useState } from "react";

export default function ProductSearchModal({
  open,
  onClose,
  onAccept,
  searchByName,
  searchByCode,
  isBusy,
}) {
  const [mode, setMode] = useState("name");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [selectedId, setSelectedId] = useState("");

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setResults(null);
    setSelectedId("");
    setMode("name");
  }, [open]);

  const selected = useMemo(() => {
    if (!Array.isArray(results) || !selectedId) return null;
    return results.find((r) => r.id === selectedId) || null;
  }, [results, selectedId]);

  if (!open) return null;

  return (
    <div className="page-config-overlay" role="dialog" aria-modal="true" aria-label="Buscar producto">
      <div className="page-config-dialog" style={{ width: 560 }}>
        <h3 style={{ marginTop: 0 }}>Buscar producto</h3>

        <div className="page-config-row" style={{ gap: 10, alignItems: "end", flexWrap: "wrap" }}>
          <label className="page-config-label" style={{ flex: "0 0 180px" }}>
            Buscar por
            <select
              className="page-config-input"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="name">Nombre</option>
              <option value="code">Código</option>
            </select>
          </label>

          <label className="page-config-label" style={{ flex: "1 1 260px" }}>
            Texto
            <input
              className="page-config-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(String(e.target.value || "").toUpperCase())}
              placeholder={mode === "name" ? "Ej. PERNIL" : "Ej. 2000"}
            />
          </label>

          <button
            className="btn btn-primary"
            type="button"
            disabled={!!isBusy}
            onClick={async () => {
              const q = String(query || "").trim();
              if (!q) {
                setResults([]);
                setSelectedId("");
                return;
              }
              const next = mode === "code" ? await searchByCode(q) : await searchByName(q);
              setResults(next);
              if (Array.isArray(next) && next.length === 1) setSelectedId(next[0].id);
              if (!Array.isArray(next) || next.length !== 1) setSelectedId("");
            }}
            style={{ height: 36, padding: "10px 14px" }}
          >
            Buscar
          </button>
        </div>

        <div style={{ marginTop: 12 }}>
          {results == null ? (
            <div className="muted">Ingresa un valor y presiona Buscar.</div>
          ) : results.length === 0 ? (
            <div className="muted">No se encontraron resultados.</div>
          ) : (
            <div style={{ maxHeight: 280, overflow: "auto", width: "100%", border: "1px solid rgba(0,0,0,0.10)", borderRadius: 8, padding: 8 }}>
              <table className="table" style={{ margin: 0 }}>
                <thead>
                  <tr>
                    <th style={{ width: 44 }}></th>
                    <th>Nombre</th>
                    <th style={{ width: 140 }}>Código</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="radio"
                          name="product-search"
                          checked={selectedId === p.id}
                          onChange={() => setSelectedId(p.id)}
                        />
                      </td>
                      <td>{p.name}</td>
                      <td className="muted">{p.code || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="page-config-actions">
          <button type="button" disabled={!!isBusy} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            disabled={!!isBusy || !selected}
            onClick={() => selected && onAccept(selected)}
          >
            Aceptar
          </button>
        </div>
      </div>
    </div>
  );
}
