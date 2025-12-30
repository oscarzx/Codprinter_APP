import { useLocation, useNavigate } from "react-router-dom";

export default function Toolbar() {
  const navigate = useNavigate();
  const location = useLocation();

  const isActive = (path) => {
    const p = location.pathname || "/";
    if (path === "/") return p === "/";
    return p === path || p.startsWith(path + "/");
  };

  return (
    <div className="toolbar">
      <h1>Maestros</h1>
      <button
        type="button"
        className={isActive("/pesaje") ? "is-active" : ""}
        onClick={() => navigate("/pesaje")}
      >
        Pesaje
      </button>
      <button
        type="button"
        className={isActive("/basculas") ? "is-active" : ""}
        onClick={() => navigate("/basculas")}
      >
        Básculas
      </button>
      <button
        type="button"
        className={isActive("/productos") ? "is-active" : ""}
        onClick={() => navigate("/productos")}
      >
        Productos
      </button>
      <button
        type="button"
        className={isActive("/impresoras") ? "is-active" : ""}
        onClick={() => navigate("/impresoras")}
      >
        Impresoras
      </button>
      <button
        type="button"
        className={isActive("/etiquetas") ? "is-active" : ""}
        onClick={() => navigate("/etiquetas")}
      >
        Etiquetas
      </button>
    </div>
  )
}
