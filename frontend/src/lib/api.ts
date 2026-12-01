/**
 * Cliente HTTP de FitHub PWA. Todas las vistas consumen la API real de FastAPI.
 * VITE_API_URL permite apuntar a otro host sin tocar el código.
 */
import { EVENTO_SESION_EXPIRADA, getSession } from "./session";

export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return API_URL + (path.startsWith("/") ? path : "/" + path);
}

function mensajeDeError(detail: unknown): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object") {
    const datos = detail as Record<string, unknown>;
    for (const clave of ["mensaje", "message", "detail"]) {
      const mensaje = mensajeDeError(datos[clave]);
      if (mensaje !== "Error en la API") return mensaje;
    }
  }
  return "Error en la API";
}

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, detail: unknown) {
    super(mensajeDeError(detail));
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const control = new AbortController();
  const temporizador = window.setTimeout(() => control.abort(), 20000);
  const token = getSession().token;
  try {
    const respuesta = await fetch(apiUrl(path), {
      ...init,
      signal: control.signal,
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
    });
    const texto = await respuesta.text();
    let cuerpo: unknown = null;
    if (texto) {
      try {
        cuerpo = JSON.parse(texto);
      } catch {
        cuerpo = texto;
      }
    }
    if (respuesta.status === 401 && !path.startsWith("/auth/")) {
      window.dispatchEvent(new Event(EVENTO_SESION_EXPIRADA));
    }
    if (!respuesta.ok) throw new ApiError(respuesta.status, cuerpo);
    return cuerpo as T;
  } finally {
    window.clearTimeout(temporizador);
  }
}

export const api = {
  get: <T = any>(path: string) => request<T>(path),
  post: <T = any>(path: string, cuerpo: unknown) =>
    request<T>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    }),
  postForm: <T = any>(path: string, formData: FormData) =>
    request<T>(path, { method: "POST", body: formData }),
};

/** Nombres de endpoints exactamente como están expuestos en backend/main.py. */
export const ep = {
  health: "/health",
  login: "/auth/login",
  me: "/auth/me",
  esquema: "/admin/esquema",
  socios: (q = "") => "/socios" + q,
  socio: (id: number) => `/socios/${id}`,
  crearSocio: "/socios",
  cargarCsv: "/socios/cargar-csv",
  riesgo: (q = "") => "/riesgo" + q,
  ultimoPago: (limit = 100) => `/vistas/ultimo-pago?limit=${limit}`,
  vencimientos: (q = "") => "/vistas/vencimientos" + (q ? "?" + q : ""),
  integracion: (limit = 500) => `/vistas/integracion?limit=${limit}`,
  kpis: "/kpis",
  predecir: "/ml/predecir",
  predecirLote: "/ml/predecir/lote",
  inferirRiesgo: (id: number) => `/ml/riesgo/${id}`,
  inferirTodos: "/ml/riesgo/todos",
  pagos: (q = "") => "/pagos" + q,
  pago: (id: number) => `/pagos/${id}`,
  crearPago: "/pagos",
  verificar: (hash: string) => `/pagos/verificar/${encodeURIComponent(hash)}`,
  auditoria: "/fitchain/auditoria",
  bloques: (skip = 0, limit = 20) => `/fitchain/bloques?skip=${skip}&limit=${limit}`,
  bloque: (indice: number) => `/fitchain/bloques/${indice}`,
  ancla: "/fitchain/ancla",
};

const API_PREFIXES = [
  "/health", "/auth", "/admin", "/socios", "/riesgo", "/vistas",
  "/kpis", "/ml", "/pagos", "/fitchain",
];

export function esApiUrl(url: string): boolean {
  try {
    const destino = new URL(url, window.location.href);
    if (destino.origin !== new URL(API_URL).origin) return false;
    return API_PREFIXES.some((p) => destino.pathname === p || destino.pathname.startsWith(p + "/"));
  } catch {
    return false;
  }
}
