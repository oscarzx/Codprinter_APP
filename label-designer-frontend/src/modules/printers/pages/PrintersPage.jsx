import { useEffect, useMemo, useRef, useState } from "react";
import PrintersTable from "../components/PrintersTable";
import PrinterSearchModal from "../components/PrinterSearchModal";
import PrinterUpsertModal from "../components/PrinterUpsertModal";
import { usePrinters } from "../hooks/usePrinters";
import { useAlert } from "../../alerts/useAlert";

export default function PrintersPage() {
  const { printers, isLoading, loadError, loadFromApi, createPrinter, updatePrinter, deletePrinter, searchByName } = usePrinters();
  const [editing, setEditing] = useState(null);

  const { showError, showSuccess } = useAlert();
  const lastLoadErrorRef = useRef("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isUpsertOpen, setIsUpsertOpen] = useState(false);
  const [onlyPrinterId, setOnlyPrinterId] = useState("");

  const formMode = editing ? "edit" : "create";
  const initialValue = useMemo(
    () => (editing ? { name: editing.name, ip: editing.ip, port: editing.port ?? "" } : null),
    [editing]
  );

  useEffect(() => {
    loadFromApi();
  }, [loadFromApi]);

  useEffect(() => {
    if (!loadError) return;
    if (lastLoadErrorRef.current === loadError) return;
    lastLoadErrorRef.current = loadError;
    showError(loadError);
  }, [loadError, showError]);

  return (
    <div className="page">
      <div className="page-header">
        <h2 className="page-title">Impresoras</h2>
        <div className="page-subtitle">
          Agrega, modifica y borra impresoras.{" "}
          {isLoading ? "Cargando…" : loadError ? `Error: ${loadError}` : ""}
        </div>
      </div>

      <PrinterUpsertModal
        open={isUpsertOpen}
        mode={formMode}
        initialValue={initialValue}
        onClose={() => {
          setIsUpsertOpen(false);
          setEditing(null);
        }}
        onSubmit={async (draft) => {
          try {
            if (editing) {
              await updatePrinter(editing.id, draft);
              return;
            }
            await createPrinter(draft);
          } catch (err) {
            showError(err?.message || "No se pudo guardar");
            throw err;
          }
        }}
      />

      <PrinterSearchModal
        open={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        printers={printers}
        onSearchByName={searchByName}
        onAccept={(printer) => {
          setOnlyPrinterId(printer?.id || "");
          showSuccess("Impresora cargada");
          setIsSearchOpen(false);
        }}
      />

      <PrintersTable
        printers={onlyPrinterId ? printers.filter((p) => p.id === onlyPrinterId) : printers}
        onEdit={(p) => {
          setEditing(p);
          setIsUpsertOpen(true);
        }}
        onDelete={(p) => {
          const ok = confirm(`¿Borrar la impresora "${p.name}"?`);
          if (!ok) return;
          deletePrinter(p.id);
          showSuccess("Impresora eliminada");
          if (onlyPrinterId === p.id) setOnlyPrinterId("");
          if (editing?.id === p.id) setEditing(null);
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
