import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./alerts.css";
import { AlertContext } from "./alertContext";

function titleForType(type) {
  if (type === "success") return "Éxito";
  if (type === "warning") return "Advertencia";
  return "Error";
}

function extractAlertMessage(input) {
  if (input == null) return "";

  // Si nos pasan Error/objeto
  if (typeof input === "object") {
    const msg = input?.message;
    if (typeof msg === "string") return extractAlertMessage(msg);
    return String(input);
  }

  const text = String(input).trim();
  if (!text) return "";

  // Si el backend devuelve JSON como texto: {"error":"..."}
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object") {
        const candidate =
          (typeof parsed.error === "string" && parsed.error) ||
          (typeof parsed.message === "string" && parsed.message) ||
          (typeof parsed.title === "string" && parsed.title);
        if (candidate) return String(candidate).trim();
      }
    } catch {
      // ignore
    }
  }

  return text;
}

export function AlertProvider({ children }) {
  const [alerts, setAlerts] = useState([]);
  const nextId = useRef(1);
  const timersRef = useRef(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      // cleanup timers on unmount
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const dismiss = useCallback((id) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const show = useCallback(
    ({ type = "success", message, title }) => {
      const text = extractAlertMessage(message);
      if (!text) return null;

      const id = nextId.current++;
      setAlerts((prev) => [
        { id, type, title: String(title || "") || titleForType(type), message: text },
        ...prev,
      ]);

      // Auto-dismiss fijo a 3 segundos
      const timer = setTimeout(() => {
        dismiss(id);
      }, 3000);
      timersRef.current.set(id, timer);

      return id;
    },
    [dismiss]
  );

  const api = useMemo(() => {
    return {
      show,
      showSuccess: (message, title) => show({ type: "success", message, title }),
      showWarning: (message, title) => show({ type: "warning", message, title }),
      showError: (message, title) => show({ type: "error", message, title }),
      dismiss,
      clear: () => setAlerts([]),
    };
  }, [dismiss, show]);

  return (
    <AlertContext.Provider value={api}>
      {children}
      <div className="alerts-host" role="region" aria-label="Notificaciones">
        {alerts.map((a) => (
          <div
            key={a.id}
            className={`alert alert--${a.type}`}
            role={a.type === "error" ? "alert" : "status"}
            aria-live={a.type === "error" ? "assertive" : "polite"}
          >
            <div className="alert-body">
              <div className="alert-title">{a.title}</div>
              <p className="alert-message">{a.message}</p>
            </div>
            <button className="alert-close" type="button" onClick={() => dismiss(a.id)} aria-label="Cerrar">
              ×
            </button>
          </div>
        ))}
      </div>
    </AlertContext.Provider>
  );
}
