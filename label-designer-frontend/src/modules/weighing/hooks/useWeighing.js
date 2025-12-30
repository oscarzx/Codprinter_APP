import { useCallback, useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "label-designer.weighing.v1";

function safeParse(json, fallback) {
  try {
    const value = JSON.parse(json);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return String(Date.now());
}

export function useWeighingConfigs() {
  const [items, setItems] = useState(() => {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    const parsed = raw ? safeParse(raw, []) : [];
    return Array.isArray(parsed) ? parsed : [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore storage errors
    }
  }, [items]);

  const createItem = useCallback((draft) => {
    const name = String(draft?.name || "").trim();
    if (!name) throw new Error("El nombre es obligatorio");

    const scale = String(draft?.scale || "").trim();
    const port = String(draft?.port || "").trim();

    const next = {
      id: newId(),
      name,
      scale,
      port,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    setItems((prev) => [next, ...prev]);
    return next;
  }, []);

  const updateItem = useCallback((id, patch) => {
    const name = patch?.name != null ? String(patch.name).trim() : undefined;
    const scale = patch?.scale != null ? String(patch.scale).trim() : undefined;
    const port = patch?.port != null ? String(patch.port).trim() : undefined;

    setItems((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const next = {
          ...p,
          ...(name !== undefined ? { name } : null),
          ...(scale !== undefined ? { scale } : null),
          ...(port !== undefined ? { port } : null),
          updatedAt: new Date().toISOString(),
        };
        if (!String(next.name || "").trim()) throw new Error("El nombre es obligatorio");
        return next;
      })
    );
  }, []);

  const deleteItem = useCallback((id) => {
    setItems((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const sorted = useMemo(() => {
    return [...items].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [items]);

  return {
    items: sorted,
    createItem,
    updateItem,
    deleteItem,
  };
}
