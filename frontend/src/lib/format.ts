import type { Tone } from "../components/ui";

export const OBJETIVOS: Record<number, string> = {
  0: "Bajar de peso",
  1: "Ganar masa muscular",
  2: "Mejorar resistencia",
};
export const NIVELES: Record<number, string> = { 1: "Principiante", 2: "Intermedio", 3: "Avanzado" };
export const RUTINAS: Record<number, string> = {
  0: "Cardio + fuerza ligera",
  1: "Hipertrofia (pesas)",
  2: "Resistencia y funcional",
  3: "Rutina mixta guiada",
};
export const PLANES: Record<number, string> = { 1: "Mensual", 3: "Trimestral", 6: "Semestral" };
export const PRECIOS_PLAN: Record<number, number> = { 1: 80, 3: 210, 6: 380 };
export const METODOS = ["Yape", "Plin", "Tarjeta", "Efectivo"];

export function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function fmtDate(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  const d = typeof v === "string" || typeof v === "number" ? new Date(v) : v as Date;
  if (Number.isNaN(d.getTime())) return String(v);
  return new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

export function fmtDateTime(v: unknown): string {
  if (!v) return "—";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return new Intl.DateTimeFormat("es-PE", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(d);
}

export function money(v: unknown): string {
  return "S/ " + num(v).toFixed(2);
}

export function pct(v: unknown): string {
  return (num(v) * 100).toFixed(0) + "%";
}

export function iniciales(texto: string): string {
  return texto.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase() || "GF";
}

export function etiquetaSocio(id: unknown): string {
  return "Socio #" + String(id ?? "—").padStart(4, "0");
}

/** Nombre real del socio; si aún no tiene identidad, cae al ID. */
export function nombreSocio(socio: Record<string, any> | null | undefined): string {
  return String(socio?.nombre || etiquetaSocio(socio?.id_socio));
}

export function dniSocio(socio: Record<string, any> | null | undefined): string {
  return socio?.dni ? `DNI ${socio.dni}` : "DNI pendiente";
}

/** "Nombre · DNI 12345678" para listas y opciones. */
export function etiquetaPersona(socio: Record<string, any> | null | undefined): string {
  const nombre = nombreSocio(socio);
  return socio?.dni ? `${nombre} · DNI ${socio.dni}` : nombre;
}

export const METODO_ICONO: Record<string, string> = {
  Yape: "card", Plin: "card", Tarjeta: "card", Efectivo: "card",
};

export function estadoPagoTone(estado: unknown): Tone {
  const valor = String(estado || "").toLowerCase();
  if (valor === "pagado") return "green";
  if (valor === "pendiente") return "amber";
  if (valor === "anulado") return "red";
  return "gray";
}

export function estadoPagoLabel(estado: unknown): string {
  const valor = String(estado || "").toLowerCase();
  if (valor === "pagado") return "Pagado";
  if (valor === "pendiente") return "Pendiente";
  if (valor === "anulado") return "Anulado";
  return "—";
}

export function planLabel(meses: unknown): string {
  return PLANES[num(meses)] || (meses ? `${meses} meses` : "—");
}

export function rutinaLabel(rutina: unknown): string {
  if (rutina === null || rutina === undefined || rutina === "") return "Sin asignar";
  if (RUTINAS[num(rutina)]) return RUTINAS[num(rutina)];
  return String(rutina);
}

export function estadoPorDias(dias: unknown): { label: string; tone: Tone } {
  if (dias === null || dias === undefined) return { label: "Sin pago", tone: "gray" };
  const d = num(dias);
  if (d < 0) return { label: "Vencida", tone: "red" };
  if (d <= 7) return { label: "Por vencer", tone: "amber" };
  return { label: "Activa", tone: "green" };
}

export function tonoRiesgo(nivel: unknown): Tone {
  if (nivel === "Alto") return "red";
  if (nivel === "Medio") return "amber";
  return "green";
}

export function colorProb(prob: unknown): string {
  const p = num(prob);
  return p > 0.7 ? "#df5656" : p > 0.4 ? "#e9a323" : "#10b981";
}

export function cortar(texto: unknown, n = 14): string {
  const s = String(texto ?? "");
  return s.length > n * 2 + 1 ? s.slice(0, n) + "…" + s.slice(-n) : s;
}

/** Fecha local en formato YYYY-MM-DD (sin el desfase UTC de toISOString). */
export function hoyISO(base: Date = new Date()): string {
  const d = new Date(base.getTime() - base.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 10);
}

export function sumarMeses(iso: string | null | undefined, meses: number): string {
  const d = new Date(`${iso || hoyISO()}T00:00:00`);
  const dia = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + meses);
  const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(dia, ultimo));
  return hoyISO(d);
}

export function sumarDias(iso: string | null | undefined, dias: number): string {
  const d = new Date(`${iso || hoyISO()}T00:00:00`);
  d.setDate(d.getDate() + dias);
  return hoyISO(d);
}

/** Estado efectivo de un pago (incluye la anulación automática por plazo). */
export function estadoPagoDe(pago: Record<string, any> | null | undefined): string {
  return String(pago?.estado_efectivo || pago?.estado_pago || "").toLowerCase();
}

export function fechaCortaHora(v: unknown): string {
  if (!v) return "—";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
}

/** Filtros de las matrices de asistencia (socio x día). */
export const PERIODOS = [
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Mes" },
  { id: "anio", label: "Año" },
] as const;

/** Filtros de las series de progreso, incluyendo el detalle del día. */
export const PERIODOS_DETALLE = [
  { id: "dia", label: "Día" },
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Mes" },
  { id: "anio", label: "Año" },
] as const;
