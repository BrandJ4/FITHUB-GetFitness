# -*- coding: utf-8 -*-
"""
GET FITNESS GYM - Cloud Computing (OE3), modo consola

Centraliza en una base de datos PostgreSQL en la nube (Supabase) los datos que producen
los demas modulos del proyecto:
    socios.csv        (Machine Learning) -> tabla socios
    riesgo_socio.csv  (Machine Learning) -> tabla riesgo_socio
    pagos             (Blockchain)       -> tabla pagos (con el campo hash_transaccion)

ANTES DE EJECUTAR (en Thonny: Herramientas > Gestionar paquetes):
    psycopg2-binary, pandas, numpy, matplotlib
Coloca este archivo en la misma carpeta que socios.csv y riesgo_socio.csv.
Si esos archivos no estan, el programa puede generar 600 socios SIMULADOS con la misma estructura.
"""
import os
import random
import time
from datetime import date, timedelta
from urllib.parse import quote

import numpy as np
import pandas as pd
import psycopg2
from psycopg2.extensions import parse_dsn
from psycopg2.extras import RealDictCursor, execute_values

# ===================== CONFIGURACION =====================
# Supabase > Connect > "Session pooler" > copia el URI. Puedes dejarlo asi: el programa te pide los datos.
DATABASE_URL = "postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-sa-east-1.pooler.supabase.com:5432/postgres"

ARCHIVO_SOCIOS = "socios.csv"
ARCHIVO_RESULTADOS = "riesgo_socio.csv"
CARPETA_GRAFICOS = "graficos"
# Mismos precios que el modulo Blockchain (ajustar a los precios reales del gimnasio)
PRECIOS = {1: 80.0, 3: 210.0, 6: 380.0}
METODOS = ["Yape", "Plin", "Tarjeta", "Efectivo"]
SEMILLA = 7
# =========================================================

OBJETIVOS = {0: "Bajar de peso", 1: "Ganar masa muscular", 2: "Mejorar resistencia"}
NIVELES = {1: "Principiante", 2: "Intermedio", 3: "Avanzado"}
RUTINAS = {0: "Cardio + fuerza ligera", 1: "Hipertrofia (pesas)", 2: "Resistencia y funcional",
           3: "Rutina mixta guiada"}
PLANES = {1: "Mensual (1 mes)", 3: "Trimestral (3 meses)", 6: "Semestral (6 meses)"}
ACCIONES = {"Alto": "Contacto del entrenador o recepción en 24 horas",
            "Medio": "Mensaje de WhatsApp de recordatorio",
            "Bajo": "Sin acción, mantener seguimiento normal"}

VARIABLES = ["edad", "meses_antiguedad", "visitas_semana", "dias_desde_ultima_visita",
             "variacion_asistencia", "plan_meses", "rutina_personalizada",
             "contactos_seguimiento", "progreso_meta", "satisfaccion"]
COLUMNAS_SOCIO = (["id_socio"] + VARIABLES
                  + ["objetivo", "nivel", "tipo_rutina", "rutina_exitosa", "abandono"])
DECIMALES = {"visitas_semana", "variacion_asistencia", "progreso_meta"}
COLUMNAS_RIESGO = ["id_socio", "prob_abandono", "nivel_riesgo", "accion_seguimiento",
                   "rutina_recomendada", "rutina_actual", "cambiar_rutina"]
OPCIONALES = {"rutina_exitosa", "abandono"}  # pueden faltar en el CSV (socios nuevos)

ESQUEMA_SQL = """
CREATE TABLE IF NOT EXISTS socios (
    id_socio INT PRIMARY KEY,
    edad SMALLINT,
    meses_antiguedad SMALLINT,
    visitas_semana NUMERIC(3,1),
    dias_desde_ultima_visita SMALLINT,
    variacion_asistencia NUMERIC(6,1),
    plan_meses SMALLINT,
    rutina_personalizada SMALLINT,
    contactos_seguimiento SMALLINT,
    progreso_meta NUMERIC(5,1),
    satisfaccion SMALLINT,
    objetivo SMALLINT,
    nivel SMALLINT,
    tipo_rutina SMALLINT,
    rutina_exitosa SMALLINT,
    abandono SMALLINT
);

CREATE TABLE IF NOT EXISTS riesgo_socio (
    id_socio INT PRIMARY KEY REFERENCES socios(id_socio) ON DELETE CASCADE,
    prob_abandono NUMERIC(4,3),
    nivel_riesgo VARCHAR(5),
    accion_seguimiento TEXT,
    rutina_recomendada VARCHAR(40),
    rutina_actual VARCHAR(40),
    cambiar_rutina SMALLINT
);

CREATE TABLE IF NOT EXISTS pagos (
    id_pago SERIAL PRIMARY KEY,
    id_socio INT NOT NULL REFERENCES socios(id_socio) ON DELETE CASCADE,
    plan_meses SMALLINT NOT NULL,
    monto NUMERIC(8,2) NOT NULL,
    metodo VARCHAR(15) NOT NULL,
    fecha_pago DATE NOT NULL,
    fecha_limite DATE NOT NULL,
    estado VARCHAR(10) NOT NULL,
    hash_transaccion VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_pagos_socio ON pagos(id_socio, fecha_pago);
CREATE INDEX IF NOT EXISTS idx_riesgo_nivel ON riesgo_socio(nivel_riesgo);

CREATE OR REPLACE VIEW v_ultimo_pago AS
SELECT DISTINCT ON (id_socio) id_socio, id_pago, plan_meses, monto, metodo, fecha_pago,
       fecha_limite, estado,
       (fecha_pago + (plan_meses * INTERVAL '1 month'))::date AS fecha_vencimiento
FROM pagos
ORDER BY id_socio, fecha_pago DESC, id_pago DESC;

CREATE OR REPLACE VIEW v_vencimientos AS
SELECT s.id_socio, s.edad, s.plan_meses, r.nivel_riesgo, r.prob_abandono, u.fecha_vencimiento,
       (u.fecha_vencimiento - CURRENT_DATE) AS dias_restantes
FROM v_ultimo_pago u
JOIN socios s ON s.id_socio = u.id_socio
LEFT JOIN riesgo_socio r ON r.id_socio = s.id_socio;

CREATE OR REPLACE VIEW v_integracion AS
SELECT s.id_socio,
       (s.visitas_semana IS NOT NULL AND s.dias_desde_ultima_visita IS NOT NULL
        AND s.satisfaccion IS NOT NULL AND s.progreso_meta IS NOT NULL) AS tiene_seguimiento,
       (s.tipo_rutina IS NOT NULL) AS tiene_rutina,
       EXISTS (SELECT 1 FROM riesgo_socio r WHERE r.id_socio = s.id_socio) AS tiene_riesgo,
       EXISTS (SELECT 1 FROM pagos p WHERE p.id_socio = s.id_socio) AS tiene_pago
FROM socios s;
"""

ANCHO = 66
URL_CONEXION = ""


class Cancelar(Exception):
    """El usuario escribio 'cancelar' dentro de un formulario."""


# ============================ PRESENTACION ============================
def encabezado(ruta):
    print("\n" + "=" * ANCHO)
    print(f" GET FITNESS GYM  >  Cloud Computing  >  {ruta}")
    print("=" * ANCHO)


def leer(texto):
    valor = input(texto).strip()
    if valor.lower() == "cancelar":
        raise Cancelar
    return valor


def pausa():
    try:
        input("\n  Presiona Enter para continuar...")
    except EOFError:
        pass


def barra(valor, total, largo=20):
    llenos = int(round(valor / total * largo)) if total else 0
    return "#" * llenos + "." * (largo - llenos)


def pedir_menu(validas):
    while True:
        try:
            op = input("\n  Elige una opción: ").strip().lower()
        except EOFError:
            return "0"
        if op in validas:
            return op
        print("  Opción no válida.")


def pedir_numero(texto, minimo, maximo):
    while True:
        valor = leer(f"  {texto} [{minimo} a {maximo}]: ")
        if valor.isdigit() and minimo <= int(valor) <= maximo:
            return int(valor)
        print(f"    Escribe un número entero entre {minimo} y {maximo}.")


def elegir(texto, opciones):
    print(f"  {texto}")
    for i, o in enumerate(opciones, 1):
        print(f"    [{i}] {o}")
    while True:
        valor = leer("  Elige una opción: ")
        if valor.isdigit() and 1 <= int(valor) <= len(opciones):
            return int(valor) - 1
        print(f"    Elige un número del 1 al {len(opciones)}.")


# ============================ CONEXION ============================
def obtener_url():
    url = os.getenv("DATABASE_URL") or DATABASE_URL
    if "xxxx" in url or not url.strip():
        print("\n  Falta la cadena de conexión de Supabase.")
        print("  (Supabase > Connect > Session pooler > copia el URI)")
        url = input("  Pega aquí la cadena de conexión: ").strip()
    for marcador in ("[YOUR-PASSWORD]", "[YOUR-DATABASE-PASSWORD]"):
        if marcador in url:
            clave = input("  Escribe la contraseña de tu base de datos: ").strip()
            url = url.replace(marcador, quote(clave, safe=""))
            break
    return url


def conectar():
    global URL_CONEXION
    URL_CONEXION = obtener_url()
    try:
        return psycopg2.connect(URL_CONEXION, cursor_factory=RealDictCursor, connect_timeout=10)
    except psycopg2.OperationalError as e:
        msg = str(e).lower()
        print("\n  No se pudo conectar a la nube.")
        if "password authentication" in msg:
            print("  -> La contraseña es incorrecta.")
        elif "translate host" in msg or "unreachable" in msg:
            print("  -> Usa la cadena 'Session pooler' (no 'Direct connection').")
        elif "timeout" in msg or "timed out" in msg:
            print("  -> Tiempo agotado: revisa tu internet o prueba con otra red.")
        else:
            print("  ->", str(e).strip())
        raise SystemExit(1)


def consultar(conn, sql, params=None):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall() if cur.description else []


def crear_esquema(conn):
    filas = consultar(conn, "SELECT column_name FROM information_schema.columns "
                            "WHERE table_schema = 'public' AND table_name = 'socios'")
    if filas and "id_socio" not in {f["column_name"] for f in filas}:
        print("\n  Se encontró un esquema de una versión anterior del proyecto en esta base de datos.")
        print("  Para continuar hay que BORRAR esas tablas antiguas (socios, membresias, pagos, ...).")
        print("  [1] Borrar y continuar    [0] Salir")
        if pedir_menu(["1", "0"]) == "0":
            raise SystemExit(0)
        consultar(conn, "DROP VIEW IF EXISTS v_vencimientos, v_integracion CASCADE")
        consultar(conn, "DROP TABLE IF EXISTS pagos, asistencias, rutinas, membresias, socios CASCADE")
        conn.commit()
    with conn.cursor() as cur:
        cur.execute(ESQUEMA_SQL)
    conn.commit()


# ============================ DATOS ============================
def calcular_variacion(antes, ahora):
    if antes == 0:
        return 0.0 if ahora == 0 else 100.0
    return round(max(-100.0, min(100.0, (ahora - antes) / antes * 100)), 1)


def rutina_ideal(objetivo, nivel):
    if objetivo == 0:
        return 0
    if objetivo == 2:
        return 2
    return 1 if nivel >= 2 else 3


def nivel_de_riesgo(prob):
    return "Alto" if prob > 0.7 else ("Medio" if prob > 0.4 else "Bajo")


def generar_simulado(n=600):
    """600 socios SIMULADOS con la misma estructura de socios.csv y riesgo_socio.csv."""
    rng = np.random.default_rng(SEMILLA)
    df = pd.DataFrame({"id_socio": np.arange(1, n + 1)})
    df["edad"] = rng.integers(18, 61, n)
    df["meses_antiguedad"] = rng.integers(1, 61, n)
    df["plan_meses"] = rng.choice([1, 3, 6], n, p=[0.5, 0.3, 0.2])
    ahora = np.round(np.clip(rng.normal(3, 1.6, n), 0, 7), 1)
    antes = np.round(np.clip(ahora + rng.normal(0, 1.0, n), 0, 7), 1)
    df["visitas_semana"] = ahora
    df["variacion_asistencia"] = [calcular_variacion(a, b) for a, b in zip(antes, ahora)]
    df["dias_desde_ultima_visita"] = np.clip(rng.exponential(4, n) + np.clip(3 - ahora, 0, None) * 3,
                                             0, 90).round().astype(int)
    df["contactos_seguimiento"] = rng.integers(0, 5, n)
    df["progreso_meta"] = np.round(rng.uniform(0, 100, n), 1)
    df["satisfaccion"] = rng.integers(1, 6, n)
    df["objetivo"] = rng.integers(0, 3, n)
    df["nivel"] = rng.integers(1, 4, n)
    df["tipo_rutina"] = rng.integers(0, 4, n)
    df["rutina_personalizada"] = [int(t == rutina_ideal(o, v))
                                  for t, o, v in zip(df["tipo_rutina"], df["objetivo"], df["nivel"])]
    # Probabilidad de abandono con reglas simples (en el proyecto real la calcula Random Forest)
    z = (-1.3 + 0.55 * (3 - ahora) + 0.09 * df["dias_desde_ultima_visita"] - 0.008 * df["variacion_asistencia"]
         - 0.40 * (df["satisfaccion"] - 3) - 0.012 * (df["progreso_meta"] - 50)
         - 0.15 * df["contactos_seguimiento"])
    prob = (1 / (1 + np.exp(-z))).round(3)
    df["rutina_exitosa"] = (rng.random(n) < 0.65).astype(float)
    df["abandono"] = (rng.random(n) < prob).astype(float)
    df.loc[rng.random(n) < 0.12, "abandono"] = np.nan  # socios con membresía en curso
    riesgo = pd.DataFrame({"id_socio": df["id_socio"], "prob_abandono": prob})
    riesgo["nivel_riesgo"] = riesgo["prob_abandono"].apply(nivel_de_riesgo)
    riesgo["accion_seguimiento"] = riesgo["nivel_riesgo"].map(ACCIONES)
    riesgo["rutina_recomendada"] = [RUTINAS[rutina_ideal(o, v)] for o, v in zip(df["objetivo"], df["nivel"])]
    riesgo["rutina_actual"] = df["tipo_rutina"].map(RUTINAS)
    riesgo["cambiar_rutina"] = (riesgo["rutina_recomendada"] != riesgo["rutina_actual"]).astype(int)
    return df, riesgo


def convertir(valor, decimal):
    if valor is None or pd.isna(valor):
        return None
    return round(float(valor), 1) if decimal else int(round(float(valor)))


def leer_archivos():
    """Devuelve (socios, riesgo, origen) o None si el usuario cancela."""
    if os.path.exists(ARCHIVO_SOCIOS):
        socios = pd.read_csv(ARCHIVO_SOCIOS)
        for c in OPCIONALES:
            if c not in socios.columns:
                socios[c] = np.nan
        faltan = [c for c in COLUMNAS_SOCIO if c not in socios.columns]
        if faltan:
            print(f"  El archivo {ARCHIVO_SOCIOS} no tiene las columnas: {', '.join(faltan)}")
            return None
        riesgo = None
        if os.path.exists(ARCHIVO_RESULTADOS):
            riesgo = pd.read_csv(ARCHIVO_RESULTADOS)
            if [c for c in COLUMNAS_RIESGO if c not in riesgo.columns]:
                print(f"  {ARCHIVO_RESULTADOS} no tiene el formato esperado; solo se cargarán los socios.")
                riesgo = None
        else:
            print(f"  No se encontró {ARCHIVO_RESULTADOS}; solo se cargarán los socios.")
        return socios, riesgo, "archivos CSV del Machine Learning"

    print(f"  No se encontró '{ARCHIVO_SOCIOS}' en esta carpeta.")
    print("  [1] Generar 600 socios SIMULADOS (con la misma estructura)")
    print("  [0] Volver")
    if pedir_menu(["1", "0"]) == "0":
        return None
    socios, riesgo = generar_simulado()
    return socios, riesgo, "datos SIMULADOS"


def subir_socios(cur, socios):
    cols = COLUMNAS_SOCIO
    filas = [tuple(convertir(r[c], c in DECIMALES) for c in cols) for _, r in socios.iterrows()]
    sql = (f"INSERT INTO socios ({', '.join(cols)}) VALUES %s ON CONFLICT (id_socio) DO UPDATE SET "
           + ", ".join(f"{c} = EXCLUDED.{c}" for c in cols[1:]))
    execute_values(cur, sql, filas, page_size=300)
    return len(filas)


def subir_riesgo(cur, riesgo, ids):
    riesgo = riesgo[riesgo["id_socio"].isin(ids)]
    filas = []
    for _, r in riesgo.iterrows():
        filas.append((int(r["id_socio"]), float(r["prob_abandono"]), str(r["nivel_riesgo"]),
                      str(r["accion_seguimiento"]), str(r["rutina_recomendada"]),
                      str(r["rutina_actual"]), int(r["cambiar_rutina"])))
    cols = COLUMNAS_RIESGO
    sql = (f"INSERT INTO riesgo_socio ({', '.join(cols)}) VALUES %s ON CONFLICT (id_socio) DO UPDATE SET "
           + ", ".join(f"{c} = EXCLUDED.{c}" for c in cols[1:]))
    execute_values(cur, sql, filas, page_size=300)
    return len(filas)


def pagos_iniciales_simulados(cur):
    """Crea un pago SIMULADO para cada socio que aun no tiene pagos (hasta conectar los pagos reales)."""
    cur.execute("SELECT id_socio, plan_meses FROM socios s "
                "WHERE NOT EXISTS (SELECT 1 FROM pagos p WHERE p.id_socio = s.id_socio) ORDER BY id_socio")
    pendientes = cur.fetchall()
    random.seed(SEMILLA)
    hoy = date.today()
    filas = []
    for p in pendientes:
        plan = p["plan_meses"] if p["plan_meses"] in PRECIOS else 1
        fecha_pago = hoy - timedelta(days=random.randint(0, plan * 30 + 10))
        retraso = random.choices([-2, 0, 3, 8], [3, 5, 1, 1])[0]  # dias respecto a la fecha limite
        filas.append((p["id_socio"], plan, PRECIOS[plan], random.choice(METODOS), fecha_pago,
                      fecha_pago - timedelta(days=retraso), "Tardío" if retraso > 0 else "A tiempo"))
    if filas:
        execute_values(cur, "INSERT INTO pagos (id_socio, plan_meses, monto, metodo, fecha_pago, "
                            "fecha_limite, estado) VALUES %s", filas, page_size=300)
    return len(filas)


# ============================ OPCIONES DEL MENU ============================
def opcion_estado(conn):
    encabezado("Estado de la nube")
    tiempos = []
    for _ in range(3):
        t0 = time.perf_counter()
        consultar(conn, "SELECT 1")
        tiempos.append((time.perf_counter() - t0) * 1000)
    info = consultar(conn, "SELECT version() AS v, current_database() AS d")[0]
    ssl = consultar(conn, "SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()")
    host = parse_dsn(URL_CONEXION).get("host", "?")
    print(f"  Servidor:         {host}")
    print(f"  Base de datos:    {info['d']}")
    print(f"  Motor:            {info['v'].split(' on ')[0]}")
    print(f"  Conexión cifrada: {'Sí (SSL)' if ssl and ssl[0]['ssl'] else 'No'}")
    print(f"  Latencia promedio: {sum(tiempos) / len(tiempos):.0f} ms")
    print("\n  TABLAS EN LA NUBE")
    for t in ["socios", "riesgo_socio", "pagos"]:
        n = consultar(conn, f"SELECT COUNT(*) AS n FROM {t}")[0]["n"]
        print(f"    {t:<14} {n:>6} registros")
    pausa()


def opcion_subir(conn):
    encabezado("Subir datos a la nube")
    print("  Carga socios.csv y riesgo_socio.csv (Machine Learning) a PostgreSQL.")
    print("  Si vuelves a ejecutarlo, actualiza los registros sin duplicarlos.")
    datos = leer_archivos()
    if datos is None:
        pausa()
        return
    socios, riesgo, origen = datos
    print(f"\n  Origen: {origen}. Subiendo...")
    t0 = time.perf_counter()
    with conn.cursor() as cur:
        n_soc = subir_socios(cur, socios)
        n_rie = subir_riesgo(cur, riesgo, set(int(i) for i in socios["id_socio"])) if riesgo is not None else 0
        n_pag = pagos_iniciales_simulados(cur)
    conn.commit()
    print(f"\n  [OK] Socios cargados: {n_soc}")
    print(f"  [OK] Resultados de riesgo: {n_rie}")
    print(f"  [OK] Pagos iniciales simulados: {n_pag}")
    print(f"  Tiempo de carga: {time.perf_counter() - t0:.1f} s")
    print("  Nota: los pagos son simulados hasta conectar los pagos reales (Blockchain).")
    pausa()


def hay_datos(conn):
    if consultar(conn, "SELECT COUNT(*) AS n FROM socios")[0]["n"] == 0:
        print("\n  Aún no hay datos en la nube. Usa la opción [2] para subirlos.")
        pausa()
        return False
    return True


def opcion_resumen(conn):
    if not hay_datos(conn):
        return
    encabezado("Panel resumen (administración)")
    total = consultar(conn, "SELECT COUNT(*) AS n FROM socios")[0]["n"]
    print(f"  Socios en la nube: {total}")
    print("\n  RIESGO DE ABANDONO (resultado de Machine Learning)")
    conteo = {f["nivel_riesgo"]: f["n"] for f in
              consultar(conn, "SELECT nivel_riesgo, COUNT(*) AS n FROM riesgo_socio GROUP BY nivel_riesgo")}
    for nivel in ["Alto", "Medio", "Bajo"]:
        c = conteo.get(nivel, 0)
        print(f"    {nivel:<6} {barra(c, total)} {c:>4} ({c / total * 100:>3.0f} %)")
        print(f"           Acción: {ACCIONES[nivel]}")
    cambiar = consultar(conn, "SELECT COUNT(*) FILTER (WHERE cambiar_rutina = 1) AS n FROM riesgo_socio")[0]["n"]
    print(f"\n  Socios a los que se recomienda cambiar de rutina: {cambiar} ({cambiar / total * 100:.0f} %)")
    p = consultar(conn, "SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE estado = 'A tiempo') AS ok, "
                        "COALESCE(SUM(monto), 0) AS total FROM pagos")[0]
    print("\n  PAGOS")
    if p["n"]:
        print(f"    Registrados: {p['n']} | A tiempo: {p['ok']} ({p['ok'] / p['n'] * 100:.0f} %) | "
              f"Tardíos: {p['n'] - p['ok']} ({(p['n'] - p['ok']) / p['n'] * 100:.0f} %)")
        print(f"    Monto registrado: S/ {float(p['total']):,.2f}")
    else:
        print("    Sin pagos registrados.")
    v = consultar(conn, "SELECT COUNT(*) FILTER (WHERE dias_restantes BETWEEN 0 AND 7) AS por_vencer, "
                        "COUNT(*) FILTER (WHERE dias_restantes < 0) AS vencidas FROM v_vencimientos")[0]
    print("\n  MEMBRESÍAS")
    print(f"    Vencen en los próximos 7 días: {v['por_vencer']} | Ya vencidas: {v['vencidas']}")
    pausa()


def ficha_socio(conn, id_socio):
    f = consultar(conn, """SELECT s.*, r.prob_abandono, r.nivel_riesgo, r.accion_seguimiento,
                                  r.rutina_recomendada, r.rutina_actual, r.cambiar_rutina,
                                  u.plan_meses AS plan_pago, u.monto, u.metodo, u.fecha_pago, u.estado,
                                  u.fecha_vencimiento, (u.fecha_vencimiento - CURRENT_DATE) AS dias_restantes
                           FROM socios s
                           LEFT JOIN riesgo_socio r ON r.id_socio = s.id_socio
                           LEFT JOIN v_ultimo_pago u ON u.id_socio = s.id_socio
                           WHERE s.id_socio = %s""", (id_socio,))[0]
    encabezado(f"Socio {id_socio}")
    print("  DATOS")
    print(f"    Edad: {f['edad']} años   |   Antigüedad: {f['meses_antiguedad']} meses")
    print(f"    Plan: {PLANES.get(f['plan_meses'], '-')}")
    print(f"    Objetivo: {OBJETIVOS.get(f['objetivo'], '-')}   |   Nivel: {NIVELES.get(f['nivel'], '-')}")
    print("\n  ASISTENCIA")
    print(f"    Visitas por semana: {f['visitas_semana']}")
    print(f"    Días sin asistir: {f['dias_desde_ultima_visita']}")
    print(f"    Cambio respecto al mes anterior: {float(f['variacion_asistencia']):+.1f} %")
    print("\n  SEGUIMIENTO")
    print(f"    Contactos del gimnasio: {f['contactos_seguimiento']}")
    print(f"    Avance hacia su meta: {f['progreso_meta']} %")
    print(f"    Satisfacción: {f['satisfaccion']}/5")
    print("\n  RESULTADO DEL MODELO (leído de la nube)")
    if f["nivel_riesgo"] is None:
        print("    Sin resultado de riesgo para este socio.")
    else:
        pr = float(f["prob_abandono"])
        print(f"    Riesgo de abandono: [{barra(pr, 1)}] {pr * 100:.1f} %  ->  {f['nivel_riesgo']}")
        print(f"    Acción sugerida: {f['accion_seguimiento']}")
        print(f"    Rutina actual: {f['rutina_actual']}")
        print(f"    Rutina recomendada: {f['rutina_recomendada']}"
              + ("  (se sugiere cambiar)" if f["cambiar_rutina"] else "  (coincide con la actual)"))
    print("\n  MEMBRESÍA Y PAGOS")
    if f["fecha_pago"] is None:
        print("    Sin pagos registrados.")
    else:
        print(f"    Último pago: {f['fecha_pago']} | S/ {float(f['monto']):.2f} | {f['metodo']} | {f['estado']}")
        print(f"    Vence: {f['fecha_vencimiento']} ({f['dias_restantes']} días)")


def lista_paginada(conn, filas, ruta, lineas_extra=()):
    por_pagina = 12
    paginas = max(1, -(-len(filas) // por_pagina))
    ids = {f["id_socio"] for f in filas}
    pagina = 0
    while True:
        encabezado(ruta)
        for linea in lineas_extra:
            print("  " + linea)
        print(f"\n  {'Id':>5}  {'Edad':>4}  {'Riesgo':<7}{'Prob.':>7}   Rutina recomendada")
        print("  " + "-" * (ANCHO - 4))
        for f in filas[pagina * por_pagina:(pagina + 1) * por_pagina]:
            prob = f"{float(f['prob_abandono']) * 100:.1f}%" if f["prob_abandono"] is not None else "-"
            print(f"  {f['id_socio']:>5}  {f['edad']:>4}  {(f['nivel_riesgo'] or '-'):<7}{prob:>7}   "
                  f"{f['rutina_recomendada'] or '-'}")
        print(f"\n  Página {pagina + 1} de {paginas}   ({len(filas)} socios)")
        print("  Escribe el Id de un socio para ver su ficha")
        print("  [S] Siguiente   [A] Anterior   [0] Volver")
        try:
            op = input("\n  > ").strip().lower()
        except EOFError:
            return
        if op == "0":
            return
        if op == "s":
            pagina = min(pagina + 1, paginas - 1)
        elif op == "a":
            pagina = max(pagina - 1, 0)
        elif op.isdigit() and int(op) in ids:
            ficha_socio(conn, int(op))
            pausa()
        else:
            print("  Opción no válida.")


CONSULTA_LISTA = """SELECT s.id_socio, s.edad, r.nivel_riesgo, r.prob_abandono, r.rutina_recomendada
                    FROM socios s LEFT JOIN riesgo_socio r ON r.id_socio = s.id_socio"""


def opcion_lista(conn):
    if not hay_datos(conn):
        return
    filas = consultar(conn, CONSULTA_LISTA + " ORDER BY s.id_socio")
    lista_paginada(conn, filas, "Lista de socios (entrenadores)")


def opcion_riesgo(conn):
    if not hay_datos(conn):
        return
    while True:
        encabezado("Socios por nivel de riesgo")
        conteo = {f["nivel_riesgo"]: f["n"] for f in
                  consultar(conn, "SELECT nivel_riesgo, COUNT(*) AS n FROM riesgo_socio GROUP BY nivel_riesgo")}
        print(f"  [1] Riesgo alto    ({conteo.get('Alto', 0)} socios)")
        print(f"  [2] Riesgo medio   ({conteo.get('Medio', 0)} socios)")
        print(f"  [3] Riesgo bajo    ({conteo.get('Bajo', 0)} socios)")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "3", "0"])
        if op == "0":
            return
        nivel = {"1": "Alto", "2": "Medio", "3": "Bajo"}[op]
        filas = consultar(conn, CONSULTA_LISTA + " WHERE r.nivel_riesgo = %s ORDER BY r.prob_abandono DESC",
                          (nivel,))
        lista_paginada(conn, filas, f"Riesgo {nivel}",
                       [f"Socios con riesgo {nivel}: {len(filas)}", f"Acción sugerida: {ACCIONES[nivel]}"])


def opcion_pago(conn):
    if not hay_datos(conn):
        return
    encabezado("Registrar pago (recepción)")
    print("  En cualquier momento escribe 'cancelar' para volver al menú.\n")
    try:
        maximo = consultar(conn, "SELECT MAX(id_socio) AS m FROM socios")[0]["m"]
        id_socio = pedir_numero("Id del socio", 1, maximo)
        fila = consultar(conn, "SELECT s.edad, s.plan_meses, u.fecha_vencimiento FROM socios s "
                               "LEFT JOIN v_ultimo_pago u ON u.id_socio = s.id_socio WHERE s.id_socio = %s",
                         (id_socio,))
        if not fila:
            print("  No existe un socio con ese Id.")
            pausa()
            return
        s = fila[0]
        print(f"\n  Socio {id_socio}: {s['edad']} años, plan actual {PLANES.get(s['plan_meses'], '-')}")
        plan = [1, 3, 6][elegir("Plan que paga", list(PLANES.values()))]
        metodo = METODOS[elegir("Método de pago", METODOS)]
    except Cancelar:
        return
    hoy = date.today()
    limite = s["fecha_vencimiento"] or hoy
    estado = "Tardío" if hoy > limite else "A tiempo"
    monto = PRECIOS[plan]
    print(f"\n  Resumen: socio {id_socio} | {PLANES[plan]} | {metodo} | S/ {monto:.2f}")
    print(f"           fecha límite: {limite} | fecha de pago: {hoy} | estado: {estado}")
    print("\n  [1] Registrar pago")
    print("  [0] Descartar")
    if pedir_menu(["1", "0"]) == "0":
        return
    with conn.cursor() as cur:
        cur.execute("INSERT INTO pagos (id_socio, plan_meses, monto, metodo, fecha_pago, fecha_limite, estado) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id_pago",
                    (id_socio, plan, monto, metodo, hoy, limite, estado))
        id_pago = cur.fetchone()["id_pago"]
    conn.commit()
    print(f"\n  [OK] Pago registrado en la nube (id de pago {id_pago}).")
    print("  El hash de la transacción lo genera el módulo Blockchain (campo hash_transaccion).")
    pausa()


def opcion_vencimientos(conn):
    if not hay_datos(conn):
        return
    encabezado("Vencimientos de membresía (administración)")
    filas = consultar(conn, """SELECT * FROM v_vencimientos WHERE dias_restantes BETWEEN 0 AND 7
                               ORDER BY CASE nivel_riesgo WHEN 'Alto' THEN 0 WHEN 'Medio' THEN 1 ELSE 2 END,
                                        dias_restantes, id_socio""")
    vencidas = consultar(conn, "SELECT COUNT(*) AS n FROM v_vencimientos WHERE dias_restantes < 0")[0]["n"]
    print(f"  Membresías que vencen en los próximos 7 días: {len(filas)}   |   Ya vencidas: {vencidas}")
    print("  (ordenadas por riesgo de abandono: contactar primero a los de riesgo alto)")
    print(f"\n  {'Id':>5}  {'Edad':>4}  {'Plan':>5}  {'Riesgo':<7}{'Prob.':>7}  {'Vence':<11}{'Días':>5}")
    print("  " + "-" * (ANCHO - 4))
    for f in filas[:15]:
        prob = f"{float(f['prob_abandono']) * 100:.1f}%" if f["prob_abandono"] is not None else "-"
        print(f"  {f['id_socio']:>5}  {f['edad']:>4}  {str(f['plan_meses']) + 'm':>5}  "
              f"{(f['nivel_riesgo'] or '-'):<7}{prob:>7}  {str(f['fecha_vencimiento']):<11}{f['dias_restantes']:>5}")
    if len(filas) > 15:
        print(f"  ... y {len(filas) - 15} más")
    pausa()


def calcular_kpi(conn):
    r = consultar(conn, """SELECT COUNT(*) AS total,
                                  COUNT(*) FILTER (WHERE tiene_seguimiento) AS seguimiento,
                                  COUNT(*) FILTER (WHERE tiene_rutina) AS rutina,
                                  COUNT(*) FILTER (WHERE tiene_riesgo) AS riesgo,
                                  COUNT(*) FILTER (WHERE tiene_pago) AS pago,
                                  COUNT(*) FILTER (WHERE tiene_seguimiento AND tiene_rutina
                                                   AND tiene_riesgo AND tiene_pago) AS completos
                           FROM v_integracion""")[0]
    return {k: int(v) for k, v in r.items()}


def opcion_kpi(conn):
    if not hay_datos(conn):
        return
    encabezado("Indicador OE3: registros integrados en la nube")
    k = calcular_kpi(conn)
    t = k["total"]
    print(f"  Socios en la nube: {t}\n")
    for nombre, clave in [("Datos de seguimiento", "seguimiento"), ("Rutina asignada", "rutina"),
                          ("Resultado de riesgo (ML)", "riesgo"), ("Pago registrado", "pago"),
                          ("REGISTRO COMPLETO", "completos")]:
        print(f"  {nombre:<26} {barra(k[clave], t)} {k[clave]:>4}/{t} ({k[clave] / t * 100:>5.1f} %)")
    print(f"\n  INDICADOR OE3 = {k['completos']} / {t} x 100 = {k['completos'] / t * 100:.1f} %")
    incompletos = t - k["completos"]
    if incompletos:
        ids = consultar(conn, """SELECT id_socio FROM v_integracion
                                 WHERE NOT (tiene_seguimiento AND tiene_rutina AND tiene_riesgo AND tiene_pago)
                                 ORDER BY id_socio LIMIT 10""")
        print(f"  Socios con registro incompleto: {incompletos} (primeros Id: "
              + ", ".join(str(i["id_socio"]) for i in ids) + ")")
    else:
        print("  Todos los socios tienen su registro completo (meta del OE3: 100 %).")
    pausa()


# ============================ GRAFICOS ============================
def crear_grafico(plt, numero, conn):
    if numero == "1":
        k = calcular_kpi(conn)
        nombres = ["Seguimiento", "Rutina", "Riesgo (ML)", "Pago", "Completo"]
        vals = [100 * k[c] / k["total"] for c in ["seguimiento", "rutina", "riesgo", "pago", "completos"]]
        fig, ax = plt.subplots(figsize=(7, 4.5))
        barras = ax.bar(nombres, vals, color=["#2a6f97"] * 4 + ["#2a9d8f"])
        ax.axhline(100, color="gray", ls="--", lw=1)
        ax.set_ylim(0, 115)
        ax.set_ylabel("% de socios con registro")
        ax.set_title(f"OE3: registros integrados en la nube ({k['total']} socios)")
        for b, v in zip(barras, vals):
            ax.text(b.get_x() + b.get_width() / 2, v + 2, f"{v:.0f}%", ha="center")
        return fig, "cloud_1_indicador_oe3"
    if numero == "2":
        conteo = {f["nivel_riesgo"]: f["n"] for f in
                  consultar(conn, "SELECT nivel_riesgo, COUNT(*) AS n FROM riesgo_socio GROUP BY nivel_riesgo")}
        valores = [conteo.get(n, 0) for n in ["Alto", "Medio", "Bajo"]]
        fig, ax = plt.subplots(figsize=(6, 4.5))
        ax.bar(["Alto", "Medio", "Bajo"], valores, color=["#c1121f", "#f4a261", "#2a9d8f"])
        for i, v in enumerate(valores):
            ax.text(i, v, int(v), ha="center", va="bottom")
        ax.set_title("Socios por nivel de riesgo (leído de la nube)")
        ax.set_ylabel("Cantidad de socios")
        return fig, "cloud_2_socios_por_riesgo"
    filas = consultar(conn, "SELECT metodo, estado, COUNT(*) AS n FROM pagos GROUP BY metodo, estado")
    tabla = pd.DataFrame(filas, columns=["metodo", "estado", "n"]).pivot_table(
        index="metodo", columns="estado", values="n", fill_value=0)
    for c in ["A tiempo", "Tardío"]:
        if c not in tabla.columns:
            tabla[c] = 0
    fig, ax = plt.subplots(figsize=(7, 4.5))
    tabla[["A tiempo", "Tardío"]].plot(kind="bar", stacked=True, ax=ax, color=["#2a9d8f", "#c1121f"], rot=0)
    ax.set_title("Pagos por método y estado (leído de la nube)")
    ax.set_xlabel("")
    ax.set_ylabel("Cantidad de pagos")
    return fig, "cloud_3_pagos"


def opcion_graficos(conn):
    if not hay_datos(conn):
        return
    try:
        import matplotlib.pyplot as plt
    except ImportError:
        encabezado("Gráficos")
        print("  Falta instalar matplotlib: Herramientas > Gestionar paquetes > matplotlib.")
        pausa()
        return
    while True:
        encabezado("Gráficos")
        print("  [1] Indicador OE3: registros integrados")
        print("  [2] Socios por nivel de riesgo")
        print("  [3] Pagos por método y estado")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "3", "0"])
        if op == "0":
            return
        fig, nombre = crear_grafico(plt, op, conn)
        fig.tight_layout()
        carpeta = os.path.join(os.path.dirname(os.path.abspath(__file__)), CARPETA_GRAFICOS)
        os.makedirs(carpeta, exist_ok=True)
        ruta = os.path.join(carpeta, nombre + ".png")
        fig.savefig(ruta, dpi=150)
        print(f"  Gráfico guardado en: {ruta}")
        print("  Se abre en una ventana; ciérrala para volver al menú.")
        plt.show()


# ============================ MENU PRINCIPAL ============================
def menu(conn):
    acciones = {"1": opcion_estado, "2": opcion_subir, "3": opcion_resumen, "4": opcion_lista,
                "5": opcion_riesgo, "6": opcion_pago, "7": opcion_vencimientos, "8": opcion_kpi,
                "9": opcion_graficos}
    while True:
        encabezado("Menú principal")
        try:
            r = consultar(conn, """SELECT (SELECT COUNT(*) FROM socios) AS s,
                                          (SELECT COUNT(*) FROM riesgo_socio WHERE nivel_riesgo = 'Alto') AS a,
                                          (SELECT COUNT(*) FROM riesgo_socio WHERE nivel_riesgo = 'Medio') AS m,
                                          (SELECT COUNT(*) FROM riesgo_socio WHERE nivel_riesgo = 'Bajo') AS b,
                                          (SELECT COUNT(*) FROM pagos) AS p""")[0]
            print(f"  Socios: {r['s']}  |  Riesgo alto: {r['a']}  |  medio: {r['m']}  |  bajo: {r['b']}"
                  f"  |  Pagos: {r['p']}")
        except psycopg2.Error:
            conn.rollback()
        print("  " + "-" * (ANCHO - 4))
        print("  [1] Estado de la nube")
        print("  [2] Subir datos a la nube (CSV)")
        print("  [3] Panel resumen (administración)")
        print("  [4] Lista de socios y ficha (entrenadores)")
        print("  [5] Socios por nivel de riesgo")
        print("  [6] Registrar pago (recepción)")
        print("  [7] Vencimientos de membresía")
        print("  [8] Indicador OE3: registros integrados")
        print("  [9] Gráficos")
        print("  [0] Salir")
        op = pedir_menu(list(acciones) + ["0"])
        if op == "0":
            print("\n  Fin del programa.")
            return
        try:
            acciones[op](conn)
        except psycopg2.Error as e:
            conn.rollback()
            print("\n  Error de base de datos:", str(e).strip())
            pausa()


def main():
    print("Conectando a la nube...")
    conn = conectar()
    try:
        crear_esquema(conn)
        menu(conn)
    finally:
        conn.close()


if __name__ == "__main__":
    main()