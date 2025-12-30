import { Navigate, Route, Routes } from "react-router-dom";
import AppLayout from "./modules/layout/AppLayout";
import LabelEditorPage from "./modules/label-editor/pages/LabelEditorPage";
import ProductsPage from "./modules/products/pages/ProductsPage";
import PrintersPage from "./modules/printers/pages/PrintersPage";
import WeighingPage from "./modules/weighing/pages/WeighingPage";
import ScalesPage from "./modules/scales/pages/ScalesPage";

function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Navigate to="/etiquetas" replace />} />
        <Route path="/etiquetas" element={<LabelEditorPage />} />
        <Route path="/productos" element={<ProductsPage />} />
        <Route path="/impresoras" element={<PrintersPage />} />
        <Route path="/pesaje" element={<WeighingPage />} />
        <Route path="/basculas" element={<ScalesPage />} />
      </Route>
    </Routes>
  )
}

export default App
