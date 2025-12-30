import { Outlet } from "react-router-dom";
import Toolbar from "../label-editor/components/Toolbar";
import "../label-editor/styles/editor.css";

export default function AppLayout() {
  return (
    <div className="app-shell">
      <Toolbar />
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
