import { useState } from "react";
import { api, ep } from "../../lib/api";
import {
  colorProb, estadoPorDias, fmtDate, money, num, OBJETIVOS, NIVELES,
  planLabel, rutinaLabel,
} from "../../lib/format";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import { Sparkline } from "../../components/Charts";
import Icon from "../../components/Icon";
import Qr from "../../components/Qr";
import {
  Badge, Button, CacheNote, Card, Empty, ErrorBox, Field, Info,
  Loading, MiniStat, PageTitle, ProgressBar,
} from "../../components/ui";

function SelectorSocio({ socios, elegir }: { socios: any[] | null; elegir: (id: number) => void }) {
  const [q, setQ] = useState("");
  const lista = (socios || []).filter((s) => `socio #${s.id_socio}`.includes(q.toLowerCase()));
  return (
    <>
      <PageTitle title="Mi espacio" subtitle="Elige tu ID de socio para consultar tu información real." />
      <Card>
        <div className="hero-search" style={{ marginTop: 0 }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar mi ID de socio…" /></div>
        <div className="lookup-grid">
          {lista.slice(0, 12).map((s) => (
            <Card className="lookup-card" key={s.id_socio}>
              <div className="lookup-head"><span className="avatar large">#{String(s.id_socio).slice(-2)}</span><div><h3>Socio #{s.id_socio}</h3><p>{planLabel(s.plan_meses)}</p></div></div>
              <div className="modal-actions"><Button onClick={() => elegir(Number(s.id_socio))}>Entrar</Button></div>
            </Card>
          ))}
          {!lista.length && <Empty title="Sin socios" text="No hay socios registrados en la base de datos." />}
        </div>
      </Card>
    </>
  );
}

function datosSocio(id: number | null) {
  const socio = useApi<any>(id ? ep.socio(id) : null, String(id));
  const ultimos = useApi<any[]>(ep.ultimoPago(500), String(id));
  const pagos = useApi<any[]>(id ? ep.pagos(`?id_socio=${id}&limit=100`) : null, String(id));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"), String(id));
  return { socio, ultimos, pagos, vencimientos };
}

function membersiaDe(id: number | null, ultimos: any[] | null) {
  return (ultimos || []).find((u) => Number(u.id_socio) === id) || null;
}

export function InicioSocio({ go, socioId, setSocioId }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=500"));
  const { socio, ultimos, vencimientos } = datosSocio(socioId);
  if (socioId === null) return todos.loading ? <Loading /> : todos.error ? <ErrorBox mensaje={todos.error} onRetry={todos.reload} /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;

  const pago = membersiaDe(socioId, ultimos.data);
  const dias = pago?.dias_restantes ?? (pago?.fecha_vencimiento
    ? Math.ceil((new Date(pago.fecha_vencimiento).getTime() - Date.now()) / 86400000) : null);
  const estado = estadoPorDias(dias);
  const duracion = num(pago?.plan_meses) * 30 || 30;
  const progreso = dias === null ? 0 : Math.max(0, Math.min(100, (num(dias) / duracion) * 100));
  const venc = (vencimientos.data || []).find((v) => Number(v.id_socio) === socioId);
  const avisos = [
    venc && num(venc.dias_restantes) <= 7 ? { icon: "bell", tone: "amber" as const, title: "Renueva tu membresía", text: `Vence el ${fmtDate(venc.fecha_vencimiento)}.` } : null,
    socio.data?.nivel_riesgo === "Alto" ? { icon: "spark", tone: "red" as const, title: "Tu entrenador quiere verte", text: socio.data.accion_seguimiento || "Contacto prioritario." } : null,
    socio.data?.cambiar_rutina ? { icon: "clipboard", tone: "blue" as const, title: "Rutina sugerida", text: `${rutinaLabel(socio.data.rutina_recomendada)} · revisada por KNN.` } : null,
  ].filter(Boolean) as { icon: string; tone: "amber" | "red" | "blue"; title: string; text: string }[];

  return (
    <>
      <div className="member-welcome">
        <div><span className="eyebrow">FITHUB · GET FITNESS GYM</span><h1>¡Hola, socio #{socioId}!</h1><p>{socio.loading ? "Cargando tu información…" : `${OBJETIVOS[num(socio.data?.objetivo)] || "Objetivo pendiente"} · ${NIVELES[num(socio.data?.nivel)] || "Nivel pendiente"}`}</p></div>
        <div className="streak"><Icon name="activity" /><span><strong>{socio.data?.visitas_semana ?? 0}</strong>visitas/semana</span></div>
      </div>
      <CacheNote visible={socio.fromCache || ultimos.fromCache} />
      <Card className="membership-hero">
        <div>
          <Badge tone={estado.tone}>{estado.label}</Badge>
          <h2>{planLabel(pago?.plan_meses ?? socio.data?.plan_meses)}</h2>
          <p>{dias === null ? "Aún no hay un pago registrado." : dias < 0 ? `Tu membresía venció hace ${Math.abs(num(dias))} días.` : `Tu membresía vence en ${dias} días.`}</p>
          <ProgressBar value={progreso} />
          <span>{fmtDate(pago?.fecha_pago)}</span><span>{fmtDate(pago?.fecha_vencimiento)}</span>
        </div>
        <div className="member-qr"><div className="fake-qr"><Qr valor={socioId} size={72} /></div><span>GF-{String(socioId).padStart(4, "0")}</span></div>
      </Card>
      <div className="member-quick">
        {[
          { i: "activity", t: "Mi rutina", s: rutinaLabel(socio.data?.rutina_recomendada), p: "mi-rutina" },
          { i: "chart", t: "Mi progreso", s: `Meta ${num(socio.data?.progreso_meta)}%`, p: "mi-progreso" },
          { i: "card", t: "Membresía", s: estado.label, p: "mi-membresia" },
          { i: "calendar", t: "Asistencia", s: `${socio.data?.visitas_semana ?? 0} visitas/semana`, p: "mi-asistencia" },
        ].map((x) => (
          <button onClick={() => go(x.p)} key={x.p}><span><Icon name={x.i} /></span><div><strong>{x.t}</strong><small>{x.s}</small></div><Icon name="arrow" /></button>
        ))}
      </div>
      <div className="member-layout">
        <Card className="next-workout">
          <div className="card-head"><div><span className="eyebrow">PRÓXIMO ENTRENAMIENTO</span><h3>{rutinaLabel(socio.data?.rutina_recomendada || socio.data?.tipo_rutina)}</h3><p>{NIVELES[num(socio.data?.nivel)] || "Nivel por definir"} · {socio.data?.visitas_semana ?? 0} sesiones por semana</p></div><span className="big-day">KNN</span></div>
          <div className="workout-preview"><span>01</span><strong>Rutina asignada</strong><b>{rutinaLabel(socio.data?.tipo_rutina)}</b></div>
          <div className="workout-preview"><span>02</span><strong>Sugerencia del modelo</strong><b>{rutinaLabel(socio.data?.rutina_recomendada)}</b></div>
          <Button onClick={() => go("mi-rutina")}>Ver mi rutina</Button>
        </Card>
        <Card>
          <div className="card-head"><div><h3>Avisos para ti</h3><p>Generados desde tus datos reales</p></div><button className="text-link" onClick={() => go("notificaciones")}>Ver todos</button></div>
          {avisos.length ? avisos.map((a, i) => (
            <div className="member-notice" key={i}><span className={a.tone}><Icon name={a.icon} /></span><div><strong>{a.title}</strong><p>{a.text}</p></div></div>
          )) : <Empty title="Sin avisos" text="Todo está al día." />}
        </Card>
      </div>
    </>
  );
}

export function MiRutina({ socioId, setSocioId, notify, online }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=500"));
  const { socio } = datosSocio(socioId);
  const [dia, setDia] = useState(0);
  const [hecho, setHecho] = useState<number[]>([]);
  const [sugerencia, setSugerencia] = useState<any>(null);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;
  const s = socio.data;
  const dias = Math.max(1, Math.min(7, Math.round(num(s?.visitas_semana)) || 3));

  const pedirSugerencia = async () => {
    if (!s || !online) return;
    try {
      const r = await api.post<any>(ep.predecir, {
        edad: num(s.edad), meses_antiguedad: num(s.meses_antiguedad), visitas_semana: num(s.visitas_semana),
        dias_desde_ultima_visita: num(s.dias_desde_ultima_visita), variacion_asistencia: num(s.variacion_asistencia),
        plan_meses: num(s.plan_meses) || 1, contactos_seguimiento: num(s.contactos_seguimiento),
        progreso_meta: num(s.progreso_meta), satisfaccion: num(s.satisfaccion) || 3,
        objetivo: num(s.objetivo), nivel: num(s.nivel) || 1, tipo_rutina: num(s.tipo_rutina),
      });
      setSugerencia(r);
      notify("Sugerencia KNN actualizada.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo obtener la sugerencia.");
    }
  };

  return (
    <>
      <PageTitle title="Mi rutina" subtitle={`${rutinaLabel(s?.rutina_recomendada || s?.tipo_rutina)} · ${NIVELES[num(s?.nivel)] || "Nivel por definir"}`} action={<Button icon="spark" onClick={pedirSugerencia} disabled={!online}>Actualizar sugerencia</Button>} />
      <CacheNote visible={socio.fromCache} />
      {socio.loading ? <Loading /> : socio.error ? <ErrorBox mensaje={socio.error} onRetry={socio.reload} /> : !s ? <Empty title="Sin datos" text="No se encontró tu socio." /> : (
        <>
          <div className="coach-tip"><span className="avatar">GF</span><div><strong>Indicaciones de tu plan</strong><p>Objetivo: {OBJETIVOS[num(s.objetivo)] || "—"} · Rutina asignada: {rutinaLabel(s.tipo_rutina)} · Sesiones/semana: {dias}.</p></div></div>
          <div className="day-tabs">
            {Array.from({ length: dias }, (_, i) => (
              <button className={dia === i ? "active" : ""} onClick={() => { setDia(i); setHecho([]); }} key={i}>
                <span>DÍA {i + 1}</span><strong>{rutinaLabel(s.rutina_recomendada || s.tipo_rutina)}</strong><small>{NIVELES[num(s.nivel)] || "Sesión"}</small>
              </button>
            ))}
          </div>
          <Card className="exercise-list">
            <div className="card-head"><div><h3>Sesión {dia + 1}</h3><p>Plan real asignado en la ficha del socio</p></div><Badge tone={num(s.cambiar_rutina) ? "amber" : "green"}>{num(s.cambiar_rutina) ? "Sugerencia disponible" : "Plan vigente"}</Badge></div>
            <div className="detail-list">
              <div><span>Rutina actual</span><strong>{rutinaLabel(s.tipo_rutina)}</strong></div>
              <div><span>Recomendación KNN</span><strong>{sugerencia ? rutinaLabel(sugerencia.rutina_recomendada) : rutinaLabel(s.rutina_recomendada)}</strong></div>
              <div><span>¿Cambiar?</span><strong>{num(sugerencia?.cambiar_rutina ?? s.cambiar_rutina) ? "Sí" : "No"}</strong></div>
              <div><span>Prob. abandono (RF)</span><strong style={{ color: colorProb(sugerencia?.prob_abandono ?? s.prob_abandono) }}>{((num(sugerencia?.prob_abandono ?? s.prob_abandono)) * 100).toFixed(0)}%</strong></div>
            </div>
            <div className="completion">
              <div><strong>{hecho.length} de 1 sesión marcada</strong><span>El seguimiento local no se guarda en el backend.</span></div>
              <div><i style={{ width: hecho.length ? "100%" : "0%" }} /></div>
              <Button onClick={() => { setHecho([0]); notify("Sesión marcada en esta sesión."); }}>Marcar sesión</Button>
            </div>
          </Card>
        </>
      )}
    </>
  );
}

export function MiProgreso({ socioId, setSocioId }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=500"));
  const { socio } = datosSocio(socioId);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;
  const s = socio.data;
  return (
    <>
      <PageTitle title="Mi progreso" subtitle="Indicadores de seguimiento registrados en el sistema." />
      <div className="health-note">Esta información no constituye una evaluación médica.</div>
      <CacheNote visible={socio.fromCache} />
      {socio.loading ? <Loading /> : !s ? <Empty title="Sin datos" text="No se encontró tu socio." /> : (
        <>
          <div className="progress-stats">
            <Card><span>Progreso de meta</span><strong>{num(s.progreso_meta)} <small>%</small></strong></Card>
            <Card><span>Visitas por semana</span><strong>{num(s.visitas_semana)} <small>días</small></strong></Card>
            <Card><span>Satisfacción</span><strong>{num(s.satisfaccion)} <small>/5</small></strong></Card>
          </div>
          <div className="progress-layout">
            <Card><div className="card-head"><div><h3>Meta personal</h3><p>Avance registrado</p></div><Badge tone="green">{num(s.progreso_meta)}%</Badge></div><ProgressBar value={num(s.progreso_meta)} /><div className="detail-list"><div><span>Variación de asistencia</span><strong>{num(s.variacion_asistencia)}%</strong></div><div><span>Días desde última visita</span><strong>{s.dias_desde_ultima_visita ?? "—"}</strong></div><div><span>Rutina exitosa</span><strong>{s.rutina_exitosa == null ? "—" : num(s.rutina_exitosa) ? "Sí" : "No"}</strong></div></div></Card>
            <Card><div className="card-head"><div><h3>Referencia del gimnasio</h3><p>progreso_meta de los primeros socios</p></div></div><Sparkline values={(todos.data || []).slice(0, 12).map((x) => num(x.progreso_meta))} /></Card>
          </div>
        </>
      )}
    </>
  );
}

export function MiMembresia({ socioId, setSocioId, notify, online }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=500"));
  const { socio, ultimos, pagos } = datosSocio(socioId);
  const [hash, setHash] = useState("");
  const [verif, setVerif] = useState<any>(null);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;
  const pago = membersiaDe(socioId, ultimos.data);
  const estado = estadoPorDias(pago?.dias_restantes);

  const verificar = async () => {
    if (hash.trim().length < 8) { notify("Ingresa al menos 8 caracteres del hash."); return; }
    try { setVerif(await api.get<any>(ep.verificar(hash.trim()))); }
    catch (err) { notify(err instanceof Error ? err.message : "No se pudo verificar."); }
  };

  return (
    <>
      <PageTitle title="Mi membresía" subtitle="Plan, vigencia, pagos y comprobantes verificables." />
      <CacheNote visible={ultimos.fromCache || pagos.fromCache} />
      <div className="my-membership">
        <Card className="plan-card">
          <span className="plan-tag">TU PLAN ACTUAL</span><h2>{planLabel(pago?.plan_meses ?? socio.data?.plan_meses)}</h2><p>Acceso completo a GET FITNESS GYM</p>
          <div className="plan-status"><Badge tone={estado.tone}>{estado.label}</Badge><strong>{pago?.dias_restantes ?? "—"} días restantes</strong></div>
          <ProgressBar value={pago?.dias_restantes == null ? 0 : Math.min(100, (num(pago.dias_restantes) / (num(pago.plan_meses) * 30 || 30)) * 100)} />
          <div className="dates"><Info label="Último pago" value={fmtDate(pago?.fecha_pago)} /><Info label="Vencimiento" value={fmtDate(pago?.fecha_vencimiento)} /></div>
          <div className="hash-box"><small>HASH FITCHAIN</small><code>{pago?.hash_transaccion || "Sin comprobante"}</code></div>
        </Card>
        <Card>
          <div className="card-head"><div><h3>Últimos pagos</h3><p>GET /pagos?id_socio={socioId}</p></div></div>
          {pagos.loading ? <Loading /> : pagos.error ? <ErrorBox mensaje={pagos.error} onRetry={pagos.reload} /> : (pagos.data || []).map((p) => (
            <div className="payment-row" key={p.id_pago}><span><Icon name="check" /></span><div><strong>{planLabel(p.plan_meses)} · {p.metodo}</strong><small>{fmtDate(p.fecha_pago)} · {p.id_pago_blockchain || "Sin sello"}</small></div><b>{money(p.monto)}</b></div>
          ))}
          {!pagos.data?.length && <Empty title="Sin pagos" text="Aún no hay pagos registrados para tu socio." />}
          <div style={{ marginTop: 16 }}>
            <Field label="Verificar un comprobante"><div className="inline-input"><input value={hash} onChange={(e) => setHash(e.target.value)} placeholder="Hash o prefijo (mín. 8)" /><Button onClick={verificar} disabled={!online}>Verificar</Button></div></Field>
            {verif && <div className={`message ${verif.autentico ? "green" : "amber"}`}><strong>{verif.encontrado ? (verif.autentico ? "Comprobante auténtico" : "Con alertas") : "No encontrado"}</strong>{verif.comprobante && <div className="hash-box"><small>HASH DEL PAGO</small><code>{verif.comprobante.hash_pago}</code></div>}</div>}
          </div>
        </Card>
      </div>
    </>
  );
}

export function MiAsistencia({ socioId, setSocioId }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=500"));
  const { socio, vencimientos } = datosSocio(socioId);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;
  const venc = (vencimientos.data || []).find((v) => Number(v.id_socio) === socioId);
  return (
    <>
      <PageTitle title="Mi asistencia" subtitle="Tu código personal y tus indicadores de asistencia." />
      <CacheNote visible={socio.fromCache} />
      <div className="attendance-layout">
        <Card className="personal-qr">
          <Badge tone="blue">Código visual del socio</Badge><h2>Socio #{socioId}</h2><p>Presenta este código en recepción.</p>
          <div className="fake-qr big"><Qr valor={socioId} size={164} /></div><strong>GF-{String(socioId).padStart(4, "0")}</strong>
          <small>Es un código derivado de tu ID, no una credencial. La vigencia se valida con la API.</small>
        </Card>
        <div>
          <div className="attendance-stats">
            <MiniStat label="Visitas por semana" value={socio.data?.visitas_semana ?? 0} note="Registradas en tu ficha" tone="green" />
            <MiniStat label="Días sin asistir" value={socio.data?.dias_desde_ultima_visita ?? 0} note="Última visita registrada" tone="blue" />
          </div>
          <Card>
            <div className="card-head"><div><h3>Estado de membresía</h3><p>GET /vistas/vencimientos</p></div><Badge tone={estadoPorDias(venc?.dias_restantes).tone}>{estadoPorDias(venc?.dias_restantes).label}</Badge></div>
            <div className="attendance-row"><span>FECHA</span><div><strong>{fmtDate(venc?.fecha_vencimiento)}</strong><small>Vencimiento de tu plan</small></div><b>{venc?.dias_restantes ?? "—"} días</b></div>
            <div className="attendance-row"><span>PLAN</span><div><strong>{planLabel(venc?.plan_meses ?? socio.data?.plan_meses)}</strong><small>Registrado en Supabase</small></div><b>{money(venc?.monto)}</b></div>
            <div className="attendance-row"><span>RF</span><div><strong>{socio.data?.nivel_riesgo || "Sin evaluar"}</strong><small>Riesgo de abandono</small></div><b>{socio.data?.prob_abandono != null ? `${(num(socio.data.prob_abandono) * 100).toFixed(0)}%` : "—"}</b></div>
          </Card>
        </div>
      </div>
    </>
  );
}

export function Avisos({ socioId, setSocioId, notify }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=500"));
  const { socio, vencimientos } = datosSocio(socioId);
  const [leidos, setLeidos] = useState<number[]>([]);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;
  const venc = (vencimientos.data || []).find((v) => Number(v.id_socio) === socioId);
  const avisos = [
    venc && num(venc.dias_restantes) <= 7 ? { icon: "card", tone: "amber" as const, title: "Membresía por vencer", text: `Tu plan vence el ${fmtDate(venc.fecha_vencimiento)}.` } : null,
    venc && num(venc.dias_restantes) < 0 ? { icon: "bell", tone: "red" as const, title: "Membresía vencida", text: "Acércate a recepción para renovar." } : null,
    socio.data?.nivel_riesgo === "Alto" ? { icon: "spark", tone: "red" as const, title: "Seguimiento prioritario", text: socio.data.accion_seguimiento || "Tu entrenador te contactará." } : null,
    socio.data?.cambiar_rutina ? { icon: "clipboard", tone: "blue" as const, title: "Rutina sugerida", text: `KNN recomienda ${rutinaLabel(socio.data.rutina_recomendada)}.` } : null,
  ].filter(Boolean) as { icon: string; tone: "amber" | "red" | "blue"; title: string; text: string }[];
  return (
    <>
      <PageTitle title="Avisos para ti" subtitle="Notificaciones calculadas desde tus datos reales." action={<Button variant="secondary" onClick={() => { setLeidos(avisos.map((_, i) => i)); notify("Avisos marcados como leídos en esta sesión."); }}>Marcar todos como leídos</Button>} />
      <CacheNote visible={socio.fromCache || vencimientos.fromCache} />
      <Card className="notifications">
        {avisos.map((a, i) => (
          <button className={leidos.includes(i) ? "read" : ""} onClick={() => setLeidos([...leidos, i])} key={i}>
            <span className={`notice-icon ${a.tone}`}><Icon name={a.icon} /></span><div><strong>{a.title}</strong><p>{a.text}</p><small>FitHub · datos actuales</small></div>{!leidos.includes(i) && <i />}
          </button>
        ))}
        {!avisos.length && <Empty title="Sin avisos" text="No tienes notificaciones pendientes." />}
      </Card>
    </>
  );
}
