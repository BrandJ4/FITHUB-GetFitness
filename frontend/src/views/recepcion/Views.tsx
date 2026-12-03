import { useState } from "react";
import { ApiError, api, ep } from "../../lib/api";
import {
  estadoPagoDe, estadoPagoLabel, estadoPagoTone, estadoPorDias, fmtDate,
  iniciales, money, nombreSocio, num, planLabel, rutinaLabel, tonoRiesgo,
} from "../../lib/format";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import { Sparkline } from "../../components/Charts";
import PagoModal from "../../components/PagoModal";
import Qr from "../../components/Qr";
import Icon from "../../components/Icon";
import {
  Badge, Button, CacheNote, Card, Empty, ErrorBox, Field, Info, Loading,
  MiniStat, Modal, PageTitle,
} from "../../components/ui";

function idDeCodigo(texto: string): number | null {
  const digitos = texto.replace(/\D/g, "");
  if (!digitos) return null;
  const n = Number(digitos);
  return n > 0 ? n : null;
}

function diasHasta(fecha: unknown): number | null {
  if (!fecha) return null;
  const destino = new Date(`${String(fecha).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(destino.getTime())) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.round((destino.getTime() - hoy.getTime()) / 86400000);
}

/** Resumen visual del progreso del socio dentro de la ficha de recepción. */
function ResumenProgreso({ id }: { id: number }) {
  const progreso = useApi<any>(ep.progreso(id, "mes"), String(id));
  const asistencias = useApi<any[]>(ep.asistencias(`?id_socio=${id}&limit=12`), String(id));
  const datos = progreso.data;
  const serie = datos?.asistencias?.valores || [];
  const totalMes = datos?.asistencias?.total ?? 0;

  return (
    <div>
      <div className="mini-stat-grid">
        <MiniStat label="Visitas este mes" value={totalMes} note={`${datos?.actual?.visitas_semana ?? 0} por semana`} tone="green" />
        <MiniStat label="Progreso de meta" value={`${num(datos?.actual?.progreso_meta)}%`} note="Según el entrenador" tone="blue" />
        <MiniStat label="Satisfacción" value={`${num(datos?.actual?.satisfaccion)}/5`} note={`Promedio ${num(datos?.satisfaccion_promedio)}`} tone="amber" />
      </div>
      {serie.length > 1 ? <Sparkline values={serie} /> : <p className="muted">Aún no hay suficientes asistencias para dibujar la tendencia.</p>}
      <div className="detail-list">
        {(asistencias.data || []).slice(0, 6).map((a) => (
          <div key={a.id_asistencia}>
            <span>{fmtDate(a.fecha)} · {a.metodo}</span>
            <strong className="normal">{a.registrado_por || "recepción"}</strong>
          </div>
        ))}
        {!asistencias.data?.length && <p className="muted">Sin asistencias registradas todavía.</p>}
      </div>
    </div>
  );
}

export function Acceso({ notify, online, health }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const [busqueda, setBusqueda] = useState("");
  const [id, setId] = useState<number | null>(null);
  const [resultado, setResultado] = useState<any>(null);
  const [registrando, setRegistrando] = useState(false);
  const [ficha, setFicha] = useState(false);
  const [pago, setPago] = useState(false);

  const detalle = useApi<any>(id ? ep.socio(id) : null, String(id));
  const filaVenc = (vencimientos.data || []).find((v) => Number(v.id_socio) === id);
  const dias = resultado?.dias_restantes ?? filaVenc?.dias_restantes ?? diasHasta(detalle.data?.fecha_vencimiento);
  const autorizado = resultado ? Boolean(resultado.autorizado) : dias !== null && num(dias) >= 0;

  const coincidencias = busqueda.trim()
    ? (socios.data || []).filter((s) =>
        `${s.id_socio} ${s.nombre || ""} ${s.dni || ""}`.toLowerCase().includes(busqueda.trim().toLowerCase()),
      ).slice(0, 6)
    : [];

  const elegir = (valor: number) => {
    setId(valor);
    setResultado(null);
    setBusqueda("");
  };

  const validarEntrada = async () => {
    let destino = id;
    if (destino === null) {
      const porCodigo = idDeCodigo(busqueda);
      const porTexto = coincidencias[0];
      if (porTexto) destino = Number(porTexto.id_socio);
      else if (porCodigo && (socios.data || []).some((s) => Number(s.id_socio) === porCodigo)) destino = porCodigo;
    }
    if (destino === null) {
      notify("Escribe el nombre, DNI o código GF-#### del socio.");
      return;
    }
    setId(destino);
    setResultado(null);
    setRegistrando(true);
    try {
      const r = await fetchValidacion(destino);
      setResultado(r);
      if (r.ya_registrada) notify(`${nombreSocio(r.socio)} ya tenía una visita registrada hoy.`);
      else notify(`Ingreso registrado para ${nombreSocio(r.socio)}.`);
      vencimientos.reload();
    } catch (err) {
      if (err instanceof ApiError && err.detail && typeof err.detail === "object") {
        const detalleError = err.detail as Record<string, any>;
        setResultado({ ...detalleError, autorizado: false });
        notify(detalleError.mensaje || "No se pudo registrar el ingreso.");
      } else {
        setResultado({ autorizado: false, mensaje: err instanceof Error ? err.message : "No se pudo registrar el ingreso." });
        notify(err instanceof Error ? err.message : "No se pudo registrar el ingreso.");
      }
    } finally {
      setRegistrando(false);
    }
  };

  const nuevaValidacion = () => {
    setId(null);
    setResultado(null);
    setBusqueda("");
  };

  return (
    <>
      <PageTitle
        title="Control de acceso"
        subtitle="Valida el ingreso por QR, nombre, DNI o código y registra la asistencia real."
      />
      <div className="rules-banner">
        <div className="spark-box"><Icon name={health?.fitchain?.valido ? "shield" : "bell"} /></div>
        <div>
          <strong>{health?.fitchain?.valido ? "FitChain íntegra" : "Revisar la cadena FitChain"}</strong>
          <p>
            {health?.fitchain?.bloques ?? 0} bloques sellados · la validación de membresía no depende de la cadena,
            pero cada cobro queda auditado con SHA-256 + PoW.
          </p>
        </div>
      </div>
      <div className="access-layout">
        <Card className="scanner">
          <div className="scanner-head">
            <span><Icon name="scan" /></span>
            <h2>Validar código QR / carnê</h2>
            <p>Escanea, busca por nombre o DNI, o ingresa el código del socio.</p>
          </div>
          <div className="scan-zone"><i /><i /><i /><i /><div className="fake-qr small"><Qr valor={id || busqueda || "GF"} size={106} /></div><span className="scan-line" /></div>
          <div className="pill-row" style={{ justifyContent: "center" }}>
            <Button icon="scan" onClick={() => {
              const primero = socios.data?.[0];
              if (primero) elegir(Number(primero.id_socio));
              else notify("Carga socios desde el módulo de administración primero.");
            }}>Simular escaneo</Button>
            <Button variant="secondary" icon="card" onClick={() => setPago(true)}>Registrar pago</Button>
          </div>
          <div className="divider"><span>o busca al socio</span></div>
          <Field label="Nombre, DNI o código">
            <div className="inline-input">
              <input value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setResultado(null); }} placeholder="Ej. Ana Quispe, 40123456 o GF-1024" />
              <Button onClick={validarEntrada} loading={registrando} disabled={!online}>Validar</Button>
            </div>
          </Field>
          {coincidencias.length > 0 && (
            <div className="lookup-hints">
              {coincidencias.map((s) => (
                <button key={s.id_socio} onClick={() => elegir(Number(s.id_socio))}>
                  <span className="avatar">{iniciales(nombreSocio(s))}</span>
                  <span><strong>{nombreSocio(s)}</strong><small>DNI {s.dni || "—"} · ID {s.id_socio}</small></span>
                  <Icon name="arrow" size={16} />
                </button>
              ))}
            </div>
          )}
          <small className="test-codes">Formatos aceptados: GF-1024, 1024, DNI de 8 dígitos o el nombre del socio.</small>
        </Card>

        <Card className={`access-result ${id ? (autorizado ? "green" : "red") : ""}`}>
          {!id ? (
            <div className="select-empty"><span><Icon name="scan" /></span><h3>Esperando validación</h3><p>Escanea un código o busca al socio para consultar su membresía y registrar el ingreso.</p></div>
          ) : detalle.loading ? <Loading /> : detalle.error ? <ErrorBox mensaje={detalle.error} onRetry={detalle.reload} /> : !detalle.data ? (
            <div className="select-empty"><span><Icon name="close" /></span><h3>Socio no encontrado</h3><p>Verifica el nombre, DNI o código e inténtalo de nuevo.</p></div>
          ) : (
            <div className="result-content">
              <div className={`result-icon ${autorizado ? (num(dias) <= 7 ? "amber" : "green") : "red"}`}>
                <Icon name={autorizado ? "check" : "close"} size={32} />
              </div>
              <Badge tone={autorizado ? (num(dias) <= 7 ? "amber" : "green") : "red"}>
                {resultado?.mensaje || (autorizado ? "Acceso autorizado" : "Acceso no autorizado")}
              </Badge>
              <h2>{nombreSocio(detalle.data)}</h2>
              <span className="member-code">DNI {detalle.data.dni || "—"} · GF-{String(id).padStart(4, "0")}</span>
              <div className="result-info">
                <Info label="Membresía" value={planLabel(resultado?.membresia?.plan_meses ?? detalle.data.plan_pago ?? detalle.data.plan_meses)} />
                <Info label="Vencimiento" value={fmtDate(resultado?.membresia?.fecha_vencimiento ?? filaVenc?.fecha_vencimiento ?? detalle.data.fecha_vencimiento)} />
                <Info label="Días" value={dias ?? "Sin pago"} />
              </div>
              {resultado && (
                <p className={`message ${resultado.registrada ? "green" : resultado.ya_registrada ? "amber" : "red"}`}>
                  {resultado.registrada
                    ? `Asistencia registrada hoy a las ${String(resultado.asistencia?.hora || "").slice(0, 8) || "—"}.`
                    : resultado.ya_registrada
                      ? "Este socio ya registró su ingreso hoy."
                      : resultado.mensaje || "No se registró la asistencia."}
                </p>
              )}
              <p className="privacy" style={{ textAlign: "center" }}>
                {autorizado
                  ? num(dias) <= 7 ? "Membresía por vencer: recuerda renovar." : "Membresía vigente."
                  : "Deriva al socio a caja para renovar su plan."}
              </p>
              <div className="pill-row" style={{ justifyContent: "center", flexWrap: "wrap" }}>
                {!resultado?.registrada && (
                  <Button icon="check" onClick={validarEntrada} loading={registrando} disabled={!online}>
                    {resultado?.ya_registrada ? "Reintentar" : "Registrar ingreso"}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setFicha(true)}>Ver ficha</Button>
                <Button variant="secondary" icon="card" onClick={() => setPago(true)}>Registrar pago</Button>
                <Button variant="ghost" onClick={nuevaValidacion}>Nueva validación</Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="card-head">
          <div><h3>Vencimientos de hoy y la semana</h3><p>Los socios con membresía vencida no pueden registrar ingreso.</p></div>
          <Badge tone="green">{(vencimientos.data || []).length} socios</Badge>
        </div>
        <CacheNote visible={vencimientos.fromCache} />
        {vencimientos.loading ? <Loading /> : vencimientos.error ? <ErrorBox mensaje={vencimientos.error} onRetry={vencimientos.reload} /> : (
          <div className="detail-list">
            {(vencimientos.data || [])
              .filter((v) => num(v.dias_restantes) <= 7)
              .slice(0, 10)
              .map((v) => (
                <div key={v.id_socio}>
                  <span>{nombreSocio(v)} · DNI {v.dni || "—"} · vence {fmtDate(v.fecha_vencimiento)}</span>
                  <button className="text-link" onClick={() => elegir(Number(v.id_socio))}>
                    {num(v.dias_restantes) < 0 ? `${Math.abs(num(v.dias_restantes))} días vencida` : `${num(v.dias_restantes)} días`}
                  </button>
                </div>
              ))}
            {!vencimientos.data?.length && <p className="muted">Sin vencimientos registrados.</p>}
          </div>
        )}
      </Card>

      {ficha && detalle.data && (
        <Modal title={nombreSocio(detalle.data)} subtitle={`Ficha completa · socio ${detalle.data.id_socio}`} onClose={() => setFicha(false)} wide>
          <div className="profile-summary">
            <span className="avatar large">{iniciales(nombreSocio(detalle.data))}</span>
            <div>
              <Badge tone={tonoRiesgo(detalle.data.nivel_riesgo)}>{detalle.data.nivel_riesgo || "Sin evaluar"}</Badge>
              <h3>{nombreSocio(detalle.data)}</h3>
              <p>ID {detalle.data.id_socio} · DNI {detalle.data.dni || "—"} · {detalle.data.edad ?? "—"} años · {detalle.data.telefono || "sin teléfono"}</p>
            </div>
          </div>
          <div className="detail-grid">
            <Info label="Plan" value={planLabel(detalle.data.plan_pago || detalle.data.plan_meses)} />
            <Info label="Estado de membresía" value={<Badge tone={estadoPorDias(dias).tone}>{estadoPorDias(dias).label}</Badge>} />
            <Info label="Estado de cobro" value={<Badge tone={estadoPagoTone(estadoPagoDe(detalle.data))}>{estadoPagoLabel(estadoPagoDe(detalle.data))}</Badge>} />
            <Info label="Vencimiento" value={fmtDate(detalle.data.fecha_vencimiento)} />
            <Info label="Saldo" value={money(detalle.data.saldo ?? 0)} />
            <Info label="Correo" value={detalle.data.email || "—"} />
            <Info label="Rutina" value={rutinaLabel(detalle.data.tipo_rutina)} />
            <Info label="Sugerencia KNN" value={rutinaLabel(detalle.data.rutina_recomendada)} />
          </div>
          <h4>Resumen de progreso</h4>
          <ResumenProgreso id={Number(detalle.data.id_socio)} />
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setFicha(false)}>Cerrar</Button>
            <Button icon="card" onClick={() => { setFicha(false); setPago(true); }} disabled={!online}>Registrar pago</Button>
          </div>
        </Modal>
      )}

      {pago && (
        <Modal title="Registrar pago" subtitle="Comprobante sellado en FitChain." onClose={() => { setPago(false); vencimientos.reload(); }} wide>
          <PagoModal
            socioInicial={id}
            onClose={() => { setPago(false); vencimientos.reload(); }}
            notify={notify}
            online={online}
            onCreado={() => vencimientos.reload()}
          />
        </Modal>
      )}
    </>
  );
}

/** Registra la asistencia en la API y devuelve el cuerpo del resultado. */
function fetchValidacion(idSocio: number) {
  return api.post<any>(ep.crearAsistencia, { id_socio: idSocio, metodo: "qr" });
}

export function Consulta({ notify, online }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=2000"));
  const [query, setQuery] = useState("");
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const [pago, setPago] = useState(false);
  const detalle = useApi<any>(seleccion ? ep.socio(seleccion) : null, String(seleccion));

  const lista = (socios.data || []).filter((s) =>
    `${s.id_socio} ${s.nombre || ""} ${s.dni || ""} ${s.nivel_riesgo || ""} ${s.rutina_recomendada || ""}`
      .toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <>
      <PageTitle title="Consulta rápida" subtitle="Busca por nombre, DNI, ID, riesgo o rutina y abre la ficha completa." />
      <div className="hero-search"><Icon name="search" /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nombre, DNI o ID…" /></div>
      <CacheNote visible={socios.fromCache} />
      {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : (
        <div className="lookup-grid">
          {lista.slice(0, 12).map((s) => {
            const estado = estadoPorDias(s.dias_restantes ?? diasHasta(s.fecha_vencimiento));
            return (
              <Card className="lookup-card" key={s.id_socio}>
                <div className="lookup-head">
                  <span className="avatar large">{iniciales(nombreSocio(s))}</span>
                  <div><h3>{nombreSocio(s)}</h3><p>ID {s.id_socio} · DNI {s.dni || "—"} · {planLabel(s.plan_meses)}</p></div>
                  <Badge tone={tonoRiesgo(s.nivel_riesgo)}>{s.nivel_riesgo || "Sin evaluar"}</Badge>
                </div>
                <div className="detail-grid">
                  <Info label="Visitas/semana" value={s.visitas_semana ?? "—"} />
                  <Info label="Membresía" value={<Badge tone={estado.tone}>{estado.label}</Badge>} />
                  <Info label="Vencimiento" value={fmtDate(s.fecha_vencimiento)} />
                  <Info label="Rutina" value={rutinaLabel(s.rutina_recomendada || s.tipo_rutina)} />
                </div>
                <div className="pill-row">
                  <Button variant="secondary" onClick={() => setSeleccion(Number(s.id_socio))}>Ver ficha</Button>
                  <Button icon="card" onClick={() => { setSeleccion(Number(s.id_socio)); setPago(true); }} disabled={!online}>Pago</Button>
                </div>
              </Card>
            );
          })}
          {!lista.length && <Card><Empty title="Sin resultados" text={`No encontramos coincidencias para “${query}”.`} /></Card>}
        </div>
      )}
      {seleccion && !pago && (
        <Modal title={nombreSocio(detalle.data) || `Socio #${seleccion}`} subtitle="Ficha completa del socio" onClose={() => setSeleccion(null)} wide>
          {detalle.loading ? <Loading /> : detalle.error ? <ErrorBox mensaje={detalle.error} onRetry={detalle.reload} /> : (
            <>
              <div className="profile-summary">
                <span className="avatar large">{iniciales(nombreSocio(detalle.data))}</span>
                <div>
                  <Badge tone={tonoRiesgo(detalle.data?.nivel_riesgo)}>{detalle.data?.nivel_riesgo || "Sin evaluar"}</Badge>
                  <h3>{nombreSocio(detalle.data)}</h3>
                  <p>ID {seleccion} · DNI {detalle.data?.dni || "—"} · {detalle.data?.telefono || "sin teléfono"}</p>
                </div>
              </div>
              <div className="detail-grid">
                <Info label="Edad" value={detalle.data?.edad ?? "—"} />
                <Info label="Antigüedad" value={`${detalle.data?.meses_antiguedad ?? "—"} meses`} />
                <Info label="Plan" value={planLabel(detalle.data?.plan_pago || detalle.data?.plan_meses)} />
                <Info label="Vencimiento" value={fmtDate(detalle.data?.fecha_vencimiento)} />
                <Info label="Estado de cobro" value={<Badge tone={estadoPagoTone(estadoPagoDe(detalle.data))}>{estadoPagoLabel(estadoPagoDe(detalle.data))}</Badge>} />
                <Info label="Saldo" value={money(detalle.data?.saldo ?? 0)} />
                <Info label="Prob. abandono" value={detalle.data?.prob_abandono != null ? `${(num(detalle.data.prob_abandono) * 100).toFixed(1)}%` : "—"} />
                <Info label="Bloque FitChain" value={detalle.data?.bloque_indice ?? "—"} />
              </div>
              <div className="hash-box"><small>HASH DEL ÚLTIMO PAGO</small><code>{detalle.data?.hash_transaccion || "Sin hash registrado"}</code></div>
              <h4>Resumen de progreso</h4>
              <ResumenProgreso id={seleccion} />
              <div className="modal-actions">
                <Button variant="secondary" onClick={() => setSeleccion(null)}>Cerrar</Button>
                <Button icon="card" onClick={() => setPago(true)} disabled={!online}>Registrar pago</Button>
              </div>
            </>
          )}
        </Modal>
      )}
      {pago && (
        <Modal title="Registrar pago" subtitle="Sellado SHA-256 + PoW d=3." onClose={() => { setPago(false); setSeleccion(null); }} wide>
          <PagoModal
            socioInicial={seleccion}
            onClose={() => { setPago(false); setSeleccion(null); }}
            notify={notify}
            online={online}
            onCreado={() => socios.reload()}
          />
        </Modal>
      )}
    </>
  );
}

export function Alertas({ notify, online }: ViewProps) {
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const riesgo = useApi<any[]>(ep.riesgo("?limit=2000"));
  const [gestionadas, setGestionadas] = useState<number[]>([]);
  const [pagoPara, setPagoPara] = useState<number | null>(null);

  const filas = [
    ...(vencimientos.data || []).filter((v) => num(v.dias_restantes) <= 7).map((v) => ({
      id: Number(v.id_socio), nombre: nombreSocio(v), dni: v.dni || "",
      texto: num(v.dias_restantes) < 0
        ? `Membresía vencida hace ${Math.abs(num(v.dias_restantes))} días`
        : `Membresía vence en ${num(v.dias_restantes)} días`,
      tipo: "Vencimiento", tone: num(v.dias_restantes) < 0 ? "red" as const : "amber" as const,
    })),
    ...(riesgo.data || []).filter((r) => r.nivel_riesgo === "Alto").map((r) => ({
      id: Number(r.id_socio), nombre: nombreSocio(r), dni: r.dni || "",
      texto: `Riesgo de abandono ${(num(r.prob_abandono) * 100).toFixed(0)}% · ${r.accion_seguimiento || "contactar"}`,
      tipo: "Predicción RF", tone: "red" as const,
    })),
  ];

  return (
    <>
      <PageTitle
        title="Alertas de recepción"
        subtitle="Vencimientos reales y socios con riesgo alto de abandono."
        action={<Button icon="card" onClick={() => setPagoPara(0)} disabled={!online}>Registrar pago</Button>}
      />
      <CacheNote visible={vencimientos.fromCache || riesgo.fromCache} />
      {(vencimientos.loading || riesgo.loading) ? <Loading /> : (vencimientos.error || riesgo.error) ? <ErrorBox mensaje={vencimientos.error || riesgo.error || ""} onRetry={() => { vencimientos.reload(); riesgo.reload(); }} /> : (
        <Card className="alerts-page">
          {filas.map((f, i) => (
            <div className={`task-alert ${gestionadas.includes(f.id) ? "done" : ""}`} key={`${f.id}-${i}`}>
              <span className={`task-icon ${f.tone}`}><Icon name="bell" /></span>
              <div>
                <strong>{f.nombre}</strong>
                <p>{f.dni ? `DNI ${f.dni} · ` : ""}{f.texto}</p>
                <Badge tone={f.tone}>{f.tipo}</Badge>
              </div>
              <div className="pill-row">
                <Button variant="secondary" onClick={() => setPagoPara(f.id)} disabled={!online}>Cobrar</Button>
                <Button
                  variant="ghost"
                  onClick={() => { setGestionadas([...gestionadas, f.id]); notify("Marcado como revisado en esta sesión."); }}
                  disabled={gestionadas.includes(f.id)}
                >
                  {gestionadas.includes(f.id) ? "Revisada" : "Marcar revisada"}
                </Button>
              </div>
            </div>
          ))}
          {!filas.length && <Empty title="Sin alertas" text="No hay vencimientos ni riesgos altos." />}
        </Card>
      )}
      {pagoPara !== null && (
        <Modal title="Registrar pago" subtitle="El comprobante se guarda en FitChain y Supabase." onClose={() => { setPagoPara(null); vencimientos.reload(); }} wide>
          <PagoModal
            socioInicial={pagoPara || null}
            onClose={() => { setPagoPara(null); vencimientos.reload(); }}
            notify={notify}
            online={online}
            onCreado={() => { vencimientos.reload(); riesgo.reload(); }}
          />
        </Modal>
      )}
    </>
  );
}
