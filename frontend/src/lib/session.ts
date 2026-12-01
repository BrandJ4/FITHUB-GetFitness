import type { Role } from "../types";

const CLAVE = "fithub.sesion.v2";
const CLAVE_ANTERIOR = "fithub.sesion.v1";

export interface Usuario {
  id_usuario: number;
  email: string;
  rol: Role;
  nombre: string;
  id_socio: number | null;
  dni?: string | null;
  telefono?: string | null;
}

export interface Sesion {
  role: Role | null;
  socioId: number | null;
  token: string | null;
  usuario: Usuario | null;
}

const VACIA: Sesion = { role: null, socioId: null, token: null, usuario: null };

export function getSession(): Sesion {
  try {
    const raw = localStorage.getItem(CLAVE);
    if (!raw) {
      localStorage.removeItem(CLAVE_ANTERIOR);
      return { ...VACIA };
    }
    const datos = JSON.parse(raw) as Partial<Sesion>;
    const usuario = (datos.usuario ?? null) as Usuario | null;
    return {
      role: (datos.role as Role) ?? usuario?.rol ?? null,
      socioId: datos.socioId ?? usuario?.id_socio ?? null,
      token: datos.token ?? null,
      usuario,
    };
  } catch {
    return { ...VACIA };
  }
}

export function saveSession(sesion: Sesion): void {
  localStorage.setItem(CLAVE, JSON.stringify(sesion));
}

export function clearSession(): void {
  localStorage.removeItem(CLAVE);
  localStorage.removeItem(CLAVE_ANTERIOR);
}

/** El backend devolvió 401: se limpia la sesión y la app vuelve al login. */
export const EVENTO_SESION_EXPIRADA = "fithub:sesion-expirada";

const CLAVE_SOCIO = "fithub.socioActivo.v1";

/** Socio seleccionado por el entrenador entre vistas (no es una credencial). */
export function getSocioActivo(): number | null {
  const raw = localStorage.getItem(CLAVE_SOCIO);
  const n = Number(raw);
  return raw && Number.isFinite(n) && n > 0 ? n : null;
}

export function setSocioActivo(id: number): void {
  localStorage.setItem(CLAVE_SOCIO, String(id));
}

export const ROLES: Role[] = ["admin", "recepcion", "entrenador", "socio"];

export const ROLE_META: Record<Role, { label: string; name: string; initials: string }> = {
  admin: { label: "Administrador", name: "Administración", initials: "AD" },
  recepcion: { label: "Recepción", name: "Recepción", initials: "RC" },
  entrenador: { label: "Entrenador", name: "Entrenador", initials: "EN" },
  socio: { label: "Socio", name: "Socio", initials: "SO" },
};

/** Iniciales a partir del nombre real del usuario. */
export function inicialesNombre(nombre: string | null | undefined, respaldo = "FT"): string {
  const partes = String(nombre || "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return respaldo;
  const iniciales = partes.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");
  return iniciales || respaldo;
}
