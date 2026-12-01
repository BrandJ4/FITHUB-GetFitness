import { useState } from "react";
import {
  estadoPorDias, fmtDate, iniciales, money, nombreSocio, num, planLabel, rutinaLabel,
  tonoRiesgo,
} from "../../lib/format";
import { ep } from "../../lib/api";
import { useApi } from "../../lib/useApi";
import type { ViewProps } from "../../types";
import PagoModal from "../../components/PagoModal";
import Qr from "../../components/Qr";
import Icon from "../../components/Icon";
import {
  Badge, Button, CacheNote, Card, Empty, ErrorBox, Field, Info, Loading,
  Modal, PageTitle,
} from "../../components/ui";

function idDeCodigo(texto: string): number | null {
  const digitos = texto.replace(/\D/g, "");
  if (!digitos) return null;
  const n = Number(digitos);
  return n > 0 ? n : null;
}

export function Acceso({ notify, online }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const [code, setCode] = useState("");
  const [id, setId] = useState<number | null>(null);
  const detalle = useApi<any>(id ? ep.socio(id) : null, String(id));
  const [pago, setPago] = useState(false);

  const filaVenc = (vencimientos.data || []).find((v) => Number(v.id_socio) === id);
  const dias = filaVenc?.dias_restantes;
  const estado = estadoPorDias(dias);
  const autorizado = dias !== undefined && num(dias) >= 0;

  const validar = () => {
    const extraido = idDeCodigo(code);
    if (extraido === null) { notify("Ingresa un código válido (GF-#### o el ID numérico)."); return; }
    setId(extraido);
  };

  return (
    <>
      <PageTitle title="Control de acceso" subtitle="Validación de membresía con datos reales de vencimientos." />
      <div className="access-layout">
        <Card className="scanner">
          <div className="scanner-head"><span><Icon name="scan" /></span><h2>Validar código QR / carnê</h2><p>El código visual se deriva del ID del socio; la validación la hace la API.</p></div>
          <div className="scan-zone"><i /><i /><i /><i /><div className="fake-qr small"><Qr valor={id || code || "GF"} size={106} /></div><span className="scan-line" /></div>
          <div className="pill-row" style={{ justifyContent: "center" }}>
            <Button icon="scan" onClick={() => {
              const primero = socios.data?.[0];
              if (primero) { setCode(`GF-${String(primero.id_socio).padStart(4, "0")}`); setId(Number(primero.id_socio)); }
              else notify("Carga socios desde el módulo de administración primero.");
            }}>Simular escaneo</Button>
            <Button variant="secondary" icon="card" onClick={() => setPago(true)}>Registrar pago</Button>
          </div>
          <div className="divider"><span>o ingresa el código</span></div>
          <Field label="Código del socio">
            <div className="inline-input">
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Ej. GF-1024" />
              <Button onClick={validar}>Validar</Button>
            </div>
          </Field>
          <small className="test-codes">Formatos aceptados: GF-1024, 1024 o el ID del socio.</small>
        </Card>
        <Card className={`access-result ${id ? (autorizado ? "green" : "red") : ""}`}>
          {!id ? (
            <div className="select-empty"><span><Icon name="scan" /></span><h3>Esperando validación</h3><p>Escanea un código o ingresa el ID para consultar la membresía.</p></div>
          ) : detalle.loading ? <Loading /> : detalle.error ? <ErrorBox mensaje={detalle.error} onRetry={detalle.reload} /> : !detalle.data ? (
            <div className="select-empty"><span><Icon name="close" /></span><h3>Socio no encontrado</h3><p>Verifica el código e inténtalo de nuevo.</p></div>
          ) : (
            <div className="result-content">
              <div className={`result-icon ${autorizado ? (num(dias) <= 7 ? "amber" : "green") : "red"}`}>
                <Icon name={autorizado ? "check" : "close"} size={32} />
              </div>
              <Badge tone={estado.tone}>{autorizado ? "Acceso autorizado" : "Acceso no autorizado"}</Badge>
              <h2>{nombreSocio(detalle.data)}</h2>
              <span className="member-code">GF-{String(id).padStart(4, "0")}</span>
              <div className="result-info">
                <Info label="Membresía" value={planLabel(detalle.data.plan_meses)} />
                <Info label="Vencimiento" value={fmtDate(filaVenc?.fecha_vencimiento)} />
                <Info label="Días" value={dias ?? "Sin pago"} />
              </div>
              <p className={`message ${estado.tone}`}>
                {autorizado
                  ? `Membresía ${estado.label.toLowerCase()}. ${num(dias) <= 7 ? "Recuerda renovar pronto." : "Puede ingresar."}`
                  : "Deriva al socio a recepción para renovar su plan."}
              </p>
              <div className="pill-row" style={{ justifyContent: "center" }}>
                <Button variant="secondary" onClick={() => { setId(null); setCode(""); }}>Nueva validación</Button>
                <Button icon="card" onClick={() => setPago(true)} disabled={!online}>Registrar pago</Button>
              </div>
            </div>
          )}
        </Card>
      </div>
      <Card>
        <div className="card-head"><div><h3>Estado de vencimientos</h3><p>GET /vistas/vencimientos</p></div><Badge tone="green">{(vencimientos.data || []).length} socios</Badge></div>
        <CacheNote visible={vencimientos.fromCache} />
        {vencimientos.loading ? <Loading /> : vencimientos.error ? <ErrorBox mensaje={vencimientos.error} onRetry={vencimientos.reload} /> : (
          <div className="detail-list">
            {(vencimientos.data || []).slice(0, 8).map((v) => (
              <div key={v.id_socio}>
                <span>Socio #{v.id_socio} · {fmtDate(v.fecha_vencimiento)}</span>
                <strong style={{ color: num(v.dias_restantes) < 0 ? "#df5656" : "#047857" }}>{num(v.dias_restantes)} días</strong>
              </div>
            ))}
            {!vencimientos.data?.length && <p className="muted">Sin pagos registrados.</p>}
          </div>
        )}
        <p className="privacy" style={{ textAlign: "left", marginTop: 12 }}>El backend no expone un endpoint de registro de asistencia; esta pantalla valida la vigencia de la membresía.</p>
      </Card>
      {pago && <Modal title="Registrar pago" subtitle="Comprobante sellado en FitChain." onClose={() => { setPago(false); vencimientos.reload(); }} wide>
        <PagoModal onClose={() => { setPago(false); vencimientos.reload(); }} notify={notify} online={online} onCreado={() => vencimientos.reload()} />
      </Modal>}
    </>
  );
}

export function Consulta({ notify, online }: ViewProps) {
  const socios = useApi<any[]>(ep.socios("?limit=500"));
  const ultimos = useApi<any[]>(ep.ultimoPago(500));
  const [query, setQuery] = useState("");
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const detalle = useApi<any>(seleccion ? ep.socio(seleccion) : null, String(seleccion));
  const [pago, setPago] = useState(false);

  const lista = (socios.data || []).filter((s) => `${s.id_socio} ${s.nombre || ""} ${s.dni || ""} ${s.nivel_riesgo || ""} ${s.rutina_recomendada || ""}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <>
      <PageTitle title="Consulta rápida" subtitle="Busca por ID de socio, nivel de riesgo o rutina recomendada." />
      <div className="hero-search"><Icon name="search" /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar socio…" /></div>
      <CacheNote visible={socios.fromCache} />
      {socios.loading ? <Loading /> : socios.error ? <ErrorBox mensaje={socios.error} onRetry={socios.reload} /> : (
        <div className="lookup-grid">
          {lista.slice(0, 12).map((s) => {
            const pagoSocio = (ultimos.data || []).find((u) => Number(u.id_socio) === Number(s.id_socio));
            return (
              <Card className="lookup-card" key={s.id_socio}>
                <div className="lookup-head">
                  <span className="avatar large">{iniciales(nombreSocio(s))}</span>
                  <div><h3>{nombreSocio(s)}</h3><p>ID {s.id_socio} ? DNI {s.dni || "?"} ? {planLabel(s.plan_meses)}</p></div>
                  <Badge tone={tonoRiesgo(s.nivel_riesgo)}>{s.nivel_riesgo || "Sin riesgo"}</Badge>
                </div>
                <div className="detail-grid">
                  <Info label="Visitas/semana" value={s.visitas_semana ?? "—"} />
                  <Info label="Último pago" value={pagoSocio ? money(pagoSocio.monto) : "—"} />
                  <Info label="Vencimiento" value={fmtDate(pagoSocio?.fecha_vencimiento)} />
                  <Info label="Rutina" value={rutinaLabel(s.rutina_recomendada)} />
                </div>
                <div className="pill-row">
                  <Button variant="secondary" onClick={() => setSeleccion(Number(s.id_socio))}>Ver ficha</Button>
                  <Button icon="card" onClick={() => setPago(true)} disabled={!online}>Pago</Button>
                </div>
              </Card>
            );
          })}
          {!lista.length && <Card><Empty title="Sin resultados" text={`No encontramos coincidencias para “${query}”.`} /></Card>}
        </div>
      )}
      {seleccion && (
        <Modal title={nombreSocio(detalle.data) || `Socio #${seleccion}`} subtitle="Detalle real GET /socios/{id}" onClose={() => setSeleccion(null)}>
          {detalle.loading ? <Loading /> : detalle.error ? <ErrorBox mensaje={detalle.error} onRetry={detalle.reload} /> : (
            <>
              <div className="detail-list">
                <div><span>Edad</span><strong>{detalle.data?.edad ?? "—"}</strong></div>
                <div><span>Antigüedad</span><strong>{detalle.data?.meses_antiguedad ?? "—"} meses</strong></div>
                <div><span>Prob. abandono</span><strong>{detalle.data?.prob_abandono != null ? `${(num(detalle.data.prob_abandono) * 100).toFixed(1)}%` : "—"}</strong></div>
                <div><span>Acción sugerida</span><strong>{detalle.data?.accion_seguimiento || "—"}</strong></div>
                <div><span>Bloque FitChain</span><strong>{detalle.data?.bloque_indice ?? "—"}</strong></div>
                <div><span>Hash</span><strong>{detalle.data?.hash_transaccion ? `${String(detalle.data.hash_transaccion).slice(0, 12)}…` : "—"}</strong></div>
              </div>
              <div className="modal-actions"><Button onClick={() => setSeleccion(null)}>Cerrar</Button></div>
            </>
          )}
        </Modal>
      )}
      {pago && <Modal title="Registrar pago" subtitle="Sellado SHA-256 + PoW d=3." onClose={() => { setPago(false); ultimos.reload(); }} wide>
        <PagoModal onClose={() => { setPago(false); ultimos.reload(); }} notify={notify} online={online} onCreado={() => ultimos.reload()} />
      </Modal>}
    </>
  );
}

export function Alertas({ notify, online }: ViewProps) {
  const vencimientos = useApi<any[]>(ep.vencimientos("limit=500"));
  const riesgo = useApi<any[]>(ep.riesgo("?limit=500"));
  const [gestionadas, setGestionadas] = useState<number[]>([]);
  const [pago, setPago] = useState(false);

  const filas = [
    ...(vencimientos.data || []).filter((v) => num(v.dias_restantes) <= 7).map((v) => ({
      id: Number(v.id_socio), nombre: nombreSocio(v), texto: num(v.dias_restantes) < 0
        ? `Membresía vencida hace ${Math.abs(num(v.dias_restantes))} días`
        : `Membresía vence en ${num(v.dias_restantes)} días`,
      tipo: "Vencimiento", tone: num(v.dias_restantes) < 0 ? "red" as const : "amber" as const,
    })),
    ...(riesgo.data || []).filter((r) => r.nivel_riesgo === "Alto").map((r) => ({
      id: Number(r.id_socio), nombre: nombreSocio(r), texto: `Riesgo de abandono ${(num(r.prob_abandono) * 100).toFixed(0)}% · ${r.accion_seguimiento || "contactar"}`,
      tipo: "Predicción RF", tone: "red" as const,
    })),
  ];

  return (
    <>
      <PageTitle title="Alertas de recepción" subtitle="Vencimientos reales y socios con riesgo alto de abandono." action={<Button icon="card" onClick={() => setPago(true)} disabled={!online}>Registrar pago</Button>} />
      <CacheNote visible={vencimientos.fromCache || riesgo.fromCache} />
      {(vencimientos.loading || riesgo.loading) ? <Loading /> : (vencimientos.error || riesgo.error) ? <ErrorBox mensaje={vencimientos.error || riesgo.error || ""} onRetry={() => { vencimientos.reload(); riesgo.reload(); }} /> : (
        <Card className="alerts-page">
          {filas.map((f, i) => (
            <div className={`task-alert ${gestionadas.includes(f.id) ? "done" : ""}`} key={`${f.id}-${i}`}>
              <span className={`task-icon ${f.tone}`}><Icon name="bell" /></span>
              <div><strong>{f.nombre}</strong><p>{f.texto}</p><Badge tone={f.tone}>{f.tipo}</Badge></div>
              <Button variant="secondary" onClick={() => { setGestionadas([...gestionadas, f.id]); notify("Marcado como revisado en esta sesión (no se persiste)."); }} disabled={gestionadas.includes(f.id)}>
                {gestionadas.includes(f.id) ? "Revisada" : "Marcar revisada"}
              </Button>
            </div>
          ))}
          {!filas.length && <Empty title="Sin alertas" text="No hay vencimientos ni riesgos altos." />}
        </Card>
      )}
      {pago && <Modal title="Registrar pago" subtitle="El comprobante se guarda en FitChain y Supabase." onClose={() => { setPago(false); vencimientos.reload(); }} wide>
        <PagoModal onClose={() => { setPago(false); vencimientos.reload(); }} notify={notify} online={online} onCreado={() => vencimientos.reload()} />
      </Modal>}
    </>
  );
}
