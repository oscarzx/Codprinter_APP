import { useEffect, useMemo, useRef, useState } from "react";
import ProductSearchModal from "../components/ProductSearchModal";
import ProductUpsertModal from "../components/ProductUpsertModal";
import ProductsTable from "../components/ProductsTable";
import { useProducts } from "../hooks/useProducts";
import { useAlert } from "../../alerts/useAlert";

export default function ProductsPage() {
  const {
    products,
    isLoading,
    loadError,
    loadFromApi,
    createProduct,
    updateProduct,
    deleteProduct,
    searchByName,
    searchByCode,
    upsertProducts,
  } = useProducts();
  const [editing, setEditing] = useState(null);
  const { showError, showSuccess } = useAlert();
  const lastLoadErrorRef = useRef("");

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [onlyProductId, setOnlyProductId] = useState("");
  const [isUpsertOpen, setIsUpsertOpen] = useState(false);

  const formMode = editing ? "edit" : "create";
  const initialValue = useMemo(
    () =>
      editing
        ? {
            name: editing.name,
            code: editing.code,
            customFields: editing.customFields,
          }
        : null,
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
        <h2 className="page-title">Productos</h2>
        <div className="page-subtitle">
          Agrega, modifica y borra productos.{" "}
          {isLoading ? "Cargando…" : loadError ? `Error: ${loadError}` : ""}
        </div>
      </div>

      <ProductUpsertModal
        open={isUpsertOpen}
        mode={formMode}
        initialValue={initialValue}
        isBusy={isLoading}
        onClose={() => {
          setIsUpsertOpen(false);
          setEditing(null);
        }}
        onSubmit={async (draft) => {
          if (editing) {
            await updateProduct(editing.id, {
              ...draft,
              customFields: {
                ...(editing.customFields || {}),
                ...(draft?.customFields || {}),
              },
            });
            return;
          }
          await createProduct(draft);
        }}
      />

      <ProductSearchModal
        open={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        isBusy={isLoading}
        searchByName={async (q) => {
          try {
            return await searchByName(q);
          } catch (err) {
            showError(err?.message || "No se pudo buscar");
            return [];
          }
        }}
        searchByCode={async (q) => {
          try {
            return await searchByCode(q);
          } catch (err) {
            showError(err?.message || "No se pudo buscar");
            return [];
          }
        }}
        onAccept={(product) => {
          upsertProducts([product]);
          setOnlyProductId(product?.id || "");
          showSuccess("Producto cargado");
          setIsSearchOpen(false);
        }}
      />

      <ProductsTable
        products={onlyProductId ? products.filter((p) => p.id === onlyProductId) : products}
        onEdit={(p) => {
          setEditing(p);
          setIsUpsertOpen(true);
        }}
        onDelete={(p) => {
          const ok = confirm(`¿Borrar el producto "${p.name}"?`);
          if (!ok) return;
          deleteProduct(p.id);
          showSuccess("Producto eliminado");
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
