import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ApiError, api, ep } from "../lib/api";
import {
  hoyISO, METODOS, PRECIOS_PLAN, estadoPagoLabel, estadoPagoTone,
  etiquetaPersona, fmtDate, money, nombreSocio, num, planLabel, sumarDias,
  sumarMeses,
} from "../lib/format";
import { useApi } from "../lib/useApi";
import type { ViewProps } from "../types";
import Icon from "./Icon";
import { Badge, Button, CopyButton, Field, Loading } from "./ui";

/** Registro de pago real: FitChain se sella en el backend ANTES de escribir en Supabase. */
export default function PagoModal({ onClose, notify, online, onCreado, socioInicial }: {
  onClose: () => void;
  notify: ViewProps["notify"];
  online: boolean;
  onCreado?: () => void;
  /** Socio preseleccionado al abrir el cobro desde una ficha. */
  socioInicial?: number | null;
}) {
  const socios = useApi<any[]>(ep.socios("?limit=1000"));
  const pendientes = useApi<any[]>(ep.pagos("?estado_pago=pendiente&limit=300"));
  const [idSocio, setIdSocio] = useState(() => (socioInicial ? String(socioInicial) : ""));
  const [buscar, setBuscar] = useState("");
  const [plan, setPlan] = useState("3");
  const [metodo, setMetodo] = useState(METODOS[0]);
  const [fechaPago, setFechaPago] = useState(hoyISO());
  const [fechaVencimiento, setFechaVencimiento] = useState(() => sumarMeses(hoyISO(), 3));
  const [monto, setMonto] = useState("");
  const [plazo, setPlazo] = useState(sumarDias(hoyISO(), 7));
  const [modo, setModo] = useState<"membresia" | "abono">("membresia");
  const [padreId, setPadreId] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<any>(null);
  const [problema, setProblema] = useState<any>(null);

  const precio = PRECIOS_PLAN[Number(plan)] || 0;
  const abonado = monto.trim() === "" ? precio : num(monto);
  const saldoCalculado = modo === "membresia" ? Math.max(0, Math.round((precio - abonado) * 100) / 100) : 0;
  const parcial = modo === "membresia" && saldoCalculado > 0.009;

  const sociosFiltrados = useMemo(() => {
    const lista = socios.data || [];
    const q = buscar.trim().toLowerCase();
    const visibles = !q
      ? lista.slice(0, 60)
      : lista
          .filter((s) => `${s.id_socio} ${s.nombre || ""} ${s.dni || ""}`.toLowerCase().includes(q))
          .slice(0, 60);
    // El socio ya elegido debe seguir visible aunque no coincida con la búsqueda.
    const elegido = lista.find((s) => String(s.id_socio) === String(idSocio));
    return elegido && !visibles.some((s) => s.id_socio === elegido.id_socio)
      ? [elegido, ...visibles]
      : visibles;
  }, [socios.data, buscar, idSocio]);

  const pendientesSocio = (pendientes.data || []).filter(
    (p) => String(p.id_socio) === String(idSocio),
  );
  const padre = pendientesSocio.find((p) => String(p.id_pago) === String(padreId)) || null;

  useEffect(() => {
    if (socios?.data?.length && !idSocio) setIdSocio(String(socios.data[0].id_socio));
  }, [socios, idSocio]);

  useEffect(() => {
    if (!pendientesSocio.length) {
      setModo("membresia");
      setPadreId("");
      return;
    }
    setPadreId((actual) => actual || String(pendientesSocio[0].id_pago));
  }, [idSocio, pendientes.data]);

  const socioElegido = (socios.data || []).find((s) => String(s.id_socio) === String(idSocio)) || null;

  const cambiarPlan = (valor: string) => {
    setPlan(valor);
    setFechaVencimiento(sumarMeses(fechaPago || hoyISO(), Number(valor)));
    setMonto("");
  };

  const cambiarFechaPago = (valor: string) => {
    setFechaPago(valor);
    setFechaVencimiento(sumarMeses(valor || hoyISO(), Number(plan)));
    setPlazo(sumarDias(valor || hoyISO(), 7));
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!online) {
      notify("Sin conexión: no se puede sellar un pago ahora.");
      return;
    }
    setEnviando(true);
    setProblema(null);
    try {
      const cuerpo: Record<string, unknown> = {
        id_socio: Number(idSocio),
        metodo,
        fecha_pago: fechaPago,
      };
      if (modo === "abono" && padre) {
        cuerpo.plan_meses = Number(padre.plan_meses);
        cuerpo.id_pago_padre = Number(padre.id_pago);
        cuerpo.monto = monto.trim() ? Number(monto) : num(padre.saldo);
      } else {
        cuerpo.plan_meses = Number(plan);
        cuerpo.fecha_vencimiento = fechaVencimiento;
        if (monto.trim()) cuerpo.monto = Number(monto);
        if (parcial) cuerpo.fecha_limite_pago = plazo;
      }
      const respuesta = await api.post<any>(ep.crearPago, cuerpo);
      setResultado(respuesta);
      notify(respuesta.mensaje || "Pago registrado en FitChain y Supabase.");
      onCreado?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 500 && typeof err.detail === "object") {
        setProblema(err.detail);
        notify("El pago quedó en FitChain; revisa el comprobante de recuperación.");
      } else {
        setProblema({ mensaje: err instanceof Error ? err.message : "No se pudo registrar el pago." });
      }
    } finally {
      setEnviando(false);
    }
  };

  if (resultado) {
    const c = resultado.comprobante || {};
    const b = resultado.bloque || {};
    return (
      <div>
        <div className="confirm-box"><Icon name="shield" /><div><strong>Pago autenticado</strong><span>FitChain SHA-256 + PoW d=3 · {planLabel(resultado.comprobante?.plan_meses || plan)}</span></div></div>
        <div className="result-title">Comprobante {c.id_pago || resultado.id_pago_blockchain}</div>
        <div className="detail-list">
          <div><span>Socio</span><strong>{nombreSocio(socioElegido) || `#${c.id_socio}`}</strong></div>
          <div><span>Monto del plan</span><strong>{money(resultado.monto_plan ?? c.monto_plan)}</strong></div>
          <div><span>Monto cobrado</span><strong>{money(resultado.monto_pagado ?? c.monto)}</strong></div>
          <div><span>Saldo pendiente</span><strong>{money(resultado.saldo ?? 0)}</strong></div>
          <div><span>Estado</span><strong><Badge tone={estadoPagoTone(resultado.estado_pago)}>{estadoPagoLabel(resultado.estado_pago)}</Badge></strong></div>
          {resultado.fecha_limite_pago && <div><span>Plazo para completar</span><strong>{fmtDate(resultado.fecha_limite_pago)}</strong></div>}
          <div><span>Método</span><strong>{c.metodo}</strong></div>
          <div><span>Vencimiento del plan</span><strong>{fmtDate(resultado.fecha_vencimiento || c.fecha_vencimiento)}</strong></div>
          <div><span>Bloque / nonce</span><strong>#{b.indice ?? c.bloque_indice} · {b.nonce ?? "—"}</strong></div>
        </div>
        <div className="hash-box">
          <small>HASH DE LA TRANSACCIÓN (SHA-256)</small>
          <code>{resultado.hash_transaccion || c.hash_pago}</code>
        </div>
        <div className="hash-box">
          <small>HASH DEL BLOQUE / ANCLA</small>
          <code>{b.hash || "—"}</code>
          <code>{resultado.ancla?.hash || "—"}</code>
        </div>
        {num(resultado.saldo) > 0 && (
          <div className="message amber" style={{ marginTop: 14 }}>
            Membresía <strong>pendiente</strong>: faltan {money(resultado.saldo)}. Si no se completa antes del{" "}
            {fmtDate(resultado.fecha_limite_pago)}, el plan se anula automáticamente.
          </div>
        )}
        <div className="modal-actions">
          <CopyButton texto={String(resultado.hash_transaccion || c.hash_pago || "")} onDone={notify} />
          <Button onClick={onClose}>Cerrar</Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={enviar}>
      <Field label="Buscar socio" hint="Escribe nombre, DNI o ID para filtrar la lista.">
        <div className="searchbox" style={{ width: "100%", minWidth: 0 }}>
          <Icon name="search" size={17} />
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Ej. Ana, 40123456 o 12" />
        </div>
      </Field>
      <div className="form-grid" style={{ marginTop: 15 }}>
        <Field label="Socio">
          {socios.loading ? <Loading texto="Cargando socios…" /> : socios.error ? (
            <select value={idSocio} onChange={(e) => setIdSocio(e.target.value)} required>
              <option value="">Sin socios disponibles</option>
            </select>
          ) : (
            <select value={idSocio} onChange={(e) => setIdSocio(e.target.value)} required>
              {sociosFiltrados.map((s: any) => (
                <option key={s.id_socio} value={s.id_socio}>{etiquetaPersona(s)}</option>
              ))}
              {!sociosFiltrados.length && <option value="">Sin coincidencias</option>}
            </select>
          )}
        </Field>
        <Field label="Método de pago">
          <select value={metodo} onChange={(e) => setMetodo(e.target.value)}>
            {METODOS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
      </div>

      {pendientesSocio.length > 0 && (
        <div className="message amber">
          <strong>Este socio tiene saldo pendiente.</strong> Puedes cobrar el saldo o registrar una nueva membresía (el backend lo bloqueará si aún hay deuda vigente).
        </div>
      )}

      <div className="pill-row" style={{ marginBottom: 15 }}>
        <button type="button" className={modo === "membresia" ? "active" : ""} onClick={() => { setModo("membresia"); setMonto(""); }}>
          Nueva membresía
        </button>
        <button
          type="button"
          className={modo === "abono" ? "active" : ""}
          onClick={() => { setModo("abono"); setMonto(padre ? String(padre.saldo) : ""); }}
          disabled={!pendientesSocio.length}
        >
          Cobrar saldo pendiente
        </button>
      </div>

      {modo === "abono" ? (
        <div className="form-grid">
          <Field label="Membresía con saldo">
            <select value={padreId} onChange={(e) => setPadreId(e.target.value)} required>
              {pendientesSocio.map((p) => (
                <option key={p.id_pago} value={p.id_pago}>
                  Pago {p.id_pago} · {planLabel(p.plan_meses)} · saldo {money(p.saldo)} · vence {fmtDate(p.fecha_limite_pago)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Monto del abono" hint={padre ? `Saldo actual: ${money(padre.saldo)}` : undefined}>
            <input type="number" step="0.01" min="0.01" max={padre ? num(padre.saldo) : undefined} value={monto} onChange={(e) => setMonto(e.target.value)} placeholder={padre ? String(num(padre.saldo)) : ""} required />
          </Field>
          <Field label="Fecha de pago">
            <input type="date" value={fechaPago} onChange={(e) => cambiarFechaPago(e.target.value)} onBlur={() => { if (!fechaPago) cambiarFechaPago(hoyISO()); }} required />
          </Field>
        </div>
      ) : (
        <>
          <div className="form-grid">
            <Field label="Plan" hint={`Precio automático del backend: ${money(precio)}`}>
              <select value={plan} onChange={(e) => cambiarPlan(e.target.value)}>
                {[1, 3, 6].map((m) => (
                  <option key={m} value={m}>{planLabel(m)} · {money(PRECIOS_PLAN[m])}</option>
                ))}
              </select>
            </Field>
            <Field label="Monto cobrado" hint="Déjalo vacío para cobrar el plan completo; si es menor queda un saldo pendiente.">
              <input type="number" step="0.01" min="0.01" max={precio} value={monto} onChange={(e) => setMonto(e.target.value)} placeholder={String(precio)} />
            </Field>
            <Field label="Fecha de pago">
              <input type="date" value={fechaPago} onChange={(e) => cambiarFechaPago(e.target.value)} onBlur={() => { if (!fechaPago) cambiarFechaPago(hoyISO()); }} required />
            </Field>
            <Field label="Vencimiento del plan" hint="Se calcula automáticamente según el plan.">
              <input type="date" value={fechaVencimiento} onChange={(e) => setFechaVencimiento(e.target.value)} required />
            </Field>
          </div>
          {parcial && (
            <div className="confirm-box" style={{ background: "#fff5df", color: "#7a5a10" }}>
              <Icon name="clock" />
              <div>
                <strong>Pago parcial: saldo de {money(saldoCalculado)}</strong>
                <span>El plan quedará pendiente hasta la fecha límite. Después de esa fecha se anula automáticamente.</span>
              </div>
            </div>
          )}
          {parcial && (
            <Field label="Fecha límite para completar el pago">
              <input type="date" value={plazo} min={fechaPago} onChange={(e) => setPlazo(e.target.value)} required />
            </Field>
          )}
        </>
      )}

      <div className="confirm-box">
        <Icon name="shield" />
        <div>
          <strong>Se sellará en FitChain antes de guardar en Supabase</strong>
          <span>Hash SHA-256, lote de 10 operaciones, PoW d=3 y ancla administrativa. No se procesa un cobro real.</span>
        </div>
      </div>
      {problema && (
        <div className="message red" style={{ marginTop: 14 }}>
          <strong>{problema.mensaje || "Error al registrar"}</strong>
          {problema.id_pago_blockchain && <div>ID blockchain: {problema.id_pago_blockchain}</div>}
          {problema.hash_transaccion && <div className="hash-box"><small>HASH PARA RECUPERACIÓN</small><code>{problema.hash_transaccion}</code></div>}
          {problema.accion && <div style={{ marginTop: 8 }}>{problema.accion}</div>}
        </div>
      )}
      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" icon="shield" loading={enviando} disabled={!online || !idSocio}>
          {modo === "abono" ? "Cobrar saldo y sellar" : parcial ? "Registrar pago parcial" : "Confirmar y sellar"}
        </Button>
      </div>
      {!online && <p className="privacy">Sin conexión: el registro de pagos requiere la API.</p>}
      <div className="pill-row" style={{ marginTop: 12 }}><Badge tone="violet">FitChain Ledger</Badge><Badge tone="blue">POST /pagos</Badge></div>
    </form>
  );
}
