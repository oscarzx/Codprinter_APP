// Guarda la plantilla como archivo JSON
export function saveTemplate(elements, canvasConfig) {
  const template = {
    elements,
    canvas: canvasConfig,
  };
  const blob = new Blob([JSON.stringify(template, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = "plantilla-etiqueta.json";
  a.click();
  URL.revokeObjectURL(url);
}

// Carga la plantilla desde archivo JSON
export function loadTemplate(file, onLoad) {
  const reader = new FileReader();
  reader.onload = (evt) => {
    try {
      const data = JSON.parse(evt.target.result);
      onLoad(data);
    } catch {
      alert("Archivo de plantilla inválido");
    }
  };
  reader.readAsText(file);
}