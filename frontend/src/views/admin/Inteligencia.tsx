import { useState, type FormEvent } from "react";
import { api, ep } from "../../lib/api";
import {
  colorProb, estadoPorDias, fmtDate, iniciales, nombreSocio, num, planLabel, rutinaLabel,
  tonoRiesgo,
} from "../../lib/format";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import FitchainPanel from "../../components/FitchainPanel";
import Icon from "../../components/Icon";
import {
  Badge, Button, CacheNote, Card, Empty, ErrorBox, Field, Info, Loading,
  MiniStat, PageTitle,
} from "../../components/ui";

export function Seguimiento({ notify, online }: ViewProps) {
  const riesgo = useApi<any[]>(ep.riesgo("?limit=500"));
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const [nota, setNota] = useState("");
  const [recalculando, setRecalculando] = useState(false);

  const filas = [
    ...(riesgo.data || []).map((r) => ({
      id: Number(r.id_socio), nombre: nombreSocio(r), dni: r.dni || "",
      nivel: String(r.nivel_riesgo), titulo: `Riesgo ${r.nivel_riesgo} de abandono`,
      motivo: `Probabilidad ${(num(r.prob_abandono) * 100).toFixed(0)}% · ${r.accion_seguimiento || "Sin acción registrada"}`,
      detalle: r.rutina_recomendada ? `KNN sugiere: ${rutinaLabel(r.rutina_recomendada)}` : "Sin recomendación KNN",
      tone: tonoRiesgo(r.nivel_riesgo) as "red" | "amber" | "green",
    })),
    ...(vencimientos.data || []).filter((v) => num(v.dias_restantes) < 0).map((v) => ({
      id: Number(v.id_socio), nivel: "Alto", titulo: "Membresía vencida",
      motivo: `Venció el ${fmtDate(v.fecha_vencimiento)} · ${Math.abs(num(v.dias_restantes))} días de retraso`,
      detalle: `Último pago: ${v.monto ?? "—"}`,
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

  return (
    <>
      <PageTitle
        title="Seguimiento inteligente"
        subtitle="Alertas calculadas con los modelos entrenados Random Forest y KNN."
        action={<Button icon="spark" onClick={recalcularTodos} loading={recalculando} disabled={!online}>Ejecutar modelo en todos</Button>}
      />
      <div className="rules-banner">
        <div className="spark-box"><Icon name="spark" /></div>
        <div><strong>Predicción real, no reglas ficticias</strong><p>Las alertas provienen de riesgo_socio.csv y de POST /ml/riesgo/*. Umbrales: Alto &gt;70%, Medio 40-70%, Bajo &lt;40%.</p></div>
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
                <small>{f.dni ? `DNI ${f.dni} ? ID ${f.id}` : `ID ${f.id}`}</small>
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
              <p className="muted">{elegido.dni ? `DNI ${elegido.dni} ? ID ${elegido.id}` : `ID ${elegido.id}`}</p>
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
              <Field label="Borrador de nota (no se persiste: no hay endpoint de observaciones)">
                <textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Registra aquí el contacto realizado…" />
              </Field>
              <div className="pill-row">
                <Button onClick={recalcularUno} icon="refresh" disabled={!online}>Recalcular riesgo</Button>
                <Button variant="secondary" icon="copy" onClick={() => { void navigator.clipboard?.writeText(nota); notify("Borrador copiado."); }} disabled={!nota}>Copiar nota</Button>
              </div>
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
  const kpis = useApi<any>(ep.kpis);
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const pagos = useApi<any[]>(ep.pagos("?limit=500"));
  const integracion = useApi<any[]>(ep.integracion(500));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const [sociosCsv, setSociosCsv] = useState<File | null>(null);
  const [riesgoCsv, setRiesgoCsv] = useState<File | null>(null);
  const [cargando, setCargando] = useState(false);

  const planes = [1, 3, 6].map((m) => ({
    label: planLabel(m), value: (socios.data || []).filter((s) => num(s.plan_meses) === m).length,
  }));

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
      socios.reload(); kpis.reload(); integracion.reload();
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
      <PageTitle title="Reportes y auditoría" subtitle="Métricas reales de Supabase y trazabilidad completa de FitChain." />
      <CacheNote visible={kpis.fromCache || socios.fromCache} />
      <div className="mini-stat-grid">
        <MiniStat label="Integración de datos" value={`${kpis.data?.porcentaje_integracion ?? 0}%`} note={`${kpis.data?.completos ?? 0} socios completos`} tone="green" />
        <MiniStat label="Pagos registrados" value={(pagos.data || []).length} note="GET /pagos" tone="blue" />
        <MiniStat label="Vencidos" value={(vencimientos.data || []).filter((v) => num(v.dias_restantes) < 0).length} note="Requieren renovación" tone="red" />
      </div>
      <Card className="report-chart">
        <div className="card-head"><div><h3>Distribución por plan</h3><p>Datos reales de socios</p></div><Badge tone="green">{(socios.data || []).length} socios</Badge></div>
        <div className="bar-chart">
          <div className="chart-lines"><i /><i /><i /><i /></div>
          {planes.map((p) => (
            <div className="bar-col" key={p.label}>
              <span style={{ height: `${Math.max(6, (p.value / Math.max(1, ...planes.map((x) => x.value))) * 100)}%` }}><b>{p.value}</b></span>
              <small>{p.label}</small>
            </div>
          ))}
        </div>
      </Card>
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
            <div><span>Con hash FitChain</span><strong>{kpis.data?.tiene_hash_fitchain ?? 0}</strong></div>
          </div>
        </Card>
        <Card>
          <div className="card-head"><div><h3>Cobertura de integración</h3><p>Vista v_integracion</p></div><Badge tone="blue">{(integracion.data || []).length} filas</Badge></div>
          <div className="detail-list">
            {(integracion.data || []).slice(0, 8).map((f) => (
              <div key={f.id_socio}>
                <span>{f.nombre || `Socio #${f.id_socio}`}{f.dni ? ` ? DNI ${f.dni}` : ""}</span>
                <strong>
                  {[f.tiene_seguimiento, f.tiene_rutina, f.tiene_riesgo, f.tiene_pago, f.tiene_hash_fitchain].filter(Boolean).length}/5
                </strong>
              </div>
            ))}
            {!integracion.data?.length && <p className="muted">Sin datos de integración.</p>}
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
