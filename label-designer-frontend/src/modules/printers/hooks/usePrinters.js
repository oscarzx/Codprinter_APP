import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createPrinter as createPrinterApi,
  fetchAllPrinters,
  fetchPrintersByName,
  updatePrinter as updatePrinterApi,
} from "../api/printersApi";

const STORAGE_KEY = "label-designer.printers.v1";

function safeParse(json, fallback) {
  try {
    const value = JSON.parse(json);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

export function usePrinters() {
  const [printers, setPrinters] = useState(() => {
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
      const apiItems = await fetchAllPrinters();
      // Fuente de verdad: backend. Evita mezclar con registros viejos de localStorage.
      setPrinters(apiItems);
      setIsLoading(false);
    } catch (err) {
      setIsLoading(false);
      setLoadError(err?.message || "No se pudo cargar impresoras");
    }
  }, []);

  const upsertPrinters = useCallback((items) => {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return;
    setPrinters((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p]));
      list.forEach((p) => {
        if (!p || !p.id) return;
        byId.set(p.id, { ...byId.get(p.id), ...p, updatedAt: new Date().toISOString() });
      });
      return Array.from(byId.values());
    });
  }, []);

  const searchByName = useCallback(async (searchText) => {
    const q = String(searchText || "").trim();
    if (!q) return [];

    setIsLoading(true);
    setLoadError("");
    try {
      const matches = await fetchPrintersByName(q);
      upsertPrinters(matches);
      setIsLoading(false);
      return matches;
    } catch (err) {
      setIsLoading(false);
      setLoadError(err?.message || "No se pudo buscar impresoras");
      throw err;
    }
  }, [upsertPrinters]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(printers));
    } catch {
      // ignore storage errors
    }
  }, [printers]);

  const createPrinter = useCallback(async (draft) => {
    const name = String(draft?.name || "").trim();
    if (!name) throw new Error("El nombre es obligatorio");

    const ip = String(draft?.ip || "").trim();
    const port = draft?.port == null || draft?.port === "" ? null : Number(draft.port);
    const normalizedPort = Number.isFinite(port) ? port : null;

    const created = await createPrinterApi({
      printerName: name,
      printerIp: ip,
      printerPort: normalizedPort ?? 0,
    });

    if (created && created.id) {
      setPrinters((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        byId.set(created.id, {
          ...byId.get(created.id),
          ...created,
        });
        return Array.from(byId.values());
      });
      return created;
    }

    await loadFromApi();
    return null;
  }, [loadFromApi]);

  const updatePrinter = useCallback(async (id, patch) => {
    if (!id) throw new Error("El id es obligatorio");

    const current = printers.find((p) => p.id === id) || null;
    if (!current) throw new Error("No se encontró la impresora a modificar");

    const nextName = patch?.name != null ? String(patch.name).trim() : String(current?.name || "").trim();
    const nextIp = patch?.ip != null ? String(patch.ip).trim() : String(current?.ip || "").trim();

    const patchPort =
      patch?.port !== undefined
        ? patch?.port == null || patch?.port === ""
          ? null
          : Number(patch.port)
        : undefined;

    const normalizedPatchPort =
      patchPort === undefined ? undefined : Number.isFinite(patchPort) ? patchPort : null;

    const nextPort = normalizedPatchPort !== undefined ? normalizedPatchPort : (current?.port ?? null);

    if (!nextName) throw new Error("El nombre es obligatorio");

    const updated = await updatePrinterApi({
      id,
      printerName: nextName,
      printerIp: nextIp,
      printerPort: nextPort ?? 0,
    });

    if (updated && updated.id) {
      setPrinters((prev) => {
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

    await loadFromApi();
    return null;
  }, [loadFromApi, printers]);

  const deletePrinter = useCallback((id) => {
    setPrinters((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const sortedPrinters = useMemo(() => {
    return [...printers].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [printers]);

  return {
    printers: sortedPrinters,
    isLoading,
    loadError,
    loadFromApi,
    createPrinter,
    updatePrinter,
    deletePrinter,
    searchByName,
  };
}
