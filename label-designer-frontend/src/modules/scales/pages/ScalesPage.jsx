import { useEffect, useMemo, useRef, useState } from "react";
import ScaleSearchModal from "../components/ScaleSearchModal";
import ScaleUpsertModal from "../components/ScaleUpsertModal";
import ScalesTable from "../components/ScalesTable";
import { useScales } from "../hooks/useScales";
import { useAlert } from "../../alerts/useAlert";

export default function ScalesPage() {
  const { scales, isLoading, loadError, loadFromApi, createScale, updateScale, deleteScale } = useScales();
  const [editing, setEditing] = useState(null);

  const { showError, showSuccess } = useAlert();
  const lastLoadErrorRef = useRef("");

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [onlyScaleId, setOnlyScaleId] = useState("");
  const [isUpsertOpen, setIsUpsertOpen] = useState(false);

  useEffect(() => {
    loadFromApi();
  }, [loadFromApi]);

  useEffect(() => {
    if (!loadError) return;
    if (lastLoadErrorRef.current === loadError) return;
    lastLoadErrorRef.current = loadError;
    showError(loadError);
  }, [loadError, showError]);

  const formMode = editing ? "edit" : "create";
  const initialValue = useMemo(
    () => (editing ? { name: editing.name, ip: editing.ip, port: editing.port } : null),
    [editing]
  );

  return (
    <div className="page">
      <div className="page-header">
        <h2 className="page-title">Básculas</h2>
        <div className="page-subtitle">
          Agrega, modifica y borra básculas. {isLoading ? "Cargando…" : loadError ? `Error: ${loadError}` : ""}
        </div>
      </div>

      <ScaleUpsertModal
        open={isUpsertOpen}
        mode={formMode}
        initialValue={initialValue}
        onClose={() => {
          setIsUpsertOpen(false);
          setEditing(null);
        }}
        onSubmit={async (draft) => {
          if (editing) {
            return await updateScale(editing.id, draft);
          }
          return await createScale(draft);
        }}
      />

      <ScaleSearchModal
        open={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        scales={scales}
        onAccept={(scale) => {
          setOnlyScaleId(scale?.id || "");
          showSuccess("Báscula cargada");
          setIsSearchOpen(false);
        }}
      />

      <ScalesTable
        scales={onlyScaleId ? scales.filter((s) => s.id === onlyScaleId) : scales}
        onEdit={(s) => {
          setEditing(s);
          setIsUpsertOpen(true);
        }}
        onDelete={(s) => {
          const ok = confirm(`¿Borrar la báscula "${s.name}"?`);
          if (!ok) return;
          deleteScale(s.id);
          showSuccess("Báscula eliminada");
          if (onlyScaleId === s.id) setOnlyScaleId("");
          if (editing?.id === s.id) setEditing(null);
        }}
        onSearchClick={() => setIsSearchOpen(true)}
        onAddClick={() => {
          setEditing(null);
          setIsUpsertOpen(true);
        }}
      />
    </div>
  );
}
