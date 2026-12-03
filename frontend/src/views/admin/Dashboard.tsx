import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ep } from "../../lib/api";
import {
  estadoPagoDe, estadoPagoLabel, estadoPagoTone, estadoPorDias, fmtDate,
  iniciales, money, nombreSocio, num, PERIODOS, planLabel,
  PRECIOS_PLAN, rutinaLabel, tonoRiesgo,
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
  const riesgo = useApi<any[]>(ep.riesgo("?limit=2000"));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const [periodo, setPeriodo] = useState("semana");
  const visitas = useApi<any>(ep.resumenAsistencias(periodo), periodo);

  const niveles = usoNiveles(riesgo.data || []);
  const evaluados = niveles.Alto + niveles.Medio + niveles.Bajo;
  const porVencer = num(kpis.data?.por_vencer);
  const vencidas = num(kpis.data?.membresias_vencidas);
  const serie = visitas.data;

  const stats = [
    {
      label: "Socios registrados", value: kpis.data?.socios_total ?? 0,
      note: `${kpis.data?.usuarios_total ?? 0} cuentas de acceso`, icon: "users", tone: "blue",
    },
    {
      label: "Pagos con hash", value: kpis.data?.hash_fitchain ?? 0,
      note: `${kpis.data?.pagos_total ?? 0} pagos · ${health?.fitchain?.bloques ?? 0} bloques`, icon: "shield", tone: "green",
    },
    {
      label: "Ingresos del mes", value: money(kpis.data?.ingresos_mes ?? 0),
      note: `${kpis.data?.pagos_mes ?? 0} pagos registrados`, icon: "card", tone: "amber",
    },
    {
      label: "Riesgo alto (RF)", value: niveles.Alto,
      note: `${niveles.Medio} en riesgo medio`, icon: "spark", tone: "red",
    },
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
      <CacheNote visible={kpis.fromCache || riesgo.fromCache} />
      {(kpis.error || riesgo.error) && <ErrorBox mensaje={kpis.error || riesgo.error || ""} onRetry={() => { kpis.reload(); riesgo.reload(); }} />}
      <div className="stat-grid">
        {stats.map((s) => (
          <Card className="stat-card" key={s.label}>
            <div className={`stat-icon ${s.tone}`}><Icon name={s.icon} /></div>
            <div><span>{s.label}</span><strong>{s.value}</strong><small>{s.note}</small></div>
          </Card>
        ))}
      </div>

      <div className="mini-stat-grid">
        <MiniStat label="Asistencias de hoy" value={kpis.data?.asistencias_hoy ?? 0} note={`${kpis.data?.asistencias_total ?? 0} visitas históricas`} tone="green" />
        <MiniStat label="Pagos pendientes" value={kpis.data?.pagos_pendientes ?? 0} note={`Saldo ${money(kpis.data?.saldo_pendiente ?? 0)}`} tone="amber" />
        <MiniStat label="Membresías vencidas" value={vencidas} note={`${porVencer} vencen en 7 días`} tone="red" />
      </div>

      <div className="dashboard-grid">
        <Card className="chart-card">
          <div className="card-head">
            <div><h3>Asistencia al gimnasio</h3><p>Ingresos reales registrados por recepción y QR</p></div>
            <div className="progress-tabs" style={{ margin: 0 }}>
              {PERIODOS.map((p) => (
                <button key={p.id} className={periodo === p.id ? "active" : ""} onClick={() => setPeriodo(p.id)}>{p.label}</button>
              ))}
            </div>
          </div>
          {visitas.loading ? <Loading /> : visitas.error ? <ErrorBox mensaje={visitas.error} onRetry={visitas.reload} /> : (
            <>
              <BarChart values={serie?.valores || []} labels={serie?.etiquetas || []} unidad=" visitas" />
              <div className="detail-list" style={{ marginTop: 12 }}>
                <div><span>Total del periodo</span><strong>{serie?.total ?? 0} visitas</strong></div>
                <div><span>Promedio</span><strong>{serie?.promedio ?? 0} por día/mes</strong></div>
              </div>
            </>
          )}
        </Card>
        <Card className="activity-card">
          <div className="card-head"><div><h3>Riesgo de abandono</h3><p>Random Forest · umbrales 70% / 40%</p></div><Badge tone="violet">{evaluados} evaluados</Badge></div>
          {riesgo.loading ? <Loading /> : (
            <Donut segments={[
              { label: "Alto", value: niveles.Alto, tone: "red" },
              { label: "Medio", value: niveles.Medio, tone: "amber" },
              { label: "Bajo", value: niveles.Bajo, tone: "green" },
            ]} />
          )}
          <p className="privacy" style={{ textAlign: "left", marginTop: 8 }}>Pasa el cursor sobre cada segmento para ver su porcentaje exacto.</p>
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

function diasHasta(fecha: unknown): number | null {
  if (!fecha) return null;
  const destino = new Date(`${String(fecha).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(destino.getTime())) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.round((destino.getTime() - hoy.getTime()) / 86400000);
}

const PERFIL_INICIAL = {
  plan_meses: "3",
  objetivo: "0",
  nivel: "1",
  tipo_rutina: "3",
};

const IDENTIDAD_INICIAL: Record<string, string> = {
  nombre: "", dni: "", telefono: "", email: "",
};

export function Socios({ notify, online, role }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const kpis = useApi<any>(ep.kpis);
  const [query, setQuery] = useState("");
  const [filtro, setFiltro] = useState("Todos");
  const [nuevo, setNuevo] = useState(false);
  const [detalleId, setDetalleId] = useState<number | null>(null);
  const [perfil, setPerfil] = useState<Record<string, string>>(PERFIL_INICIAL);
  const [identidad, setIdentidad] = useState<Record<string, string>>(IDENTIDAD_INICIAL);
  const [creando, setCreando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [prediccion, setPrediccion] = useState<any>(null);
  const [credenciales, setCredenciales] = useState<any>(null);

  const detalle = useApi<any>(detalleId ? ep.socio(detalleId) : null, String(detalleId));

  const filtrados = (socios.data || []).filter((s) => {
    const texto = `${s.id_socio} ${s.nombre || ""} ${s.dni || ""} ${s.nivel_riesgo || ""} ${s.rutina_recomendada || ""}`.toLowerCase();
    const pasaTexto = texto.includes(query.trim().toLowerCase());
    const pasaFiltro = filtro === "Todos" || s.nivel_riesgo === filtro;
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
      const cuerpo: Record<string, string | number> = {
        nombre: identidad.nombre.trim(),
        dni: identidad.dni.trim(),
        plan_meses: Number(perfil.plan_meses),
        objetivo: Number(perfil.objetivo),
        nivel: Number(perfil.nivel),
        tipo_rutina: Number(perfil.tipo_rutina),
      };
      if (identidad.telefono.trim()) cuerpo.telefono = identidad.telefono.trim();
      if (identidad.email.trim()) cuerpo.email = identidad.email.trim();
      const r = await api.post<any>(ep.crearSocio, cuerpo);
      setPrediccion(r.prediccion);
      setCredenciales(r.credenciales || null);
      notify(`${r.socio?.nombre || "Socio"} registrado con DNI ${r.socio?.dni || identidad.dni}.`);
      socios.reload();
      kpis.reload();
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

  const exportar = async (id: number) => {
    try {
      const nombre = detalle.data?.dni || id;
      await api.download(ep.exportarHistorial(id), `historial_${nombre}.xlsx`);
      notify("Historial .xlsx descargado con pagos, asistencias, rutina y riesgo.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo descargar el historial.");
    }
  };

  const eliminar = async (id: number) => {
    if (!online) { notify("Sin conexión: no se puede eliminar."); return; }
    const nombre = nombreSocio(detalle.data);
    if (!window.confirm(`¿Eliminar definitivamente a ${nombre} (ID ${id})? Se borrarán su ficha, pagos, asistencias y cuenta de acceso.`)) return;
    setEliminando(true);
    try {
      const r = await api.delete<any>(ep.eliminarSocio(id));
      notify(r?.nota || `${nombre} fue eliminado.`);
      setDetalleId(null);
      socios.reload();
      kpis.reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo eliminar el socio.");
    } finally {
      setEliminando(false);
    }
  };

  const abrirNuevo = () => {
    setPrediccion(null);
    setCredenciales(null);
    setIdentidad(IDENTIDAD_INICIAL);
    setPerfil(PERFIL_INICIAL);
    setNuevo(true);
  };

  const estadoPlan = detalle.data ? estadoPorDias(diasHasta(detalle.data.fecha_vencimiento)) : estadoPorDias(null);
  const estadoCobro = estadoPagoDe(detalle.data);
  const diasRestantes = diasHasta(detalle.data?.fecha_vencimiento);

  return (
    <>
      <PageTitle title="Gestión de socios" subtitle="Identidad real, membresías y riesgo ML de Random Forest." action={<Button icon="plus" onClick={abrirNuevo}>Registrar socio</Button>} />
      <CacheNote visible={socios.fromCache} />
      <div className="mini-stat-grid">
        <MiniStat label="Socios" value={kpis.data?.socios_total ?? socios.data?.length ?? 0} note="Registrados en Supabase" tone="blue" />
        <MiniStat label="Con membresía activa" value={kpis.data?.membresias_activas ?? 0} note={`${kpis.data?.membresias_vencidas ?? 0} vencidas`} tone="green" />
        <MiniStat label="Con riesgo alto" value={(socios.data || []).filter((s) => s.nivel_riesgo === "Alto").length} note="Requieren contacto" tone="red" />
      </div>
      <Card className="table-card">
        <div className="table-tools">
          <div className="searchbox"><Icon name="search" size={18} /><input aria-label="Buscar socios" placeholder="Buscar por nombre, DNI, ID, riesgo o rutina…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <div className="filter-pills">
            {["Todos", "Alto", "Medio", "Bajo"].map((x) => <button key={x} className={filtro === x ? "active" : ""} onClick={() => setFiltro(x)}>{x}</button>)}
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
        <div className="table-foot"><span>Mostrando {filtrados.length} de {kpis.data?.socios_total ?? socios.data?.length ?? 0} socios</span><span>GET /socios</span></div>
      </Card>

      {nuevo && (
        <Modal title="Registrar nuevo socio" subtitle="Identidad real y plan; el resto de variables las ajusta el entrenador." onClose={() => setNuevo(false)} wide>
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
                <Field label="Plan" hint={`Precio: ${money(PRECIOS_PLAN[Number(perfil.plan_meses)])}`}>
                  <select value={perfil.plan_meses} onChange={(e) => setPerfil({ ...perfil, plan_meses: e.target.value })}>
                    {[1, 3, 6].map((m) => <option key={m} value={m}>{planLabel(m)} · {money(PRECIOS_PLAN[m])}</option>)}
                  </select>
                </Field>
                <Field label="Objetivo">
                  <select value={perfil.objetivo} onChange={(e) => setPerfil({ ...perfil, objetivo: e.target.value })}>
                    <option value="0">Bajar de peso</option>
                    <option value="1">Ganar masa muscular</option>
                    <option value="2">Mejorar resistencia</option>
                  </select>
                </Field>
                <Field label="Nivel">
                  <select value={perfil.nivel} onChange={(e) => setPerfil({ ...perfil, nivel: e.target.value })}>
                    <option value="1">Principiante</option>
                    <option value="2">Intermedio</option>
                    <option value="3">Avanzado</option>
                  </select>
                </Field>
                <Field label="Rutina" hint="El entrenador podrá cambiarla con la sugerencia KNN.">
                  <select value={perfil.tipo_rutina} onChange={(e) => setPerfil({ ...perfil, tipo_rutina: e.target.value })}>
                    <option value="3">Mixta guiada</option>
                    <option value="0">Cardio + fuerza ligera</option>
                    <option value="1">Hipertrofia (pesas)</option>
                    <option value="2">Resistencia y funcional</option>
                  </select>
                </Field>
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
        <Modal title={nombreSocio(detalle.data) || `Socio #${detalleId}`} subtitle={`Ficha completa · socio ${detalleId}`} onClose={() => setDetalleId(null)} wide>
          {detalle.loading ? <Loading /> : detalle.error ? <ErrorBox mensaje={detalle.error} onRetry={detalle.reload} /> : (
            <>
              <div className="profile-summary">
                <span className="avatar large">{iniciales(nombreSocio(detalle.data))}</span>
                <div><Badge tone={tonoRiesgo(detalle.data?.nivel_riesgo)}>{detalle.data?.nivel_riesgo || "Sin evaluar"}</Badge><h3>{nombreSocio(detalle.data)}</h3><p>ID {detalleId} · DNI {detalle.data?.dni || "—"} · {detalle.data?.edad ?? "—"} años · {detalle.data?.telefono || "sin teléfono"}</p></div>
              </div>
              <div className="detail-grid">
                <Info label="Plan actual" value={planLabel(detalle.data?.plan_pago || detalle.data?.plan_meses)} />
                <Info label="Estado de membresía" value={<Badge tone={estadoPlan.tone}>{estadoPlan.label}</Badge>} />
                <Info label="Estado de cobro" value={<Badge tone={estadoPagoTone(estadoCobro)}>{estadoPagoLabel(estadoCobro)}</Badge>} />
                <Info label="Vencimiento" value={fmtDate(detalle.data?.fecha_vencimiento)} />
                <Info label="Días restantes" value={diasRestantes ?? "—"} />
                <Info label="Saldo" value={money(detalle.data?.saldo ?? 0)} />
                <Info label="Correo" value={detalle.data?.email || "—"} />
                <Info label="Objetivo" value={detalle.data?.objetivo != null ? ["Bajar de peso", "Ganar masa muscular", "Mejorar resistencia"][num(detalle.data.objetivo)] : "—"} />
                <Info label="Rutina actual" value={rutinaLabel(detalle.data?.tipo_rutina)} />
                <Info label="Rutina recomendada (KNN)" value={rutinaLabel(detalle.data?.rutina_recomendada)} />
                <Info label="Prob. de abandono" value={detalle.data?.prob_abandono != null ? `${(num(detalle.data.prob_abandono) * 100).toFixed(1)}%` : "—"} />
                <Info label="Último pago" value={detalle.data?.fecha_pago ? `${money(detalle.data.monto)} · ${fmtDate(detalle.data.fecha_pago)}` : "—"} />
              </div>
              <div className="hash-box">
                <small>COMPROBANTE FITCHAIN · BLOQUE {detalle.data?.bloque_indice ?? "—"}</small>
                <code>{detalle.data?.hash_transaccion || "Sin hash registrado"}</code>
              </div>
              <div className="modal-actions" style={{ flexWrap: "wrap" }}>
                <Button variant="secondary" icon="download" onClick={() => exportar(Number(detalleId))}>Descargar historial .xlsx</Button>
                <Button icon="spark" onClick={() => recalcular(Number(detalleId))} disabled={!online}>Recalcular riesgo</Button>
                {role === "admin" && (
                  <Button variant="danger" icon="trash" loading={eliminando} onClick={() => eliminar(Number(detalleId))} disabled={!online}>Eliminar socio</Button>
                )}
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

export function Membresias({ notify, online }: ViewProps) {
  const [query, setQuery] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState("Todos");
  const [modal, setModal] = useState(false);
  const [verificacion, setVerificacion] = useState<any>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setBusqueda(query.trim()), 350);
    return () => window.clearTimeout(t);
  }, [query]);

  const estado = filtro === "Todos" ? "" : filtro.toLowerCase();
  const consulta = [
    "?limit=500",
    estado ? `&estado_pago=${estado}` : "",
    busqueda ? `&q=${encodeURIComponent(busqueda)}` : "",
  ].join("");
  const pagos = useApi<any[]>(ep.pagos(consulta), consulta);
  const kpis = useApi<any>(ep.kpis);
  const [recarga, setRecarga] = useState(0);

  const lista = pagos.data || [];
  const recargar = () => { pagos.reload(); kpis.reload(); setRecarga((n) => n + 1); };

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
      <CacheNote visible={pagos.fromCache || kpis.fromCache} />
      <div className="mini-stat-grid">
        <MiniStat label="Ingresos del mes" value={money(kpis.data?.ingresos_mes ?? 0)} note={`${kpis.data?.pagos_mes ?? 0} pagos registrados`} tone="green" />
        <MiniStat label="Saldo pendiente" value={money(kpis.data?.saldo_pendiente ?? 0)} note={`${kpis.data?.pagos_pendientes ?? 0} membresías por completar`} tone="amber" />
        <MiniStat label="Membresías vencidas" value={kpis.data?.membresias_vencidas ?? 0} note={`${kpis.data?.por_vencer ?? 0} vencen esta semana`} tone="red" />
      </div>
      <Card className="table-card">
        <div className="table-tools">
          <div className="searchbox"><Icon name="search" size={18} /><input aria-label="Buscar pagos" placeholder="Buscar por nombre, DNI o ID…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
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
                {lista.map((p) => {
                  const est = estadoPagoDe(p);
                  return (
                    <tr key={p.id_pago}>
                      <td><strong>{p.id_socio}</strong><small>Pago {p.id_pago}</small></td>
                      <td>{p.dni || "—"}</td>
                      <td><div className="person"><span className="avatar">{iniciales(nombreSocio(p))}</span><span><strong>{nombreSocio(p)}</strong><small>{p.tipo === "abono" ? `Abono del pago ${p.id_pago_padre}` : `Plan ${planLabel(p.plan_meses)}`}</small></span></div></td>
                      <td>{fmtDate(p.fecha_pago)}</td>
                      <td><strong className="normal">{fmtDate(p.fecha_vencimiento || p.fecha_limite)}</strong></td>
                      <td>{p.metodo}</td>
                      <td>{planLabel(p.plan_meses)}</td>
                      <td><strong className="normal">{money(p.monto)}</strong>{num(p.saldo) > 0 && <small>Saldo {money(p.saldo)}</small>}</td>
                      <td>
                        <Badge tone={estadoPagoTone(est)}>{estadoPagoLabel(est)}</Badge>
                        {est === "pendiente" && p.fecha_limite_pago && <small>Límite {fmtDate(p.fecha_limite_pago)}</small>}
                      </td>
                      <td><Badge tone={p.hash_transaccion ? "green" : "gray"}>{p.id_pago_blockchain || "Sin sello"}</Badge></td>
                      <td><Button variant="ghost" onClick={() => p.hash_transaccion && verificar(p.hash_transaccion)} disabled={!p.hash_transaccion}>Verificar</Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!lista.length && <Empty title="Sin pagos para este filtro" text="Prueba con otro estado o término de búsqueda." />}
          </div>
        )}
        <div className="table-foot"><span>Mostrando {lista.length} de {kpis.data?.pagos_total ?? lista.length} movimientos · actualizado {recarga}</span><span>GET /pagos</span></div>
      </Card>

      {modal && <Modal title="Registrar pago" subtitle="Sellado en FitChain antes de escribir en Supabase." onClose={() => { setModal(false); recargar(); }} wide>
        <PagoModal onClose={() => { setModal(false); recargar(); }} notify={notify} online={online} onCreado={recargar} />
      </Modal>}

      {verificacion && (
        <Modal title="Verificación de comprobante" subtitle="GET /pagos/verificar/{hash}" onClose={() => setVerificacion(null)}>
          <div className={`message ${verificacion.autentico ? "green" : "amber"}`}>
            <strong>{verificacion.encontrado ? (verificacion.autentico ? "Comprobante auténtico" : "Cadena con alertas") : "No encontrado"}</strong>
            {verificacion.mensaje && <div>{verificacion.mensaje}</div>}
          </div>
          {verificacion.comprobante && (
            <>
              <div className="detail-list">
                <div><span>ID blockchain</span><strong>{verificacion.comprobante.id_pago}</strong></div>
                <div><span>Socio</span><strong>{nombreSocio({ id_socio: verificacion.comprobante.id_socio })}</strong></div>
                <div><span>Plan</span><strong>{planLabel(verificacion.comprobante.plan_meses)}</strong></div>
                <div><span>Monto sellado</span><strong>{money(verificacion.comprobante.monto)}</strong></div>
                <div><span>Método</span><strong>{verificacion.comprobante.metodo}</strong></div>
                <div><span>Fecha de pago</span><strong>{fmtDate(verificacion.comprobante.fecha_pago)}</strong></div>
                <div><span>Vencimiento</span><strong>{fmtDate(verificacion.comprobante.fecha_vencimiento)}</strong></div>
                <div><span>Días de retraso</span><strong>{verificacion.comprobante.dias_retraso ?? 0}</strong></div>
                <div><span>Estado</span><strong>{verificacion.comprobante.estado}</strong></div>
                <div><span>Bloque</span><strong>#{verificacion.bloque?.indice ?? "—"} · nonce {verificacion.bloque?.nonce ?? "—"}</strong></div>
              </div>
              <div className="hash-box"><small>HASH DEL PAGO (SHA-256)</small><code>{verificacion.comprobante.hash_pago}</code></div>
              <div className="hash-box"><small>HASH DEL BLOQUE</small><code>{verificacion.bloque?.hash || "—"}</code></div>
            </>
          )}
          <div className="modal-actions"><Button onClick={() => setVerificacion(null)}>Cerrar</Button></div>
        </Modal>
      )}
    </>
  );
}
