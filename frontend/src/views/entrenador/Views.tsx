import { useEffect, useState, type FormEvent } from "react";
import { api, ep } from "../../lib/api";
import {
  colorProb, estadoPagoDe, estadoPagoLabel, estadoPagoTone, estadoPorDias,
  fmtDate, iniciales, money, nombreSocio, num, OBJETIVOS, NIVELES, PERIODOS, PERIODOS_DETALLE,
  planLabel, RUTINAS, rutinaLabel, tonoRiesgo,
} from "../../lib/format";
import { getSocioActivo, setSocioActivo } from "../../lib/session";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import { BarChart, Sparkline } from "../../components/Charts";
import Icon from "../../components/Icon";
import {
  Badge, Button, CacheNote, Card, Empty, ErrorBox, Field, Info,
  Loading, MiniStat, Modal, PageTitle, ProgressBar,
} from "../../components/ui";

function payloadSocio(s: any) {
  return {
    edad: num(s.edad), meses_antiguedad: num(s.meses_antiguedad),
    visitas_semana: num(s.visitas_semana), dias_desde_ultima_visita: num(s.dias_desde_ultima_visita),
    variacion_asistencia: num(s.variacion_asistencia), plan_meses: num(s.plan_meses) || 1,
    rutina_personalizada: s.rutina_personalizada == null ? undefined : num(s.rutina_personalizada),
    contactos_seguimiento: num(s.contactos_seguimiento), progreso_meta: num(s.progreso_meta),
    satisfaccion: num(s.satisfaccion) || 3, objetivo: num(s.objetivo), nivel: num(s.nivel) || 1,
    tipo_rutina: num(s.tipo_rutina),
  };
}

function usarSocioActivo(lista: any[] | null, activo: number | null, setActivo: (n: number) => void) {
  useEffect(() => {
    if (!lista?.length) return;
    if (activo === null || !lista.some((s) => Number(s.id_socio) === activo)) {
      setActivo(Number(lista[0].id_socio));
      setSocioActivo(Number(lista[0].id_socio));
    }
  }, [lista, activo, setActivo]);
}

function diasHasta(fecha: unknown): number | null {
  if (!fecha) return null;
  const destino = new Date(`${String(fecha).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(destino.getTime())) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.round((destino.getTime() - hoy.getTime()) / 86400000);
}

/** Formulario para registrar/actualizar las variables que alimentan RF y KNN. */
function EditorVariables({
  socio, onClose, onSaved, notify, online,
}: {
  socio: any;
  onClose: () => void;
  onSaved: () => void;
  notify: ViewProps["notify"];
  online: boolean;
}) {
  const [form, setForm] = useState({
    visitas_semana: String(num(socio.visitas_semana)),
    progreso_meta: String(num(socio.progreso_meta)),
    satisfaccion: String(num(socio.satisfaccion) || 3),
    dias_desde_ultima_visita: String(num(socio.dias_desde_ultima_visita)),
    variacion_asistencia: String(num(socio.variacion_asistencia)),
    contactos_seguimiento: String(num(socio.contactos_seguimiento)),
    objetivo: String(num(socio.objetivo)),
    nivel: String(num(socio.nivel) || 1),
    tipo_rutina: String(num(socio.tipo_rutina) || 3),
  });
  const [guardando, setGuardando] = useState(false);
  const [prediccion, setPrediccion] = useState<any>(null);

  const actualizar = (clave: string, valor: string) => setForm({ ...form, [clave]: valor });

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!online) { notify("Sin conexión: no se pueden guardar variables."); return; }
    setGuardando(true);
    try {
      const r = await api.patch<any>(ep.actualizarSocio(Number(socio.id_socio)), {
        visitas_semana: Math.max(0, Math.min(7, num(form.visitas_semana))),
        progreso_meta: Math.max(0, Math.min(100, num(form.progreso_meta))),
        satisfaccion: Math.max(1, Math.min(5, Math.round(num(form.satisfaccion)))),
        dias_desde_ultima_visita: Math.max(0, Math.min(365, Math.round(num(form.dias_desde_ultima_visita)))),
        variacion_asistencia: Math.max(-100, Math.min(100, num(form.variacion_asistencia))),
        contactos_seguimiento: Math.max(0, Math.min(50, Math.round(num(form.contactos_seguimiento)))),
        objetivo: Math.max(0, Math.min(2, Math.round(num(form.objetivo)))),
        nivel: Math.max(1, Math.min(3, Math.round(num(form.nivel)))),
        tipo_rutina: Math.max(0, Math.min(3, Math.round(num(form.tipo_rutina)))),
      });
      setPrediccion(r.prediccion);
      notify(r.prediccion
        ? `Variables guardadas · riesgo ${r.prediccion.nivel_riesgo} (${(num(r.prediccion.prob_abandono) * 100).toFixed(1)}%).`
        : "Variables del socio actualizadas.");
      onSaved();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudieron guardar las variables.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form onSubmit={guardar}>
      <div className="confirm-box"><Icon name="spark" /><div><strong>Variables del modelo</strong><span>Al guardar, el backend vuelve a ejecutar Random Forest y KNN.</span></div></div>
      <div className="form-grid">
        <Field label="Visitas por semana" hint="0 a 7"><input type="number" min="0" max="7" step="0.5" value={form.visitas_semana} onChange={(e) => actualizar("visitas_semana", e.target.value)} /></Field>
        <Field label="Días desde la última visita" hint="0 a 365"><input type="number" min="0" max="365" value={form.dias_desde_ultima_visita} onChange={(e) => actualizar("dias_desde_ultima_visita", e.target.value)} /></Field>
        <Field label="Progreso de meta (%)" hint="0 a 100"><input type="number" min="0" max="100" value={form.progreso_meta} onChange={(e) => actualizar("progreso_meta", e.target.value)} /></Field>
        <Field label="Variación de asistencia (%)" hint="-100 a 100"><input type="number" min="-100" max="100" value={form.variacion_asistencia} onChange={(e) => actualizar("variacion_asistencia", e.target.value)} /></Field>
        <Field label="Satisfacción (1-5)" hint="Encuesta al socio">
          <select value={form.satisfaccion} onChange={(e) => actualizar("satisfaccion", e.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} · {["Muy baja", "Baja", "Regular", "Buena", "Muy buena"][n - 1]}</option>)}
          </select>
        </Field>
        <Field label="Contactos de seguimiento"><input type="number" min="0" max="50" value={form.contactos_seguimiento} onChange={(e) => actualizar("contactos_seguimiento", e.target.value)} /></Field>
        <Field label="Objetivo">
          <select value={form.objetivo} onChange={(e) => actualizar("objetivo", e.target.value)}>
            {Object.entries(OBJETIVOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Nivel">
          <select value={form.nivel} onChange={(e) => actualizar("nivel", e.target.value)}>
            {Object.entries(NIVELES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Rutina aplicada" hint="La sugerencia KNN aparece al costado.">
          <select value={form.tipo_rutina} onChange={(e) => actualizar("tipo_rutina", e.target.value)}>
            {Object.entries(RUTINAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>
      {prediccion && (
        <div className="detail-list">
          <div><span>Nuevo riesgo</span><strong>{prediccion.nivel_riesgo} · {(num(prediccion.prob_abandono) * 100).toFixed(1)}%</strong></div>
          <div><span>Rutina recomendada</span><strong>{rutinaLabel(prediccion.rutina_recomendada)}</strong></div>
          <div><span>Acción sugerida</span><strong className="normal">{prediccion.accion_seguimiento}</strong></div>
        </div>
      )}
      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose}>Cerrar</Button>
        <Button type="submit" icon="check" loading={guardando} disabled={!online}>Guardar variables</Button>
      </div>
    </form>
  );
}

/** Matriz de asistencia semanal/mensual/anual con exportación .xlsx real. */
function MatrizAsistencia({
  idSocio, notify, compacto = false, periodoInicial = "semana",
}: {
  idSocio?: number | null;
  notify: ViewProps["notify"];
  compacto?: boolean;
  periodoInicial?: string;
}) {
  const [periodo, setPeriodo] = useState(periodoInicial);
  const matriz = useApi<any>(ep.matrizAsistencias(periodo, idSocio), `${periodo}-${idSocio ?? 0}`);

  const exportar = async () => {
    try {
      await api.download(ep.matrizExport(periodo, idSocio), `asistencia_${periodo}_${idSocio ?? "todos"}.xlsx`);
      notify("Matriz de asistencia exportada en .xlsx.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo exportar la matriz.");
    }
  };

  const dias = matriz.data?.dias || [];
  const socios = (matriz.data?.socios || []).slice(0, compacto ? 20 : 80);

  return (
    <div>
      <div className="table-tools" style={{ padding: 0 }}>
        <div className="filter-pills">
          {PERIODOS.map((p) => (
            <button key={p.id} className={periodo === p.id ? "active" : ""} onClick={() => setPeriodo(p.id)}>{p.label}</button>
          ))}
        </div>
        <Button variant="secondary" icon="download" onClick={exportar}>Exportar .xlsx</Button>
      </div>
      {matriz.loading ? <Loading texto="Cargando matriz de asistencia…" /> : matriz.error ? <ErrorBox mensaje={matriz.error} onRetry={matriz.reload} /> : (
        <div className="table-wrap matrix-wrap">
          <table className="attendance-matrix">
            <thead>
              <tr>
                <th>Socio</th>
                <th>DNI</th>
                {dias.map((d: any) => <th key={d.fecha} title={d.fecha}>{d.semana}<small>{d.etiqueta}</small></th>)}
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {socios.map((s: any) => (
                <tr key={s.id_socio}>
                  <td><strong>{s.nombre || `Socio #${s.id_socio}`}</strong></td>
                  <td>{s.dni || "—"}</td>
                  {s.dias.map((v: number, i: number) => <td key={i} className={v ? "present" : ""}>{v ? "✓" : "·"}</td>)}
                  <td><strong>{s.total}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="table-foot">
            <span>
              Mostrando {socios.length} de {(matriz.data?.socios || []).length} socios · {matriz.data?.total_registros ?? 0} asistencias
            </span>
            <span>{matriz.data?.desde} → {matriz.data?.hasta}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Bloque de progreso reutilizable (asistencias + seguimiento). */
function PanelProgreso({ idSocio, notify }: { idSocio: number; notify: ViewProps["notify"] }) {
  const [periodo, setPeriodo] = useState("mes");
  const progreso = useApi<any>(ep.progreso(idSocio, periodo), `${idSocio}-${periodo}`);
  const datos = progreso.data;
  const serie = datos?.asistencias;

  const exportar = async () => {
    try {
      await api.download(ep.exportarHistorial(idSocio), `historial_${idSocio}.xlsx`);
      notify("Historial completo exportado en .xlsx.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo exportar el historial.");
    }
  };

  return (
    <Card>
      <div className="card-head">
        <div><h3>Progreso y asistencia</h3><p>Datos reales de asistencias y seguimiento</p></div>
        <Button variant="secondary" icon="download" onClick={exportar}>Historial .xlsx</Button>
      </div>
      <div className="filter-pills" style={{ marginBottom: 12 }}>
        {PERIODOS_DETALLE.map((p) => (
          <button key={p.id} className={periodo === p.id ? "active" : ""} onClick={() => setPeriodo(p.id)}>{p.label}</button>
        ))}
      </div>
      {progreso.loading ? <Loading /> : progreso.error ? <ErrorBox mensaje={progreso.error} onRetry={progreso.reload} /> : (
        <>
          <div className="metric-strip">
            <Info label="Visitas del periodo" value={serie?.total ?? 0} />
            <Info label="Promedio diario" value={serie?.promedio ?? 0} />
            <Info label="Progreso de meta" value={`${num(datos?.actual?.progreso_meta)}%`} />
            <Info label="Satisfacción promedio" value={`${num(datos?.satisfaccion_promedio)}/5`} />
          </div>
          <BarChart values={serie?.valores || []} labels={serie?.etiquetas || []} unidad=" visitas" />
          <div className="detail-list">
            <div><span>Visitas/semana registradas</span><strong>{num(datos?.actual?.visitas_semana)}</strong></div>
            <div><span>Satisfacción actual</span><strong>{num(datos?.actual?.satisfaccion)}/5</strong></div>
            <div><span>Rango consultado</span><strong>{serie?.desde} → {serie?.hasta}</strong></div>
          </div>
          {(datos?.seguimiento || []).length > 0 && (
            <>
              <h4>Tendencia de progreso</h4>
              <Sparkline values={(datos.seguimiento || []).slice(-14).map((f: any) => num(f.progreso_meta))} />
            </>
          )}
        </>
      )}
    </Card>
  );
}

export function Asignados({ go, notify }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const kpis = useApi<any>(ep.kpis);
  const [query, setQuery] = useState("");
  const [orden, setOrden] = useState("Riesgo");
  const [activo, setActivo] = useState<number | null>(() => getSocioActivo());

  usarSocioActivo(socios.data, activo, setActivo);

  const lista = (socios.data || [])
    .filter((s) => `${s.id_socio} ${s.nombre || ""} ${s.dni || ""} ${s.nivel_riesgo || ""}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => orden === "Riesgo"
      ? num(b.prob_abandono) - num(a.prob_abandono)
      : Number(a.id_socio) - Number(b.id_socio));

  const abrir = (id: number) => {
    setSocioActivo(id);
    setActivo(id);
    go("perfil");
  };

  return (
    <>
      <PageTitle title="Mis socios" subtitle="Seguimiento con identidad real, Random Forest y rutina KNN." />
      <div className="trainer-summary">
        <MiniStat label="Socios registrados" value={kpis.data?.socios_total ?? socios.data?.length ?? 0} note="Fichas en Supabase" tone="green" />
        <MiniStat label="Riesgo alto" value={(socios.data || []).filter((s) => s.nivel_riesgo === "Alto").length} note="Contacto prioritario" tone="red" />
        <MiniStat label="Rutina a revisar" value={(socios.data || []).filter((s) => num(s.cambiar_rutina) === 1).length} note="KNN sugiere cambio" tone="amber" />
      </div>
      <CacheNote visible={socios.fromCache} />
      <Card className="table-card">
        <div className="table-tools">
          <div className="searchbox"><Icon name="search" /><input placeholder="Buscar por nombre, DNI o ID…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <div className="filter-pills">
            {["Riesgo", "ID"].map((x) => <button key={x} className={orden === x ? "active" : ""} onClick={() => setOrden(x)}>{x === "Riesgo" ? "Mayor riesgo" : "Por ID"}</button>)}
          </div>
        </div>
        {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : (
          <div className="member-card-grid">
            {lista.map((s) => {
              const tono = tonoRiesgo(s.nivel_riesgo);
              const plan = estadoPorDias(diasHasta(s.fecha_vencimiento));
              return (
                <article className="assigned-card" key={s.id_socio}>
                  <div className="assigned-top">
                    <span className="avatar large">{iniciales(nombreSocio(s))}</span>
                    <Badge tone={tono}>{s.nivel_riesgo || "Sin evaluar"}</Badge>
                  </div>
                  <h3>{nombreSocio(s)}</h3>
                  <p>DNI {s.dni || "—"} · {planLabel(s.plan_meses)} · {OBJETIVOS[num(s.objetivo)] || "Objetivo pendiente"}</p>
                  <div className="assigned-info">
                    <span>Prob. abandono<strong style={{ color: colorProb(s.prob_abandono) }}>{s.prob_abandono != null ? `${(num(s.prob_abandono) * 100).toFixed(0)}%` : "—"}</strong></span>
                    <span>Última visita<strong>Hace {s.dias_desde_ultima_visita ?? "—"} días</strong></span>
                    <span>Rutina sugerida<strong>{rutinaLabel(s.rutina_recomendada)}</strong></span>
                  </div>
                  <div className="pill-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                    <Badge tone={plan.tone}>{plan.label}</Badge>
                    <Button variant="secondary" onClick={() => abrir(Number(s.id_socio))}>Ver seguimiento <Icon name="arrow" size={15} /></Button>
                  </div>
                </article>
              );
            })}
            {!lista.length && <Empty title="Sin socios" text="No hay socios que coincidan con la búsqueda." />}
          </div>
        )}
      </Card>
      <button className="back-link" style={{ marginTop: 14 }} onClick={() => notify("Los datos se recargan desde FastAPI en cada visita.")}>Fuente: GET /socios</button>
    </>
  );
}

export function Perfil({ go, notify, online }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const [activo, setActivo] = useState<number | null>(() => getSocioActivo());
  const [tab, setTab] = useState("Resumen");
  const [nota, setNota] = useState("");
  const [prediccion, setPrediccion] = useState<any>(null);
  const [editar, setEditar] = useState(false);
  const [guardandoNota, setGuardandoNota] = useState(false);
  const detalle = useApi<any>(activo ? ep.socio(activo) : null, String(activo));
  const pagos = useApi<any[]>(activo ? ep.pagos(`?id_socio=${activo}&limit=100`) : null, String(activo));
  const rutina = useApi<any>(activo ? ep.rutina(activo) : null, String(activo));
  const observaciones = useApi<any[]>(activo ? ep.observaciones(activo) : null, String(activo));

  usarSocioActivo(socios.data, activo, setActivo);
  const s = detalle.data;
  const dias = diasHasta(s?.fecha_vencimiento);
  const estado = estadoPorDias(dias);

  const predecir = async () => {
    if (!s || !online) return;
    try {
      const r = await api.post<any>(ep.predecir, payloadSocio(s));
      setPrediccion(r);
      notify("Inferencia RF + KNN obtenida de la API.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo predecir.");
    }
  };

  const guardarRiesgo = async () => {
    if (activo === null || !online) return;
    try {
      await api.post(ep.inferirRiesgo(activo), {});
      detalle.reload(); socios.reload();
      notify("Predicción guardada en riesgo_socio.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo guardar.");
    }
  };

  const descargar = async () => {
    if (activo === null) return;
    try {
      await api.download(ep.exportarHistorial(activo), `historial_${s?.dni || activo}.xlsx`);
      notify("Historial .xlsx descargado con pagos, asistencias, rutina y riesgo.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo descargar el historial.");
    }
  };

  const guardarNota = async () => {
    if (activo === null || !online || nota.trim().length < 3) return;
    setGuardandoNota(true);
    try {
      await api.post(ep.crearObservacion(activo), { texto: nota.trim() });
      notify("Observación guardada en la ficha del socio.");
      setNota("");
      observaciones.reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo guardar la observación.");
    } finally {
      setGuardandoNota(false);
    }
  };

  return (
    <>
      <button className="back-link" onClick={() => go("asignados")}>‹ Volver a mis socios</button>
      <div className="profile-hero">
        <div className="profile-id">
          <span className="avatar xlarge">{iniciales(nombreSocio(s))}</span>
          <div>
            <Badge tone={tonoRiesgo(s?.nivel_riesgo)}>{s?.nivel_riesgo || "Sin evaluar"}</Badge>
            <h1>{nombreSocio(s)}</h1>
            <p>ID {activo ?? "—"} · DNI {s?.dni || "—"} · {planLabel(s?.plan_pago || s?.plan_meses)} · {OBJETIVOS[num(s?.objetivo)] || "—"}</p>
          </div>
        </div>
        <div className="profile-actions">
          <Badge tone={estado.tone}>Membresía {estado.label.toLowerCase()}</Badge>
          <Button variant="secondary" icon="download" onClick={descargar} disabled={!s}>Ver historial</Button>
          <Button icon="spark" onClick={() => setEditar(true)} disabled={!s}>Editar variables</Button>
        </div>
      </div>
      <div className="profile-tabs">
        {["Resumen", "Rutina", "Progreso", "Asistencia"].map((t) => (
          <button className={tab === t ? "active" : ""} onClick={() => setTab(t)} key={t}>{t}</button>
        ))}
      </div>
      <CacheNote visible={detalle.fromCache} />
      {detalle.loading ? <Loading /> : detalle.error ? <ErrorBox mensaje={detalle.error} onRetry={detalle.reload} /> : !s ? <Empty title="Sin socio seleccionado" text="Elige un socio en Mis socios." /> : (
        <div className="profile-layout">
          <div>
            {tab === "Resumen" && (
              <>
                <Card>
                  <div className="card-head"><div><h3>Resumen de seguimiento</h3><p>Datos reales del socio y su predicción</p></div><Badge tone={tonoRiesgo(s.nivel_riesgo)}>RF {s.prob_abandono != null ? `${(num(s.prob_abandono) * 100).toFixed(0)}%` : "—"}</Badge></div>
                  <div className="metric-strip">
                    <Info label="Visitas/semana" value={s.visitas_semana ?? "—"} />
                    <Info label="Días sin visita" value={s.dias_desde_ultima_visita ?? "—"} />
                    <Info label="Rutina actual" value={rutinaLabel(s.tipo_rutina)} />
                    <Info label="Satisfacción" value={`${s.satisfaccion ?? "—"}/5`} />
                  </div>
                  <div className="why" style={{ marginTop: 16 }}><span><Icon name="spark" /></span><div><strong>Acción sugerida por el modelo</strong><p>{s.accion_seguimiento || "Sin acción registrada. Ejecuta el modelo en Seguimiento inteligente."}</p></div></div>
                  <div className="pill-row" style={{ marginTop: 14 }}>
                    <Button icon="spark" onClick={predecir} disabled={!online}>Predecir ahora</Button>
                    <Button variant="secondary" onClick={guardarRiesgo} disabled={!online}>Guardar predicción</Button>
                    <Button variant="secondary" onClick={() => setEditar(true)} disabled={!online}>Actualizar variables ML</Button>
                  </div>
                  {prediccion && (
                    <div className="detail-list">
                      <div><span>Probabilidad</span><strong>{(num(prediccion.prob_abandono) * 100).toFixed(1)}%</strong></div>
                      <div><span>Nivel</span><strong>{prediccion.nivel_riesgo}</strong></div>
                      <div><span>Rutina KNN</span><strong>{rutinaLabel(prediccion.rutina_recomendada)}</strong></div>
                      <div><span>¿Cambiar rutina?</span><strong>{num(prediccion.cambiar_rutina) ? "Sí" : "No"}</strong></div>
                    </div>
                  )}
                </Card>
                <div style={{ marginTop: 14 }}><PanelProgreso idSocio={Number(activo)} notify={notify} /></div>
              </>
            )}
            {tab === "Rutina" && (
              <>
                <Card>
                  <div className="card-head"><div><h3>Rutina asignada</h3><p>Catálogo por días y comparación con KNN</p></div>{num(s.cambiar_rutina) ? <Badge tone="amber">Sugerir cambio</Badge> : <Badge tone="green">Alineada</Badge>}</div>
                  <div className="routine-days">
                    <div><b>ACTUAL</b><span><strong>{rutinaLabel(s.tipo_rutina)}</strong><small>Tipo de rutina registrado en socios</small></span></div>
                    <div><b>KNN</b><span><strong>{rutinaLabel(s.rutina_recomendada)}</strong><small>Recomendación del modelo</small></span></div>
                    <div><b>OBJ</b><span><strong>{OBJETIVOS[num(s.objetivo)] || "—"}</strong><small>{NIVELES[num(s.nivel)] || "—"}</small></span></div>
                  </div>
                  <div className="pill-row" style={{ marginTop: 16 }}>
                    <Button icon="spark" onClick={() => setEditar(true)} disabled={!online}>Editar rutina y variables</Button>
                    <Button variant="secondary" onClick={() => setTab("Asistencia")}>Ver asistencia</Button>
                  </div>
                </Card>
                <div style={{ marginTop: 14 }}>
                  {rutina.loading ? <Loading /> : rutina.error ? <ErrorBox mensaje={rutina.error} onRetry={rutina.reload} /> : (
                    <Card className="exercise-list">
                      <div className="card-head"><div><h3>{rutina.data?.rutina?.nombre || rutinaLabel(s.tipo_rutina)}</h3><p>{rutina.data?.rutina?.enfoque || "Catálogo de ejercicios"}</p></div><Badge tone="blue">{(rutina.data?.sesiones || []).length} días</Badge></div>
                      {(rutina.data?.sesiones || []).map((d: any) => (
                        <div key={d.numero} className="routine-day-block">
                          <h4>{d.nombre}</h4>
                          <div className="detail-list">
                            {(d.ejercicios || []).map((ej: any) => (
                              <div key={ej.nombre}>
                                <span>{ej.nombre} · {ej.series} × {ej.reps}</span>
                                <strong className="normal">Descanso {ej.descanso}</strong>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </Card>
                  )}
                </div>
              </>
            )}
            {tab === "Progreso" && <PanelProgreso idSocio={Number(activo)} notify={notify} />}
            {tab === "Asistencia" && (
              <Card>
                <div className="card-head"><div><h3>Matriz de asistencia</h3><p>Semana, mes o año · exportable en .xlsx</p></div></div>
                <MatrizAsistencia idSocio={Number(activo)} notify={notify} compacto />
                <h4 style={{ marginTop: 18 }}>Pagos y vigencia</h4>
                {(pagos.data || []).map((p) => (
                  <div className="history-row" key={p.id_pago}>
                    <span className={estadoPagoDe(p) === "pagado" ? "active" : ""} />
                    <div><strong>{fmtDate(p.fecha_pago)} · {p.metodo}</strong><small>{p.id_pago_blockchain || "Sin sello"}</small></div>
                    <b>{money(p.monto)}</b>
                    <Badge tone={estadoPagoTone(estadoPagoDe(p))}>{estadoPagoLabel(estadoPagoDe(p))}</Badge>
                  </div>
                ))}
                {!pagos.data?.length && <p className="muted">Este socio no tiene pagos registrados.</p>}
              </Card>
            )}
          </div>
          <div>
            <Card className="note-card">
              <h3>Nueva observación</h3>
              <p>Se guarda en la ficha del socio y la ve en sus avisos.</p>
              <Field label="Observación del entrenador">
                <textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej. Mejor técnica en sentadilla…" />
              </Field>
              <div className="pill-row">
                <Button icon="check" onClick={guardarNota} loading={guardandoNota} disabled={!online || nota.trim().length < 3}>Guardar</Button>
                <Button variant="secondary" onClick={() => { void navigator.clipboard?.writeText(nota); notify("Observación copiada al portapapeles."); }} disabled={!nota}>Copiar</Button>
              </div>
              <h4>Observaciones recientes</h4>
              {observaciones.loading ? <Loading texto="Cargando observaciones…" /> : (observaciones.data || []).length ? (
                <div className="detail-list">
                  {(observaciones.data || []).slice(0, 6).map((o) => (
                    <div key={o.id_observacion}>
                      <span>{o.autor || "Entrenador"} · {fmtDate(o.creado_en)}</span>
                      <strong className="normal">{o.texto}</strong>
                    </div>
                  ))}
                </div>
              ) : <p className="muted">Aún no hay observaciones para este socio.</p>}
            </Card>
            <Card>
              <h3>Datos del entrenador</h3>
              <div className="detail-list">
                <div><span>Contactos de seguimiento</span><strong>{s.contactos_seguimiento ?? "—"}</strong></div>
                <div><span>Rutina personalizada</span><strong>{num(s.rutina_personalizada) ? "Sí" : "No"}</strong></div>
                <div><span>Rutina exitosa</span><strong>{s.rutina_exitosa == null ? "—" : num(s.rutina_exitosa) ? "Sí" : "No"}</strong></div>
                <div><span>Estado de cobro</span><strong><Badge tone={estadoPagoTone(estadoPagoDe(s))}>{estadoPagoLabel(estadoPagoDe(s))}</Badge></strong></div>
                <div><span>Saldo</span><strong>{money(s.saldo ?? 0)}</strong></div>
              </div>
            </Card>
          </div>
        </div>
      )}
      {editar && s && (
        <Modal title="Variables de seguimiento" subtitle={`${nombreSocio(s)} · alimenta RF y KNN`} onClose={() => setEditar(false)} wide>
          <EditorVariables
            socio={s}
            onClose={() => setEditar(false)}
            onSaved={() => { detalle.reload(); socios.reload(); rutina.reload(); }}
            notify={notify}
            online={online}
          />
        </Modal>
      )}
    </>
  );
}

export function Rutinas({ notify, online }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const [activo, setActivo] = useState<number | null>(() => getSocioActivo());
  const [dia, setDia] = useState(0);
  const [aplicando, setAplicando] = useState(false);
  usarSocioActivo(socios.data, activo, setActivo);
  const s = (socios.data || []).find((x) => Number(x.id_socio) === activo);
  const rutina = useApi<any>(activo ? ep.rutina(activo) : null, String(activo));
  const sesiones = rutina.data?.sesiones || [];
  const sesion = sesiones[dia] || sesiones[0];

  const aplicarSugerencia = async () => {
    if (!s || !online) return;
    const sugerida = rutina.data?.recomendada?.rutina ?? s.rutina_recomendada;
    const tipo = Object.entries(RUTINAS).find(([, nombre]) => nombre === sugerida)?.[0];
    if (tipo === undefined) { notify("La recomendación KNN no coincide con el catálogo de rutinas."); return; }
    setAplicando(true);
    try {
      await api.patch(ep.actualizarSocio(Number(s.id_socio)), { tipo_rutina: Number(tipo) });
      notify(`Rutina actualizada a ${sugerida}.`);
      socios.reload(); rutina.reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo aplicar la rutina.");
    } finally {
      setAplicando(false);
    }
  };

  return (
    <>
      <PageTitle title="Gestión de rutinas" subtitle="Catálogo por días, rutina asignada y recomendación KNN." action={<Button icon="spark" onClick={aplicarSugerencia} loading={aplicando} disabled={!s || !online}>Aplicar sugerencia KNN</Button>} />
      <Card className="routine-member">
        <div className="person">
          <span className="avatar">{iniciales(nombreSocio(s))}</span>
          <span><strong>{nombreSocio(s)}</strong><small>{planLabel(s?.plan_meses)} · {OBJETIVOS[num(s?.objetivo)] || "—"} · DNI {s?.dni || "—"}</small></span>
        </div>
        <select value={activo ?? ""} onChange={(e) => { const id = Number(e.target.value); setActivo(id); setSocioActivo(id); setDia(0); }}>
          {(socios.data || []).map((x) => <option key={x.id_socio} value={x.id_socio}>{x.nombre || `Socio #${x.id_socio}`} · DNI {x.dni || "—"}</option>)}
        </select>
      </Card>
      <CacheNote visible={socios.fromCache} />
      {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : !s ? <Empty title="Sin socio" text="Carga socios desde administración." /> : rutina.loading ? <Loading /> : rutina.error ? <ErrorBox mensaje={rutina.error} onRetry={rutina.reload} /> : (
        <>
          <div className="rules-banner">
            <div className="spark-box"><Icon name="clipboard" /></div>
            <div>
              <strong>{rutina.data?.rutina?.nombre}</strong>
              <p>{rutina.data?.rutina?.enfoque} · {sesiones.length} sesiones por semana · Rutina asignada: {rutinaLabel(rutina.data?.tipo_rutina)}</p>
            </div>
            <Badge tone={num(rutina.data?.recomendada?.cambiar) ? "amber" : "green"}>
              KNN: {rutinaLabel(rutina.data?.recomendada?.rutina || rutina.data?.tipo_rutina)}
            </Badge>
          </div>
          <div className="day-tabs">
            {sesiones.map((d: any, i: number) => (
              <button className={dia === i ? "active" : ""} onClick={() => setDia(i)} key={d.numero}>
                <span>DÍA {d.numero}</span><strong>{d.nombre}</strong><small>{(d.ejercicios || []).length} ejercicios</small>
              </button>
            ))}
          </div>
          <Card className="exercise-list">
            <div className="card-head">
              <div><h3>{sesion?.nombre || "Sesión"}</h3><p>{rutina.data?.nombre} · objetivo {OBJETIVOS[num(s.objetivo)] || "—"}</p></div>
              <Badge tone={num(rutina.data?.recomendada?.cambiar) ? "amber" : "green"}>{num(rutina.data?.recomendada?.cambiar) ? "Revisar plan" : "Plan vigente"}</Badge>
            </div>
            <div className="exercise-grid">
              {(sesion?.ejercicios || []).map((ej: any) => (
                <div className="exercise-item" key={ej.nombre}>
                  {ej.imagen ? <img src={ej.imagen} alt={ej.nombre} /> : <span className="exercise-icon"><Icon name="activity" /></span>}
                  <div><strong>{ej.nombre}</strong><small>{ej.series} series × {ej.reps} · descanso {ej.descanso}</small></div>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </>
  );
}

export function Progreso({ notify }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const [activo, setActivo] = useState<number | null>(() => getSocioActivo());
  usarSocioActivo(socios.data, activo, setActivo);
  const s = (socios.data || []).find((x) => Number(x.id_socio) === activo);

  return (
    <>
      <PageTitle title="Progreso físico" subtitle="Asistencia real, meta, satisfacción y matriz exportable por socio." />
      <div className="health-note">Los valores provienen del seguimiento y las asistencias; no constituyen una evaluación médica.</div>
      <CacheNote visible={socios.fromCache} />
      <Card className="routine-member">
        <div className="person">
          <span className="avatar">{iniciales(nombreSocio(s))}</span>
          <span><strong>{nombreSocio(s)}</strong><small>{planLabel(s?.plan_meses)} · DNI {s?.dni || "—"}</small></span>
        </div>
        <select value={activo ?? ""} onChange={(e) => { const id = Number(e.target.value); setActivo(id); setSocioActivo(id); }}>
          {(socios.data || []).map((x) => <option key={x.id_socio} value={x.id_socio}>{x.nombre || `Socio #${x.id_socio}`} · DNI {x.dni || "—"}</option>)}
        </select>
      </Card>
      {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : !s ? <Empty title="Sin socio" text="Elige un socio en Mis socios." /> : (
        <>
          <div className="progress-stats">
            <Card><span>Progreso de meta</span><strong>{num(s.progreso_meta)} <small>%</small></strong><Badge tone="green">Registrado</Badge></Card>
            <Card><span>Variación asistencia</span><strong>{num(s.variacion_asistencia)} <small>%</small></strong><Badge tone={num(s.variacion_asistencia) < 0 ? "red" : "blue"}>{num(s.variacion_asistencia) < 0 ? "En descenso" : "Estable"}</Badge></Card>
            <Card><span>Satisfacción</span><strong>{num(s.satisfaccion)} <small>/ 5</small></strong><Badge tone="green">Encuesta</Badge></Card>
          </div>
          <PanelProgreso idSocio={Number(activo)} notify={notify} />
          <div style={{ marginTop: 14 }}>
            <Card>
              <div className="card-head"><div><h3>Matriz de asistencia</h3><p>Semana, mes o año</p></div></div>
              <MatrizAsistencia idSocio={Number(activo)} notify={notify} compacto />
            </Card>
          </div>
        </>
      )}
    </>
  );
}
