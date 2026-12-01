import { FormEvent, ReactNode, useMemo, useState } from "react";

type Role = "admin" | "recepcion" | "entrenador" | "socio";
type Tone = "green" | "amber" | "red" | "blue" | "gray" | "violet";

const members = [
  { code: "GF-1024", name: "Valeria Ramos", doc: "DNI •••• 2481", phone: "987 120 448", email: "valeria.ramos@demo.pe", plan: "Trimestral", status: "Activa", expiry: "28/06/2025", last: "Hoy, 07:42", joined: "12/01/2024" },
  { code: "GF-0981", name: "Diego Salazar", doc: "DNI •••• 9053", phone: "945 660 312", email: "diego.salazar@demo.pe", plan: "Mensual", status: "Por vencer", expiry: "12/05/2025", last: "Ayer, 18:15", joined: "05/08/2024" },
  { code: "GF-0956", name: "Camila Torres", doc: "DNI •••• 1267", phone: "933 841 902", email: "camila.torres@demo.pe", plan: "Semestral", status: "Activa", expiry: "04/09/2025", last: "06/05/2025", joined: "19/06/2024" },
  { code: "GF-0874", name: "Andrés Paredes", doc: "DNI •••• 4439", phone: "912 087 664", email: "andres.paredes@demo.pe", plan: "Mensual", status: "Vencida", expiry: "02/05/2025", last: "24/04/2025", joined: "03/02/2024" },
  { code: "GF-0811", name: "Lucía Chávez", doc: "DNI •••• 7734", phone: "965 339 103", email: "lucia.chavez@demo.pe", plan: "Trimestral", status: "Pendiente", expiry: "15/05/2025", last: "30/04/2025", joined: "14/11/2023" },
];

const roleMeta = {
  admin: { label: "Administrador", name: "Mariana Vega", initials: "MV" },
  recepcion: { label: "Recepción", name: "Carlos Ríos", initials: "CR" },
  entrenador: { label: "Entrenador", name: "Renato Silva", initials: "RS" },
  socio: { label: "Socio", name: "Valeria Ramos", initials: "VR" },
};

const navByRole: Record<Role, { id: string; label: string; icon: string }[]> = {
  admin: [
    { id: "inicio", label: "Resumen", icon: "grid" }, { id: "socios", label: "Socios", icon: "users" },
    { id: "membresias", label: "Membresías y pagos", icon: "card" }, { id: "inteligente", label: "Seguimiento inteligente", icon: "spark" },
    { id: "reportes", label: "Reportes", icon: "chart" },
  ],
  recepcion: [
    { id: "acceso", label: "Control de acceso", icon: "scan" }, { id: "consulta", label: "Consulta rápida", icon: "search" },
    { id: "alertas", label: "Alertas", icon: "bell" },
  ],
  entrenador: [
    { id: "asignados", label: "Mis socios", icon: "users" }, { id: "perfil", label: "Seguimiento", icon: "activity" },
    { id: "rutinas", label: "Rutinas", icon: "clipboard" }, { id: "progreso", label: "Progreso físico", icon: "chart" },
  ],
  socio: [
    { id: "mi-inicio", label: "Inicio", icon: "home" }, { id: "mi-rutina", label: "Mi rutina", icon: "activity" },
    { id: "mi-progreso", label: "Mi progreso", icon: "chart" }, { id: "mi-membresia", label: "Membresía", icon: "card" },
    { id: "mi-asistencia", label: "Asistencia", icon: "calendar" }, { id: "notificaciones", label: "Avisos", icon: "bell" },
  ],
};

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    card: <><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/></>,
    chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></>,
    spark: <><path d="m12 3-1.7 4.3L6 9l4.3 1.7L12 15l1.7-4.3L18 9l-4.3-1.7L12 3Z"/><path d="m5 16-.8 2.2L2 19l2.2.8L5 22l.8-2.2L8 19l-2.2-.8L5 16Z"/></>,
    scan: <><path d="M3 9V5a2 2 0 0 1 2-2h4M15 3h4a2 2 0 0 1 2 2v4M21 15v4a2 2 0 0 1-2 2h-4M9 21H5a2 2 0 0 1-2-2v-4"/><path d="M7 12h10"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
    activity: <path d="M3 12h4l2-7 4 14 2-7h6"/>,
    clipboard: <><rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4V2h6v2M9 11h6M9 16h6"/></>,
    home: <><path d="m3 11 9-8 9 8"/><path d="M5 10v11h14V10M9 21v-7h6v7"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
    menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
    arrow: <path d="m9 18 6-6-6-6"/>,
    plus: <path d="M12 5v14M5 12h14"/>,
    check: <path d="m5 12 4 4L19 6"/>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/></>,
    eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
    more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    cloud: <path d="M17.5 19H6a4 4 0 0 1-.4-8A6.5 6.5 0 0 1 18 9a5 5 0 0 1-.5 10Z"/>,
  };
  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name] || paths.grid}</svg>;
}

function Button({ children, variant = "primary", icon, onClick, type = "button", disabled = false }: { children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; icon?: string; onClick?: () => void; type?: "button" | "submit"; disabled?: boolean }) {
  return <button className={`btn btn-${variant}`} onClick={onClick} type={type} disabled={disabled}>{icon && <Icon name={icon} size={17}/>}<span>{children}</span></button>;
}

function Badge({ children, tone = "gray" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`badge badge-${tone}`}><span className="badge-dot"/>{children}</span>;
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

function PageTitle({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return <div className="page-title"><div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>;
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

function getTone(status: string): Tone {
  if (["Activa", "Completado", "Autorizado", "Al día", "Normal"].includes(status)) return "green";
  if (["Por vencer", "Pendiente", "Requiere seguimiento", "Media"].includes(status)) return "amber";
  if (["Vencida", "Prioritaria", "Alta", "No autorizado"].includes(status)) return "red";
  return "blue";
}

function Login({ onLogin }: { onLogin: (role: Role) => void }) {
  const [role, setRole] = useState<Role>("admin");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault(); setLoading(true); window.setTimeout(() => onLogin(role), 650);
  };
  return <main className="login-page">
    <div className="login-visual">
      <div className="login-brand"><Logo/><span>GET FITNESS GYM</span></div>
      <div className="visual-copy">
        <Badge tone="green">Prototipo de demostración</Badge>
        <h1>Todo tu gimnasio.<br/>En un solo lugar.</h1>
        <p>Socios, membresías, rutinas y avances conectados para brindar un seguimiento que sí se siente personal.</p>
        <div className="visual-proof">
          <div className="avatar-stack"><span>VR</span><span>DS</span><span>CT</span></div>
          <p><strong>Información centralizada</strong><br/>para todo el equipo de GET FITNESS</p>
        </div>
      </div>
      <div className="visual-lines"/>
    </div>
    <div className="login-panel">
      <form className="login-form" onSubmit={submit}>
        <div className="mobile-brand"><Logo dark/><span>FitHub</span></div>
        <div className="login-heading"><span className="eyebrow">BIENVENIDO A FITHUB</span><h2>Inicia sesión</h2><p>Accede a tu espacio de GET FITNESS GYM.</p></div>
        <Field label="Correo electrónico"><input type="email" defaultValue="demo@fithub.pe" required/></Field>
        <Field label="Contraseña">
          <div className="input-action"><input type={show ? "text" : "password"} defaultValue="Demo2025" required/><button type="button" aria-label="Mostrar contraseña" onClick={() => setShow(!show)}><Icon name="eye" size={18}/></button></div>
        </Field>
        <button className="text-link" type="button">¿Olvidaste tu contraseña?</button>
        <div className="demo-role"><div><strong>Rol para la demostración</strong><small>Solo disponible en este prototipo</small></div>
          <div className="role-grid">
            {(Object.keys(roleMeta) as Role[]).map(key => <button type="button" className={role === key ? "active" : ""} onClick={() => setRole(key)} key={key}>{roleMeta[key].label}</button>)}
          </div>
        </div>
        <Button type="submit" disabled={loading}>{loading ? "Preparando tu espacio..." : "Ingresar a FitHub"}</Button>
        <p className="privacy">Datos ficticios · Entorno seguro de demostración</p>
      </form>
    </div>
  </main>;
}

function Logo({ dark = false }: { dark?: boolean }) {
  return <div className={`logo ${dark ? "logo-dark" : ""}`}><span>F</span></div>;
}

function Shell({ role, onLogout }: { role: Role; onLogout: () => void }) {
  const first = navByRole[role][0].id;
  const [page, setPage] = useState(first);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState("");
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2800); };
  const go = (id: string) => { setPage(id); setMenu(false); window.scrollTo({ top: 0, behavior: "smooth" }); };
  return <div className="app-shell">
    <aside className={`sidebar ${menu ? "open" : ""}`}>
      <div className="side-head"><div className="side-brand"><Logo/><div><strong>FitHub</strong><span>GET FITNESS GYM</span></div></div><button className="close-menu" onClick={() => setMenu(false)}><Icon name="close"/></button></div>
      <div className="workspace"><span>ESPACIO DE TRABAJO</span><strong>{roleMeta[role].label}</strong></div>
      <nav>{navByRole[role].map(item => <button className={page === item.id ? "active" : ""} onClick={() => go(item.id)} key={item.id}><Icon name={item.icon}/><span>{item.label}</span>{page === item.id && <i/>}</button>)}</nav>
      <div className="cloud-state"><Icon name="cloud"/><div><strong>Sincronizado en la nube</strong><span>Actualizado hace un momento</span></div></div>
      <button className="profile-card" onClick={onLogout}><span className="avatar">{roleMeta[role].initials}</span><span><strong>{roleMeta[role].name}</strong><small>{roleMeta[role].label}</small></span><Icon name="logout" size={17}/></button>
    </aside>
    {menu && <button className="overlay" aria-label="Cerrar menú" onClick={() => setMenu(false)}/>}
    <div className="main-wrap">
      <header className="topbar">
        <button className="menu-btn" onClick={() => setMenu(true)}><Icon name="menu"/></button>
        <div className="top-location"><span>GET FITNESS GYM</span><strong>San Juan de Miraflores</strong></div>
        <div className="top-actions"><button onClick={() => notify("No tienes avisos nuevos")} className="icon-btn"><Icon name="bell"/><i/></button><span className="top-avatar">{roleMeta[role].initials}</span></div>
      </header>
      <main className="content"><Router role={role} page={page} go={go} notify={notify}/></main>
    </div>
    <nav className="mobile-nav">{navByRole[role].slice(0, 5).map(item => <button className={page === item.id ? "active" : ""} onClick={() => go(item.id)} key={item.id}><Icon name={item.icon}/><span>{item.label.split(" ")[0]}</span></button>)}</nav>
    {toast && <div className="toast"><span><Icon name="check" size={16}/></span>{toast}</div>}
  </div>;
}

function Router({ role, page, go, notify }: { role: Role; page: string; go: (p: string) => void; notify: (s: string) => void }) {
  if (role === "admin") {
    if (page === "socios") return <Members notify={notify}/>;
    if (page === "membresias") return <Memberships notify={notify}/>;
    if (page === "inteligente") return <SmartTracking notify={notify}/>;
    if (page === "reportes") return <Reports notify={notify}/>;
    return <AdminHome go={go}/>;
  }
  if (role === "recepcion") {
    if (page === "consulta") return <QuickLookup/>;
    if (page === "alertas") return <Alerts notify={notify}/>;
    return <AccessControl notify={notify}/>;
  }
  if (role === "entrenador") {
    if (page === "perfil") return <MemberProfile notify={notify}/>;
    if (page === "rutinas") return <Routines notify={notify} staff/>;
    if (page === "progreso") return <Progress notify={notify} editable/>;
    return <Assigned go={go}/>;
  }
  if (page === "mi-rutina") return <Routines notify={notify}/>;
  if (page === "mi-progreso") return <Progress notify={notify}/>;
  if (page === "mi-membresia") return <MyMembership notify={notify}/>;
  if (page === "mi-asistencia") return <MyAttendance/>;
  if (page === "notificaciones") return <Notifications notify={notify}/>;
  return <MemberHome go={go}/>;
}

function AdminHome({ go }: { go: (p: string) => void }) {
  const stats = [
    ["Socios registrados", "248", "+12 este mes", "users", "blue"], ["Membresías activas", "216", "87% del total", "check", "green"],
    ["Próximas a vencer", "18", "En los próximos 7 días", "calendar", "amber"], ["Pagos pendientes", "9", "S/ 1,240 por cobrar", "card", "red"],
  ] as const;
  return <>
    <PageTitle title="Buenos días, Mariana" subtitle="Este es el estado de GET FITNESS GYM hoy, 08 de mayo." action={<Button icon="plus" onClick={() => go("socios")}>Registrar socio</Button>}/>
    <div className="demo-note"><Icon name="spark" size={17}/><span>Estás viendo datos ficticios preparados para la demostración del prototipo.</span></div>
    <div className="stat-grid">{stats.map(s => <Card className="stat-card" key={s[0]}><div className={`stat-icon ${s[4]}`}><Icon name={s[3]}/></div><div><span>{s[0]}</span><strong>{s[1]}</strong><small>{s[2]}</small></div></Card>)}</div>
    <div className="dashboard-grid">
      <Card className="chart-card"><div className="card-head"><div><h3>Asistencia semanal</h3><p>Visitas registradas por día</p></div><Badge tone="green">+8.4% vs. semana anterior</Badge></div><BarChart/></Card>
      <Card className="activity-card"><div className="card-head"><div><h3>Actividad de hoy</h3><p>Actualización en tiempo real</p></div><button className="icon-btn"><Icon name="more"/></button></div>
        <div className="ring-row"><div className="ring"><div><strong>47</strong><span>visitas</span></div></div><div className="mini-stats"><p><i className="green"/>Hora pico<strong>18:00 — 20:00</strong></p><p><i className="blue"/>Frecuencia promedio<strong>3.2 veces/semana</strong></p></div></div>
      </Card>
    </div>
    <div className="dashboard-grid lower">
      <Card><div className="card-head"><div><h3>Alertas prioritarias</h3><p>Requieren atención del equipo</p></div><button className="text-link" onClick={() => go("inteligente")}>Ver todas</button></div>
        <AlertRow initials="AP" name="Andrés Paredes" detail="Membresía vencida hace 6 días" tone="red"/>
        <AlertRow initials="LR" name="Luis Ramírez" detail="Sin asistir durante 12 días" tone="amber"/>
        <AlertRow initials="DS" name="Diego Salazar" detail="Membresía vence en 4 días" tone="blue"/>
      </Card>
      <Card><div className="card-head"><div><h3>Accesos rápidos</h3><p>Tareas frecuentes</p></div></div>
        <div className="quick-grid"><button onClick={() => go("socios")}><Icon name="users"/><span>Nuevo socio</span><Icon name="arrow" size={16}/></button><button onClick={() => go("membresias")}><Icon name="card"/><span>Registrar pago</span><Icon name="arrow" size={16}/></button><button onClick={() => go("reportes")}><Icon name="chart"/><span>Ver reportes</span><Icon name="arrow" size={16}/></button><button onClick={() => go("inteligente")}><Icon name="spark"/><span>Seguimiento</span><Icon name="arrow" size={16}/></button></div>
      </Card>
    </div>
  </>;
}

function BarChart() {
  const values = [58, 72, 66, 91, 84, 48, 35];
  return <div className="bar-chart"><div className="chart-lines"><i/><i/><i/><i/></div>{values.map((v, i) => <div className="bar-col" key={i}><span className={i === 3 ? "peak" : ""} style={{ height: `${v}%` }}>{i === 3 && <b>91</b>}</span><small>{["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"][i]}</small></div>)}</div>;
}

function AlertRow({ initials, name, detail, tone }: { initials: string; name: string; detail: string; tone: Tone }) {
  return <div className="alert-row"><span className={`avatar tint-${tone}`}>{initials}</span><div><strong>{name}</strong><span>{detail}</span></div><Badge tone={tone}>{tone === "red" ? "Prioritaria" : tone === "amber" ? "Seguimiento" : "Preventiva"}</Badge></div>;
}

function Members({ notify }: { notify: (s: string) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("Todos");
  const [modal, setModal] = useState<"new" | "detail" | null>(null);
  const filtered = members.filter(m => (m.name + m.code).toLowerCase().includes(query.toLowerCase()) && (filter === "Todos" || m.status === filter));
  return <>
    <PageTitle title="Gestión de socios" subtitle="Administra la información y el historial de tus socios." action={<Button icon="plus" onClick={() => setModal("new")}>Registrar socio</Button>}/>
    <Card className="table-card">
      <div className="table-tools"><div className="searchbox"><Icon name="search" size={18}/><input aria-label="Buscar socios" placeholder="Buscar por nombre o código..." value={query} onChange={e => setQuery(e.target.value)}/></div>
        <div className="filter-pills">{["Todos", "Activa", "Por vencer", "Vencida"].map(x => <button key={x} onClick={() => setFilter(x)} className={filter === x ? "active" : ""}>{x}</button>)}</div>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Socio</th><th>Contacto</th><th>Plan</th><th>Estado</th><th>Vencimiento</th><th>Última asistencia</th><th></th></tr></thead>
        <tbody>{filtered.map(m => <tr key={m.code}><td><div className="person"><span className="avatar">{m.name.split(" ").map(x=>x[0]).slice(0,2).join("")}</span><span><strong>{m.name}</strong><small>{m.code} · {m.doc}</small></span></div></td><td><strong className="normal">{m.phone}</strong><small>{m.email}</small></td><td>{m.plan}</td><td><Badge tone={getTone(m.status)}>{m.status}</Badge></td><td>{m.expiry}</td><td>{m.last}</td><td><Button variant="ghost" onClick={() => setModal("detail")}>Ver perfil</Button></td></tr>)}</tbody>
      </table></div>
      {!filtered.length && <Empty title="No encontramos socios" text="Prueba con otro nombre, código o estado."/>}
      <div className="table-foot"><span>Mostrando {filtered.length} de 248 socios</span><div><button>‹</button><button className="active">1</button><button>2</button><button>3</button><button>›</button></div></div>
    </Card>
    {modal === "new" && <Modal title="Registrar nuevo socio" subtitle="Completa los datos básicos. Todos los datos son ficticios." onClose={() => setModal(null)}>
      <form onSubmit={e => { e.preventDefault(); setModal(null); notify("Socio registrado correctamente"); }}>
        <div className="form-grid"><Field label="Nombres y apellidos"><input required placeholder="Ej. Ana Flores"/></Field><Field label="DNI ficticio"><input required pattern="[0-9]{8}" placeholder="8 dígitos"/></Field><Field label="Teléfono"><input required placeholder="9 dígitos"/></Field><Field label="Correo electrónico"><input type="email" required placeholder="correo@ejemplo.pe"/></Field><Field label="Tipo de membresía"><select defaultValue=""><option value="" disabled>Seleccionar plan</option><option>Mensual</option><option>Trimestral</option><option>Semestral</option></select></Field><Field label="Fecha de inicio"><input type="date" required/></Field></div>
        <div className="modal-actions"><Button variant="secondary" onClick={() => setModal(null)}>Cancelar</Button><Button type="submit">Registrar socio</Button></div>
      </form>
    </Modal>}
    {modal === "detail" && <Modal title="Valeria Ramos" subtitle="GF-1024 · Socia desde el 12/01/2024" onClose={() => setModal(null)}>
      <div className="profile-summary"><span className="avatar large">VR</span><div><Badge tone="green">Membresía activa</Badge><h3>Valeria Ramos</h3><p>Trimestral · Vence el 28/06/2025</p></div></div>
      <div className="detail-grid"><Info label="Teléfono" value="987 120 448"/><Info label="Correo" value="valeria.ramos@demo.pe"/><Info label="Última asistencia" value="Hoy, 07:42"/><Info label="Entrenador" value="Renato Silva"/></div>
      <div className="timeline"><h4>Actividad reciente</h4><p><i/>Asistencia registrada <span>Hoy, 07:42</span></p><p><i/>Rutina actualizada por Renato <span>06/05/2025</span></p><p><i/>Pago de S/ 210 registrado <span>28/03/2025</span></p></div>
      <div className="modal-actions"><Button variant="secondary" onClick={() => notify("Historial abierto en modo demostración")}>Ver historial</Button><Button onClick={() => notify("Datos guardados")}>Editar datos</Button></div>
    </Modal>}
  </>;
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  return <div className="modal-backdrop"><section className="modal"><div className="modal-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button onClick={onClose}><Icon name="close"/></button></div><div className="modal-body">{children}</div></section></div>;
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="empty"><span><Icon name="search"/></span><h3>{title}</h3><p>{text}</p></div>;
}

function Memberships({ notify }: { notify: (s: string) => void }) {
  const [pay, setPay] = useState(false);
  return <>
    <PageTitle title="Membresías y pagos" subtitle="Controla vigencias, renovaciones y cobros registrados." action={<Button icon="plus" onClick={() => setPay(true)}>Registrar pago</Button>}/>
    <div className="mini-stat-grid"><MiniStat label="Ingresos del mes" value="S/ 18,460" note="+6.2% vs. abril" tone="green"/><MiniStat label="Por cobrar" value="S/ 1,240" note="9 pagos pendientes" tone="red"/><MiniStat label="Renovaciones" value="32" note="Este mes" tone="blue"/></div>
    <Card className="table-card"><div className="card-head padded"><div><h3>Movimientos recientes</h3><p>Registro administrativo de pagos y membresías</p></div><div className="searchbox compact"><Icon name="search" size={17}/><input placeholder="Buscar socio..."/></div></div>
      <div className="table-wrap"><table><thead><tr><th>Socio</th><th>Plan</th><th>Periodo</th><th>Importe</th><th>Medio</th><th>Estado</th><th>Acción</th></tr></thead><tbody>
        {members.slice(0,5).map((m,i)=><tr key={m.code}><td><strong>{m.name}</strong><small>{m.code}</small></td><td>{m.plan}</td><td><small>Inicio: {["28/03/2025","12/04/2025","04/03/2025","02/04/2025","15/02/2025"][i]}</small><strong className="normal">Fin: {m.expiry}</strong></td><td><strong>S/ {[210,80,390,80,210][i]}</strong></td><td>{["Yape","Efectivo","Transferencia","Plin","Pendiente"][i]}</td><td><Badge tone={getTone(m.status)}>{m.status}</Badge></td><td><button className="text-link" onClick={() => i === 3 ? setPay(true) : notify("Historial de pagos consultado")}>{i === 3 ? "Renovar" : "Ver historial"}</button></td></tr>)}
      </tbody></table></div>
    </Card>
    {pay && <Modal title="Registrar pago" subtitle="Este registro no procesa pagos reales." onClose={() => setPay(false)}><form onSubmit={e=>{e.preventDefault();setPay(false);notify("Pago de S/ 80 registrado correctamente");}}>
      <div className="form-grid"><Field label="Socio"><select><option>Andrés Paredes · GF-0874</option><option>Diego Salazar · GF-0981</option></select></Field><Field label="Plan"><select><option>Mensual · S/ 80</option><option>Trimestral · S/ 210</option></select></Field><Field label="Medio de pago"><select><option>Efectivo</option><option>Yape</option><option>Plin</option><option>Transferencia bancaria</option></select></Field><Field label="Importe"><input defaultValue="80.00"/></Field></div>
      <div className="confirm-box"><Icon name="check"/><div><strong>La membresía se renovará hasta el 02/06/2025</strong><span>El comprobante se guardará en el historial del socio.</span></div></div>
      <div className="modal-actions"><Button variant="secondary" onClick={()=>setPay(false)}>Cancelar</Button><Button type="submit">Confirmar pago</Button></div>
    </form></Modal>}
  </>;
}

function MiniStat({ label, value, note, tone }: { label: string; value: string; note: string; tone: Tone }) {
  return <Card className="mini-stat"><span>{label}</span><strong>{value}</strong><small className={`text-${tone}`}>{note}</small></Card>;
}

function SmartTracking({ notify }: { notify: (s: string) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const alerts = [
    ["Luis Ramírez","LR","Prioritaria","12 días sin asistir","La regla se activa al superar 10 días consecutivos sin visitas.","Última visita: 26/04/2025"],
    ["Andrés Paredes","AP","Prioritaria","Membresía vencida","La membresía venció hace 6 días y no registra renovación.","Venció: 02/05/2025"],
    ["Diego Salazar","DS","Requiere seguimiento","Frecuencia disminuyó 45%","Pasó de 4 a 2 visitas semanales durante las últimas 3 semanas.","Vence en 4 días"],
    ["Lucía Chávez","LC","Requiere seguimiento","Revisión del entrenador pendiente","Han transcurrido 30 días desde su último control físico.","Último control: 08/04/2025"],
  ];
  return <>
    <PageTitle title="Seguimiento inteligente" subtitle="Alertas preventivas basadas en reglas transparentes."/>
    <div className="rules-banner"><div className="spark-box"><Icon name="spark"/></div><div><strong>Automatización por reglas, no predicción</strong><p>Estas alertas usan condiciones configuradas y datos ficticios. No provienen de un modelo de IA entrenado.</p></div><button className="text-link">Ver reglas activas</button></div>
    <div className="follow-layout"><Card className="alerts-list"><div className="card-head"><div><h3>Socios que requieren atención</h3><p>4 alertas abiertas</p></div><select><option>Mayor prioridad</option><option>Más recientes</option></select></div>
      {alerts.map(a=><button className={`smart-row ${selected===a[0]?"selected":""}`} onClick={()=>setSelected(a[0])} key={a[0]}><span className="avatar">{a[1]}</span><div><span className="smart-title"><strong>{a[0]}</strong><Badge tone={getTone(a[2])}>{a[2]}</Badge></span><b>{a[3]}</b><small>{a[5]}</small></div><Icon name="arrow"/></button>)}
    </Card>
    <Card className="alert-detail">{selected ? <><Badge tone={selected==="Diego Salazar"||selected==="Lucía Chávez"?"amber":"red"}>Alerta abierta</Badge><h2>{selected}</h2><p className="muted">{alerts.find(a=>a[0]===selected)?.[3]}</p><div className="why"><span><Icon name="spark"/></span><div><strong>¿Por qué se generó?</strong><p>{alerts.find(a=>a[0]===selected)?.[4]}</p></div></div><h4>Registrar seguimiento</h4><Field label="Acción realizada"><select><option>Contacté al socio por WhatsApp</option><option>Llamada telefónica</option><option>Programé una revisión</option></select></Field><Field label="Nota"><textarea placeholder="Agrega un breve resultado..."/></Field><Button onClick={()=>{notify("Seguimiento registrado");setSelected(null);}}>Guardar seguimiento</Button></> : <div className="select-empty"><span><Icon name="arrow"/></span><h3>Selecciona una alerta</h3><p>Consulta el motivo y registra una acción de seguimiento.</p></div>}</Card></div>
    <Card className="future"><span className="future-label">FUNCIONALIDADES FUTURAS</span><div><span><Icon name="chart"/></span><div><h3>Predicción de riesgo de abandono</h3><p>Un futuro modelo podrá estimar el riesgo de abandono con datos históricos suficientes.</p></div></div><div><span><Icon name="spark"/></span><div><h3>Rutinas dinámicas recomendadas</h3><p>Sugerencias personalizadas para revisión y validación final del entrenador.</p></div></div></Card>
  </>;
}

function Reports({ notify }: { notify: (s: string) => void }) {
  const [range, setRange] = useState("Últimos 30 días");
  return <><PageTitle title="Reportes" subtitle="Analiza el desempeño operativo con datos de demostración." action={<Button variant="secondary" onClick={()=>notify("Reporte preparado para exportación")}>Exportar reporte</Button>}/>
    <Card className="filters"><Field label="Periodo"><select value={range} onChange={e=>setRange(e.target.value)}><option>Últimos 7 días</option><option>Últimos 30 días</option><option>Este año</option></select></Field><Field label="Tipo de reporte"><select><option>Resumen general</option><option>Asistencias</option><option>Renovaciones</option><option>Pagos pendientes</option><option>Inasistencias</option></select></Field><Button>Aplicar filtros</Button></Card>
    <div className="mini-stat-grid"><MiniStat label="Asistencias" value="1,284" note="+8.4% en el periodo" tone="green"/><MiniStat label="Renovaciones" value="32" note="76% a tiempo" tone="blue"/><MiniStat label="Inasistencias +10 días" value="14" note="Requieren seguimiento" tone="red"/></div>
    <Card className="report-chart"><div className="card-head"><div><h3>Evolución de socios activos</h3><p>{range} · datos ficticios</p></div><Badge tone="green">+12 socios</Badge></div><LineChart/></Card>
  </>;
}

function LineChart() {
  return <div className="line-chart"><div className="y-labels"><span>250</span><span>225</span><span>200</span><span>175</span></div><svg viewBox="0 0 700 220" preserveAspectRatio="none"><defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#6b54f5" stopOpacity=".25"/><stop offset="100%" stopColor="#6b54f5" stopOpacity="0"/></linearGradient></defs><path className="area" d="M0,170 C80,160 90,135 170,140 S270,110 350,120 S450,85 520,90 S620,48 700,55 L700,220 L0,220Z"/><path className="line" d="M0,170 C80,160 90,135 170,140 S270,110 350,120 S450,85 520,90 S620,48 700,55"/></svg><div className="x-labels"><span>08 Abr</span><span>15 Abr</span><span>22 Abr</span><span>29 Abr</span><span>08 May</span></div></div>;
}

function AccessControl({ notify }: { notify: (s: string) => void }) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<null | "ok" | "warn" | "error">(null);
  const validate = () => {
    if (!code.trim()) { notify("Ingresa un código para continuar"); return; }
    setResult(code.toLowerCase().includes("0874") ? "error" : code.toLowerCase().includes("0981") ? "warn" : "ok");
  };
  return <><PageTitle title="Control de acceso" subtitle="Valida la asistencia de los socios de forma rápida."/>
    <div className="access-layout"><Card className="scanner"><div className="scanner-head"><span><Icon name="scan"/></span><h2>Escanear código QR</h2><p>Simulación visual: no se accederá a la cámara.</p></div><div className="scan-zone"><i/><i/><i/><i/><div className="fake-qr small"><Qr/></div><span className="scan-line"/></div><Button onClick={()=>{setCode("GF-1024");setResult("ok");}}>Simular escaneo</Button><div className="divider"><span>o ingresa el código</span></div><Field label="Código del socio"><div className="inline-input"><input value={code} onChange={e=>setCode(e.target.value)} placeholder="Ej. GF-1024"/><Button onClick={validate}>Validar</Button></div></Field><small className="test-codes">Prueba: GF-1024 activa · GF-0981 por vencer · GF-0874 vencida</small></Card>
    <Card className={`access-result ${result || ""}`}>{!result ? <div className="select-empty"><span><Icon name="scan"/></span><h3>Esperando validación</h3><p>Escanea un QR o ingresa un código para consultar el acceso.</p></div> : <AccessResult type={result} onReset={()=>{setResult(null);setCode("");}}/>}</Card></div>
    <Card><div className="card-head"><div><h3>Últimos accesos</h3><p>Hoy, 08/05/2025</p></div><Badge tone="green">47 asistencias</Badge></div><div className="recent-access"><AlertRow initials="VR" name="Valeria Ramos" detail="07:42 · Membresía activa" tone="green"/><AlertRow initials="CT" name="Camila Torres" detail="07:28 · Membresía activa" tone="green"/><AlertRow initials="DS" name="Diego Salazar" detail="07:15 · Próxima a vencer" tone="amber"/></div></Card>
  </>;
}

function AccessResult({ type, onReset }: { type: "ok"|"warn"|"error"; onReset: ()=>void }) {
  const data = type==="ok" ? ["Acceso autorizado","Valeria Ramos","Activa","28/06/2025","La asistencia fue registrada.","green"] : type==="warn" ? ["Acceso pendiente de revisión","Diego Salazar","Próxima a vencer","12/05/2025","Puede ingresar. Recuérdale renovar su plan.","amber"] : ["Acceso no autorizado","Andrés Paredes","Vencida","02/05/2025","Deriva al socio a recepción para renovar.","red"];
  return <div className="result-content"><div className={`result-icon ${data[5]}`}><Icon name={type==="error"?"close":"check"} size={32}/></div><Badge tone={data[5] as Tone}>{data[0]}</Badge><h2>{data[1]}</h2><span className="member-code">{type==="ok"?"GF-1024":type==="warn"?"GF-0981":"GF-0874"}</span><div className="result-info"><Info label="Membresía" value={data[2]}/><Info label="Vencimiento" value={data[3]}/><Info label="Fecha y hora" value="08/05/2025 · 08:14"/></div><p className={`message ${data[5]}`}>{data[4]}</p><Button variant="secondary" onClick={onReset}>Nueva validación</Button></div>;
}

function QuickLookup() {
  const [query, setQuery] = useState("");
  const list = members.filter(m=>(m.name+m.code).toLowerCase().includes(query.toLowerCase()));
  return <><PageTitle title="Consulta rápida" subtitle="Encuentra el estado y la actividad reciente de un socio."/><div className="hero-search"><Icon name="search"/><input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Busca por nombre o código del socio..."/></div>
    <div className="lookup-grid">{(query ? list : members.slice(0,3)).map(m=><Card className="lookup-card" key={m.code}><div className="lookup-head"><span className="avatar large">{m.name.split(" ").map(x=>x[0]).slice(0,2).join("")}</span><div><h3>{m.name}</h3><p>{m.code}</p></div><Badge tone={getTone(m.status)}>{m.status}</Badge></div><div className="detail-grid"><Info label="Plan" value={m.plan}/><Info label="Vencimiento" value={m.expiry}/><Info label="Último pago" value="S/ 210 · Yape"/><Info label="Última asistencia" value={m.last}/></div><Button variant="secondary">Ver ficha completa</Button></Card>)}</div>{query && !list.length && <Card><Empty title="Sin resultados" text={`No encontramos coincidencias para “${query}”.`}/></Card>}</>;
}

function Alerts({ notify }: { notify: (s:string)=>void }) {
  const [done, setDone] = useState<string[]>([]);
  const rows = [["Diego Salazar","Membresía vence en 4 días","Vencimiento","amber"],["Andrés Paredes","Pago y membresía vencidos","Pago pendiente","red"],["Luis Ramírez","No asiste desde hace 12 días","Inasistencia","amber"],["Lucía Chávez","Pago pendiente por S/ 210","Pago pendiente","red"]] as const;
  return <><PageTitle title="Alertas de recepción" subtitle="Recordatorios para orientar y dar seguimiento a los socios."/><Card className="alerts-page">{rows.map(r=><div className={`task-alert ${done.includes(r[0])?"done":""}`} key={r[0]}><span className={`task-icon ${r[3]}`}><Icon name="bell"/></span><div><strong>{r[0]}</strong><p>{r[1]}</p><Badge tone={r[3]}>{r[2]}</Badge></div><Button variant="secondary" onClick={()=>{setDone([...done,r[0]]);notify("Alerta marcada como gestionada");}}>{done.includes(r[0])?"Gestionada":"Registrar contacto"}</Button></div>)}</Card></>;
}

function Assigned({ go }: { go:(p:string)=>void }) {
  const [query,setQuery]=useState("");
  const list=members.slice(0,4).filter(m=>m.name.toLowerCase().includes(query.toLowerCase()));
  return <><PageTitle title="Mis socios" subtitle="Acompaña el entrenamiento y seguimiento de tus socios asignados."/><div className="trainer-summary"><MiniStat label="Socios asignados" value="24" note="18 activos esta semana" tone="green"/><MiniStat label="Controles pendientes" value="5" note="2 con prioridad" tone="red"/><MiniStat label="Rutinas por revisar" value="3" note="Para esta semana" tone="amber"/></div>
    <Card className="table-card"><div className="table-tools"><div className="searchbox"><Icon name="search"/><input placeholder="Buscar socio..." value={query} onChange={e=>setQuery(e.target.value)}/></div><select><option>Todos los seguimientos</option><option>Prioritarios</option><option>Al día</option></select></div><div className="member-card-grid">{list.map((m,i)=><article className="assigned-card" key={m.code}><div className="assigned-top"><span className="avatar large">{m.name.split(" ").map(x=>x[0]).slice(0,2).join("")}</span><Badge tone={i===3?"red":i===1?"amber":"green"}>{i===3?"Prioritaria":i===1?"Seguimiento":"Al día"}</Badge></div><h3>{m.name}</h3><p>{m.code} · {m.plan}</p><div className="assigned-info"><span>Última asistencia<strong>{m.last}</strong></span><span>Próximo control<strong>{["14/05/2025","10/05/2025","20/05/2025","Pendiente"][i]}</strong></span></div><Button variant="secondary" onClick={()=>go("perfil")}>Ver seguimiento <Icon name="arrow" size={15}/></Button></article>)}</div></Card></>;
}

function MemberProfile({ notify }: { notify:(s:string)=>void }) {
  const [note,setNote]=useState("");
  return <><button className="back-link">‹ Volver a mis socios</button><div className="profile-hero"><div className="profile-id"><span className="avatar xlarge">VR</span><div><Badge tone="green">Seguimiento al día</Badge><h1>Valeria Ramos</h1><p>GF-1024 · Plan trimestral · 26 años</p></div></div><div className="profile-actions"><Button variant="secondary">Ver historial</Button><Button>Editar rutina</Button></div></div>
    <div className="profile-tabs"><button className="active">Resumen</button><button>Rutina</button><button>Progreso</button><button>Asistencia</button></div>
    <div className="profile-layout"><div><Card><div className="card-head"><div><h3>Resumen de seguimiento</h3><p>Información centralizada del socio</p></div></div><div className="metric-strip"><Info label="Última asistencia" value="Hoy, 07:42"/><Info label="Frecuencia" value="4 días/semana"/><Info label="Rutina actual" value="Fuerza · Fase 2"/><Info label="Próximo control" value="14/05/2025"/></div></Card>
      <Card><div className="card-head"><div><h3>Rutina actual</h3><p>Fuerza general · Fase 2</p></div><Badge tone="blue">Semana 3 de 6</Badge></div><div className="routine-days"><div><b>LUN</b><span><strong>Tren inferior</strong><small>5 ejercicios · 55 min</small></span></div><div><b>MIÉ</b><span><strong>Tren superior</strong><small>6 ejercicios · 60 min</small></span></div><div><b>VIE</b><span><strong>Full body</strong><small>7 ejercicios · 65 min</small></span></div></div></Card>
      <Card><div className="card-head"><div><h3>Evolución reciente</h3><p>Datos ficticios de demostración</p></div><Badge tone="green">Tendencia estable</Badge></div><MiniProgress/></Card></div>
      <div><Card className="note-card"><h3>Nueva observación</h3><p>La nota quedará visible en el historial del socio.</p><Field label="Observación del entrenador"><textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Ej. Buena técnica en sentadilla..."/></Field><Field label="Próximo seguimiento"><input type="date" defaultValue="2025-05-14"/></Field><Button disabled={!note} onClick={()=>{notify("Observación guardada en el historial");setNote("");}}>Guardar observación</Button></Card><Card><h3>Observaciones recientes</h3><div className="coach-note"><span>06 MAY</span><p><strong>Renato Silva</strong>Mejor control del movimiento. Mantener cargas actuales.</p></div><div className="coach-note"><span>22 ABR</span><p><strong>Renato Silva</strong>Inicia fase 2 de fuerza general.</p></div></Card></div></div>
  </>;
}

function Routines({ notify, staff = false }: { notify:(s:string)=>void; staff?:boolean }) {
  const [day,setDay]=useState("Lunes");
  const [done,setDone]=useState<number[]>([]);
  const [edit,setEdit]=useState(false);
  const exercises = [{name:"Sentadilla goblet",group:"Cuádriceps · Glúteos",sets:"4 × 10",rest:"90 s"},{name:"Peso muerto rumano",group:"Femoral · Glúteos",sets:"3 × 12",rest:"90 s"},{name:"Zancadas alternas",group:"Piernas",sets:"3 × 10",rest:"60 s"},{name:"Elevación de talones",group:"Pantorrillas",sets:"4 × 15",rest:"45 s"},{name:"Plancha frontal",group:"Core",sets:"3 × 40 s",rest:"45 s"}];
  return <><PageTitle title={staff?"Gestión de rutinas":"Mi rutina"} subtitle={staff?"Crea y ajusta planes de entrenamiento personalizados.":"Fuerza general · Fase 2 · Preparada por Renato Silva"} action={staff?<Button icon="plus" onClick={()=>setEdit(true)}>Crear rutina</Button>:<Badge tone="blue">Semana 3 de 6</Badge>}/>
    {!staff&&<div className="coach-tip"><span className="avatar">RS</span><div><strong>Indicaciones de Renato</strong><p>Prioriza una técnica controlada. Si sientes molestias, detén el ejercicio y avísame.</p></div></div>}
    {staff&&<Card className="routine-member"><div className="person"><span className="avatar">VR</span><span><strong>Valeria Ramos</strong><small>GF-1024 · Rutina activa</small></span></div><Button variant="secondary">Cambiar socio</Button></Card>}
    <div className="day-tabs">{["Lunes","Miércoles","Viernes"].map((d,i)=><button className={day===d?"active":""} onClick={()=>{setDay(d);setDone([]);}} key={d}><span>Día {i+1}</span><strong>{d}</strong><small>{["Tren inferior","Tren superior","Full body"][i]}</small></button>)}</div>
    <Card className="exercise-list"><div className="card-head"><div><h3>{day} · {day==="Lunes"?"Tren inferior":day==="Miércoles"?"Tren superior":"Full body"}</h3><p>{exercises.length} ejercicios · Duración estimada 55 min</p></div>{staff&&<Button variant="secondary" onClick={()=>setEdit(true)}>Editar rutina</Button>}</div>{exercises.map((e,i)=><div className={`exercise-row ${done.includes(i)?"done":""}`} key={e.name}><button className="check-circle" onClick={()=>setDone(done.includes(i)?done.filter(x=>x!==i):[...done,i])}>{done.includes(i)&&<Icon name="check" size={15}/>}</button><span className="exercise-number">{String(i+1).padStart(2,"0")}</span><div><strong>{e.name}</strong><small>{e.group}</small></div><span><small>SERIES × REPS</small><strong>{e.sets}</strong></span><span><small>DESCANSO</small><strong>{e.rest}</strong></span><button className="icon-btn"><Icon name="more"/></button></div>)}
      {!staff&&<div className="completion"><div><strong>{done.length} de {exercises.length} completados</strong><span>Tu progreso se guarda en esta simulación.</span></div><div><i style={{width:`${done.length/exercises.length*100}%`}}/></div>{done.length===exercises.length&&<Button onClick={()=>notify("Entrenamiento completado. Buen trabajo.")}>Finalizar entrenamiento</Button>}</div>}
    </Card>
    {edit&&<Modal title={staff?"Nueva rutina":"Editar rutina"} subtitle="Organiza ejercicios, series y descansos." onClose={()=>setEdit(false)}><div className="form-grid"><Field label="Nombre de rutina"><input defaultValue="Fuerza general · Fase 2"/></Field><Field label="Frecuencia semanal"><select><option>3 días por semana</option><option>4 días por semana</option></select></Field><Field label="Ejercicio"><input placeholder="Nombre del ejercicio"/></Field><Field label="Series y repeticiones"><input placeholder="Ej. 4 × 10"/></Field></div><Field label="Observaciones"><textarea placeholder="Indicaciones de técnica o adaptación"/></Field><div className="modal-actions"><Button variant="secondary" onClick={()=>setEdit(false)}>Cancelar</Button><Button onClick={()=>{setEdit(false);notify("Rutina guardada correctamente");}}>Guardar rutina</Button></div></Modal>}
  </>;
}

function Progress({ notify, editable=false }: { notify:(s:string)=>void; editable?:boolean }) {
  const [modal,setModal]=useState(false);
  return <><PageTitle title={editable?"Progreso físico":"Mi progreso"} subtitle={editable?"Registra y compara el avance del socio.":"Consulta tus registros y observaciones del entrenador."} action={editable?<Button icon="plus" onClick={()=>setModal(true)}>Nuevo registro</Button>:undefined}/>
    <div className="health-note">Datos ficticios de seguimiento. Esta información no constituye una evaluación ni recomendación médica.</div>
    <div className="progress-stats"><Card><span>Peso actual</span><strong>62.4 <small>kg</small></strong><Badge tone="green">−1.8 kg desde febrero</Badge></Card><Card><span>Cintura</span><strong>72 <small>cm</small></strong><Badge tone="blue">−3 cm</Badge></Card><Card><span>Frecuencia semanal</span><strong>4.1 <small>días</small></strong><Badge tone="green">+0.8 días</Badge></Card></div>
    <div className="progress-layout"><Card className="report-chart"><div className="card-head"><div><h3>Evolución de peso</h3><p>Febrero — Mayo 2025</p></div><select><option>Peso (kg)</option><option>Cintura (cm)</option></select></div><MiniProgress/></Card>
      <Card><div className="card-head"><div><h3>Historial</h3><p>Últimos registros</p></div></div>{[["08/05/2025","62.4 kg","72 cm"],["08/04/2025","63.1 kg","73 cm"],["10/03/2025","63.8 kg","74 cm"],["08/02/2025","64.2 kg","75 cm"]].map((r,i)=><div className="history-row" key={r[0]}><span className={i===0?"active":""}/><div><strong>{r[0]}</strong><small>{i===0?"Control más reciente":"Registro anterior"}</small></div><b>{r[1]}</b><b>{r[2]}</b></div>)}</Card></div>
    <Card className="coach-feedback"><span className="avatar">RS</span><div><span>OBSERVACIÓN DEL ENTRENADOR · 08/05/2025</span><p>Progreso constante y buena adherencia. Mantener la carga actual y priorizar la técnica en los ejercicios de tren inferior.</p><strong>— Renato Silva</strong></div></Card>
    {modal&&<Modal title="Registrar progreso físico" subtitle="Mediciones ficticias para el prototipo." onClose={()=>setModal(false)}><form onSubmit={e=>{e.preventDefault();setModal(false);notify("Registro físico guardado correctamente");}}><div className="form-grid"><Field label="Fecha"><input type="date" defaultValue="2025-05-08"/></Field><Field label="Peso (kg)"><input type="number" step=".1" required placeholder="Ej. 62.4"/></Field><Field label="Cintura (cm)"><input type="number" required placeholder="Ej. 72"/></Field><Field label="Cadera (cm)"><input type="number" required placeholder="Ej. 94"/></Field></div><Field label="Observaciones"><textarea required placeholder="Describe el avance observado..."/></Field><div className="modal-actions"><Button variant="secondary" onClick={()=>setModal(false)}>Cancelar</Button><Button type="submit">Guardar registro</Button></div></form></Modal>}
  </>;
}

function MiniProgress() {
  return <div className="mini-progress"><div className="progress-grid"><i/><i/><i/><i/></div><svg viewBox="0 0 600 180" preserveAspectRatio="none"><path d="M10 45 C120 55, 155 80, 220 85 S330 115, 400 118 S510 145, 590 145"/><circle cx="10" cy="45" r="6"/><circle cx="220" cy="85" r="6"/><circle cx="400" cy="118" r="6"/><circle cx="590" cy="145" r="6"/></svg><div className="x-labels"><span>08 Feb<br/><b>64.2 kg</b></span><span>10 Mar<br/><b>63.8 kg</b></span><span>08 Abr<br/><b>63.1 kg</b></span><span>08 May<br/><b>62.4 kg</b></span></div></div>;
}

function MemberHome({ go }: { go:(p:string)=>void }) {
  return <><div className="member-welcome"><div><span className="eyebrow">JUEVES, 08 DE MAYO</span><h1>¡Hola, Valeria!</h1><p>Lista para seguir avanzando. Tienes una rutina programada para hoy.</p></div><div className="streak"><Icon name="activity"/><span><strong>4</strong>días esta semana</span></div></div>
    <Card className="membership-hero"><div><Badge tone="green">Membresía activa</Badge><h2>Plan trimestral</h2><p>Tu membresía vence en <strong>51 días</strong>.</p><div className="member-progress"><i/></div><span>28/03/2025</span><span>28/06/2025</span></div><div className="member-qr"><div className="fake-qr"><Qr/></div><span>GF-1024</span></div></Card>
    <div className="member-quick">{[{i:"activity",t:"Mi rutina",s:"Tren inferior · 55 min",p:"mi-rutina"},{i:"chart",t:"Mi progreso",s:"Nuevo registro disponible",p:"mi-progreso"},{i:"card",t:"Mi membresía",s:"Activa hasta 28/06",p:"mi-membresia"},{i:"calendar",t:"Mi asistencia",s:"47 visitas este año",p:"mi-asistencia"}].map(x=><button onClick={()=>go(x.p)} key={x.p}><span><Icon name={x.i}/></span><div><strong>{x.t}</strong><small>{x.s}</small></div><Icon name="arrow"/></button>)}</div>
    <div className="member-layout"><Card className="next-workout"><div className="card-head"><div><span className="eyebrow">PRÓXIMO ENTRENAMIENTO</span><h3>Tren inferior</h3><p>Hoy · 5 ejercicios · 55 minutos</p></div><span className="big-day">HOY</span></div><div className="workout-preview"><span>01</span><strong>Sentadilla goblet</strong><b>4 × 10</b></div><div className="workout-preview"><span>02</span><strong>Peso muerto rumano</strong><b>3 × 12</b></div><Button onClick={()=>go("mi-rutina")}>Ver rutina completa</Button></Card>
      <Card><div className="card-head"><div><h3>Avisos para ti</h3><p>2 notificaciones sin leer</p></div><button className="text-link" onClick={()=>go("notificaciones")}>Ver todas</button></div><div className="member-notice"><span className="blue"><Icon name="clipboard"/></span><div><strong>Rutina actualizada</strong><p>Renato ajustó tu rutina de los viernes.</p><small>Hace 2 horas</small></div></div><div className="member-notice"><span className="amber"><Icon name="bell"/></span><div><strong>Próximo control</strong><p>Tu seguimiento está programado para el 14/05.</p><small>Ayer</small></div></div></Card></div>
  </>;
}

function MyMembership({ notify }: { notify:(s:string)=>void }) {
  return <><PageTitle title="Mi membresía" subtitle="Consulta tu plan, vigencia y pagos registrados."/><div className="my-membership"><Card className="plan-card"><span className="plan-tag">TU PLAN ACTUAL</span><h2>Trimestral</h2><p>Acceso completo a GET FITNESS GYM</p><div className="plan-status"><Badge tone="green">Activa</Badge><strong>51 días restantes</strong></div><div className="member-progress"><i/></div><div className="dates"><Info label="Fecha de inicio" value="28/03/2025"/><Info label="Fecha de vencimiento" value="28/06/2025"/></div><Button variant="secondary" onClick={()=>notify("Solicitud enviada a recepción")}>Consultar renovación</Button></Card>
    <Card><div className="card-head"><div><h3>Últimos pagos</h3><p>Registro administrativo</p></div></div>{[["28/03/2025","Plan trimestral","Yape","S/ 210.00"],["28/12/2024","Plan trimestral","Efectivo","S/ 210.00"],["28/09/2024","Plan trimestral","Plin","S/ 210.00"]].map(r=><div className="payment-row" key={r[0]}><span><Icon name="check"/></span><div><strong>{r[1]}</strong><small>{r[0]} · {r[2]}</small></div><b>{r[3]}</b></div>)}</Card></div><div className="contact-banner"><Icon name="bell"/><div><strong>¿Tienes dudas sobre tu plan?</strong><p>Acércate a recepción o envía una consulta. No se realizan pagos desde este prototipo.</p></div><Button variant="secondary" onClick={()=>notify("Recepción recibió tu consulta")}>Contactar recepción</Button></div></>;
}

function MyAttendance() {
  return <><PageTitle title="Mi asistencia" subtitle="Consulta tus visitas y tu código personal de demostración."/><div className="attendance-layout"><Card className="personal-qr"><Badge tone="blue">QR de demostración</Badge><h2>Valeria Ramos</h2><p>Presenta este código en recepción.</p><div className="fake-qr big"><Qr/></div><strong>GF-1024</strong><small>Este código es ilustrativo. No contiene credenciales reales ni concede acceso por sí mismo.</small></Card>
    <div><div className="attendance-stats"><MiniStat label="Este mes" value="7 visitas" note="+2 vs. mes anterior" tone="green"/><MiniStat label="Racha actual" value="3 semanas" note="Objetivo: 4 días/semana" tone="blue"/></div><Card><div className="card-head"><div><h3>Historial reciente</h3><p>Mayo 2025</p></div></div>{[["08 MAY","Jueves","07:42"],["06 MAY","Martes","18:31"],["03 MAY","Sábado","09:08"],["30 ABR","Miércoles","18:14"],["28 ABR","Lunes","07:56"]].map((r,i)=><div className="attendance-row" key={r[0]}><span>{r[0]}</span><div><strong>{r[1]}</strong><small>GET FITNESS GYM</small></div><b>{r[2]}</b><Badge tone="green">Registrada</Badge></div>)}</Card></div></div></>;
}

function Qr() {
  const pattern=[1,1,1,0,1,0,1,1,1,1,0,1,0,0,0,1,0,1,1,1,0,1,1,0,1,0,1,1,0,1,0,1,1,0,0,1,1,1,0,0,1,0,1,0,1,1,1,0,1,0,1,1,0,1,0,1,1,0,1,0,1,1,1,1,0,1,1,0,0,0,1,0,1,1,1,0,1,1,1,1,0,1,0,0,1,0,1,0,1,1,1,0,1,0,1,1,0,1,1,0,1,0,1,0,1,1,1,0,1,0,0,1,1,1,0,1,1,1,0,1,0];
  return <div className="qr-grid">{pattern.map((v,i)=><i className={v?"on":""} key={i}/>)}</div>;
}

function Notifications({ notify }: { notify:(s:string)=>void }) {
  const [read,setRead]=useState<number[]>([]);
  const notes=[["Rutina actualizada","Renato ajustó tu entrenamiento del viernes. Revisa las nuevas indicaciones.","Hace 2 horas","clipboard","blue"],["Próximo control físico","Tu seguimiento está programado para el 14/05/2025 a las 18:00.","Ayer","calendar","amber"],["Asistencia registrada","Tu ingreso del 08/05/2025 a las 07:42 se guardó correctamente.","Ayer","check","green"],["Recordatorio de membresía","Tu plan se encuentra activo hasta el 28/06/2025.","05/05/2025","card","violet"]] as const;
  return <><PageTitle title="Notificaciones" subtitle="Mantente al día con tu entrenamiento y membresía." action={<Button variant="secondary" onClick={()=>{setRead([0,1,2,3]);notify("Todas las notificaciones están leídas");}}>Marcar todas como leídas</Button>}/><Card className="notifications">{notes.map((n,i)=><button className={read.includes(i)?"read":""} onClick={()=>setRead([...read,i])} key={n[0]}><span className={`notice-icon ${n[4]}`}><Icon name={n[3]}/></span><div><strong>{n[0]}</strong><p>{n[1]}</p><small>{n[2]}</small></div>{!read.includes(i)&&<i/>}</button>)}</Card></>;
}

function Info({ label, value }: { label:string; value:string }) {
  return <div className="info"><span>{label}</span><strong>{value}</strong></div>;
}

export default function App() {
  const [role, setRole] = useState<Role | null>(null);
  return role ? <Shell role={role} onLogout={() => setRole(null)}/> : <Login onLogin={setRole}/>;
}
