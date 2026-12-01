import { useEffect, useState } from "react";
import type { NavItem, Role, ViewProps } from "../types";
import { ROLE_META, inicialesNombre, type Sesion } from "../lib/session";
import Icon from "./Icon";
import { AdminHome, Socios, Membresias } from "../views/admin/Dashboard";
import { Seguimiento, Reportes } from "../views/admin/Inteligencia";
import { Acceso, Consulta, Alertas as AlertasRecepcion } from "../views/recepcion/Views";
import { Asignados, Perfil, Rutinas as RutinasEntrenador, Progreso as ProgresoEntrenador } from "../views/entrenador/Views";
import { InicioSocio, MiRutina, MiProgreso, MiMembresia, MiAsistencia, Avisos } from "../views/socio/Views";

const navByRole: Record<Role, NavItem[]> = {
  admin: [
    { id: "inicio", label: "Resumen", icon: "grid" },
    { id: "socios", label: "Socios", icon: "users" },
    { id: "membresias", label: "Membresías y pagos", icon: "card" },
    { id: "inteligente", label: "Seguimiento inteligente", icon: "spark" },
    { id: "reportes", label: "Reportes", icon: "chart" },
  ],
  recepcion: [
    { id: "acceso", label: "Control de acceso", icon: "scan" },
    { id: "consulta", label: "Consulta rápida", icon: "search" },
    { id: "alertas", label: "Alertas", icon: "bell" },
  ],
  entrenador: [
    { id: "asignados", label: "Mis socios", icon: "users" },
    { id: "perfil", label: "Seguimiento", icon: "activity" },
    { id: "rutinas", label: "Rutinas", icon: "clipboard" },
    { id: "progreso", label: "Progreso físico", icon: "chart" },
  ],
  socio: [
    { id: "mi-inicio", label: "Inicio", icon: "home" },
    { id: "mi-rutina", label: "Mi rutina", icon: "activity" },
    { id: "mi-progreso", label: "Mi progreso", icon: "chart" },
    { id: "mi-membresia", label: "Membresía", icon: "card" },
    { id: "mi-asistencia", label: "Asistencia", icon: "calendar" },
    { id: "notificaciones", label: "Avisos", icon: "bell" },
  ],
};

function Logo() {
  return <div className="logo">F</div>;
}

function Router({ role, page, vp }: { role: Role; page: string; vp: ViewProps }) {
  if (role === "admin") {
    if (page === "socios") return <Socios {...vp} />;
    if (page === "membresias") return <Membresias {...vp} />;
    if (page === "inteligente") return <Seguimiento {...vp} />;
    if (page === "reportes") return <Reportes {...vp} />;
    return <AdminHome {...vp} />;
  }
  if (role === "recepcion") {
    if (page === "consulta") return <Consulta {...vp} />;
    if (page === "alertas") return <AlertasRecepcion {...vp} />;
    return <Acceso {...vp} />;
  }
  if (role === "entrenador") {
    if (page === "perfil") return <Perfil {...vp} />;
    if (page === "rutinas") return <RutinasEntrenador {...vp} />;
    if (page === "progreso") return <ProgresoEntrenador {...vp} />;
    return <Asignados {...vp} />;
  }
  if (page === "mi-rutina") return <MiRutina {...vp} />;
  if (page === "mi-progreso") return <MiProgreso {...vp} />;
  if (page === "mi-membresia") return <MiMembresia {...vp} />;
  if (page === "mi-asistencia") return <MiAsistencia {...vp} />;
  if (page === "notificaciones") return <Avisos {...vp} />;
  return <InicioSocio {...vp} />;
}

export default function Shell({
  session, health, online, setSocioId, onLogout,
}: {
  session: Sesion; health: any; online: boolean;
  setSocioId: (id: number) => void; onLogout: () => void;
}) {
  const role = session.role as Role;
  const menuInicial = new URLSearchParams(window.location.search).get("view") || "";
  const [page, setPage] = useState(() =>
    navByRole[role].some((n) => n.id === menuInicial) ? menuInicial : navByRole[role][0].id,
  );
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (!navByRole[role].some((n) => n.id === page)) setPage(navByRole[role][0].id);
  }, [role, page]);

  const notify = (mensaje: string) => {
    setToast(mensaje);
    window.setTimeout(() => setToast(""), 3200);
  };
  const go = (id: string) => {
    setPage(id);
    setMenu(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const vp: ViewProps = {
    go, notify, role, socioId: session.socioId, setSocioId, health, online,
    usuario: session.usuario,
  };
  const meta = ROLE_META[role];
  const nombre = session.usuario?.nombre || meta.name;
  const iniciales = inicialesNombre(nombre, meta.initials);
  const detalleCuenta = [meta.label, session.usuario?.dni ? `DNI ${session.usuario.dni}` : session.usuario?.email]
    .filter(Boolean)
    .join(" · ");
  const dbOk = Boolean(health?.base_de_datos?.ok);
  const bloques = health?.fitchain?.bloques ?? 0;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <div className="side-head">
          <div className="side-brand"><Logo /><div><strong>FitHub</strong><span>GET FITNESS GYM</span></div></div>
          <button className="close-menu" aria-label="Cerrar menú" onClick={() => setMenu(false)}><Icon name="close" /></button>
        </div>
        <div className="workspace"><span>ESPACIO DE TRABAJO</span><strong>{meta.label}</strong></div>
        <nav>
          {navByRole[role].map((item) => (
            <button className={page === item.id ? "active" : ""} onClick={() => go(item.id)} key={item.id}>
              <Icon name={item.icon} /><span>{item.label}</span>{page === item.id && <i />}
            </button>
          ))}
        </nav>
        <div className="cloud-state">
          <Icon name="cloud" />
          <div>
            <strong>{dbOk ? "Sincronizado en la nube" : "Sin sincronización"}</strong>
            <span>{dbOk ? `FitChain: ${bloques} bloques` : "Revisa DATABASE_URL / /health"}</span>
          </div>
        </div>
        <button className="profile-card" onClick={onLogout} title="Cerrar sesión">
          <span className="avatar">{iniciales}</span>
          <span><strong>{nombre}</strong><small>{detalleCuenta} · salir</small></span>
          <Icon name="logout" size={17} />
        </button>
      </aside>
      {menu && <button className="overlay" aria-label="Cerrar menú" onClick={() => setMenu(false)} />}
      <div className="main-wrap">
        {!online && <div className="offline-banner"><Icon name="wifiOff" size={14} />Sin conexión: puedes consultar datos guardados. Las operaciones están deshabilitadas.</div>}
        <header className="topbar">
          <button className="menu-btn" aria-label="Abrir menú" onClick={() => setMenu(true)}><Icon name="menu" /></button>
          <div className="top-location"><span>GET FITNESS GYM</span><strong>{nombre} · {meta.label}</strong></div>
          <div className="top-actions">
            <button aria-label="Avisos" className="icon-btn" onClick={() => notify("Revisa la sección de alertas y avisos.")}><Icon name="bell" /><i /></button>
            <span className="top-avatar" title={session.usuario?.email}>{iniciales}</span>
          </div>
        </header>
        <main className="content">
          <Router role={role} page={page} vp={vp} />
        </main>
      </div>
      <nav className="mobile-nav">
        {navByRole[role].slice(0, 5).map((item) => (
          <button className={page === item.id ? "active" : ""} onClick={() => go(item.id)} key={item.id}>
            <Icon name={item.icon} /><span>{item.label.split(" ")[0]}</span>
          </button>
        ))}
      </nav>
      {toast && <div className="toast"><span><Icon name="check" size={16} /></span>{toast}</div>}
    </div>
  );
}
