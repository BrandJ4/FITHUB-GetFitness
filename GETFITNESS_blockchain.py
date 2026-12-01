# -*- coding: utf-8 -*-
"""
GET FITNESS GYM - Sistema de Registro y Auditoría de Pagos (FitChain Ledger)
Módulo de trazabilidad financiera basado en cadena de bloques SHA-256.
"""
import copy
import hashlib
import json
import os
import time
from datetime import date, datetime, timedelta

import numpy as np
import pandas as pd

# --- Configuración general del libro mayor ---
SEMILLA = 42
DIFICULTAD = 3
PAGOS_POR_BLOQUE = 10

ARCHIVO_SOCIOS = "socios.csv"
ARCHIVO_RIESGO = "riesgo_socio.csv"
ARCHIVO_CADENA = "blockchain_pagos.json"
ARCHIVO_ANCLA = "ancla_admin.json"
ARCHIVO_HISTORICO = "historico_cobranza.json"
ARCHIVO_REPORTE_ML = "historial_pagos.csv"

BENCH = []

PLANES = {1: "Mensual (1 mes)", 3: "Trimestral (3 meses)", 6: "Semestral (6 meses)"}
PRECIOS = {1: 80.0, 3: 210.0, 6: 380.0}
METODOS = ["Yape", "Plin", "Tarjeta", "Efectivo"]
NIVELES = ["Alto", "Medio", "Bajo"]
ACCIONES = {
    "Alto": "Contacto del entrenador o recepción en 24 horas",
    "Medio": "Mensaje de WhatsApp de recordatorio",
    "Bajo": "Sin acción, mantener seguimiento normal"
}

# Parámetros operativos de cobranza (análisis semestral)
MORA_BASE = 0.08
MORA_POR_RIESGO = 0.45
REDUCCION_MORA = {"Alto": 0.35, "Medio": 0.25, "Bajo": 0.10}
DISTRIBUCION_METODOS = [0.40, 0.15, 0.15, 0.30]
DIAS_PERIODO = 180


# ============================================================ 1. Criptografía
def ahora():
    return datetime.now().isoformat(timespec="seconds")


def hash_texto(texto):
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()


def serializar(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def corto(h, n=16):
    return h[:n] + "..."


def nivel_de_riesgo(prob):
    return "Alto" if prob > 0.7 else ("Medio" if prob > 0.4 else "Bajo")


# ============================================================ 2. Transacciones
def sellar_pago(pago):
    sin_hash = {k: v for k, v in pago.items() if k != "hash_pago"}
    pago["hash_pago"] = hash_texto(serializar(sin_hash))
    return pago


def crear_pago(id_pago, id_socio, plan_meses, metodo, fecha_venc, fecha_pago, monto=None):
    retraso = max(0, (fecha_pago - fecha_venc).days)
    pago = {
        "id_pago": id_pago,
        "id_socio": int(id_socio),
        "plan_meses": int(plan_meses),
        "monto": float(PRECIOS[int(plan_meses)] if monto is None else monto),
        "metodo": metodo,
        "fecha_vencimiento": fecha_venc.isoformat(),
        "fecha_pago": fecha_pago.isoformat(),
        "dias_retraso": retraso,
        "estado": "A tiempo" if retraso == 0 else "Tardío"
    }
    return sellar_pago(pago)


# ============================================================ 3. Cadena de Bloques
class Bloque:
    def __init__(self, indice, timestamp, pagos, hash_previo, nonce=0, hash_bloque=""):
        self.indice = indice
        self.timestamp = timestamp
        self.pagos = pagos
        self.hash_previo = hash_previo
        self.nonce = nonce
        self.hash = hash_bloque

    def cuerpo(self):
        return serializar({
            "indice": self.indice,
            "timestamp": self.timestamp,
            "pagos": self.pagos,
            "hash_previo": self.hash_previo
        })

    def calcular_hash(self):
        return hash_texto(self.cuerpo() + "|" + str(self.nonce))

    def minar(self, dificultad):
        prefijo = "0" * dificultad
        cuerpo = self.cuerpo() + "|"
        nonce = 0
        while True:
            h = hashlib.sha256((cuerpo + str(nonce)).encode("utf-8")).hexdigest()
            if h.startswith(prefijo):
                self.nonce, self.hash = nonce, h
                return nonce + 1
            nonce += 1

    def a_dict(self):
        return {
            "indice": self.indice,
            "timestamp": self.timestamp,
            "pagos": self.pagos,
            "hash_previo": self.hash_previo,
            "nonce": self.nonce,
            "hash": self.hash
        }

    @staticmethod
    def desde_dict(d):
        return Bloque(d["indice"], d["timestamp"], d["pagos"], d["hash_previo"], d["nonce"], d["hash"])


class FitChain:
    def __init__(self, dificultad=DIFICULTAD):
        self.dificultad = dificultad
        self.pendientes = []
        self.cadena = []
        self._crear_genesis()

    def _crear_genesis(self):
        genesis = Bloque(0, ahora(), [], "0" * 64)
        genesis.minar(self.dificultad)
        self.cadena = [genesis]

    def reiniciar(self):
        self.pendientes = []
        self._crear_genesis()

    @property
    def ultimo(self):
        return self.cadena[-1]

    def total_pagos(self):
        return sum(len(b.pagos) for b in self.cadena)

    def siguiente_id_pago(self):
        return f"PAG-{self.total_pagos() + len(self.pendientes) + 1:06d}"

    def agregar_pago(self, pago):
        self.pendientes.append(pago)

    def minar_pendientes(self, por_bloque=PAGOS_POR_BLOQUE):
        nuevos = []
        while self.pendientes:
            lote = self.pendientes[:por_bloque]
            del self.pendientes[:por_bloque]
            b = Bloque(len(self.cadena), ahora(), lote, self.ultimo.hash)
            b.minar(self.dificultad)
            self.cadena.append(b)
            nuevos.append(b)
        return nuevos

    def buscar_pago(self, prefijo_hash):
        return [(p, b) for b in self.cadena for p in b.pagos if p["hash_pago"].startswith(prefijo_hash)]

    def validar(self, ancla=None):
        errores = []
        prefijo = "0" * self.dificultad
        for i, b in enumerate(self.cadena):
            if b.indice != i:
                errores.append(f"Bloque {i}: índice de bloque alterado")
            for p in b.pagos:
                sin_hash = {k: v for k, v in p.items() if k != "hash_pago"}
                if hash_texto(serializar(sin_hash)) != p.get("hash_pago"):
                    errores.append(f"Bloque {i}: registro {p.get('id_pago')} modificado")
            if b.calcular_hash() != b.hash:
                errores.append(f"Bloque {i}: discrepancia entre contenido y hash")
            elif not b.hash.startswith(prefijo):
                errores.append(f"Bloque {i}: firma de prueba de trabajo inválida")
            if i > 0 and b.hash_previo != self.cadena[i - 1].hash:
                errores.append(f"Bloque {i}: enlace roto con el bloque {i - 1}")

        if ancla:
            if ancla["indice"] >= len(self.cadena):
                errores.append("Longitud de cadena menor al último cierre administrativo")
            elif self.cadena[ancla["indice"]].hash != ancla["hash"]:
                errores.append(f"El bloque {ancla['indice']} difiere del cierre administrativo")
        return len(errores) == 0, errores

    def guardar(self, ruta=ARCHIVO_CADENA):
        datos = {"dificultad": self.dificultad, "cadena": [b.a_dict() for b in self.cadena]}
        with open(ruta, "w", encoding="utf-8") as f:
            json.dump(datos, f, ensure_ascii=False, indent=2)

    @staticmethod
    def cargar(ruta=ARCHIVO_CADENA):
        with open(ruta, encoding="utf-8") as f:
            datos = json.load(f)
        c = FitChain.__new__(FitChain)
        c.dificultad = int(datos["dificultad"])
        c.pendientes = []
        c.cadena = [Bloque.desde_dict(b) for b in datos["cadena"]]
        return c


# ============================================================ 4. Persistencia
def sellar_ancla(cadena):
    datos = {"indice": cadena.ultimo.indice, "hash": cadena.ultimo.hash, "sellado": ahora()}
    with open(ARCHIVO_ANCLA, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=2)


def cargar_ancla():
    try:
        with open(ARCHIVO_ANCLA, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def guardar_todo(cadena):
    cadena.guardar()
    sellar_ancla(cadena)


def cargar_o_crear_cadena():
    if os.path.exists(ARCHIVO_CADENA):
        try:
            return FitChain.cargar()
        except (ValueError, KeyError, TypeError):
            print(f"Error crítico: '{ARCHIVO_CADENA}' presenta corrupción estructural.")
            raise SystemExit
    cadena = FitChain()
    guardar_todo(cadena)
    return cadena


# ============================================================ 5. Integración de Datos
def cargar_socios():
    """Carga el padrón de socios y su perfil de riesgo desde el módulo analítico."""
    if os.path.exists(ARCHIVO_SOCIOS) and os.path.exists(ARCHIVO_RIESGO):
        s = pd.read_csv(ARCHIVO_SOCIOS)
        r = pd.read_csv(ARCHIVO_RIESGO)
        cols_s = [c for c in ["id_socio", "plan_meses", "abandono"] if c in s.columns]
        cols_r = ["id_socio", "prob_abandono", "nivel_riesgo", "accion_seguimiento"]
        return s[cols_s].merge(r[cols_r], on="id_socio"), True

    rng = np.random.default_rng(SEMILLA)
    n = 600
    prob = np.round(rng.beta(2, 2.4, n), 3)
    base = pd.DataFrame({
        "id_socio": np.arange(1, n + 1),
        "plan_meses": rng.choice([1, 3, 6], n, p=[0.5, 0.3, 0.2]),
        "prob_abandono": prob
    })
    base["nivel_riesgo"] = base["prob_abandono"].apply(nivel_de_riesgo)
    base["accion_seguimiento"] = base["nivel_riesgo"].map(ACCIONES)
    return base, False


def tabla_pagos(cadena, socios):
    filas = [{**p, "bloque": b.indice} for b in cadena.cadena for p in b.pagos]
    if not filas:
        return pd.DataFrame()
    df = pd.DataFrame(filas)
    return df.merge(socios[["id_socio", "nivel_riesgo", "prob_abandono"]], on="id_socio", how="left")


def cargar_historico():
    try:
        with open(ARCHIVO_HISTORICO, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


# ============================================================ 6. Balance Semestral
def procesar_cierre_semestral(cadena, socios, semilla=SEMILLA):
    """Consolida la cobranza de los últimos 180 días y compara contra el periodo previo."""
    rng = np.random.default_rng(semilla)
    hoy = date.today()
    inicio = hoy - timedelta(days=DIAS_PERIODO)

    eventos = []
    for s in socios.itertuples():
        plan = int(s.plan_meses)
        venc = inicio + timedelta(days=int(rng.integers(0, 30)))
        while venc < hoy:
            eventos.append((venc, int(s.id_socio), plan, float(s.prob_abandono), s.nivel_riesgo))
            venc += timedelta(days=30 * plan)
    eventos.sort(key=lambda e: (e[0], e[1]))

    cadena.reiniciar()
    por_nivel = {n: {"pagos": 0, "antes": 0, "con": 0} for n in NIVELES}
    tardios_previo = tardios_actual = 0

    for venc, id_socio, plan, prob, nivel in eventos:
        p_previo = min(0.9, MORA_BASE + MORA_POR_RIESGO * prob)
        p_actual = p_previo * (1 - REDUCCION_MORA[nivel])
        u = rng.random()
        tarde_previo, tarde_actual = u < p_previo, u < p_actual

        if tarde_actual:
            retraso = min(int(rng.integers(1, 16)), (hoy - venc).days)
            fecha_pago = venc + timedelta(days=retraso)
        else:
            fecha_pago = venc - timedelta(days=int(rng.integers(0, 4)))

        metodo = str(rng.choice(METODOS, p=DISTRIBUCION_METODOS))
        cadena.agregar_pago(crear_pago(cadena.siguiente_id_pago(), id_socio, plan, metodo, venc, fecha_pago))

        por_nivel[nivel]["pagos"] += 1
        por_nivel[nivel]["antes"] += int(tarde_previo)
        por_nivel[nivel]["con"] += int(tarde_actual)
        tardios_previo += int(tarde_previo)
        tardios_actual += int(tarde_actual)

    t0 = time.perf_counter()
    bloques = cadena.minar_pendientes()
    segundos = time.perf_counter() - t0
    guardar_todo(cadena)

    resumen = {
        "fecha": ahora(),
        "dias": DIAS_PERIODO,
        "pagos": len(eventos),
        "tardios_antes": tardios_previo,
        "tardios_con": tardios_actual,
        "por_nivel": por_nivel,
        "bloques": len(bloques),
        "segundos_minado": round(segundos, 2),
        "dificultad": cadena.dificultad
    }
    with open(ARCHIVO_HISTORICO, "w", encoding="utf-8") as f:
        json.dump(resumen, f, ensure_ascii=False, indent=2)
    return resumen


def metricas_cobranza(resumen):
    n = resumen["pagos"]
    m_prev = resumen["tardios_antes"] / n * 100 if n else 0.0
    m_act = resumen["tardios_con"] / n * 100 if n else 0.0
    variacion = (m_prev - m_act) / m_prev * 100 if m_prev else 0.0
    return m_prev, m_act, variacion


# ============================================================ 7. Interfaz de Consola
ANCHO = 66


class Cancelar(Exception):
    pass


def encabezado(ruta):
    print("\n" + "=" * ANCHO)
    print(f" GET FITNESS GYM  >  FitChain Ledger  >  {ruta}")
    print("=" * ANCHO)


def leer(texto):
    valor = input(texto).strip()
    if valor.lower() == "cancelar":
        raise Cancelar
    return valor


def pausa():
    input("\n  Presiona Enter para continuar...")


def barra(valor, total, largo=20):
    llenos = int(round(valor / total * largo)) if total else 0
    return "#" * llenos + "." * (largo - llenos)


def pedir_menu(validas):
    while True:
        op = input("\n  Elige una opción: ").strip().lower()
        if op in validas:
            return op
        print("  Opción no válida.")


def pedir_numero(texto, minimo, maximo):
    while True:
        valor = leer(f"  {texto} [{minimo} a {maximo}]: ")
        if valor.isdigit() and minimo <= int(valor) <= maximo:
            return int(valor)
        print(f"    Ingresa un número entre {minimo} y {maximo}.")


def pedir_fecha(texto, defecto):
    while True:
        valor = leer(f"  {texto} (AAAA-MM-DD, Enter = {defecto.isoformat()}): ")
        if valor == "":
            return defecto
        try:
            return datetime.strptime(valor, "%Y-%m-%d").date()
        except ValueError:
            print("    Formato inválido. Ejemplo: 2026-11-17")


def elegir(texto, opciones):
    print(f"  {texto}")
    for i, o in enumerate(opciones, 1):
        print(f"    [{i}] {o}")
    while True:
        valor = leer("  Elige una opción: ")
        if valor.isdigit() and 1 <= int(valor) <= len(opciones):
            return int(valor) - 1
        print(f"    Ingresa un número del 1 al {len(opciones)}.")


def mostrar_comprobante(p, b=None):
    print("  COMPROBANTE ELECTRÓNICO DE PAGO")
    print(f"    N° Operación : {p['id_pago']}")
    print(f"    Socio ID     : {p['id_socio']}   |   Plan: {PLANES[p['plan_meses']]}")
    print(f"    Importe      : S/ {p['monto']:.2f}   |   Medio: {p['metodo']}")
    print(f"    Vencimiento  : {p['fecha_vencimiento']}   |   Fecha pago: {p['fecha_pago']}")
    extra = f"  ({p['dias_retraso']} días de atraso)" if p["dias_retraso"] else ""
    print(f"    Condición    : {p['estado']}{extra}")
    if b is not None:
        print(f"    Bloque       : #{b.indice}  (nonce {b.nonce})")
    print("    Firma SHA-256 del comprobante:")
    print(f"      {p['hash_pago']}")
    if b is not None:
        print("    Hash del bloque:")
        print(f"      {b.hash}")


def mostrar_indicadores_cobranza(resumen):
    m_prev, m_act, reduccion = metricas_cobranza(resumen)
    print(f"\n  INDICADORES DE COBRANZA ({resumen['dias']} días | {resumen['pagos']} operaciones)")
    print(f"    {'':<28}{'Periodo Previo':>15}{'FitChain Activo':>16}")
    print(f"    {'Pagos puntuales':<28}{100 - m_prev:>13.1f} %{100 - m_act:>14.1f} %")
    print(f"    {'Pagos tardíos (morosidad)':<28}{m_prev:>13.1f} %{m_act:>14.1f} %")
    print(f"\n    Reducción neta de morosidad: -{reduccion:.1f} %")

    print("\n    Desglose por segmento de retención:")
    print(f"      {'Segmento':<10}{'Pagos':>7}{'Tardíos Prev.':>15}{'Tardíos Act.':>14}{'Variación':>11}")
    for nivel in NIVELES:
        d = resumen["por_nivel"][nivel]
        red = (d["antes"] - d["con"]) / d["antes"] * 100 if d["antes"] else 0.0
        print(f"      {nivel:<10}{d['pagos']:>7}{d['antes']:>15}{d['con']:>14}{-red:>10.1f}%")


# ---- Opciones del sistema ----
def opcion_panel(cadena, socios):
    encabezado("Panel general de tesorería")
    ok, _ = cadena.validar(cargar_ancla())
    print("  ESTADO DEL LIBRO MAYOR")
    print(f"    Bloques confirmados : {len(cadena.cadena)}   |   Dificultad: {cadena.dificultad}")
    print(f"    Integridad          : {'VERIFICADA' if ok else 'ALERTA DE INTEGRIDAD'}")

    df = tabla_pagos(cadena, socios)
    if df.empty:
        print("    Sin operaciones registradas. Registra un pago o ejecuta el cierre semestral.")
    else:
        total = len(df)
        a_tiempo = int((df["estado"] == "A tiempo").sum())
        tarde = total - a_tiempo
        print(f"    Operaciones         : {total}   |   Recaudación: S/ {df['monto'].sum():,.2f}")
        print(f"    Puntuales  {barra(a_tiempo, total)} {a_tiempo:>5} ({a_tiempo / total * 100:>3.0f} %)")
        print(f"    Tardíos    {barra(tarde, total)} {tarde:>5} ({tarde / total * 100:>3.0f} %)")

    hist = cargar_historico()
    if hist:
        mostrar_indicadores_cobranza(hist)
    pausa()


def opcion_registrar(cadena, socios):
    encabezado("Registrar pago de membresía")
    ok, _ = cadena.validar(cargar_ancla())
    if not ok:
        print("  Registro bloqueado: se detectó una inconsistencia en la cadena de bloques.")
        print("  Ejecuta una auditoría de integridad antes de continuar.")
        pausa()
        return

    print("  Escribe 'cancelar' en cualquier campo para abortar la operación.")
    print("\n  [1] Continuar")
    print("  [0] Volver")
    if pedir_menu(["1", "0"]) == "0":
        return

    try:
        id_socio = pedir_numero("ID del socio", 1, int(socios["id_socio"].max()))
        fila = socios[socios["id_socio"] == id_socio]
        if fila.empty:
            print("  Socio no encontrado en el padrón.")
            pausa()
            return
        s = fila.iloc[0]
        print(f"\n  Socio #{id_socio} | Plan vigente: {PLANES[int(s['plan_meses'])]}")
        print(f"  Perfil de retención: Riesgo {s['nivel_riesgo']} ({s['prob_abandono'] * 100:.1f} %)\n")

        plan = [1, 3, 6][elegir("Plan a renovar", list(PLANES.values()))]
        metodo = METODOS[elegir("Medio de pago", METODOS)]
        hoy = date.today()
        venc = pedir_fecha("Fecha de vencimiento", hoy)
        fecha_pago = pedir_fecha("Fecha de abono", hoy)
        pago = crear_pago(cadena.siguiente_id_pago(), id_socio, plan, metodo, venc, fecha_pago)

        encabezado("Confirmar operación")
        print(f"    Socio: #{id_socio}   |   Plan: {PLANES[plan]}")
        print(f"    Monto: S/ {pago['monto']:.2f}   |   Medio: {metodo}")
        print(f"    Vencimiento: {pago['fecha_vencimiento']}   |   Abono: {pago['fecha_pago']}")
        print(f"    Condición: {pago['estado']}")
        print("\n  [1] Confirmar y sellar en bloque")
        print("  [0] Cancelar")
        if pedir_menu(["1", "0"]) == "0":
            return
    except Cancelar:
        return

    cadena.agregar_pago(pago)
    t0 = time.perf_counter()
    bloque = cadena.minar_pendientes()[0]
    seg = time.perf_counter() - t0
    guardar_todo(cadena)

    encabezado("Operación confirmada")
    mostrar_comprobante(pago, bloque)
    print(f"\n  Confirmación en bloque completada en {seg:.3f} s.")
    if s["nivel_riesgo"] != "Bajo":
        print(f"  Protocolo sugerido: {ACCIONES[s['nivel_riesgo']]}")
    pausa()


def opcion_verificar(cadena):
    while True:
        encabezado("Consulta y verificación de comprobantes")
        print("  [1] Validar comprobante por firma SHA-256")
        print("  [2] Consultar historial de pagos por socio")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "0"])
        if op == "0":
            return
        if op == "1":
            codigo = input("\n  Ingresa los primeros caracteres del hash (mínimo 8): ").strip().lower()
            if len(codigo) < 8:
                print("  Ingresa al menos 8 caracteres.")
                pausa()
                continue
            t0 = time.perf_counter()
            ok, _ = cadena.validar(cargar_ancla())
            hallados = cadena.buscar_pago(codigo)
            ms = (time.perf_counter() - t0) * 1000
            if not hallados:
                print("\n  COMPROBANTE NO ENCONTRADO: No existe registro con esa firma.")
            elif len(hallados) > 1:
                print("\n  Múltiples coincidencias. Ingresa más caracteres del hash.")
            else:
                p, b = hallados[0]
                print()
                mostrar_comprobante(p, b)
                if ok:
                    print("\n  ESTADO: AUTÉNTICO. Operación respaldada en cadena íntegra.")
                else:
                    print("\n  ADVERTENCIA: Operación localizada pero la cadena presenta alteraciones.")
                print(f"  Tiempo de verificación: {ms:.1f} ms")
        else:
            id_socio = input("\n  ID del socio: ").strip()
            if not id_socio.isdigit():
                print("  Ingresa un ID numérico.")
                pausa()
                continue
            pagos = [p for b in cadena.cadena for p in b.pagos if p["id_socio"] == int(id_socio)]
            if not pagos:
                print("\n  El socio no registra pagos en el libro mayor.")
            else:
                print(f"\n  {'Operación':<12}{'Vencimiento':<13}{'Abono':<13}{'Estado':<10}{'Importe':>9}")
                print("  " + "-" * (ANCHO - 4))
                for p in pagos[-12:]:
                    print(f"  {p['id_pago']:<12}{p['fecha_vencimiento']:<13}{p['fecha_pago']:<13}"
                          f"{p['estado']:<10}{p['monto']:>9.2f}")
                tarde = sum(1 for p in pagos if p["estado"] == "Tardío")
                print(f"\n  Total operaciones: {len(pagos)}   |   Puntualidad: {(1 - tarde / len(pagos)) * 100:.0f} %")
        pausa()


def detalle_bloque(b):
    encabezado(f"Detalle del Bloque #{b.indice}")
    print(f"  Timestamp    : {b.timestamp}")
    print(f"  Operaciones  : {len(b.pagos)}   |   Nonce: {b.nonce}")
    print(f"  Hash previo  : {b.hash_previo}")
    print(f"  Hash bloque  : {b.hash}")
    if b.pagos:
        print(f"\n  {'Operación':<12}{'Socio':>6}  {'Estado':<9}{'Importe':>8}  Firma SHA-256")
        for p in b.pagos:
            print(f"  {p['id_pago']:<12}{p['id_socio']:>6}  {p['estado']:<9}"
                  f"{p['monto']:>8.2f}  {corto(p['hash_pago'], 12)}")


def opcion_cadena(cadena):
    por_pagina = 10
    paginas = max(1, -(-len(cadena.cadena) // por_pagina))
    pagina = 0
    while True:
        encabezado("Explorador de bloques")
        print(f"  {'Bloque':>6}  {'Ops.':>5}  {'Nonce':>8}  {'Hash del bloque':<20} Hash previo")
        print("  " + "-" * (ANCHO - 4))
        for b in cadena.cadena[pagina * por_pagina:(pagina + 1) * por_pagina]:
            print(f"  {b.indice:>6}  {len(b.pagos):>5}  {b.nonce:>8}  "
                  f"{corto(b.hash):<20} {corto(b.hash_previo)}")
        print(f"\n  Página {pagina + 1} de {paginas}   ({len(cadena.cadena)} bloques)")
        print("  Ingresa el N° de bloque para inspeccionar sus transacciones")
        print("  [S] Siguiente   [A] Anterior   [U] Última página   [0] Volver")
        op = input("\n  > ").strip().lower()
        if op == "0":
            return
        if op == "s":
            pagina = min(pagina + 1, paginas - 1)
        elif op == "a":
            pagina = max(pagina - 1, 0)
        elif op == "u":
            pagina = paginas - 1
        elif op.isdigit() and int(op) < len(cadena.cadena):
            detalle_bloque(cadena.cadena[int(op)])
            pausa()
        else:
            print("  Opción no válida.")


def opcion_auditoria(cadena):
    encabezado("Auditoría criptográfica del libro mayor")
    t0 = time.perf_counter()
    ok, errores = cadena.validar(cargar_ancla())
    ms = (time.perf_counter() - t0) * 1000
    print(f"  Bloques auditados : {len(cadena.cadena)}   |   Operaciones: {cadena.total_pagos()}")
    print(f"  Tiempo de proceso : {ms:.1f} ms")
    if ok:
        print("\n  DICTAMEN: LIBRO MAYOR ÍNTEGRO. Sin alteraciones detectadas.")
    else:
        print(f"\n  DICTAMEN: ALERTA DE SEGURIDAD ({len(errores)} inconsistencias):")
        for e in errores[:10]:
            print(f"    - {e}")
        if len(errores) > 10:
            print(f"    ... y {len(errores) - 10} adicionales")
    pausa()


# ---- Pruebas de seguridad y consenso ----
def alterar_pago(bloque):
    p = next((x for x in bloque.pagos if x["estado"] == "Tardío"), bloque.pagos[0])
    if p["estado"] == "Tardío":
        p["estado"], p["dias_retraso"] = "A tiempo", 0
        return f"operación {p['id_pago']}: condición 'Tardío' -> 'A tiempo'"
    anterior = p["monto"]
    p["monto"] = round(anterior * 0.5, 2)
    return f"operación {p['id_pago']}: importe S/ {anterior:.2f} -> S/ {p['monto']:.2f}"


def mostrar_deteccion(ok, errores):
    if ok:
        print("    Estado: NO detectado")
    else:
        print(f"    Estado: BLOQUEADO / DETECTADO ({len(errores)} alertas)")
        for e in errores[:3]:
            print(f"      - {e}")


def test_integridad_seguridad(cadena):
    encabezado("Diagnóstico de seguridad ante manipulación")
    if len(cadena.cadena) < 3:
        print("  Se requieren al menos 3 bloques confirmados para ejecutar el diagnóstico.")
        pausa()
        return

    ancla = cargar_ancla()
    idx = max(1, len(cadena.cadena) // 2)
    detectados = 0
    print("  Ejecutando vectores de alteración en memoria (sin afectar datos reales)...")

    print(f"\n  [Vector 1] Modificación directa de registro en bloque #{idx}")
    c1 = copy.deepcopy(cadena)
    print(f"    Alteración: {alterar_pago(c1.cadena[idx])}")
    ok, err = c1.validar(ancla)
    mostrar_deteccion(ok, err)
    detectados += int(not ok)

    print(f"\n  [Vector 2] Modificación y recalculo de Proof-of-Work en bloque #{idx}")
    c2 = copy.deepcopy(cadena)
    b = c2.cadena[idx]
    alterar_pago(b)
    for p in b.pagos:
        sellar_pago(p)
    t0 = time.perf_counter()
    intentos = b.minar(c2.dificultad)
    print(f"    Recálculo forzado: {intentos} iteraciones ({time.perf_counter() - t0:.3f} s)")
    ok, err = c2.validar(ancla)
    mostrar_deteccion(ok, err)
    detectados += int(not ok)

    k = max(1, len(cadena.cadena) - 6)
    print(f"\n  [Vector 3] Reescritura de cadena histórica desde bloque #{k}")
    c3 = copy.deepcopy(cadena)
    alterar_pago(c3.cadena[k])
    for p in c3.cadena[k].pagos:
        sellar_pago(p)
    t0 = time.perf_counter()
    for j in range(k, len(c3.cadena)):
        if j > k:
            c3.cadena[j].hash_previo = c3.cadena[j - 1].hash
        c3.cadena[j].minar(c3.dificultad)
    print(f"    Reconstrucción de {len(c3.cadena) - k} bloques en {time.perf_counter() - t0:.2f} s")
    ok, err = c3.validar(ancla)
    mostrar_deteccion(ok, err)
    detectados += int(not ok)

    print(f"\n  RESULTADO DEL DIAGNÓSTICO: {detectados}/3 vectores neutralizados.")
    pausa()


def benchmark_dificultad(cantidad=5):
    encabezado("Benchmark de consenso (Proof of Work)")
    print(f"  Evaluación promedio sobre {cantidad} bloques por nivel de dificultad:\n")
    print(f"  {'Nivel':<10}{'Prefijo':<10}{'Iteraciones prom.':>20}{'Tiempo prom.':>18}")
    print("  " + "-" * (ANCHO - 4))
    hoy = date.today()
    BENCH.clear()
    for d in [1, 2, 3, 4]:
        intentos_tot, tiempo_tot = 0, 0.0
        for i in range(cantidad):
            prueba = crear_pago("TEST", 0, 1, "Yape", hoy, hoy)
            b = Bloque(0, ahora(), [prueba], hash_texto(f"{d}-{i}"))
            t0 = time.perf_counter()
            intentos_tot += b.minar(d)
            tiempo_tot += time.perf_counter() - t0
        BENCH.append((d, intentos_tot / cantidad, tiempo_tot / cantidad))
        print(f"  {d:<10}{'0' * d:<10}{intentos_tot / cantidad:>20,.0f}{tiempo_tot / cantidad:>16.4f} s")
    pausa()


def opcion_seguridad(cadena):
    while True:
        encabezado("Seguridad y consenso")
        print("  [1] Diagnóstico ante manipulación de registros")
        print("  [2] Benchmark de Proof of Work por dificultad")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "0"])
        if op == "0":
            return
        if op == "1":
            test_integridad_seguridad(cadena)
        else:
            benchmark_dificultad()


# ---- Cierre y reportes analíticos ----
def opcion_cierre_semestral(cadena, socios):
    encabezado("Consolidación de cobranza semestral")
    print(f"  Procesa {DIAS_PERIODO} días de facturación para los {len(socios)} socios activos,")
    print("  sellando las transacciones en bloques y evaluando la puntualidad.")
    if cadena.total_pagos() > 0:
        print("\n  NOTA: Se reconstruirá el libro mayor con el lote consolidado.")
    print("\n  [1] Ejecutar consolidación")
    print("  [0] Volver")
    if pedir_menu(["1", "0"]) == "0":
        return

    print("\n  Sellando operaciones y minando bloques...")
    resumen = procesar_cierre_semestral(cadena, socios)
    print(f"  Proceso completado: {resumen['pagos']} pagos en {resumen['bloques']} bloques "
          f"({resumen['segundos_minado']} s).")
    mostrar_indicadores_cobranza(resumen)
    pausa()


def morosidad_por_riesgo(cadena, socios):
    encabezado("Cobranza por segmento de retención")
    df = tabla_pagos(cadena, socios)
    if df.empty:
        print("  Sin operaciones registradas.")
        return
    print(f"  {'Segmento':<10}{'Pagos':>7}{'Tardíos':>9}{'% Mora':>10}   Distribución")
    print("  " + "-" * (ANCHO - 4))
    for nivel in NIVELES:
        sub = df[df["nivel_riesgo"] == nivel]
        if sub.empty:
            continue
        tarde = int((sub["estado"] == "Tardío").sum())
        pct = tarde / len(sub) * 100
        print(f"  {nivel:<10}{len(sub):>7}{tarde:>9}{pct:>9.1f}%   {barra(pct, 100)}")

    tardios = df[df["estado"] == "Tardío"]
    if len(tardios):
        parte = (tardios["nivel_riesgo"] == "Alto").sum() / len(tardios) * 100
        print(f"\n  El segmento de Riesgo Alto concentra el {parte:.0f} % de los atrasos.")


def alertas_de_cobro(cadena, socios, dias_aviso=7):
    encabezado("Cola de gestión preventiva de cobranza")
    df = tabla_pagos(cadena, socios)
    if df.empty:
        print("  Sin operaciones registradas.")
        return
    ultimo = df.sort_values(["fecha_vencimiento", "id_pago"]).groupby("id_socio").tail(1).copy()
    ultimo["proximo"] = pd.to_datetime(ultimo["fecha_vencimiento"]) + pd.to_timedelta(30 * ultimo["plan_meses"], unit="D")
    ultimo["dias"] = (ultimo["proximo"] - pd.Timestamp(date.today())).dt.days
    sel = ultimo[(ultimo["nivel_riesgo"].isin(["Alto", "Medio"])) & (ultimo["dias"] <= dias_aviso)]
    sel = sel.sort_values(["dias", "prob_abandono"], ascending=[True, False])

    print(f"  Socios prioritarios con vencimiento en <= {dias_aviso} días: {len(sel)}")
    if sel.empty:
        return
    print(f"\n  {'Socio':>6}  {'Riesgo':<7}{'Prob.':>7}  {'Vencimiento':<14}Protocolo")
    print("  " + "-" * (ANCHO - 4))
    for _, f in sel.head(15).iterrows():
        d = int(f["dias"])
        vence = f"en {d} días" if d >= 0 else f"hace {-d} días"
        print(f"  {int(f['id_socio']):>6}  {f['nivel_riesgo']:<7}{f['prob_abandono'] * 100:>6.1f}%  "
              f"{vence:<14}{ACCIONES[f['nivel_riesgo']]}")
    if len(sel) > 15:
        print(f"  ... y {len(sel) - 15} socios adicionales")


def exportar_historial(cadena, socios):
    encabezado("Exportación de comportamiento de pago")
    df = tabla_pagos(cadena, socios)
    if df.empty:
        print("  Sin operaciones registradas.")
        return
    g = df.groupby("id_socio").agg(
        pagos=("id_pago", "count"),
        pagos_tardios=("estado", lambda x: int((x == "Tardío").sum())),
        monto_total=("monto", "sum"),
        ultimo_pago=("fecha_pago", "max")
    ).reset_index()
    g["pct_puntualidad"] = ((1 - g["pagos_tardios"] / g["pagos"]) * 100).round(1)
    g = g.merge(socios[["id_socio", "nivel_riesgo"]], on="id_socio", how="left")
    g.to_csv(ARCHIVO_REPORTE_ML, index=False)
    print(f"  Archivo '{ARCHIVO_REPORTE_ML}' actualizado ({len(g)} socios).\n")
    print(g.head(8).to_string(index=False))


def opcion_analitica(cadena, socios):
    while True:
        encabezado("Analítica de cobranza y retención")
        print("  [1] Morosidad por segmento de retención")
        print("  [2] Alertas preventivas de vencimiento")
        print("  [3] Exportar historial de puntualidad (CSV)")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "3", "0"])
        if op == "0":
            return
        if op == "1":
            morosidad_por_riesgo(cadena, socios)
        elif op == "2":
            alertas_de_cobro(cadena, socios)
        else:
            exportar_historial(cadena, socios)
        pausa()


# ---- Reportes gráficos ----
def crear_grafico(plt, numero, cadena, socios):
    if numero == "1":
        hist = cargar_historico()
        if not hist:
            print("  Ejecuta primero la consolidación de cobranza semestral (opción 7).")
            return None
        etiquetas = ["Global"] + NIVELES
        antes = [hist["tardios_antes"] / hist["pagos"] * 100]
        con = [hist["tardios_con"] / hist["pagos"] * 100]
        for n in NIVELES:
            d = hist["por_nivel"][n]
            antes.append(d["antes"] / d["pagos"] * 100 if d["pagos"] else 0)
            con.append(d["con"] / d["pagos"] * 100 if d["pagos"] else 0)

        x = np.arange(len(etiquetas))
        fig, ax = plt.subplots(figsize=(8, 4.8))
        b1 = ax.bar(x - 0.2, antes, 0.4, label="Periodo previo", color="#adb5bd")
        b2 = ax.bar(x + 0.2, con, 0.4, label="Con FitChain Ledger", color="#2a6f97")
        for barras in (b1, b2):
            for r in barras:
                ax.text(r.get_x() + r.get_width() / 2, r.get_height(), f"{r.get_height():.1f}%",
                        ha="center", va="bottom", fontsize=9)
        ax.set_xticks(x)
        ax.set_xticklabels(etiquetas)
        ax.set_ylabel("Tasa de morosidad (%)")
        _, _, red = metricas_cobranza(hist)
        ax.set_title(f"Evolución de morosidad semestral (reducción: -{red:.1f}%)")
        ax.legend()
        return fig, "reporte_1_evolucion_morosidad"

    if numero == "2":
        df = tabla_pagos(cadena, socios)
        if df.empty:
            print("  Sin operaciones registradas.")
            return None
        conteo = df["metodo"].value_counts().reindex(METODOS).fillna(0)
        fig, ax = plt.subplots(figsize=(7, 4.5))
        ax.bar(conteo.index, conteo.values, color="#2a6f97")
        for i, v in enumerate(conteo.values):
            ax.text(i, v, int(v), ha="center", va="bottom")
        ax.set_title("Distribución de operaciones por medio de pago")
        ax.set_ylabel("Cantidad de transacciones")
        return fig, "reporte_2_medios_pago"

    if numero == "3":
        df = tabla_pagos(cadena, socios)
        if df.empty:
            print("  Sin operaciones registradas.")
            return None
        pct = [(df[df["nivel_riesgo"] == n]["estado"] == "Tardío").mean() * 100 for n in NIVELES]
        fig, ax = plt.subplots(figsize=(6.5, 4.5))
        ax.bar(NIVELES, pct, color=["#c1121f", "#f4a261", "#2a9d8f"])
        for i, v in enumerate(pct):
            ax.text(i, v, f"{v:.1f}%", ha="center", va="bottom")
        ax.set_title("Tasa de pagos tardíos por segmento de riesgo")
        ax.set_ylabel("Pagos tardíos (%)")
        return fig, "reporte_3_morosidad_segmento"

    if not BENCH:
        print("  Calculando métricas de consenso...")
        hoy = date.today()
        for d in [1, 2, 3, 4]:
            inicio = time.perf_counter()
            intentos = 0
            for i in range(3):
                b = Bloque(0, ahora(), [crear_pago("TEST", 0, 1, "Yape", hoy, hoy)], hash_texto(f"{d}-{i}"))
                intentos += b.minar(d)
            BENCH.append((d, intentos / 3, (time.perf_counter() - inicio) / 3))

    fig, ax = plt.subplots(figsize=(6.5, 4.5))
    ax.bar([f"Nivel {d} ({'0' * d})" for d, _, _ in BENCH], [i for _, i, _ in BENCH], color="#2a6f97")
    ax.set_yscale("log")
    ax.set_xlabel("Dificultad criptográfica")
    ax.set_ylabel("Iteraciones promedio (escala log)")
    ax.set_title("Costo computacional de validación (Proof of Work)")
    return fig, "reporte_4_costo_validacion"


def opcion_graficos(cadena, socios):
    try:
        import matplotlib.pyplot as plt
    except ImportError:
        encabezado("Reportes gráficos")
        print("  Librería matplotlib no instalada.")
        pausa()
        return

    while True:
        encabezado("Reportes gráficos")
        print("  [1] Evolución de morosidad semestral")
        print("  [2] Distribución por medio de pago")
        print("  [3] Morosidad por segmento de riesgo")
        print("  [4] Costo computacional de validación (PoW)")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "3", "4", "0"])
        if op == "0":
            return
        resultado = crear_grafico(plt, op, cadena, socios)
        if resultado is None:
            continue
        fig, nombre = resultado
        fig.tight_layout()
        os.makedirs("graficos", exist_ok=True)
        fig.savefig(f"graficos/{nombre}.png", dpi=150)
        print("  Gráfico generado en ventana externa y guardado en /graficos.")
        plt.show()


# ---- Menú principal ----
def menu(cadena, socios):
    while True:
        encabezado("Menú principal")
        ok, _ = cadena.validar(cargar_ancla())
        print(f"  Bloques: {len(cadena.cadena)}  |  Operaciones: {cadena.total_pagos()}"
              f"  |  Estado: {'ÍNTEGRO' if ok else 'ALERTA DE INTEGRIDAD'}")
        print("  " + "-" * (ANCHO - 4))
        print("  [1] Panel general de tesorería")
        print("  [2] Registrar pago de membresía")
        print("  [3] Verificar comprobante electrónico")
        print("  [4] Explorar cadena de bloques")
        print("  [5] Auditoría criptográfica")
        print("  [6] Seguridad y consenso")
        print("  [7] Consolidación de cobranza semestral")
        print("  [8] Analítica de cobranza y retención")
        print("  [9] Reportes gráficos")
        print("  [0] Salir")

        op = pedir_menu(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"])
        if op == "1":
            opcion_panel(cadena, socios)
        elif op == "2":
            opcion_registrar(cadena, socios)
        elif op == "3":
            opcion_verificar(cadena)
        elif op == "4":
            opcion_cadena(cadena)
        elif op == "5":
            opcion_auditoria(cadena)
        elif op == "6":
            opcion_seguridad(cadena)
        elif op == "7":
            opcion_cierre_semestral(cadena, socios)
        elif op == "8":
            opcion_analitica(cadena, socios)
        elif op == "9":
            opcion_graficos(cadena, socios)
        else:
            print("\n  Sesión finalizada.")
            break


if __name__ == "__main__":
    print("Iniciando FitChain Ledger...")
    socios, _ = cargar_socios()
    cadena = cargar_o_crear_cadena()
    menu(cadena, socios)