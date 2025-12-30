import { useEffect, useMemo, useState } from "react";

export default function PrinterSearchModal({ open, onClose, printers, onAccept, onSearchByName }) {
  const [mode, setMode] = useState("name");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode("name");
    setQuery("");
    setResults(null);
    setSelectedId("");
    setIsSearching(false);
  }, [open]);

  const selected = useMemo(() => {
    if (!Array.isArray(results) || !selectedId) return null;
    return results.find((r) => r.id === selectedId) || null;
  }, [results, selectedId]);

  if (!open) return null;

  return (
    <div className="page-config-overlay" role="dialog" aria-modal="true" aria-label="Buscar impresora">
      <div className="page-config-dialog" style={{ width: 620 }}>
        <h3 style={{ marginTop: 0 }}>Buscar impresora</h3>

        <div className="page-config-row" style={{ gap: 10, alignItems: "end", flexWrap: "wrap" }}>
          <label className="page-config-label" style={{ flex: "0 0 180px" }}>
            Buscar por
            <select className="page-config-input" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="name">Nombre</option>
              <option value="ip">IP</option>
            </select>
          </label>

          <label className="page-config-label" style={{ flex: "1 1 260px" }}>
            Texto
            <input
              className="page-config-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(String(e.target.value || "").toUpperCase())}
              placeholder={mode === "name" ? "Ej. ZEBRA" : "Ej. 192.168.1.10"}
            />
          </label>

          <button
            className="btn btn-primary"
            type="button"
            onClick={async () => {
              const q = String(query || "").trim();
              if (!q) {
                setResults([]);
                setSelectedId("");
                return;
              }

              try {
                setIsSearching(true);
                if (mode === "name" && typeof onSearchByName === "function") {
                  const fetched = await onSearchByName(q);
                  setResults(Array.isArray(fetched) ? fetched : []);
                  if (Array.isArray(fetched) && fetched.length === 1) setSelectedId(fetched[0].id);
                  if (!Array.isArray(fetched) || fetched.length !== 1) setSelectedId("");
                  return;
                }

                // Fallback local (por IP o si no hay handler remoto)
                const list = Array.isArray(printers) ? printers : [];
                const needle = q.toUpperCase();
                const filtered = list.filter((p) => {
                  const name = String(p?.name || "").toUpperCase();
                  const ip = String(p?.ip || "").toUpperCase();
                  return mode === "ip" ? ip.includes(needle) : name.includes(needle);
                });
                setResults(filtered);
                if (filtered.length === 1) setSelectedId(filtered[0].id);
                if (filtered.length !== 1) setSelectedId("");
              } finally {
                setIsSearching(false);
              }
            }}
            style={{ height: 36, padding: "10px 14px" }}
            disabled={isSearching}
          >
            {isSearching ? "Buscando…" : "Buscar"}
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
                    <th style={{ width: 150 }}>IP</th>
                    <th style={{ width: 110 }}>Puerto</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="radio"
                          name="printer-search"
                          checked={selectedId === p.id}
                          onChange={() => setSelectedId(p.id)}
                        />
                      </td>
                      <td>{p.name}</td>
                      <td className="muted">{p.ip || "—"}</td>
                      <td className="muted">{p.port ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="page-config-actions">
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" disabled={!selected} onClick={() => selected && onAccept(selected)}>
            Aceptar
          </button>
        </div>
      </div>
    </div>
  );
}
