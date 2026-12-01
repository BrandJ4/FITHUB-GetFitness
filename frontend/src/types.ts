export type Role = "admin" | "recepcion" | "entrenador" | "socio";

export interface Usuario {
  id_usuario: number;
  email: string;
  rol: Role;
  nombre: string;
  id_socio: number | null;
  dni?: string | null;
  telefono?: string | null;
}

/** Registro genérico devuelto por la API (filas de RealDictCursor). */
export type Rec = Record<string, any>;

export interface ViewProps {
  go: (page: string) => void;
  notify: (message: string) => void;
  role: Role;
  socioId: number | null;
  setSocioId: (id: number) => void;
  health: Rec | null;
  online: boolean;
  usuario?: Usuario | null;
}

export interface NavItem {
  id: string;
  label: string;
  icon: string;
}

export interface Prediccion {
  prob_abandono: number;
  nivel_riesgo: "Alto" | "Medio" | "Bajo";
  accion_seguimiento: string;
  rutina_recomendada: string;
  rutina_actual: string;
  cambiar_rutina: number;
}
