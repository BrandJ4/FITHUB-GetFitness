import { useState, type FormEvent } from "react";
import { api, ep } from "../../lib/api";
import {
  colorProb, estadoPorDias, fmtDate, iniciales, money, nombreSocio, num,
  planLabel, rutinaLabel, tonoRiesgo,
} from "../../lib/format";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import { BarChart, Donut, Sparkline } from "../../components/Charts";
import FitchainPanel from "../../components/FitchainPanel";
import Icon from "../../components/Icon";
import {
  Badge, Button, CacheNote, Card, Empty, ErrorBox, Field, Info, Loading,
  MiniStat, PageTitle,
} from "../../components/ui";

export function Seguimiento({ notify, online }: ViewProps) {
  const riesgo = useApi<any[]>(ep.riesgo("?limit=2000"));
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const [nota, setNota] = useState("");
  const [recalculando, setRecalculando] = useState(false);
  const [guardandoNota, setGuardandoNota] = useState(false);

  const observaciones = useApi<any[]>(
    seleccion ? ep.observaciones(seleccion) : null,
    String(seleccion),
  );

  const filas = [
    ...(riesgo.data || []).map((r) => ({
      id: Number(r.id_socio), nombre: nombreSocio(r), dni: r.dni || "",
      nivel: String(r.nivel_riesgo), titulo: `Riesgo ${r.nivel_riesgo} de abandono`,
      motivo: `Probabilidad ${(num(r.prob_abandono) * 100).toFixed(0)}% · ${r.accion_seguimiento || "Sin acción registrada"}`,
      detalle: r.rutina_recomendada ? `KNN sugiere: ${rutinaLabel(r.rutina_recomendada)}` : "Sin recomendación KNN",
      tone: tonoRiesgo(r.nivel_riesgo) as "red" | "amber" | "green",
    })),
    ...(vencimientos.data || []).filter((v) => num(v.dias_restantes) < 0).map((v) => ({
      id: Number(v.id_socio), nombre: nombreSocio(v), dni: v.dni || "", nivel: "Alto",
      titulo: "Membresía vencida",
      motivo: `Venció el ${fmtDate(v.fecha_vencimiento)} · ${Math.abs(num(v.dias_restantes))} días de retraso`,
      detalle: `Último pago: ${money(v.monto)}`,
      tone: "red" as const,
    })),
  ].sort((a, b) => (a.nivel === "Alto" ? -1 : 1) - (b.nivel === "Alto" ? -1 : 1));

  const elegido = filas.find((f) => f.id === seleccion) || null;
  const socio = (socios.data || []).find((s) => Number(s.id_socio) === seleccion);

  const recalcularTodos = async () => {
    if (!online) { notify("Sin conexión: el modelo requiere la API."); return; }
    setRecalculando(true);
    try {
      const r = await api.post<any>(ep.inferirTodos, {});
      notify(`RF actualizó ${r.actualizados} socios.`);
      riesgo.reload(); socios.reload(); vencimientos.reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo ejecutar el modelo.");
    } finally {
      setRecalculando(false);
    }
  };

  const recalcularUno = async () => {
    if (seleccion === null || !online) return;
    try {
      await api.post(ep.inferirRiesgo(seleccion), {});
      riesgo.reload(); socios.reload();
      notify("Predicción recalculada con RF + KNN.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo recalcular.");
    }
  };

  const guardarNota = async () => {
    if (seleccion === null || !online || nota.trim().length < 3) return;
    setGuardandoNota(true);
    try {
      await api.post(ep.crearObservacion(seleccion), { texto: nota.trim() });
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
      <PageTitle
        title="Seguimiento inteligente"
        subtitle="Alertas calculadas con los modelos entrenados Random Forest y KNN."
        action={<Button icon="spark" onClick={recalcularTodos} loading={recalculando} disabled={!online}>Ejecutar modelo en todos</Button>}
      />
      <div className="rules-banner">
        <div className="spark-box"><Icon name="spark" /></div>
        <div><strong>Predicción real, no reglas ficticias</strong><p>Las alertas provienen de riesgo_socio y de POST /ml/riesgo/*. Umbrales: Alto &gt;70%, Medio 40-70%, Bajo &lt;40%.</p></div>
      </div>
      <CacheNote visible={riesgo.fromCache || socios.fromCache} />
      {riesgo.error && <ErrorBox mensaje={riesgo.error} onRetry={riesgo.reload} />}
      <div className="follow-layout">
        <Card className="alerts-list">
          <div className="card-head"><div><h3>Socios que requieren atención</h3><p>{filas.length} alertas activas</p></div><Badge tone="violet">RF + KNN</Badge></div>
          {riesgo.loading ? <Loading /> : filas.length ? filas.map((f, i) => (
            <button className={`smart-row ${seleccion === f.id ? "selected" : ""}`} onClick={() => { setSeleccion(f.id); setNota(""); }} key={`${f.id}-${i}`}>
              <span className="avatar">{iniciales(f.nombre || `Socio ${f.id}`)}</span>
              <div>
                <span className="smart-title"><strong>{f.nombre || `Socio #${f.id}`}</strong><Badge tone={f.tone}>{f.nivel}</Badge></span>
                <small>{f.dni ? `DNI ${f.dni} · ID ${f.id}` : `ID ${f.id}`}</small>
                <b>{f.titulo}</b><small>{f.motivo}</small>
              </div>
              <Icon name="arrow" />
            </button>
          )) : <Empty title="Sin alertas" text="No hay riesgo alto ni vencimientos en los datos actuales." />}
        </Card>
        <Card className="alert-detail">
          {elegido ? (
            <>
              <Badge tone={elegido.tone}>Alerta {elegido.nivel}</Badge>
              <h2>{elegido.nombre || `Socio #${elegido.id}`}</h2>
              <p className="muted">{elegido.dni ? `DNI ${elegido.dni} · ID ${elegido.id}` : `ID ${elegido.id}`}</p>
              <p className="muted">{elegido.titulo}</p>
              <div className="why">
                <span><Icon name="spark" /></span>
                <div><strong>¿Por qué se generó?</strong><p>{elegido.motivo}</p><p>{elegido.detalle}</p></div>
              </div>
              <h4>Variables del modelo</h4>
              <div className="detail-list">
                <div><span>Visitas/semana</span><strong>{socio?.visitas_semana ?? "—"}</strong></div>
                <div><span>Días desde última visita</span><strong>{socio?.dias_desde_ultima_visita ?? "—"}</strong></div>
                <div><span>Variación de asistencia</span><strong>{socio?.variacion_asistencia ?? "—"}%</strong></div>
                <div><span>Probabilidad</span><strong style={{ color: colorProb(socio?.prob_abandono) }}>{socio?.prob_abandono != null ? `${(num(socio.prob_abandono) * 100).toFixed(1)}%` : "—"}</strong></div>
              </div>
              <div className="prob-track"><i style={{ width: `${num(socio?.prob_abandono) * 100}%`, background: colorProb(socio?.prob_abandono) }} /></div>
              <h4>Plan de seguimiento sugerido</h4>
              <Field label="Acción del modelo"><input value={String(socio?.accion_seguimiento || elegido.motivo)} readOnly /></Field>
              <Field label="Observación para la ficha">
                <textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Registra aquí el contacto realizado…" />
              </Field>
              <div className="pill-row">
                <Button onClick={guardarNota} icon="check" loading={guardandoNota} disabled={!online || nota.trim().length < 3}>Guardar observación</Button>
                <Button variant="secondary" onClick={recalcularUno} icon="refresh" disabled={!online}>Recalcular riesgo</Button>
              </div>
              <h4>Observaciones recientes</h4>
              {observaciones.loading ? <Loading texto="Cargando observaciones…" /> : (observaciones.data || []).length ? (
                <div className="detail-list">
                  {(observaciones.data || []).map((o) => (
                    <div key={o.id_observacion}>
                      <span>{o.autor || "Entrenador"} · {fmtDate(o.creado_en)}</span>
                      <strong className="normal">{o.texto}</strong>
                    </div>
                  ))}
                </div>
              ) : <p className="muted">Aún no hay observaciones guardadas para este socio.</p>}
            </>
          ) : (
            <div className="select-empty"><span><Icon name="arrow" /></span><h3>Selecciona una alerta</h3><p>Consulta la probabilidad, las variables y la acción recomendada.</p></div>
          )}
        </Card>
      </div>
    </>
  );
}

export function Reportes({ notify, online }: ViewProps) {
  const reportes = useApi<any>(ep.reportes);
  const kpis = useApi<any>(ep.kpis);
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const [sociosCsv, setSociosCsv] = useState<File | null>(null);
  const [riesgoCsv, setRiesgoCsv] = useState<File | null>(null);
  const [cargando, setCargando] = useState(false);

  const planes = [1, 3, 6].map((m) => ({
    label: planLabel(m), value: (socios.data || []).filter((s) => num(s.plan_meses) === m).length,
  }));

  const pagos = reportes.data?.pagos || {};
  const morosidad = reportes.data?.morosidad || {};
  const metodos = reportes.data?.metodos || [];
  const tardiosRiesgo = reportes.data?.tardios_riesgo || [];
  const mensual = reportes.data?.mensual || [];
  const totalPagos = num(pagos.total);
  const aTiempo = num(pagos.a_tiempo);
  const tardios = num(pagos.tardios);
  const puntualidad = totalPagos ? Math.round((aTiempo / totalPagos) * 100) : 0;

  const cargar = async (e: FormEvent) => {
    e.preventDefault();
    if (!online) { notify("Sin conexión: la carga requiere la API."); return; }
    const datos = new FormData();
    if (sociosCsv) datos.append("archivo_socios", sociosCsv);
    if (riesgoCsv) datos.append("archivo_riesgo", riesgoCsv);
    if (!sociosCsv && !riesgoCsv) { notify("Selecciona al menos un CSV."); return; }
    setCargando(true);
    try {
      const r = await api.postForm<any>(ep.cargarCsv, datos);
      notify(`${r.socios_cargados} socios y ${r.riesgo_cargado} riesgos cargados.`);
      socios.reload(); kpis.reload(); reportes.reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo cargar el CSV.");
    } finally {
      setCargando(false);
    }
  };

  const aplicarEsquema = async () => {
    if (!online) { notify("Sin conexión."); return; }
    try {
      await api.post(ep.esquema, {});
      notify("schema.sql ejecutado en Supabase.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo aplicar schema.sql.");
    }
  };

  return (
    <>
      <PageTitle title="Reportes y auditoría" subtitle="Morosidad, puntualidad, métodos de pago y relación con el riesgo ML." />
      <CacheNote visible={reportes.fromCache || kpis.fromCache} />
      {reportes.error && <ErrorBox mensaje={reportes.error} onRetry={reportes.reload} />}
      <div className="mini-stat-grid">
        <MiniStat label="Pagos registrados" value={totalPagos} note={`${money(pagos.ingresos ?? 0)} cobrados`} tone="blue" />
        <MiniStat label="Pagos a tiempo" value={`${puntualidad}%`} note={`${aTiempo} de ${totalPagos}`} tone="green" />
        <MiniStat label="Pagos tardíos" value={tardios} note={`${totalPagos ? Math.round((tardios / totalPagos) * 100) : 0}% del total`} tone="amber" />
        <MiniStat label="Membresías vencidas" value={morosidad.vencidas ?? 0} note={`${money(morosidad.monto_vencido ?? 0)} en riesgo`} tone="red" />
      </div>

      <div className="dashboard-grid">
        <Card>
          <div className="card-head"><div><h3>Estado de los pagos</h3><p>Distribución real de la tabla pagos</p></div><Badge tone="violet">{totalPagos}</Badge></div>
          <Donut segments={[
            { label: "Pagados", value: num(pagos.pagados), tone: "green" },
            { label: "Pendientes", value: num(pagos.pendientes), tone: "amber" },
            { label: "Anulados", value: num(pagos.anulados), tone: "red" },
          ]} />
        </Card>
        <Card>
          <div className="card-head"><div><h3>Morosidad de membresías</h3><p>Vista v_vencimientos</p></div></div>
          <div className="detail-list">
            <div><span>Vencidas</span><strong>{morosidad.vencidas ?? 0} socios</strong></div>
            <div><span>Por vencer (7 días)</span><strong>{morosidad.por_vencer ?? 0} socios</strong></div>
            <div><span>Activas</span><strong>{morosidad.activas ?? 0} socios</strong></div>
            <div><span>Monto vencido</span><strong>{money(morosidad.monto_vencido ?? 0)}</strong></div>
            <div><span>Saldo pendiente</span><strong>{money(pagos.saldo_pendiente ?? 0)}</strong></div>
          </div>
          <div className="prob-track" style={{ marginTop: 14 }}><i style={{ width: `${num(morosidad.vencidas) / Math.max(1, num(morosidad.vencidas) + num(morosidad.activas)) * 100}%`, background: "#df5656" }} /></div>
          <p className="privacy" style={{ textAlign: "left" }}>La barra compara membresías vencidas contra activas.</p>
        </Card>
      </div>

      <div className="dashboard-grid">
        <Card>
          <div className="card-head"><div><h3>Métodos de pago</h3><p>Cantidad de operaciones por método</p></div><Badge tone="blue">{metodos.length} métodos</Badge></div>
          {reportes.loading ? <Loading /> : metodos.length ? (
            <>
              <BarChart values={metodos.map((m: any) => num(m.n))} labels={metodos.map((m: any) => String(m.metodo))} unidad=" pagos" />
              <div className="detail-list" style={{ marginTop: 12 }}>
                {metodos.map((m: any) => (
                  <div key={m.metodo}><span>{m.metodo}</span><strong>{m.n} pagos · {money(m.monto)}</strong></div>
                ))}
              </div>
            </>
          ) : <Empty title="Sin pagos" text="Aún no hay operaciones registradas." />}
        </Card>
        <Card>
          <div className="card-head"><div><h3>Tardíos vs riesgo ML</h3><p>Pagos con retraso agrupados por nivel de riesgo</p></div><Badge tone="violet">RF</Badge></div>
          {tardiosRiesgo.length ? (
            <div className="detail-list">
              {tardiosRiesgo.map((t: any) => {
                const porcentaje = num(t.pagos) ? Math.round((num(t.tardios) / num(t.pagos)) * 100) : 0;
                return (
                  <div key={t.nivel}>
                    <span>{t.nivel} · {t.pagos} pagos</span>
                    <strong style={{ color: porcentaje >= 50 ? "#df5656" : porcentaje >= 25 ? "#e9a323" : "#047857" }}>{t.tardios} tardíos ({porcentaje}%) · {money(t.monto)}</strong>
                  </div>
                );
              })}
            </div>
          ) : <Empty title="Sin datos" text="No hay pagos cruzados con riesgo." />}
          <p className="privacy" style={{ textAlign: "left", marginTop: 10 }}>Permite ver si los socios con mayor riesgo de abandono también pagan tarde.</p>
        </Card>
      </div>

      <div className="dashboard-grid lower">
        <Card className="report-chart">
          <div className="card-head"><div><h3>Recaudación mensual</h3><p>Últimos 12 meses</p></div><Badge tone="green">{money(pagos.ingresos ?? 0)} total</Badge></div>
          {mensual.length ? (
            <>
              <BarChart values={mensual.map((m: any) => num(m.monto))} labels={mensual.map((m: any) => String(m.mes).slice(5))} unidad=" soles" />
              <div className="detail-list" style={{ marginTop: 12 }}>
                {mensual.slice(-3).map((m: any) => (
                  <div key={m.mes}><span>{m.mes}</span><strong>{m.pagos} pagos · {money(m.monto)}</strong></div>
                ))}
              </div>
            </>
          ) : <Empty title="Sin recaudación" text="No hay pagos en los últimos 12 meses." />}
        </Card>
        <Card>
          <div className="card-head"><div><h3>Distribución por plan</h3><p>Datos reales de socios</p></div><Badge tone="green">{(socios.data || []).length} socios</Badge></div>
          <BarChart values={planes.map((p) => p.value)} labels={planes.map((p) => p.label)} unidad=" socios" />
          <div className="detail-list" style={{ marginTop: 12 }}>
            {planes.map((p) => <div key={p.label}><span>{p.label}</span><strong>{p.value} socios</strong></div>)}
          </div>
        </Card>
      </div>

      <div className="dashboard-grid lower" style={{ marginTop: 14 }}>
        <Card>
          <div className="card-head"><div><h3>Carga de datos</h3><p>POST /socios/cargar-csv · POST /admin/esquema</p></div></div>
          <form onSubmit={cargar}>
            <Field label="socios.csv"><div className="file-drop"><input type="file" accept=".csv" onChange={(e) => setSociosCsv(e.target.files?.[0] || null)} /></div></Field>
            <Field label="riesgo_socio.csv (opcional)"><div className="file-drop"><input type="file" accept=".csv" onChange={(e) => setRiesgoCsv(e.target.files?.[0] || null)} /></div></Field>
            <div className="pill-row" style={{ marginTop: 14 }}>
              <Button type="submit" icon="upload" loading={cargando} disabled={!online}>Cargar CSV</Button>
              <Button variant="secondary" icon="refresh" onClick={aplicarEsquema} disabled={!online}>Aplicar schema.sql</Button>
            </div>
          </form>
          <div className="detail-list">
            <div><span>Socios con seguimiento</span><strong>{kpis.data?.seguimiento ?? 0}</strong></div>
            <div><span>Con riesgo</span><strong>{kpis.data?.riesgo ?? 0}</strong></div>
            <div><span>Con pago</span><strong>{kpis.data?.pago ?? 0}</strong></div>
            <div><span>Con hash FitChain</span><strong>{kpis.data?.hash_fitchain ?? 0}</strong></div>
          </div>
        </Card>
        <Card>
          <div className="card-head"><div><h3>Puntualidad y tendencia</h3><p>Comparación de pagos a tiempo y tardíos</p></div><Badge tone={puntualidad >= 70 ? "green" : "amber"}>{puntualidad}% a tiempo</Badge></div>
          <Sparkline values={[num(pagos.a_tiempo), num(pagos.tardios), num(pagos.pendientes), num(pagos.anulados)]} />
          <div className="detail-list">
            <div><span>A tiempo</span><strong>{aTiempo}</strong></div>
            <div><span>Tardíos</span><strong>{tardios}</strong></div>
            <div><span>Pendientes</span><strong>{pagos.pendientes ?? 0}</strong></div>
            <div><span>Anulados</span><strong>{pagos.anulados ?? 0}</strong></div>
          </div>
          <div className="detail-list">
            <div><span>Integración de datos</span><strong>{kpis.data?.porcentaje_integracion ?? 0}%</strong></div>
            <div><span>Socios completos</span><strong>{kpis.data?.completos ?? 0}</strong></div>
            <div><span>Asistencias registradas</span><strong>{kpis.data?.asistencias_total ?? 0}</strong></div>
          </div>
        </Card>
      </div>

      <div style={{ marginTop: 14 }}>
        <PageTitle title="FitChain Ledger" subtitle="Auditoría, explorador de bloques y verificación de comprobantes." />
        <FitchainPanel notify={notify} online={online} />
      </div>
    </>
  );
}
