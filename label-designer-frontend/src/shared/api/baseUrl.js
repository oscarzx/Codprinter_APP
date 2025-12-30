// Centraliza la URL base de la API.
// Si existe la variable de entorno de Vite, la usa; sino, cae al valor por defecto.

export const BASE_URL = (import.meta.env?.VITE_API_BASE_URL || "http://192.168.1.26:9190").replace(/\/+$/, "");

//export const BASE_URL = (import.meta.env?.VITE_API_BASE_URL || "https://localhost:7268").replace(/\/+$/, "");

