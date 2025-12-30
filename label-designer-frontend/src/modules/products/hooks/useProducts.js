import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createProduct as createProductApi,
  fetchAllProducts,
  fetchProductByCode,
  fetchProductsByName,
  updateProduct as updateProductApi,
} from "../api/productsApi";

const STORAGE_KEY = "label-designer.products.v1";

function safeParse(json, fallback) {
  try {
    const value = JSON.parse(json);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

export function useProducts() {
  const [products, setProducts] = useState(() => {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    const parsed = raw ? safeParse(raw, []) : [];
    return Array.isArray(parsed) ? parsed : [];
  });

  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  const loadFromApi = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const apiItems = await fetchAllProducts();
      setProducts((prev) => {
        const byId = new Map();
        prev.forEach((p) => byId.set(p.id, p));
        apiItems.forEach((p) => {
          const existing = byId.get(p.id);
          byId.set(p.id, {
            ...existing,
            ...p,
          });
        });
        return Array.from(byId.values());
      });
      setIsLoading(false);
    } catch (err) {
      setIsLoading(false);
      setLoadError(err?.message || "No se pudo cargar productos");
    }
  }, []);

  const searchByName = useCallback(async (searchText) => {
    const q = String(searchText || "").trim();
    if (!q) return [];

    setIsLoading(true);
    setLoadError("");
    try {
      const matches = await fetchProductsByName(q);
      setIsLoading(false);
      return matches;
    } catch (err) {
      setIsLoading(false);
      setLoadError(err?.message || "No se pudo buscar productos");
      throw err;
    }
  }, []);

  const searchByCode = useCallback(async (productCode) => {
    const code = String(productCode || "").trim();
    if (!code) return [];

    setIsLoading(true);
    setLoadError("");
    try {
      const item = await fetchProductByCode(code);
      if (item && item.id) {
        setIsLoading(false);
        return [item];
      }

      setIsLoading(false);
      return [];
    } catch (err) {
      setIsLoading(false);
      setLoadError(err?.message || "No se pudo buscar productos");
      throw err;
    }
  }, []);

  const upsertProducts = useCallback((items) => {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return;
    setProducts((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p]));
      list.forEach((p) => {
        if (!p || !p.id) return;
        const existing = byId.get(p.id);
        byId.set(p.id, { ...existing, ...p, updatedAt: new Date().toISOString() });
      });
      return Array.from(byId.values());
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
    } catch {
      // ignore storage errors
    }
  }, [products]);

  const createProduct = useCallback(async (draft) => {
    const name = String(draft?.name || "").trim();
    const code = String(draft?.code || draft?.sku || "").trim();
    const customFields = draft?.customFields && typeof draft.customFields === "object" ? draft.customFields : {};

    if (!name) throw new Error("El nombre es obligatorio");
    if (!code) throw new Error("El código es obligatorio");

    const created = await createProductApi({
      productName: name,
      productCode: code,
      customFields,
    });

    if (created && created.id) {
      setProducts((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        byId.set(created.id, {
          ...byId.get(created.id),
          ...created,
        });
        return Array.from(byId.values());
      });
      return created;
    }

    // Si la API no devuelve el producto, refrescar lista.
    await loadFromApi();
    return null;
  }, [loadFromApi]);

  const updateProduct = useCallback(async (id, patch) => {
    const name = patch?.name != null ? String(patch.name).trim() : "";
    const code =
      patch?.code != null
        ? String(patch.code).trim()
        : patch?.sku != null
          ? String(patch.sku).trim()
          : "";
    const customFields =
      patch?.customFields && typeof patch.customFields === "object" ? patch.customFields : {};

    if (!id) throw new Error("El id es obligatorio");
    if (!name) throw new Error("El nombre es obligatorio");
    if (!code) throw new Error("El código es obligatorio");

    const updated = await updateProductApi({
      id,
      productName: name,
      productCode: code,
      customFields,
    });

    if (updated && updated.id) {
      setProducts((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        byId.set(updated.id, {
          ...byId.get(updated.id),
          ...updated,
          updatedAt: new Date().toISOString(),
        });
        return Array.from(byId.values());
      });
      return updated;
    }

    // Si la API no devuelve entidad, refrescar lista.
    await loadFromApi();
    return null;
  }, [loadFromApi]);

  const deleteProduct = useCallback((id) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const sortedProducts = useMemo(() => {
    return [...products].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [products]);

  return {
    products: sortedProducts,
    isLoading,
    loadError,
    loadFromApi,
    createProduct,
    updateProduct,
    deleteProduct,
    searchByName,
    searchByCode,
    upsertProducts,
  };
}
