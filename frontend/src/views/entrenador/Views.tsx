import { useEffect, useState } from "react";
import { api, ep } from "../../lib/api";
import {
  colorProb, estadoPorDias, fmtDate, iniciales, money, nombreSocio, num, OBJETIVOS,
  NIVELES, planLabel, rutinaLabel, tonoRiesgo,
} from "../../lib/format";
import { getSocioActivo, setSocioActivo } from "../../lib/session";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import { Sparkline } from "../../components/Charts";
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

export function Asignados({ go, notify }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=500"));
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
      <PageTitle title="Mis socios" subtitle="Seguimiento de socios con predicción Random Forest y rutina KNN." />
      <div className="trainer-summary">
        <MiniStat label="Socios en seguimiento" value={(socios.data || []).length} note="GET /socios" tone="green" />
        <MiniStat label="Riesgo alto" value={(socios.data || []).filter((s) => s.nivel_riesgo === "Alto").length} note="Contacto prioritario" tone="red" />
        <MiniStat label="Rutina a revisar" value={(socios.data || []).filter((s) => num(s.cambiar_rutina) === 1).length} note="KNN sugiere cambio" tone="amber" />
      </div>
      <CacheNote visible={socios.fromCache} />
      <Card className="table-card">
        <div className="table-tools">
          <div className="searchbox"><Icon name="search" /><input placeholder="Buscar socio…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <div className="filter-pills">
            {["Riesgo", "ID"].map((x) => <button key={x} className={orden === x ? "active" : ""} onClick={() => setOrden(x)}>{x === "Riesgo" ? "Mayor riesgo" : "Por ID"}</button>)}
          </div>
        </div>
        {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : (
          <div className="member-card-grid">
            {lista.map((s) => {
              const tono = tonoRiesgo(s.nivel_riesgo);
              return (
                <article className="assigned-card" key={s.id_socio}>
                  <div className="assigned-top"><span className="avatar large">#{String(s.id_socio).slice(-2)}</span><Badge tone={tono}>{s.nivel_riesgo || "Sin evaluar"}</Badge></div>
                  <h3>Socio #{s.id_socio}</h3>
                  <p>{planLabel(s.plan_meses)} · {OBJETIVOS[num(s.objetivo)] || "Objetivo no definido"}</p>
                  <div className="assigned-info">
                    <span>Prob. abandono<strong style={{ color: colorProb(s.prob_abandono) }}>{s.prob_abandono != null ? `${(num(s.prob_abandono) * 100).toFixed(0)}%` : "—"}</strong></span>
                    <span>Última visita<strong>Hace {s.dias_desde_ultima_visita ?? "—"} días</strong></span>
                    <span>Rutina sugerida<strong>{rutinaLabel(s.rutina_recomendada)}</strong></span>
                  </div>
                  <Button variant="secondary" onClick={() => abrir(Number(s.id_socio))}>Ver seguimiento <Icon name="arrow" size={15} /></Button>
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
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const [activo, setActivo] = useState<number | null>(() => getSocioActivo());
  const [tab, setTab] = useState("Resumen");
  const [nota, setNota] = useState("");
  const [prediccion, setPrediccion] = useState<any>(null);
  const [editar, setEditar] = useState(false);
  const detalle = useApi<any>(activo ? ep.socio(activo) : null, String(activo));
  const pagos = useApi<any[]>(activo ? ep.pagos(`?id_socio=${activo}&limit=100`) : null, String(activo));

  usarSocioActivo(socios.data, activo, setActivo);
  const s = detalle.data;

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

  return (
    <>
      <button className="back-link" onClick={() => go("asignados")}>‹ Volver a mis socios</button>
      <div className="profile-hero">
        <div className="profile-id">
          <span className="avatar xlarge">{iniciales(nombreSocio(s))}</span>
          <div>
            <Badge tone={tonoRiesgo(s?.nivel_riesgo)}>{s?.nivel_riesgo || "Sin evaluar"}</Badge>
            <h1>Socio #{activo ?? "—"}</h1>
            <p>{planLabel(s?.plan_meses)} · {s?.edad ?? "—"} años · {OBJETIVOS[num(s?.objetivo)] || "—"}</p>
          </div>
        </div>
        <div className="profile-actions">
          <Button variant="secondary" onClick={() => setTab("Asistencia")}>Ver historial</Button>
          <Button icon="spark" onClick={() => setEditar(true)} disabled={!s}>Editar rutina</Button>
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
            )}
            {tab === "Rutina" && (
              <Card>
                <div className="card-head"><div><h3>Rutina asignada</h3><p>Comparación con la recomendación KNN</p></div>{num(s.cambiar_rutina) ? <Badge tone="amber">Sugerir cambio</Badge> : <Badge tone="green">Alineada</Badge>}</div>
                <div className="routine-days">
                  <div><b>ACTUAL</b><span><strong>{rutinaLabel(s.tipo_rutina)}</strong><small>Tipo de rutina registrado en socios</small></span></div>
                  <div><b>KNN</b><span><strong>{rutinaLabel(s.rutina_recomendada)}</strong><small>Recomendación del modelo</small></span></div>
                  <div><b>OBJ</b><span><strong>{OBJETIVOS[num(s.objetivo)] || "—"}</strong><small>{NIVELES[num(s.nivel)] || "—"}</small></span></div>
                </div>
                <div className="pill-row" style={{ marginTop: 16 }}><Button icon="spark" onClick={() => setEditar(true)}>Revisar sugerencia KNN</Button></div>
              </Card>
            )}
            {tab === "Progreso" && (
              <Card>
                <div className="card-head"><div><h3>Progreso registrado</h3><p>Variables reales del dataset de seguimiento</p></div></div>
                <div className="progress-stats">
                  <Card><span>Progreso de meta</span><strong>{num(s.progreso_meta)}<small>%</small></strong></Card>
                  <Card><span>Variación asistencia</span><strong>{num(s.variacion_asistencia)}<small>%</small></strong></Card>
                  <Card><span>Visitas/semana</span><strong>{num(s.visitas_semana)}<small>días</small></strong></Card>
                </div>
                <ProgressBar value={num(s.progreso_meta)} />
              </Card>
            )}
            {tab === "Asistencia" && (
              <Card>
                <div className="card-head"><div><h3>Historial de pagos y vigencia</h3><p>GET /pagos?id_socio={activo}</p></div></div>
                {(pagos.data || []).map((p) => (
                  <div className="history-row" key={p.id_pago}>
                    <span className="active" /><div><strong>{fmtDate(p.fecha_pago)} · {p.metodo}</strong><small>{p.id_pago_blockchain || "Sin sello"}</small></div>
                    <b>{money(p.monto)}</b><b>{estadoPorDias(p.dias_retraso === 0 ? 30 : -num(p.dias_retraso)).label}</b>
                  </div>
                ))}
                {!pagos.data?.length && <p className="muted">Este socio no tiene pagos registrados.</p>}
              </Card>
            )}
          </div>
          <div>
            <Card className="note-card">
              <h3>Nueva observación</h3>
              <p>El backend no expone un endpoint de observaciones; el borrador queda solo en esta sesión.</p>
              <Field label="Observación del entrenador"><textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej. Mejor técnica en sentadilla…" /></Field>
              <Button disabled={!nota} icon="copy" onClick={() => { void navigator.clipboard?.writeText(nota); notify("Observación copiada al portapapeles."); }}>Copiar observación</Button>
            </Card>
            <Card><h3>Datos del entrenador</h3><div className="detail-list"><div><span>Contactos de seguimiento</span><strong>{s.contactos_seguimiento ?? "—"}</strong></div><div><span>Rutina personalizada</span><strong>{num(s.rutina_personalizada) ? "Sí" : "No"}</strong></div><div><span>Rutina exitosa</span><strong>{s.rutina_exitosa == null ? "—" : num(s.rutina_exitosa) ? "Sí" : "No"}</strong></div></div></Card>
          </div>
        </div>
      )}
      {editar && s && (
        <Modal title="Revisar rutina recomendada" subtitle="Sugerencia calculada por KNN sobre el socio seleccionado." onClose={() => setEditar(false)}>
          <div className="confirm-box"><Icon name="spark" /><div><strong>{rutinaLabel(s.rutina_recomendada)}</strong><span>Objetivo: {OBJETIVOS[num(s.objetivo)] || "—"} · Nivel: {NIVELES[num(s.nivel)] || "—"}</span></div></div>
          <div className="detail-list">
            <div><span>Rutina actual</span><strong>{rutinaLabel(s.tipo_rutina)}</strong></div>
            <div><span>Recomendación KNN</span><strong>{rutinaLabel(s.rutina_recomendada)}</strong></div>
            <div><span>Cambiar rutina</span><strong>{num(s.cambiar_rutina) ? "Sí" : "No"}</strong></div>
          </div>
          <p className="privacy" style={{ textAlign: "left" }}>El backend no tiene un endpoint para editar la rutina; la sugerencia se persiste con POST /ml/riesgo/{"{id}"}.</p>
          <div className="modal-actions"><Button variant="secondary" onClick={() => setEditar(false)}>Cerrar</Button><Button icon="spark" onClick={() => { void predecir(); setEditar(false); }} disabled={!online}>Actualizar sugerencia</Button></div>
        </Modal>
      )}
    </>
  );
}

export function Rutinas({ notify, online }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const [activo, setActivo] = useState<number | null>(() => getSocioActivo());
  const [prediccion, setPrediccion] = useState<any>(null);
  const [dia, setDia] = useState(0);
  usarSocioActivo(socios.data, activo, setActivo);
  const s = (socios.data || []).find((x) => Number(x.id_socio) === activo);
  const dias = Math.max(1, Math.min(7, Math.round(num(s?.visitas_semana)) || 3));

  const predecir = async () => {
    if (!s || !online) return;
    try {
      setPrediccion(await api.post<any>(ep.predecir, payloadSocio(s)));
      notify("Sugerencia KNN obtenida de la API.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo obtener la sugerencia.");
    }
  };

  return (
    <>
      <PageTitle title="Gestión de rutinas" subtitle="Rutina asignada frente a la recomendación del modelo KNN." action={<Button icon="spark" onClick={predecir} disabled={!s || !online}>Obtener sugerencia KNN</Button>} />
      <Card className="routine-member">
        <div className="person"><span className="avatar">#{String(activo ?? 0).slice(-2)}</span><span><strong>Socio #{activo ?? "—"}</strong><small>{planLabel(s?.plan_meses)} · {OBJETIVOS[num(s?.objetivo)] || "—"}</small></span></div>
        <select value={activo ?? ""} onChange={(e) => { const id = Number(e.target.value); setActivo(id); setSocioActivo(id); }}>
          {(socios.data || []).map((x) => <option key={x.id_socio} value={x.id_socio}>Socio #{x.id_socio}</option>)}
        </select>
      </Card>
      <CacheNote visible={socios.fromCache} />
      {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : !s ? <Empty title="Sin socio" text="Carga socios desde administración." /> : (
        <>
          <div className="day-tabs">
            {Array.from({ length: dias }, (_, i) => (
              <button className={dia === i ? "active" : ""} onClick={() => setDia(i)} key={i}>
                <span>DÍA {i + 1}</span><strong>{rutinaLabel(prediccion?.rutina_recomendada || s.rutina_recomendada || s.tipo_rutina)}</strong><small>{NIVELES[num(s.nivel)] || "Sesión programada"}</small>
              </button>
            ))}
          </div>
          <Card className="exercise-list">
            <div className="card-head"><div><h3>Sesión {dia + 1} de {dias}</h3><p>{dias} visitas/semana registradas · objetivo {OBJETIVOS[num(s.objetivo)] || "—"}</p></div><Badge tone={num(prediccion?.cambiar_rutina ?? s.cambiar_rutina) ? "amber" : "green"}>{num(prediccion?.cambiar_rutina ?? s.cambiar_rutina) ? "Revisar plan" : "Plan vigente"}</Badge></div>
            <div className="detail-list">
              <div><span>Rutina actual</span><strong>{rutinaLabel(s.tipo_rutina)}</strong></div>
              <div><span>Rutina recomendada (KNN)</span><strong>{prediccion ? rutinaLabel(prediccion.rutina_recomendada) : rutinaLabel(s.rutina_recomendada)}</strong></div>
              <div><span>Probabilidad de abandono</span><strong style={{ color: colorProb(prediccion?.prob_abandono ?? s.prob_abandono) }}>{((num(prediccion?.prob_abandono ?? s.prob_abandono)) * 100).toFixed(0)}%</strong></div>
              <div><span>Progreso de meta</span><strong>{num(s.progreso_meta)}%</strong></div>
            </div>
            <p className="privacy" style={{ textAlign: "left" }}>El catálogo de ejercicios no está en la API; esta vista muestra los planes y sugerencias reales devueltos por el backend.</p>
          </Card>
        </>
      )}
    </>
  );
}

export function Progreso({ notify }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const [activo, setActivo] = useState<number | null>(() => getSocioActivo());
  usarSocioActivo(socios.data, activo, setActivo);
  const s = (socios.data || []).find((x) => Number(x.id_socio) === activo);
  const serie = (socios.data || []).slice(0, 12).map((x) => num(x.progreso_meta));

  return (
    <>
      <PageTitle title="Progreso físico" subtitle="Indicadores reales de seguimiento: meta, asistencia y satisfacción." />
      <div className="health-note">Los valores provienen del dataset de socios; no constituyen una evaluación médica.</div>
      <CacheNote visible={socios.fromCache} />
      {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : !s ? <Empty title="Sin socio" text="Elige un socio en Mis socios." /> : (
        <>
          <div className="progress-stats">
            <Card><span>Progreso de meta</span><strong>{num(s.progreso_meta)} <small>%</small></strong><Badge tone="green">Registrado</Badge></Card>
            <Card><span>Variación asistencia</span><strong>{num(s.variacion_asistencia)} <small>%</small></strong><Badge tone={num(s.variacion_asistencia) < 0 ? "red" : "blue"}>{num(s.variacion_asistencia) < 0 ? "En descenso" : "Estable"}</Badge></Card>
            <Card><span>Satisfacción</span><strong>{num(s.satisfaccion)} <small>/ 5</small></strong><Badge tone="green">Encuesta</Badge></Card>
          </div>
          <div className="progress-layout">
            <Card className="report-chart">
              <div className="card-head"><div><h3>Progreso de meta</h3><p>Socio #{activo}</p></div><Badge tone="green">{num(s.progreso_meta)}%</Badge></div>
              <ProgressBar value={num(s.progreso_meta)} />
              <div className="detail-list">
                <div><span>Meses de antigüedad</span><strong>{s.meses_antiguedad ?? "—"}</strong></div>
                <div><span>Visitas por semana</span><strong>{s.visitas_semana ?? "—"}</strong></div>
                <div><span>Días desde última visita</span><strong>{s.dias_desde_ultima_visita ?? "—"}</strong></div>
                <div><span>Contactos de seguimiento</span><strong>{s.contactos_seguimiento ?? "—"}</strong></div>
              </div>
            </Card>
            <Card>
              <div className="card-head"><div><h3>Comparativa</h3><p>progreso_meta de los primeros socios</p></div></div>
              <Sparkline values={serie} />
              <Button variant="secondary" style={{ marginTop: 12 }} onClick={() => notify("Datos leídos de GET /socios.")}>Ver fuente</Button>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
