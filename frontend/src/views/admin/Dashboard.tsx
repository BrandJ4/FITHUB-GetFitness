import { useMemo, useState, type FormEvent } from "react";
import { api, ep } from "../../lib/api";
import {
  estadoPagoLabel, estadoPagoTone, estadoPorDias, fmtDate, iniciales, money,
  nombreSocio, num, planLabel, rutinaLabel, tonoRiesgo,
} from "../../lib/format";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import { BarChart, Donut } from "../../components/Charts";
import PagoModal from "../../components/PagoModal";
import Icon from "../../components/Icon";
import {
  AlertRow, Badge, Button, Card, CacheNote, Empty, ErrorBox, Field, Info,
  Loading, MiniStat, Modal, PageTitle,
} from "../../components/ui";

export function AdminHome({ go, notify, health }: ViewProps) {
  const kpis = useApi<any>(ep.kpis);
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const riesgo = useApi<any[]>(ep.riesgo("?limit=500"));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));

  const lista = socios.data || [];
  const niveles = usoNiveles(riesgo.data || []);
  const porVencer = (vencimientos.data || []).filter((v) => num(v.dias_restantes) >= 0 && num(v.dias_restantes) <= 7).length;
  const vencidas = (vencimientos.data || []).filter((v) => num(v.dias_restantes) < 0).length;

  const barras = useMemo(() => {
    const buckets = Array(8).fill(0);
    lista.forEach((s) => {
      const v = Math.min(7, Math.max(0, Math.round(num(s.visitas_semana))));
      buckets[v] += 1;
    });
    return buckets;
  }, [lista]);

  const stats = [
    { label: "Socios registrados", value: kpis.data?.total ?? lista.length, note: "Desde Supabase", icon: "users", tone: "blue" },
    { label: "Con pago y hash", value: kpis.data?.tiene_hash_fitchain ?? 0, note: "Trazabilidad FitChain", icon: "shield", tone: "green" },
    { label: "Próximas a vencer", value: porVencer, note: "En los próximos 7 días", icon: "calendar", tone: "amber" },
    { label: "Riesgo alto (RF)", value: niveles.Alto, note: "Requieren contacto", icon: "spark", tone: "red" },
  ] as const;

  const alertas = [
    ...(vencimientos.data || []).filter((v) => num(v.dias_restantes) < 0).slice(0, 2).map((v) => ({
      id: v.id_socio, nombre: nombreSocio(v), detalle: `Membresía vencida hace ${Math.abs(num(v.dias_restantes))} días`, tone: "red" as const,
    })),
    ...(riesgo.data || []).filter((r) => r.nivel_riesgo === "Alto").slice(0, 2).map((r) => ({
      id: r.id_socio, nombre: nombreSocio(r), detalle: `Probabilidad de abandono ${(num(r.prob_abandono) * 100).toFixed(0)}%`, tone: "amber" as const,
    })),
  ].slice(0, 4);

  return (
    <>
      <PageTitle
        title="Resumen general"
        subtitle={`Estado de GET FITNESS GYM · ${new Intl.DateTimeFormat("es-PE", { dateStyle: "long" }).format(new Date())}`}
        action={<Button icon="plus" onClick={() => go("socios")}>Registrar socio</Button>}
      />
      <CacheNote visible={socios.fromCache || kpis.fromCache} />
      {(socios.error || kpis.error) && <ErrorBox mensaje={socios.error || kpis.error || ""} onRetry={() => { socios.reload(); kpis.reload(); }} />}
      <div className="stat-grid">
        {stats.map((s) => (
          <Card className="stat-card" key={s.label}>
            <div className={`stat-icon ${s.tone}`}><Icon name={s.icon} /></div>
            <div><span>{s.label}</span><strong>{s.value}</strong><small>{s.note}</small></div>
          </Card>
        ))}
      </div>
      <div className="dashboard-grid">
        <Card className="chart-card">
          <div className="card-head"><div><h3>Visitas por semana</h3><p>Distribución real de visitas_semana</p></div><Badge tone="green">{lista.length} socios</Badge></div>
          {socios.loading ? <Loading /> : <BarChart values={barras} labels={barras.map((_, i) => `${i}`)} />}
        </Card>
        <Card className="activity-card">
          <div className="card-head"><div><h3>Riesgo de abandono</h3><p>Random Forest · umbrales 70% / 40%</p></div></div>
          <Donut segments={[
            { label: "Alto", value: niveles.Alto, tone: "red" },
            { label: "Medio", value: niveles.Medio, tone: "amber" },
            { label: "Bajo", value: niveles.Bajo, tone: "green" },
          ]} />
        </Card>
      </div>
      <div className="dashboard-grid lower">
        <Card>
          <div className="card-head"><div><h3>Alertas prioritarias</h3><p>Vencimientos y predicción de abandono</p></div><button className="text-link" onClick={() => go("inteligente")}>Ver todas</button></div>
          {alertas.length ? alertas.map((a, i) => <AlertRow key={i} initials={iniciales(a.nombre)} name={a.nombre} detail={a.detalle} tone={a.tone} />) : <Empty title="Sin alertas" text="No hay vencimientos ni riesgos altos en los datos actuales." />}
        </Card>
        <Card>
          <div className="card-head"><div><h3>Accesos rápidos</h3><p>Tareas frecuentes</p></div></div>
          <div className="quick-grid">
            <button onClick={() => go("socios")}><Icon name="users" /><span>Nuevo socio</span><Icon name="arrow" size={16} /></button>
            <button onClick={() => go("membresias")}><Icon name="card" /><span>Registrar pago</span><Icon name="arrow" size={16} /></button>
            <button onClick={() => go("inteligente")}><Icon name="spark" /><span>Seguimiento RF</span><Icon name="arrow" size={16} /></button>
            <button onClick={() => go("reportes")}><Icon name="shield" /><span>Auditoría FitChain</span><Icon name="arrow" size={16} /></button>
          </div>
          <p className="privacy" style={{ marginTop: 14, textAlign: "left" }}>
            {health?.fitchain?.valido ? "Cadena íntegra" : "Cadena pendiente de validación"} · {health?.fitchain?.bloques ?? 0} bloques
          </p>
        </Card>
      </div>
    </>
  );
}

function usoNiveles(riesgos: any[]) {
  return riesgos.reduce((acc: Record<string, number>, r) => {
    const n = String(r.nivel_riesgo || "Bajo");
    acc[n] = (acc[n] || 0) + 1;
    return acc;
  }, { Alto: 0, Medio: 0, Bajo: 0 });
}

const CAMPOS: { key: string; label: string; min?: number; max?: number; step?: string; type?: string }[] = [
  { key: "edad", label: "Edad", min: 16, max: 100 },
  { key: "meses_antiguedad", label: "Meses de antigüedad", min: 1, max: 120 },
  { key: "visitas_semana", label: "Visitas por semana", min: 0, max: 7, step: "0.1" },
  { key: "dias_desde_ultima_visita", label: "Días desde última visita", min: 0, max: 365 },
  { key: "variacion_asistencia", label: "Variación de asistencia (%)", min: -100, max: 100, step: "0.1" },
  { key: "plan_meses", label: "Plan (1/3/6 meses)", min: 1, max: 6 },
  { key: "contactos_seguimiento", label: "Contactos de seguimiento", min: 0, max: 50 },
  { key: "progreso_meta", label: "Progreso de meta (%)", min: 0, max: 100, step: "0.1" },
  { key: "satisfaccion", label: "Satisfacción (1-5)", min: 1, max: 5 },
  { key: "objetivo", label: "Objetivo (0-2)", min: 0, max: 2 },
  { key: "nivel", label: "Nivel (1-3)", min: 1, max: 3 },
  { key: "tipo_rutina", label: "Tipo de rutina (0-3)", min: 0, max: 3 },
];

const VALORES_INICIALES: Record<string, string> = {
  edad: "28", meses_antiguedad: "12", visitas_semana: "3", dias_desde_ultima_visita: "2",
  variacion_asistencia: "0", plan_meses: "3", contactos_seguimiento: "2", progreso_meta: "60",
  satisfaccion: "4", objetivo: "0", nivel: "2", tipo_rutina: "1",
};

const IDENTIDAD_INICIAL: Record<string, string> = {
  nombre: "", dni: "", telefono: "", email: "",
};

export function Socios({ notify, online }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const [query, setQuery] = useState("");
  const [filtro, setFiltro] = useState("Todos");
  const [nuevo, setNuevo] = useState(false);
  const [detalleId, setDetalleId] = useState<number | null>(null);
  const [formulario, setFormulario] = useState<Record<string, string>>(VALORES_INICIALES);
  const [identidad, setIdentidad] = useState<Record<string, string>>(IDENTIDAD_INICIAL);
  const [creando, setCreando] = useState(false);
  const [prediccion, setPrediccion] = useState<any>(null);
  const [credenciales, setCredenciales] = useState<any>(null);

  const detalle = useApi<any>(detalleId ? ep.socio(detalleId) : null, String(detalleId));

  const filtrados = (socios.data || []).filter((s) => {
    const texto = `${s.id_socio} ${s.nombre || ""} ${s.dni || ""} ${s.nivel_riesgo || ""} ${s.rutina_recomendada || ""}`.toLowerCase();
    const pasaTexto = texto.includes(query.trim().toLowerCase());
    const pasaFiltro = filtro === "Todos" || (filtro === "Alto" && s.nivel_riesgo === "Alto") ||
      (filtro === "Medio" && s.nivel_riesgo === "Medio") || (filtro === "Bajo" && s.nivel_riesgo === "Bajo") ||
      (filtro === "Sin riesgo" && !s.nivel_riesgo);
    return pasaTexto && pasaFiltro;
  });

  const crear = async (e: FormEvent) => {
    e.preventDefault();
    if (!online) { notify("Sin conexión: no se puede registrar un socio."); return; }
    if (!/^\d{8}$/.test(identidad.dni.trim())) {
      notify("El DNI debe tener exactamente 8 dígitos.");
      return;
    }
    setCreando(true);
    try {
      const cuerpo: Record<string, string | number> = { ...identidad };
      CAMPOS.forEach((c) => { cuerpo[c.key] = Number(formulario[c.key]); });
      const r = await api.post<any>(ep.crearSocio, cuerpo);
      setPrediccion(r.prediccion);
      setCredenciales(r.credenciales || null);
      notify(`${r.socio?.nombre || "Socio"} registrado con DNI ${r.socio?.dni || identidad.dni}.`);
      socios.reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo registrar el socio.");
    } finally {
      setCreando(false);
    }
  };

  const recalcular = async (id: number) => {
    if (!online) { notify("Sin conexión: no se puede invocar el modelo."); return; }
    try {
      await api.post(ep.inferirRiesgo(id), {});
      detalle.reload();
      socios.reload();
      notify("Riesgo recalculado y guardado en riesgo_socio.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo recalcular.");
    }
  };

  return (
    <>
      <PageTitle title="Gestión de socios" subtitle="Identidad real, membresías y riesgo ML de Random Forest." action={<Button icon="plus" onClick={() => { setPrediccion(null); setCredenciales(null); setIdentidad(IDENTIDAD_INICIAL); setNuevo(true); }}>Registrar socio</Button>} />
      <CacheNote visible={socios.fromCache} />
      <Card className="table-card">
        <div className="table-tools">
          <div className="searchbox"><Icon name="search" size={18} /><input aria-label="Buscar socios" placeholder="Buscar por nombre, DNI, ID, riesgo o rutina…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <div className="filter-pills">
            {["Todos", "Alto", "Medio", "Bajo", "Sin riesgo"].map((x) => <button key={x} className={filtro === x ? "active" : ""} onClick={() => setFiltro(x)}>{x}</button>)}
          </div>
        </div>
        {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>ID</th><th>DNI</th><th>Nombre</th><th>Plan</th><th>Rutina</th><th>Visitas/sem.</th><th>Riesgo</th><th>Prob.</th><th></th></tr></thead>
              <tbody>
                {filtrados.map((s) => (
                  <tr key={s.id_socio}>
                    <td><strong>{s.id_socio}</strong></td>
                    <td>{s.dni || "—"}</td>
                    <td><div className="person"><span className="avatar">{iniciales(nombreSocio(s))}</span><span><strong>{nombreSocio(s)}</strong><small>{s.email || `Plan ${planLabel(s.plan_meses)}`}</small></span></div></td>
                    <td>{planLabel(s.plan_meses)}</td>
                    <td>{rutinaLabel(s.rutina_recomendada || s.tipo_rutina)}</td>
                    <td>{s.visitas_semana ?? "—"}</td>
                    <td><Badge tone={tonoRiesgo(s.nivel_riesgo)}>{s.nivel_riesgo || "Sin evaluar"}</Badge></td>
                    <td>{s.prob_abandono != null ? `${(num(s.prob_abandono) * 100).toFixed(0)}%` : "—"}</td>
                    <td><Button variant="ghost" onClick={() => setDetalleId(Number(s.id_socio))}>Ver perfil</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filtrados.length && <Empty title="Sin resultados" text="Prueba con otro nombre, DNI, riesgo o rutina." />}
          </div>
        )}
        <div className="table-foot"><span>Mostrando {filtrados.length} de {(socios.data || []).length} socios</span><span>GET /socios</span></div>
      </Card>

      {nuevo && (
        <Modal title="Registrar nuevo socio" subtitle="Nombre y DNI reales; los demás campos alimentan los modelos RF y KNN." onClose={() => setNuevo(false)} wide>
          {prediccion ? (
            <div>
              <div className="confirm-box"><Icon name="spark" /><div><strong>Evaluación completada</strong><span>Guardada con RF + KNN en riesgo_socio.</span></div></div>
              <div className="detail-list">
                <div><span>Probabilidad de abandono</span><strong>{(num(prediccion.prob_abandono) * 100).toFixed(1)}%</strong></div>
                <div><span>Nivel de riesgo</span><strong>{prediccion.nivel_riesgo}</strong></div>
                <div><span>Rutina recomendada</span><strong>{rutinaLabel(prediccion.rutina_recomendada)}</strong></div>
              </div>
              {credenciales && (
                <div className="hash-box">
                  <small>ACCESO DEL SOCIO A LA PWA</small>
                  <code>{credenciales.email}</code>
                  <code>Contraseña inicial: {credenciales.password}</code>
                </div>
              )}
              <div className="modal-actions"><Button onClick={() => setNuevo(false)}>Cerrar</Button></div>
            </div>
          ) : (
            <form onSubmit={crear}>
              <div className="form-grid">
                <Field label="Nombre completo" hint="Se mostrará en todas las tablas y búsquedas.">
                  <input value={identidad.nombre} onChange={(e) => setIdentidad({ ...identidad, nombre: e.target.value })} placeholder="Ej. Ana Quispe Flores" minLength={3} required />
                </Field>
                <Field label="DNI" hint="8 dígitos, único por socio. También sirve para iniciar sesión.">
                  <input inputMode="numeric" value={identidad.dni} onChange={(e) => setIdentidad({ ...identidad, dni: e.target.value.replace(/\D/g, "").slice(0, 8) })} placeholder="Ej. 40123456" pattern="\d{8}" required />
                </Field>
                <Field label="Teléfono" hint="Opcional, con 9 dígitos.">
                  <input inputMode="tel" value={identidad.telefono} onChange={(e) => setIdentidad({ ...identidad, telefono: e.target.value })} placeholder="Ej. 987654321" />
                </Field>
                <Field label="Correo" hint="Opcional. Si se deja vacío se genera uno @fithub.pe.">
                  <input type="email" value={identidad.email} onChange={(e) => setIdentidad({ ...identidad, email: e.target.value })} placeholder="socio@correo.com" />
                </Field>
              </div>
              <div className="form-grid">
                {CAMPOS.map((c) => (
                  <Field key={c.key} label={c.label}>
                    <input type="number" step={c.step || "1"} min={c.min} max={c.max} value={formulario[c.key]} onChange={(e) => setFormulario({ ...formulario, [c.key]: e.target.value })} required />
                  </Field>
                ))}
              </div>
              <div className="modal-actions">
                <Button variant="secondary" onClick={() => setNuevo(false)}>Cancelar</Button>
                <Button type="submit" icon="spark" loading={creando} disabled={!online}>Guardar y predecir</Button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {detalleId && (
        <Modal title={nombreSocio(detalle.data) || `Socio #${detalleId}`} subtitle="Ficha construida con GET /socios/{id}" onClose={() => setDetalleId(null)} wide>
          {detalle.loading ? <Loading /> : detalle.error ? <ErrorBox mensaje={detalle.error} onRetry={detalle.reload} /> : (
            <>
              <div className="profile-summary">
                <span className="avatar large">{iniciales(nombreSocio(detalle.data))}</span>
                <div><Badge tone={tonoRiesgo(detalle.data?.nivel_riesgo)}>{detalle.data?.nivel_riesgo || "Sin evaluar"}</Badge><h3>{nombreSocio(detalle.data)}</h3><p>ID {detalleId} · DNI {detalle.data?.dni || "—"} · {planLabel(detalle.data?.plan_meses)} · {detalle.data?.edad ?? "—"} años</p></div>
              </div>
              <div className="detail-grid">
                <Info label="Prob. de abandono" value={detalle.data?.prob_abandono != null ? `${(num(detalle.data.prob_abandono) * 100).toFixed(1)}%` : "—"} />
                <Info label="Acción sugerida" value={detalle.data?.accion_seguimiento || "—"} />
                <Info label="Rutina actual" value={rutinaLabel(detalle.data?.tipo_rutina)} />
                <Info label="Rutina recomendada (KNN)" value={rutinaLabel(detalle.data?.rutina_recomendada)} />
                <Info label="Último pago" value={detalle.data?.monto ? `${money(detalle.data.monto)} · ${fmtDate(detalle.data.fecha_pago)}` : "—"} />
                <Info label="Vencimiento" value={fmtDate(detalle.data?.fecha_vencimiento)} />
                <Info label="Hash FitChain" value={detalle.data?.hash_transaccion ? `${String(detalle.data.hash_transaccion).slice(0, 14)}…` : "—"} />
                <Info label="Bloque" value={detalle.data?.bloque_indice ?? "—"} />
              </div>
              <div className="modal-actions">
                <Button variant="secondary" onClick={() => notify("Datos obtenidos de la API en tiempo real.")}>Ver historial</Button>
                <Button icon="spark" onClick={() => recalcular(Number(detalleId))} disabled={!online}>Recalcular riesgo</Button>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

export function Membresias({ notify, online }: ViewProps) {
  const pagos = useApi<any[]>(ep.pagos("?limit=500"));
  const ultimos = useApi<any[]>(ep.ultimoPago(500));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const [modal, setModal] = useState(false);
  const [verificacion, setVerificacion] = useState<any>(null);
  const [query, setQuery] = useState("");
  const [filtro, setFiltro] = useState("Todos");

  const hoy = new Date().toISOString().slice(0, 7);
  const lista = pagos.data || [];
  const delMes = lista.filter((p) => String(p.fecha_pago || "").startsWith(hoy));
  const ingresos = delMes.reduce((s, p) => s + num(p.monto), 0);
  const vencidas = (vencimientos.data || []).filter((v) => num(v.dias_restantes) < 0).length;
  const pendientes = lista.filter((p) => (p.estado_efectivo || p.estado_pago) === "pendiente");
  const saldoPendiente = pendientes.reduce((s, p) => s + num(p.saldo), 0);

  const filtrados = lista.filter((p) => {
    const texto = `${p.id_socio} ${p.nombre || ""} ${p.dni || ""} ${p.metodo || ""}`.toLowerCase();
    if (!texto.includes(query.trim().toLowerCase())) return false;
    const estado = String(p.estado_efectivo || p.estado_pago || "").toLowerCase();
    if (filtro === "Todos") return true;
    return estado === filtro.toLowerCase();
  });

  const verificar = async (hash: string) => {
    try {
      setVerificacion(await api.get<any>(ep.verificar(hash)));
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo verificar.");
    }
  };

  return (
    <>
      <PageTitle title="Membresías y pagos" subtitle="Cobros reales con comprobante FitChain (SHA-256 + PoW d=3)." action={<Button icon="plus" onClick={() => setModal(true)}>Registrar pago</Button>} />
      <CacheNote visible={pagos.fromCache || ultimos.fromCache} />
      <div className="mini-stat-grid">
        <MiniStat label="Ingresos del mes" value={money(ingresos)} note={`${delMes.length} pagos registrados`} tone="green" />
        <MiniStat label="Saldo pendiente" value={money(saldoPendiente)} note={`${pendientes.length} membresías por completar`} tone="amber" />
        <MiniStat label="Membresías vencidas" value={vencidas} note="Requieren renovación" tone="red" />
      </div>
      <Card className="table-card">
        <div className="table-tools">
          <div className="searchbox"><Icon name="search" size={18} /><input aria-label="Buscar pagos" placeholder="Buscar por socio, DNI o método…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <div className="filter-pills">
            {["Todos", "Pagado", "Pendiente", "Anulado"].map((x) => (
              <button key={x} className={filtro === x ? "active" : ""} onClick={() => setFiltro(x)}>{x}</button>
            ))}
          </div>
        </div>
        {pagos.loading ? <Loading /> : pagos.error ? <ErrorBox mensaje={pagos.error} onRetry={pagos.reload} /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>ID</th><th>DNI</th><th>Socio</th><th>Fecha de pago</th><th>Vencimiento</th><th>Método</th><th>Plan</th><th>Monto</th><th>Estado</th><th>FitChain</th><th></th></tr></thead>
              <tbody>
                {filtrados.slice(0, 80).map((p) => {
                  const estado = p.estado_efectivo || p.estado_pago;
                  return (
                    <tr key={p.id_pago}>
                      <td><strong>{p.id_socio}</strong><small>Pago {p.id_pago}</small></td>
                      <td>{p.dni || "—"}</td>
                      <td><div className="person"><span className="avatar">{iniciales(nombreSocio(p))}</span><span><strong>{nombreSocio(p)}</strong><small>{p.tipo === "abono" ? `Abono del pago ${p.id_pago_padre}` : `Plan ${planLabel(p.plan_meses)}`}</small></span></div></td>
                      <td>{fmtDate(p.fecha_pago)}</td>
                      <td><strong className="normal">{fmtDate(p.fecha_vencimiento || p.fecha_limite)}</strong><small>{estadoPorDias((ultimos.data || []).find((u) => u.id_socio === p.id_socio)?.dias_restantes).label}</small></td>
                      <td>{p.metodo}</td>
                      <td>{planLabel(p.plan_meses)}</td>
                      <td><strong className="normal">{money(p.monto)}</strong>{num(p.saldo) > 0 && <small>Saldo {money(p.saldo)}</small>}</td>
                      <td>
                        <Badge tone={estadoPagoTone(estado)}>{estadoPagoLabel(estado)}</Badge>
                        {estado === "pendiente" && p.fecha_limite_pago && <small>Límite {fmtDate(p.fecha_limite_pago)}</small>}
                      </td>
                      <td><Badge tone={p.hash_transaccion ? "green" : "gray"}>{p.id_pago_blockchain || "Sin sello"}</Badge></td>
                      <td><Button variant="ghost" onClick={() => p.hash_transaccion && verificar(p.hash_transaccion)} disabled={!p.hash_transaccion}>Verificar</Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filtrados.length && <Empty title="Sin pagos registrados" text="Registra el primer pago con sellado FitChain." />}
          </div>
        )}
        <div className="table-foot"><span>Mostrando {Math.min(filtrados.length, 80)} de {lista.length} movimientos</span><span>GET /pagos</span></div>
      </Card>

      {modal && <Modal title="Registrar pago" subtitle="Sellado en FitChain antes de escribir en Supabase." onClose={() => { setModal(false); pagos.reload(); ultimos.reload(); }} wide>
        <PagoModal onClose={() => { setModal(false); pagos.reload(); ultimos.reload(); }} notify={notify} online={online} onCreado={() => { pagos.reload(); ultimos.reload(); }} />
      </Modal>}

      {verificacion && (
        <Modal title="Verificación de comprobante" subtitle="GET /pagos/verificar/{hash}" onClose={() => setVerificacion(null)}>
          <div className={`message ${verificacion.autentico ? "green" : "amber"}`}>
            <strong>{verificacion.encontrado ? (verificacion.autentico ? "Comprobante auténtico" : "Cadena con alertas") : "No encontrado"}</strong>
            {verificacion.mensaje && <div>{verificacion.mensaje}</div>}
          </div>
          {verificacion.comprobante && (
            <div className="hash-box"><small>HASH DE LA TRANSACCIÓN</small><code>{verificacion.comprobante.hash_pago}</code></div>
          )}
          <div className="modal-actions"><Button onClick={() => setVerificacion(null)}>Cerrar</Button></div>
        </Modal>
      )}
    </>
  );
}
