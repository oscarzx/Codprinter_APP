import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createWeighingScale as createWeighingScaleApi,
  fetchAllWeighingScales,
  updateWeighingScale as updateWeighingScaleApi,
} from "../api/scalesApi";

const STORAGE_KEY = "label-designer.scales.v1";

function safeParse(json, fallback) {
  try {
    const value = JSON.parse(json);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

export function useScales() {
  const [scales, setScales] = useState(() => {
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
      const apiItems = await fetchAllWeighingScales();
      // Fuente de verdad: backend. Evita mezclar con registros viejos de localStorage.
      setScales(apiItems);
      setIsLoading(false);
    } catch (err) {
      setIsLoading(false);
      setLoadError(err?.message || "No se pudo cargar básculas");
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(scales));
    } catch {
      // ignore storage errors
    }
  }, [scales]);

  const createScale = useCallback(async (draft) => {
    const name = String(draft?.name || "").trim();
    if (!name) throw new Error("El nombre es obligatorio");

    const ip = draft?.ip == null ? "" : String(draft.ip).trim();
    const port = draft?.port == null ? "" : String(draft.port).trim();

    const portNumber = port === "" ? null : Number(port);
    const normalizedPort = Number.isFinite(portNumber) ? portNumber : null;

    setIsLoading(true);
    setLoadError("");
    try {
      const created = await createWeighingScaleApi({
        weighingScaleName: name,
        weighingScaleIp: ip,
        weighingScalePort: normalizedPort ?? 0,
      });

      // Si la API devuelve entidad, usarla; si no, refrescar desde backend.
      const next =
        created && created.id
          ? created
          : null;

      if (next) {
        setScales((prev) => {
          const byId = new Map(prev.map((s) => [s.id, s]));
          byId.set(next.id, { ...byId.get(next.id), ...next });
          return Array.from(byId.values());
        });
        setIsLoading(false);
        return next;
      }

      await loadFromApi();

      setIsLoading(false);
      return null;
    } catch (err) {
      setIsLoading(false);
      setLoadError(err?.message || "No se pudo crear la báscula");
      throw err;
    }
  }, [loadFromApi]);

  const updateScale = useCallback(async (id, patch) => {
    if (!id) throw new Error("El id es obligatorio");

    const current = scales.find((s) => s.id === id) || null;
    if (!current) throw new Error("No se encontró la báscula a modificar");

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

    setIsLoading(true);
    setLoadError("");
    try {
      const updated = await updateWeighingScaleApi({
        id,
        name: nextName,
        ip: nextIp,
        port: nextPort ?? 0,
      });

      if (updated && updated.id) {
        setScales((prev) => {
          const byId = new Map(prev.map((s) => [s.id, s]));
          byId.set(updated.id, {
            ...byId.get(updated.id),
            ...updated,
            updatedAt: new Date().toISOString(),
          });
          return Array.from(byId.values());
        });
        setIsLoading(false);
        return updated;
      }

      await loadFromApi();
      setIsLoading(false);
      return null;
    } catch (err) {
      setIsLoading(false);
      setLoadError(err?.message || "No se pudo actualizar la báscula");
      throw err;
    }
  }, [loadFromApi, scales]);

  const deleteScale = useCallback((id) => {
    setScales((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const sortedScales = useMemo(() => {
    return [...scales].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [scales]);

  return {
    scales: sortedScales,
    isLoading,
    loadError,
    loadFromApi,
    createScale,
    updateScale,
    deleteScale,
  };
}
