/** Gráficos ligeros en SVG/CSS construidos con datos reales de la API. */
import { useState } from "react";
import type { Tone } from "./ui";

const COLORES: Record<Tone, string> = {
  green: "#10b981", amber: "#e9a323", red: "#df5656",
  blue: "#3678e8", gray: "#cbd5d0", violet: "#6554e9",
};

export function BarChart({
  values, labels, unidad = "", onSelect, seleccion,
}: {
  values: number[];
  labels: string[];
  unidad?: string;
  onSelect?: (indice: number) => void;
  seleccion?: number;
}) {
  const max = Math.max(1, ...values);
  return (
    <div className={`bar-chart${onSelect ? " interactive" : ""}`}>
      <div className="chart-lines"><i /><i /><i /><i /></div>
      {values.map((v, i) => (
        <div
          className={`bar-col${seleccion === i ? " selected" : ""}`}
          key={i}
          title={`${labels[i] ?? ""}: ${v}${unidad}`}
          onClick={onSelect ? () => onSelect(i) : undefined}
          role={onSelect ? "button" : undefined}
          tabIndex={onSelect ? 0 : undefined}
          onKeyDown={onSelect ? (e) => { if (e.key === "Enter" || e.key === " ") onSelect(i); } : undefined}
        >
          <span className={v === max && v > 0 ? "peak" : ""} style={{ height: `${Math.max(v ? 3 : 0, (v / max) * 100)}%` }}>
            <b>{v}</b>
          </span>
          <small>{labels[i] ?? ""}</small>
        </div>
      ))}
    </div>
  );
}

export function Donut({ segments }: { segments: { label: string; value: number; tone: Tone }[] }) {
  const [activo, setActivo] = useState<number | null>(null);
  const total = segments.reduce((s, x) => s + x.value, 0);
  let acumulado = 0;
  const partes = segments.map((s) => {
    const inicio = total ? (acumulado / total) * 100 : 0;
    acumulado += s.value;
    const fin = total ? (acumulado / total) * 100 : 0;
    return `${COLORES[s.tone]} ${inicio}% ${fin}%`;
  });
  const detalle = activo === null ? null : segments[activo];
  return (
    <div className="ring-row">
      <div
        className="ring"
        style={{ background: total ? `conic-gradient(${partes.join(",")})` : "#ebefed" }}
        onMouseLeave={() => setActivo(null)}
      >
        <div>
          <strong>{detalle ? detalle.value : total}</strong>
          <span>{detalle ? `${detalle.label} · ${((detalle.value / Math.max(1, total)) * 100).toFixed(0)}%` : "socios"}</span>
        </div>
      </div>
      <div className="mini-stats">
        {segments.map((s, i) => (
          <p
            key={s.label}
            className={activo === i ? "active" : ""}
            onMouseEnter={() => setActivo(i)}
            onMouseLeave={() => setActivo(null)}
            title={`${s.label}: ${s.value} socios (${((s.value / Math.max(1, total)) * 100).toFixed(1)}%)`}
          >
            <i style={{ background: COLORES[s.tone] }} />{s.label}<strong>{s.value}</strong>
            <small>{((s.value / Math.max(1, total)) * 100).toFixed(0)}%</small>
          </p>
        ))}
      </div>
    </div>
  );
}

export function Sparkline({ values, color = "#047857" }: { values: number[]; color?: string }) {
  if (values.length < 2) return <div className="loading">Se necesitan al menos dos registros.</div>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const rango = max - min || 1;
  const puntos = values.map((v, i) => {
    const x = (i / (values.length - 1)) * 100;
    const y = 100 - ((v - min) / rango) * 88 - 6;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <div className="mini-progress">
      <div className="progress-grid"><i /><i /><i /><i /></div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <polyline fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" points={puntos.join(" ")} />
        {puntos.map((p, i) => {
          const [x, y] = p.split(",");
          return <circle key={i} cx={x} cy={y} r="1.6" fill="#fff" stroke={color} strokeWidth="1.2" vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
    </div>
  );
}
