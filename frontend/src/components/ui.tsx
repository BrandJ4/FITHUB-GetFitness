import type { CSSProperties, FormEvent, ReactNode } from "react";
import Icon from "./Icon";

export type Tone = "green" | "amber" | "red" | "blue" | "gray" | "violet";

export function Button({
  children, variant = "primary", icon, onClick, type = "button", disabled = false, loading = false, style,
}: {
  children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: string; onClick?: () => void; type?: "button" | "submit"; disabled?: boolean; loading?: boolean; style?: CSSProperties;
}) {
  return (
    <button className={`btn btn-${variant}`} onClick={onClick} type={type} disabled={disabled || loading} style={style}>
      {loading ? <span className="spinner" style={{ width: 15, height: 15, margin: 0, borderWidth: 2 }} /> : icon && <Icon name={icon} size={17} />}
      <span>{children}</span>
    </button>
  );
}

export function Badge({ children, tone = "gray" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`badge badge-${tone}`}><span className="badge-dot" />{children}</span>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return <div className="page-title"><div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Info({ label, value }: { label: string; value: ReactNode }) {
  return <div className="info"><span>{label}</span><strong>{value}</strong></div>;
}

export function Modal({
  title, subtitle, onClose, children, wide = false,
}: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className={`modal${wide ? " modal-wide" : ""}`}>
        <div className="modal-head">
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return <div className="empty"><span><Icon name="search" /></span><h3>{title}</h3><p>{text}</p></div>;
}

export function MiniStat({ label, value, note, tone = "blue" }: { label: string; value: ReactNode; note: string; tone?: Tone }) {
  return <Card className="mini-stat"><span>{label}</span><strong>{value}</strong><small className={`text-${tone}`}>{note}</small></Card>;
}

export function AlertRow({ initials, name, detail, tone }: { initials: string; name: string; detail: string; tone: Tone }) {
  return (
    <div className="alert-row">
      <span className={`avatar tint-${tone}`}>{initials}</span>
      <div><strong>{name}</strong><span>{detail}</span></div>
      <Badge tone={tone}>{tone === "red" ? "Prioritaria" : tone === "amber" ? "Seguimiento" : "Al día"}</Badge>
    </div>
  );
}

export function Loading({ texto = "Consultando la API de GET FITNESS GYM…" }: { texto?: string }) {
  return <div className="loading"><div className="spinner" /><div>{texto}</div></div>;
}

export function ErrorBox({ mensaje, onRetry }: { mensaje: string; onRetry?: () => void }) {
  return (
    <div className="error-box">
      <strong>No se pudo cargar la información</strong>
      <div>{mensaje}</div>
      {onRetry && <Button variant="secondary" icon="refresh" onClick={onRetry}>Reintentar</Button>}
    </div>
  );
}

export function CacheNote({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return <div className="cache-note"><Icon name="wifiOff" size={13} />Datos guardados del último acceso (offline)</div>;
}

export function ProgressBar({ value, color = "#10b981" }: { value: number; color?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return <div className="member-progress"><i style={{ width: `${v}%`, background: color }} /></div>;
}

export function CopyButton({ texto, onDone }: { texto: string; onDone?: (m: string) => void }) {
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      onDone?.("Copiado al portapapeles");
    } catch {
      onDone?.("No se pudo copiar automáticamente");
    }
  };
  return <Button variant="secondary" icon="copy" onClick={copiar}>Copiar</Button>;
}

export function SubmitForm({ children, onSubmit }: { children: ReactNode; onSubmit: (e: FormEvent<HTMLFormElement>) => void }) {
  return <form onSubmit={onSubmit}>{children}</form>;
}
