import { useState } from "react";
import { api, ep } from "../lib/api";
import { cortar, fmtDateTime } from "../lib/format";
import { useApi } from "../lib/useApi";
import type { ViewProps } from "../types";
import Icon from "./Icon";
import { Badge, Button, Card, CacheNote, ErrorBox, Field, Loading } from "./ui";

/** Auditoría, explorador de bloques y verificación de comprobantes de FitChain. */
export default function FitchainPanel({ notify, online }: Pick<ViewProps, "notify" | "online">) {
  const [skip, setSkip] = useState(0);
  const [consulta, setConsulta] = useState("");
  const [verificacion, setVerificacion] = useState<any>(null);
  const [verificando, setVerificando] = useState(false);
  const [bloque, setBloque] = useState<any>(null);
  const [cargandoBloque, setCargandoBloque] = useState(false);

  const auditoria = useApi<any>(ep.auditoria);
  const bloques = useApi<any[]>(ep.bloques(skip, 10), String(skip));
  const ancla = useApi<any>(ep.ancla);

  const verificar = async () => {
    if (consulta.trim().length < 8) {
      notify("Ingresa al menos 8 caracteres del hash.");
      return;
    }
    setVerificando(true);
    try {
      const r = await api.get<any>(ep.verificar(consulta.trim()));
      setVerificacion(r);
      notify(r.encontrado ? (r.autentico ? "Comprobante auténtico." : "Comprobante con alertas de integridad.") : "Sin coincidencias.");
    } catch (e) {
      notify(e instanceof Error ? e.message : "No se pudo verificar.");
    } finally {
      setVerificando(false);
    }
  };

  const abrirBloque = async (indice: number) => {
    setCargandoBloque(true);
    try {
      setBloque(await api.get<any>(ep.bloque(indice)));
    } catch (e) {
      notify(e instanceof Error ? e.message : "No se pudo leer el bloque.");
    } finally {
      setCargandoBloque(false);
    }
  };

  const valido = Boolean(auditoria.data?.valido);

  return (
    <div className="dashboard-grid lower">
      <Card>
        <div className="card-head">
          <div><h3>Auditoría de FitChain Ledger</h3><p>Validación real de cadena, ancla y PoW</p></div>
          <Badge tone={valido ? "green" : "red"}>{valido ? "Íntegra" : "Con alertas"}</Badge>
        </div>
        <CacheNote visible={auditoria.fromCache} />
        {auditoria.loading ? <Loading /> : auditoria.error ? <ErrorBox mensaje={auditoria.error} onRetry={auditoria.reload} /> : (
          <>
            <div className="chain-strip">
              <span><Icon name="hash" size={13} /> {auditoria.data?.bloques ?? 0} bloques</span>
              <span><Icon name="card" size={13} /> {auditoria.data?.operaciones ?? 0} operaciones</span>
              <span><Icon name="shield" size={13} /> d={auditoria.data?.dificultad ?? "—"}</span>
              <span><Icon name="clock" size={13} /> {auditoria.data?.ms ?? 0} ms</span>
            </div>
            {(auditoria.data?.errores || []).slice(0, 3).map((e: string, i: number) => (
              <p className="message red" key={i}>{e}</p>
            ))}
            {ancla.data && (
              <div className="hash-box">
                <small>ANCLA ADMINISTRATIVA · índice {ancla.data.indice} · {ancla.data.sellado}</small>
                <code>{ancla.data.hash}</code>
              </div>
            )}
            <div style={{ marginTop: 16 }}>
              <Field label="Verificar comprobante por hash">
                <div className="inline-input">
                  <input value={consulta} onChange={(e) => setConsulta(e.target.value)} placeholder="0005d963… (mín. 8 caracteres)" />
                  <Button icon="search" onClick={verificar} loading={verificando} disabled={!online}>Verificar</Button>
                </div>
              </Field>
              {verificacion && (
                <div className={`message ${verificacion.autentico ? "green" : "amber"}`} style={{ marginTop: 12 }}>
                  <strong>{verificacion.encontrado ? (verificacion.autentico ? "Firma auténtica" : "Firma con alertas") : "Sin coincidencias"}</strong>
                  {verificacion.comprobante && (
                    <>
                      <div>Pago {verificacion.comprobante.id_pago} · {verificacion.comprobante.metodo} · bloque #{verificacion.bloque?.indice}</div>
                      <div className="hash-box"><small>HASH DEL PAGO</small><code>{verificacion.comprobante.hash_pago}</code></div>
                    </>
                  )}
                  {verificacion.mensaje && !verificacion.comprobante && <div>{verificacion.mensaje}</div>}
                </div>
              )}
            </div>
          </>
        )}
      </Card>

      <Card>
        <div className="card-head">
          <div><h3>Explorador de bloques</h3><p>Lotes de hasta 10 operaciones por bloque</p></div>
          <div className="pill-row">
            <Button variant="ghost" onClick={() => setSkip(Math.max(0, skip - 10))} disabled={skip === 0}>‹</Button>
            <Button variant="ghost" onClick={() => setSkip(skip + 10)} disabled={!bloques.data || bloques.data.length < 10}>›</Button>
          </div>
        </div>
        <CacheNote visible={bloques.fromCache} />
        {bloques.loading ? <Loading /> : bloques.error ? <ErrorBox mensaje={bloques.error} onRetry={bloques.reload} /> : (
          <div className="detail-list">
            {(bloques.data || []).map((b) => (
              <div key={b.indice}>
                <div><strong>#{b.indice}</strong><br /><small>{fmtDateTime(b.timestamp)} · {b.operaciones} ops · nonce {b.nonce}</small></div>
                <Button variant="ghost" onClick={() => abrirBloque(b.indice)}>{cortar(b.hash, 7)} <Icon name="arrow" size={14} /></Button>
              </div>
            ))}
            {!bloques.data?.length && <p className="muted">No hay bloques disponibles.</p>}
          </div>
        )}
        {cargandoBloque && <Loading texto="Leyendo bloque…" />}
        {bloque && (
          <div className="hash-box">
            <small>BLOQUE #{bloque.indice} · previo {cortar(bloque.hash_previo, 10)}</small>
            <code>{bloque.hash}</code>
            <code>{JSON.stringify(bloque.pagos || []).slice(0, 500)}</code>
          </div>
        )}
      </Card>
    </div>
  );
}
