/** Gráficos ligeros en SVG/CSS construidos con datos reales de la API. */
import type { Tone } from "./ui";

const COLORES: Record<Tone, string> = {
  green: "#10b981", amber: "#e9a323", red: "#df5656",
  blue: "#3678e8", gray: "#cbd5d0", violet: "#6554e9",
};

export function BarChart({ values, labels }: { values: number[]; labels: string[] }) {
  const max = Math.max(1, ...values);
  return (
    <div className="bar-chart">
      <div className="chart-lines"><i /><i /><i /><i /></div>
      {values.map((v, i) => (
        <div className="bar-col" key={i}>
          <span className={v === max ? "peak" : ""} style={{ height: `${Math.max(3, (v / max) * 100)}%` }}>
            {v === max && <b>{v}</b>}
          </span>
          <small>{labels[i] ?? ""}</small>
        </div>
      ))}
    </div>
  );
}

export function Donut({ segments }: { segments: { label: string; value: number; tone: Tone }[] }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  let acumulado = 0;
  const partes = segments.map((s) => {
    const inicio = total ? (acumulado / total) * 100 : 0;
    acumulado += s.value;
    const fin = total ? (acumulado / total) * 100 : 0;
    return `${COLORES[s.tone]} ${inicio}% ${fin}%`;
  });
  return (
    <div className="ring-row">
      <div className="ring" style={{ background: total ? `conic-gradient(${partes.join(",")})` : "#ebefed" }}>
        <div><strong>{total}</strong><span>socios</span></div>
      </div>
      <div className="mini-stats">
        {segments.map((s) => (
          <p key={s.label}><i style={{ background: COLORES[s.tone] }} />{s.label}<strong>{s.value}</strong></p>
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
