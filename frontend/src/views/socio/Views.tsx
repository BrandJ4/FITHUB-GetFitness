import { useState } from "react";
import { ApiError, api, ep } from "../../lib/api";
import {
  estadoPagoDe, estadoPagoLabel, estadoPagoTone, estadoPorDias, fmtDate,
  iniciales, money, nombreSocio, num, OBJETIVOS, NIVELES, PERIODOS, PERIODOS_DETALLE,
  planLabel, rutinaLabel,
} from "../../lib/format";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import { BarChart, Sparkline } from "../../components/Charts";
import Icon from "../../components/Icon";
import Qr from "../../components/Qr";
import {
  Badge, Button, CacheNote, Card, Empty, ErrorBox, Field, Info,
  Loading, MiniStat, PageTitle, ProgressBar,
} from "../../components/ui";

function diasHasta(fecha: unknown): number | null {
  if (!fecha) return null;
  const destino = new Date(`${String(fecha).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(destino.getTime())) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.round((destino.getTime() - hoy.getTime()) / 86400000);
}

function useSocio(id: number | null) {
  const socio = useApi<any>(id ? ep.socio(id) : null, String(id));
  const pagos = useApi<any[]>(id ? ep.pagos(`?id_socio=${id}&limit=100`) : null, String(id));
  const avisos = useApi<any[]>(id ? ep.avisos(id) : null, String(id));
  return { socio, pagos, avisos };
}

function SelectorSocio({ socios, elegir }: { socios: any[] | null; elegir: (id: number) => void }) {
  const [q, setQ] = useState("");
  const lista = (socios || []).filter((s) =>
    `${s.id_socio} ${s.nombre || ""} ${s.dni || ""}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <PageTitle title="Mi espacio" subtitle="Busca tu ficha por nombre o DNI para consultar tu información real." />
      <Card>
        <div className="hero-search" style={{ marginTop: 0 }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar mi nombre o DNI…" /></div>
        <div className="lookup-grid">
          {lista.slice(0, 12).map((s) => (
            <Card className="lookup-card" key={s.id_socio}>
              <div className="lookup-head">
                <span className="avatar large">{iniciales(nombreSocio(s))}</span>
                <div><h3>{nombreSocio(s)}</h3><p>DNI {s.dni || "—"} · {planLabel(s.plan_meses)}</p></div>
              </div>
              <div className="modal-actions"><Button onClick={() => elegir(Number(s.id_socio))}>Entrar</Button></div>
            </Card>
          ))}
          {!lista.length && <Empty title="Sin socios" text="No encontramos una ficha con ese nombre o DNI." />}
        </div>
      </Card>
    </>
  );
}

/** Botón de asistencia con QR para el propio socio. */
function BotonAsistencia({ id, notify, online, onChange }: {
  id: number;
  notify: ViewProps["notify"];
  online: boolean;
  onChange?: () => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<any>(null);

  const marcar = async () => {
    if (!online) { notify("Sin conexión: no se puede registrar la asistencia."); return; }
    setEnviando(true);
    setResultado(null);
    try {
      const r = await api.post<any>(ep.crearAsistencia, { id_socio: id, metodo: "qr" });
      setResultado(r);
      notify(r.ya_registrada ? "Ya registraste tu ingreso hoy." : "¡Ingreso registrado! Buen entrenamiento.");
      onChange?.();
    } catch (err) {
      if (err instanceof ApiError && err.detail && typeof err.detail === "object") {
        const detalle = err.detail as Record<string, any>;
        setResultado({ autorizado: false, ...detalle });
        notify(detalle.mensaje || "No se pudo registrar la asistencia.");
      } else {
        notify(err instanceof Error ? err.message : "No se pudo registrar la asistencia.");
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div>
      <Button icon="check" onClick={marcar} loading={enviando} disabled={!online}>Marcar mi ingreso de hoy</Button>
      {resultado && (
        <p className={`message ${resultado.registrada ? "green" : resultado.ya_registrada ? "amber" : "red"}`}>
          {resultado.registrada
            ? `Asistencia registrada a las ${String(resultado.asistencia?.hora || "").slice(0, 8)}.`
            : resultado.ya_registrada
              ? "Tu visita de hoy ya estaba registrada."
              : resultado.mensaje || "No se pudo registrar la asistencia."}
        </p>
      )}
    </div>
  );
}

function iconoAviso(tipo: unknown): string {
  const valor = String(tipo || "");
  if (valor === "pago") return "card";
  if (valor === "membresia") return "bell";
  if (valor === "riesgo") return "spark";
  if (valor === "rutina") return "clipboard";
  if (valor === "asistencia") return "activity";
  return "clipboard";
}

function tonoAviso(tipo: unknown): "amber" | "red" | "blue" | "green" | "violet" {
  const valor = String(tipo || "");
  if (valor === "pago") return "amber";
  if (valor === "membresia" || valor === "riesgo") return "red";
  if (valor === "asistencia") return "green";
  if (valor === "observacion") return "violet";
  return "blue";
}

export function InicioSocio({ go, socioId, setSocioId, notify, online }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=2000"));
  const { socio, avisos } = useSocio(socioId);
  const rutina = useApi<any>(socioId ? ep.rutina(socioId) : null, String(socioId));
  if (socioId === null) return todos.loading ? <Loading /> : todos.error ? <ErrorBox mensaje={todos.error} onRetry={todos.reload} /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;

  const s = socio.data;
  const dias = diasHasta(s?.fecha_vencimiento);
  const estado = estadoPorDias(dias);
  const duracion = num(s?.plan_pago || s?.plan_meses) * 30 || 30;
  const progreso = dias === null ? 0 : Math.max(0, Math.min(100, (num(dias) / duracion) * 100));
  const proximo = rutina.data?.sesiones?.[0];
  const listaAvisos = (avisos.data || []).slice(0, 3);

  return (
    <>
      <div className="member-welcome">
        <div>
          <span className="eyebrow">FITHUB · GET FITNESS GYM</span>
          <h1>¡Hola, {s ? s.nombre?.split(" ")[0] || nombreSocio(s) : "socio"}!</h1>
          <p>{socio.loading ? "Cargando tu información…" : `${OBJETIVOS[num(s?.objetivo)] || "Objetivo pendiente"} · ${NIVELES[num(s?.nivel)] || "Nivel pendiente"}`}</p>
        </div>
        <div className="streak"><Icon name="activity" /><span><strong>{s?.visitas_semana ?? 0}</strong>visitas/semana</span></div>
      </div>
      <CacheNote visible={socio.fromCache} />
      <Card className="membership-hero">
        <div>
          <Badge tone={estado.tone}>{estado.label}</Badge>
          <h2>{planLabel(s?.plan_pago || s?.plan_meses)}</h2>
          <p>{dias === null ? "Aún no hay un pago registrado." : dias < 0 ? `Tu membresía venció hace ${Math.abs(num(dias))} días.` : `Tu membresía vence en ${dias} días.`}</p>
          <ProgressBar value={progreso} />
          <span>{fmtDate(s?.fecha_pago)}</span><span>{fmtDate(s?.fecha_vencimiento)}</span>
          {num(s?.saldo) > 0 && <p className="message amber">Saldo pendiente {money(s.saldo)} · completa antes del {fmtDate(s.fecha_limite_pago)}.</p>}
          <div className="pill-row" style={{ marginTop: 12 }}>
            <BotonAsistencia id={socioId} notify={notify} online={online} onChange={() => { socio.reload(); }} />
            <Button variant="secondary" onClick={() => go("mi-membresia")}>Ver mi membresía</Button>
          </div>
        </div>
        <div className="member-qr"><div className="fake-qr"><Qr valor={socioId} size={72} /></div><span>GF-{String(socioId).padStart(4, "0")}</span></div>
      </Card>
      <div className="member-quick">
        {[
          { i: "activity", t: "Mi rutina", s: rutinaLabel(proximo?.nombre || s?.rutina_recomendada), p: "mi-rutina" },
          { i: "chart", t: "Mi progreso", s: `Meta ${num(s?.progreso_meta)}%`, p: "mi-progreso" },
          { i: "card", t: "Membresía", s: estado.label, p: "mi-membresia" },
          { i: "calendar", t: "Asistencia", s: `${s?.visitas_semana ?? 0} visitas/semana`, p: "mi-asistencia" },
        ].map((x) => (
          <button onClick={() => go(x.p)} key={x.p}><span><Icon name={x.i} /></span><div><strong>{x.t}</strong><small>{x.s}</small></div><Icon name="arrow" /></button>
        ))}
      </div>
      <div className="member-layout">
        <Card className="next-workout">
          <div className="card-head">
            <div>
              <span className="eyebrow">PRÓXIMO ENTRENAMIENTO</span>
              <h3>{proximo?.nombre || rutinaLabel(s?.rutina_recomendada || s?.tipo_rutina)}</h3>
              <p>{NIVELES[num(s?.nivel)] || "Nivel por definir"} · {s?.visitas_semana ?? 0} sesiones por semana</p>
            </div>
            <span className="big-day">KNN</span>
          </div>
          {(proximo?.ejercicios || []).slice(0, 4).map((ej: any, i: number) => (
            <div className="workout-preview" key={ej.nombre}>
              <span>{String(i + 1).padStart(2, "0")}</span><strong>{ej.nombre}</strong><b>{ej.series} × {ej.reps}</b>
            </div>
          ))}
          <Button onClick={() => go("mi-rutina")}>Ver mi rutina</Button>
        </Card>
        <Card>
          <div className="card-head"><div><h3>Avisos para ti</h3><p>Generados desde tus datos reales</p></div><button className="text-link" onClick={() => go("notificaciones")}>Ver todos</button></div>
          {listaAvisos.length ? listaAvisos.map((a) => (
            <div className="member-notice" key={a.id}>
              <span className={tonoAviso(a.tipo)}><Icon name={iconoAviso(a.tipo)} /></span>
              <div><strong>{a.titulo}</strong><p>{a.texto}</p></div>
            </div>
          )) : <Empty title="Sin avisos" text="Todo está al día." />}
        </Card>
      </div>
    </>
  );
}

export function MiRutina({ socioId, setSocioId, notify, online }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=2000"));
  const { socio } = useSocio(socioId);
  const rutina = useApi<any>(socioId ? ep.rutina(socioId) : null, String(socioId));
  const [dia, setDia] = useState(0);
  const [marcando, setMarcando] = useState<string | null>(null);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;

  const s = socio.data;
  const sesiones = rutina.data?.sesiones || [];
  const sesion = sesiones[dia] || sesiones[0];
  const checks = (rutina.data?.checks || []).filter((c: any) => Number(c.dia) === dia + 1);
  const hechos = new Set(checks.filter((c: any) => num(c.completado) === 1).map((c: any) => c.ejercicio));
  const total = (sesion?.ejercicios || []).length;
  const completados = (sesion?.ejercicios || []).filter((e: any) => hechos.has(e.nombre)).length;
  const avance = total ? Math.round((completados / total) * 100) : 0;

  const alternar = async (ejercicio: string) => {
    if (!online) { notify("Sin conexión: no se puede guardar el avance."); return; }
    const nuevo = !hechos.has(ejercicio);
    setMarcando(ejercicio);
    try {
      await api.post(ep.checkRutina(socioId), { dia: dia + 1, ejercicio, completado: nuevo });
      rutina.reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo guardar el avance.");
    } finally {
      setMarcando(null);
    }
  };

  return (
    <>
      <PageTitle
        title="Mi rutina"
        subtitle={`${rutinaLabel(rutina.data?.rutina?.nombre || s?.rutina_recomendada || s?.tipo_rutina)} · ${NIVELES[num(s?.nivel)] || "Nivel por definir"}`}
      />
      <CacheNote visible={socio.fromCache} />
      {socio.loading || rutina.loading ? <Loading /> : socio.error || rutina.error ? <ErrorBox mensaje={socio.error || rutina.error || ""} onRetry={() => { socio.reload(); rutina.reload(); }} /> : !s ? <Empty title="Sin datos" text="No se encontró tu socio." /> : (
        <>
          <div className="coach-tip">
            <span className="avatar">GF</span>
            <div><strong>Indicaciones de tu plan</strong><p>Objetivo: {OBJETIVOS[num(s.objetivo)] || "—"} · Rutina: {rutina.data?.rutina?.nombre} · {sesiones.length} sesiones por semana.</p></div>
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
              <div><h3>{sesion?.nombre || "Sesión"}</h3><p>{rutina.data?.rutina?.enfoque || "Marca cada ejercicio completado"}</p></div>
              <Badge tone={avance === 100 ? "green" : avance > 0 ? "amber" : "blue"}>{completados} de {total} completados</Badge>
            </div>
            <ProgressBar value={avance} />
            <div className="exercise-grid">
              {(sesion?.ejercicios || []).map((ej: any) => {
                const hecho = hechos.has(ej.nombre);
                return (
                  <button
                    key={ej.nombre}
                    className={`exercise-check ${hecho ? "done" : ""}`}
                    onClick={() => alternar(ej.nombre)}
                    disabled={marcando === ej.nombre}
                  >
                    {ej.imagen ? <img src={ej.imagen} alt={ej.nombre} /> : <span className="exercise-icon"><Icon name={hecho ? "check" : "activity"} /></span>}
                    <div>
                      <strong>{ej.nombre}</strong>
                      <small>{ej.series} series × {ej.reps} · descanso {ej.descanso}</small>
                    </div>
                    <span className={`routine-check ${hecho ? "checked" : ""}`}><Icon name="check" size={15} /></span>
                  </button>
                );
              })}
            </div>
            <p className="privacy" style={{ textAlign: "left" }}>Tu avance queda guardado en la base de datos con la fecha de hoy.</p>
          </Card>
        </>
      )}
    </>
  );
}

export function MiProgreso({ socioId, setSocioId, notify }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=2000"));
  const { socio } = useSocio(socioId);
  const [periodo, setPeriodo] = useState("mes");
  const progreso = useApi<any>(socioId ? ep.progreso(socioId, periodo) : null, `${socioId}-${periodo}`);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;

  const s = socio.data;
  const datos = progreso.data;
  const serie = datos?.asistencias;

  return (
    <>
      <PageTitle title="Mi progreso" subtitle="Progreso, visitas y satisfacción filtrables por día, semana, mes o año." />
      <div className="health-note">Esta información no constituye una evaluación médica.</div>
      <CacheNote visible={socio.fromCache} />
      {socio.loading ? <Loading /> : !s ? <Empty title="Sin datos" text="No se encontró tu socio." /> : (
        <>
          <div className="progress-stats">
            <Card><span>Progreso de meta</span><strong>{num(datos?.actual?.progreso_meta ?? s.progreso_meta)} <small>%</small></strong></Card>
            <Card><span>Visitas por semana</span><strong>{num(datos?.actual?.visitas_semana ?? s.visitas_semana)} <small>días</small></strong></Card>
            <Card><span>Satisfacción</span><strong>{num(datos?.actual?.satisfaccion ?? s.satisfaccion)} <small>/5</small></strong></Card>
          </div>
          <Card>
            <div className="card-head">
              <div><h3>Asistencia al gimnasio</h3><p>Ingresos reales registrados en tu ficha</p></div>
              <div className="filter-pills" style={{ margin: 0 }}>
                {PERIODOS_DETALLE.map((p) => <button key={p.id} className={periodo === p.id ? "active" : ""} onClick={() => setPeriodo(p.id)}>{p.label}</button>)}
              </div>
            </div>
            {progreso.loading ? <Loading /> : progreso.error ? <ErrorBox mensaje={progreso.error} onRetry={progreso.reload} /> : (
              <>
                <BarChart values={serie?.valores || []} labels={serie?.etiquetas || []} unidad=" visitas" />
                <div className="detail-list">
                  <div><span>Total del periodo</span><strong>{serie?.total ?? 0} visitas</strong></div>
                  <div><span>Promedio</span><strong>{serie?.promedio ?? 0} por día/mes</strong></div>
                  <div><span>Satisfacción promedio</span><strong>{num(datos?.satisfaccion_promedio)}/5</strong></div>
                  <div><span>Días desde tu última visita</span><strong>{s.dias_desde_ultima_visita ?? "—"}</strong></div>
                </div>
                {(datos?.seguimiento || []).length > 1 && <Sparkline values={(datos.seguimiento || []).slice(-14).map((f: any) => num(f.progreso_meta))} />}
              </>
            )}
          </Card>
          <div style={{ marginTop: 14 }}>
            <Button variant="secondary" icon="download" onClick={async () => {
              try {
                await api.download(ep.exportarHistorial(socioId), `mi_historial_${s.dni || socioId}.xlsx`);
                notify("Tu historial se descargó en .xlsx.");
              } catch (err) {
                notify(err instanceof Error ? err.message : "No se pudo descargar tu historial.");
              }
            }}>Descargar mi historial</Button>
          </div>
        </>
      )}
    </>
  );
}

export function MiMembresia({ socioId, setSocioId, notify, online }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=2000"));
  const { socio, pagos } = useSocio(socioId);
  const [hash, setHash] = useState("");
  const [verif, setVerif] = useState<any>(null);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;

  const s = socio.data;
  const dias = diasHasta(s?.fecha_vencimiento);
  const estado = estadoPorDias(dias);
  const cobro = estadoPagoDe(s);

  const verificar = async () => {
    if (hash.trim().length < 8) { notify("Ingresa al menos 8 caracteres del hash."); return; }
    try { setVerif(await api.get<any>(ep.verificar(hash.trim()))); }
    catch (err) { notify(err instanceof Error ? err.message : "No se pudo verificar."); }
  };

  return (
    <>
      <PageTitle title="Mi membresía" subtitle="Plan, vigencia, saldo pendiente, pagos y comprobantes verificables." />
      <CacheNote visible={socio.fromCache || pagos.fromCache} />
      {socio.loading ? <Loading /> : !s ? <Empty title="Sin datos" text="No se encontró tu socio." /> : (
        <div className="my-membership">
          <Card className="plan-card">
            <span className="plan-tag">TU PLAN ACTUAL</span>
            <h2>{planLabel(s.plan_pago || s.plan_meses)}</h2>
            <p>Acceso completo a GET FITNESS GYM</p>
            <div className="plan-status">
              <Badge tone={estado.tone}>{estado.label}</Badge>
              <Badge tone={estadoPagoTone(cobro)}>{estadoPagoLabel(cobro)}</Badge>
              <strong>{dias ?? "—"} días restantes</strong>
            </div>
            <ProgressBar value={dias == null ? 0 : Math.min(100, (num(dias) / (num(s.plan_pago || s.plan_meses) * 30 || 30)) * 100)} />
            <div className="dates">
              <Info label="Último pago" value={fmtDate(s.fecha_pago)} />
              <Info label="Vencimiento" value={fmtDate(s.fecha_vencimiento)} />
              <Info label="Monto" value={money(s.monto ?? 0)} />
              <Info label="Saldo" value={money(s.saldo ?? 0)} />
            </div>
            {num(s.saldo) > 0 && (
              <div className="message amber">
                Debes completar {money(s.saldo)} antes del {fmtDate(s.fecha_limite_pago)} para no perder tu plan.
              </div>
            )}
            <div className="member-qr" style={{ margin: "18px auto 0" }}>
              <div className="fake-qr"><Qr valor={socioId} size={92} /></div>
              <span>GF-{String(socioId).padStart(4, "0")}</span>
            </div>
            <div className="hash-box"><small>HASH FITCHAIN DEL ÚLTIMO PAGO</small><code>{s.hash_transaccion || "Sin comprobante"}</code></div>
            <small>Bloque {s.bloque_indice ?? "—"} · {money(s.monto ?? 0)} · {s.metodo || "—"}</small>
          </Card>
          <Card>
            <div className="card-head"><div><h3>Últimos pagos</h3><p>Historial real de tus operaciones</p></div></div>
            {pagos.loading ? <Loading /> : pagos.error ? <ErrorBox mensaje={pagos.error} onRetry={pagos.reload} /> : (pagos.data || []).map((p) => {
              const est = estadoPagoDe(p);
              return (
                <div className="payment-row" key={p.id_pago}>
                  <span><Icon name={est === "pagado" ? "check" : est === "pendiente" ? "card" : "close"} /></span>
                  <div>
                    <strong>{planLabel(p.plan_meses)} · {p.metodo}</strong>
                    <small>{fmtDate(p.fecha_pago)} · {p.id_pago_blockchain || "Sin sello"}</small>
                    {num(p.saldo) > 0 && <small>Saldo {money(p.saldo)} · límite {fmtDate(p.fecha_limite_pago)}</small>}
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <b>{money(p.monto)}</b>
                    <Badge tone={estadoPagoTone(est)}>{estadoPagoLabel(est)}</Badge>
                  </div>
                </div>
              );
            })}
            {!pagos.data?.length && <Empty title="Sin pagos" text="Aún no hay pagos registrados para tu socio." />}
            <div style={{ marginTop: 16 }}>
              <Field label="Verificar un comprobante"><div className="inline-input"><input value={hash} onChange={(e) => setHash(e.target.value)} placeholder="Hash o prefijo (mín. 8)" /><Button onClick={verificar} disabled={!online}>Verificar</Button></div></Field>
              {verif && (
                <div className={`message ${verif.autentico ? "green" : "amber"}`}>
                  <strong>{verif.encontrado ? (verif.autentico ? "Comprobante auténtico" : "Con alertas") : "No encontrado"}</strong>
                  {verif.comprobante && (
                    <div className="detail-list">
                      <div><span>Monto sellado</span><strong>{money(verif.comprobante.monto)}</strong></div>
                      <div><span>Fecha</span><strong>{fmtDate(verif.comprobante.fecha_pago)}</strong></div>
                      <div><span>Bloque</span><strong>{verif.bloque?.indice ?? "—"}</strong></div>
                    </div>
                  )}
                  <div className="hash-box"><small>HASH DEL PAGO</small><code>{verif.comprobante?.hash_pago || "—"}</code></div>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}

export function MiAsistencia({ socioId, setSocioId, notify, online }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=2000"));
  const { socio } = useSocio(socioId);
  const [periodo, setPeriodo] = useState("semana");
  const matriz = useApi<any>(socioId ? ep.matrizAsistencias(periodo, socioId) : null, `${socioId}-${periodo}`);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;

  const s = socio.data;
  const fila = (matriz.data?.socios || [])[0];
  const dias = matriz.data?.dias || [];

  return (
    <>
      <PageTitle title="Mi asistencia" subtitle="Tu código personal, tu marcador de ingreso y tu matriz de visitas." />
      <CacheNote visible={socio.fromCache} />
      <div className="attendance-layout">
        <Card className="personal-qr">
          <Badge tone="blue">Código visual del socio</Badge>
          <h2>{nombreSocio(s)}</h2>
          <p>Presenta este código en recepción o marca tu ingreso desde aquí.</p>
          <div className="fake-qr big"><Qr valor={socioId} size={164} /></div>
          <strong>GF-{String(socioId).padStart(4, "0")}</strong>
          <small>Tu vigencia se valida con la API antes de registrar la visita.</small>
          <div style={{ marginTop: 14 }}>
            <BotonAsistencia id={socioId} notify={notify} online={online} onChange={() => { socio.reload(); matriz.reload(); }} />
          </div>
        </Card>
        <div>
          <div className="attendance-stats">
            <MiniStat label="Visitas por semana" value={s?.visitas_semana ?? 0} note="Registradas en tu ficha" tone="green" />
            <MiniStat label="Días sin asistir" value={s?.dias_desde_ultima_visita ?? 0} note="Última visita registrada" tone="blue" />
          </div>
          <Card>
            <div className="card-head">
              <div><h3>Mi matriz de asistencia</h3><p>{matriz.data?.desde} → {matriz.data?.hasta}</p></div>
              <div className="filter-pills" style={{ margin: 0 }}>
                {PERIODOS.map((p) => <button key={p.id} className={periodo === p.id ? "active" : ""} onClick={() => setPeriodo(p.id)}>{p.label}</button>)}
              </div>
            </div>
            {matriz.loading ? <Loading /> : matriz.error ? <ErrorBox mensaje={matriz.error} onRetry={matriz.reload} /> : (
              <>
                <div className="table-wrap matrix-wrap">
                  <table className="attendance-matrix">
                    <thead>
                      <tr>
                        <th>Socio</th>
                        {dias.map((d: any) => <th key={d.fecha} title={d.fecha}>{d.semana}<small>{d.etiqueta}</small></th>)}
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fila && (
                        <tr>
                          <td><strong>{nombreSocio(s)}</strong></td>
                          {fila.dias.map((v: number, i: number) => <td key={i} className={v ? "present" : ""}>{v ? "✓" : "·"}</td>)}
                          <td><strong>{fila.total}</strong></td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="detail-list">
                  <div><span>Total del periodo</span><strong>{fila?.total ?? 0} visitas</strong></div>
                  <div><span>Plan</span><strong>{planLabel(s?.plan_pago || s?.plan_meses)}</strong></div>
                  <div><span>Vencimiento</span><strong>{fmtDate(s?.fecha_vencimiento)}</strong></div>
                </div>
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

export function Avisos({ socioId, setSocioId, notify }: ViewProps) {
  const todos = useApi<any[]>(socioId ? null : ep.socios("?limit=2000"));
  const { avisos } = useSocio(socioId);
  const [leidos, setLeidos] = useState<string[]>([]);
  if (socioId === null) return todos.loading ? <Loading /> : <SelectorSocio socios={todos.data} elegir={setSocioId} />;

  const lista = avisos.data || [];
  return (
    <>
      <PageTitle
        title="Avisos para ti"
        subtitle="Notificaciones calculadas desde tu ficha, tus pagos y tu asistencia."
        action={<Button variant="secondary" onClick={() => { setLeidos(lista.map((a) => a.id)); notify("Avisos marcados como leídos en esta sesión."); }}>Marcar todos como leídos</Button>}
      />
      <CacheNote visible={avisos.fromCache} />
      {avisos.loading ? <Loading /> : avisos.error ? <ErrorBox mensaje={avisos.error} onRetry={avisos.reload} /> : (
        <Card className="notifications">
          {lista.map((a) => (
            <button className={leidos.includes(a.id) ? "read" : ""} onClick={() => setLeidos([...leidos, a.id])} key={a.id}>
              <span className={`notice-icon ${tonoAviso(a.tipo)}`}><Icon name={iconoAviso(a.tipo)} /></span>
              <div>
                <strong>{a.titulo}</strong>
                <p>{a.texto}</p>
                <small>{a.autor ? `${a.autor} · ` : ""}{a.fecha ? fmtDate(a.fecha) : "FitHub"}</small>
              </div>
              {!leidos.includes(a.id) && <i />}
            </button>
          ))}
          {!lista.length && <Empty title="Sin avisos" text="No tienes notificaciones pendientes." />}
        </Card>
      )}
    </>
  );
}
