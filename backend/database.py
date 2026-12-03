# -*- coding: utf-8 -*-
"""
GET FITNESS GYM - Capa de acceso a PostgreSQL/Supabase.

Centraliza la conexión y las operaciones de carga/consulta reutilizando las
constantes de columnas del módulo cloud_get_fitness_gym.py para no romper la
compatibilidad con los CSV generados por el módulo de Machine Learning.
"""
from __future__ import annotations

import os
import sys
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Iterable, Sequence

import pandas as pd
import psycopg2
from dotenv import load_dotenv
from psycopg2.extras import RealDictCursor, execute_values

BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent

# El .env puede vivir en backend/ o en la raíz del repositorio.
load_dotenv(BACKEND_DIR / ".env", override=False)
load_dotenv(ROOT_DIR / ".env", override=False)

if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import cloud_get_fitness_gym as cloud  # noqa: E402  (necesita ROOT_DIR en sys.path)


# --------------------------------------------------------------------------- #
# Configuración y conexión
# --------------------------------------------------------------------------- #
def get_database_url() -> str:
    """Devuelve DATABASE_URL o falla con un mensaje accionable."""
    url = os.getenv("DATABASE_URL", "").strip()
    marcadores = ("xxxx", "[YOUR-PASSWORD]", "[YOUR-DATABASE-PASSWORD]")
    if not url or any(m in url for m in marcadores):
        raise RuntimeError(
            "Falta DATABASE_URL válida. Copia backend/.env.example a backend/.env "
            "y pega la URI 'Session pooler' de Supabase."
        )
    return url


def conectar() -> psycopg2.extensions.connection:
    """Abre una conexión con filas tipo diccionario."""
    return psycopg2.connect(
        get_database_url(),
        cursor_factory=RealDictCursor,
        connect_timeout=10,
    )


@contextmanager
def get_connection():
    """Context manager que confirma, revierte y cierra la conexión."""
    conn = conectar()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# --------------------------------------------------------------------------- #
# Helpers de consulta
# --------------------------------------------------------------------------- #
def fetch_all(conn, sql: str, params: Sequence[Any] | None = None) -> list:
    with conn.cursor() as cur:
        cur.execute(sql, tuple(params) if params is not None else None)
        return cur.fetchall() if cur.description else []


def fetch_one(conn, sql: str, params: Sequence[Any] | None = None):
    with conn.cursor() as cur:
        cur.execute(sql, tuple(params) if params is not None else None)
        return cur.fetchone() if cur.description else None


def execute(conn, sql: str, params: Sequence[Any] | None = None) -> int:
    with conn.cursor() as cur:
        cur.execute(sql, tuple(params) if params is not None else None)
        return cur.rowcount


def execute_many(conn, sql: str, filas: Iterable[tuple], page_size: int = 300) -> None:
    with conn.cursor() as cur:
        execute_values(cur, sql, list(filas), page_size=page_size)


def crear_esquema(conn) -> None:
    """Ejecuta schema.sql completo (idempotente)."""
    ruta = ROOT_DIR / "schema.sql"
    if not ruta.exists():
        raise FileNotFoundError(f"No se encontró {ruta}")
    with conn.cursor() as cur:
        cur.execute(ruta.read_text(encoding="utf-8"))


# --------------------------------------------------------------------------- #
# Conversión de datos CSV -> PostgreSQL
# --------------------------------------------------------------------------- #
def _limpio(valor: Any) -> Any:
    if valor is None:
        return None
    try:
        if bool(pd.isna(valor)):
            return None
    except (TypeError, ValueError):
        pass
    return valor


def _convertir(valor: Any, decimal: bool = False) -> Any:
    valor = _limpio(valor)
    if valor is None:
        return None
    if isinstance(valor, str):
        return valor
    return round(float(valor), 1) if decimal else int(round(float(valor)))


def _texto(valor: Any) -> str | None:
    valor = _limpio(valor)
    return None if valor is None else str(valor)


# --------------------------------------------------------------------------- #
# Carga de datos del Machine Learning
# --------------------------------------------------------------------------- #
def upsert_socios(conn, socios: pd.DataFrame) -> int:
    """Inserta/actualiza socios usando exactamente COLUMNAS_SOCIO."""
    cols = cloud.COLUMNAS_SOCIO
    faltan = [c for c in cols if c not in socios.columns]
    if faltan:
        raise ValueError(f"socios.csv no tiene las columnas: {', '.join(faltan)}")

    filas = [
        tuple(_convertir(fila[c], c in cloud.DECIMALES) for c in cols)
        for _, fila in socios.iterrows()
    ]
    if not filas:
        return 0

    sql = (
        f"INSERT INTO socios ({', '.join(cols)}) VALUES %s "
        "ON CONFLICT (id_socio) DO UPDATE SET "
        + ", ".join(f"{c} = EXCLUDED.{c}" for c in cols[1:])
    )
    execute_many(conn, sql, filas, page_size=300)
    return len(filas)


def upsert_riesgo(conn, riesgo: pd.DataFrame, ids_validos: set[int] | None = None) -> int:
    """Inserta/actualiza riesgo_socio usando exactamente COLUMNAS_RIESGO."""
    cols = cloud.COLUMNAS_RIESGO
    faltan = [c for c in cols if c not in riesgo.columns]
    if faltan:
        raise ValueError(f"riesgo_socio.csv no tiene las columnas: {', '.join(faltan)}")

    trabajo = riesgo.copy()
    if ids_validos is not None:
        trabajo = trabajo[trabajo["id_socio"].isin(ids_validos)]

    def probabilidad(valor: Any) -> float | None:
        valor = _limpio(valor)
        return None if valor is None else float(valor)

    filas = [
        (
            _convertir(fila["id_socio"]),
            probabilidad(fila["prob_abandono"]),
            _texto(fila["nivel_riesgo"]),
            _texto(fila["accion_seguimiento"]),
            _texto(fila["rutina_recomendada"]),
            _texto(fila["rutina_actual"]),
            _convertir(fila["cambiar_rutina"]),
        )
        for _, fila in trabajo.iterrows()
    ]
    if not filas:
        return 0

    sql = (
        f"INSERT INTO riesgo_socio ({', '.join(cols)}) VALUES %s "
        "ON CONFLICT (id_socio) DO UPDATE SET "
        + ", ".join(f"{c} = EXCLUDED.{c}" for c in cols[1:])
    )
    execute_many(conn, sql, filas, page_size=300)
    return len(filas)


# --------------------------------------------------------------------------- #
# Pagos con FitChain
# --------------------------------------------------------------------------- #
def upsert_pago(conn, pago: dict, bloque: dict, cobranza: dict | None = None) -> int:
    """
    Inserta/actualiza un pago ya sellado en FitChain.

    El id_pago numérico lo genera SERIAL; el enlace con la cadena se mantiene en
    id_pago_blockchain (PAG-000001) y hash_transaccion (= pago['hash_pago']).

    `pago` debe contener SOLO los campos canónicos de FitChain, porque el hash se
    calcula sobre ese diccionario. Los datos de cobranza (monto_plan, saldo,
    estado_pago, fecha_limite_pago, tipo e id_pago_padre) viajan aparte en
    `cobranza` y se guardan únicamente en PostgreSQL.
    """
    plan = int(pago["plan_meses"])
    monto = float(pago["monto"])
    precio = float(cloud.PRECIOS.get(plan, monto))
    cobranza = cobranza or {}

    monto_plan = cobranza.get("monto_plan")
    monto_plan = float(monto_plan) if monto_plan is not None else precio

    saldo = cobranza.get("saldo")
    saldo = max(0.0, monto_plan - monto) if saldo is None else float(saldo)
    estado_pago = str(
        cobranza.get("estado_pago") or ("pendiente" if saldo > 0.009 else "pagado")
    )
    tipo = str(cobranza.get("tipo") or "membresia")
    fecha_limite_pago = cobranza.get("fecha_limite_pago")
    if estado_pago == "pendiente" and fecha_limite_pago is None:
        dias = int(os.getenv("PAGO_GRACE_DIAS", "7"))
        fecha_limite_pago = pago["fecha_pago"] + timedelta(days=dias)

    sql = """
        INSERT INTO pagos (
            id_socio, plan_meses, monto, metodo, fecha_pago, fecha_limite, estado,
            hash_transaccion, id_pago_blockchain, fecha_vencimiento_fitchain,
            dias_retraso, bloque_indice, bloque_hash, bloque_nonce, bloque_timestamp,
            monto_plan, saldo, estado_pago, fecha_limite_pago, tipo, id_pago_padre
        ) VALUES %s
        ON CONFLICT (id_pago_blockchain) DO UPDATE SET
            plan_meses = EXCLUDED.plan_meses,
            monto = EXCLUDED.monto,
            metodo = EXCLUDED.metodo,
            fecha_pago = EXCLUDED.fecha_pago,
            fecha_limite = EXCLUDED.fecha_limite,
            estado = EXCLUDED.estado,
            hash_transaccion = EXCLUDED.hash_transaccion,
            fecha_vencimiento_fitchain = EXCLUDED.fecha_vencimiento_fitchain,
            dias_retraso = EXCLUDED.dias_retraso,
            bloque_indice = EXCLUDED.bloque_indice,
            bloque_hash = EXCLUDED.bloque_hash,
            bloque_nonce = EXCLUDED.bloque_nonce,
            bloque_timestamp = EXCLUDED.bloque_timestamp,
            monto_plan = EXCLUDED.monto_plan,
            saldo = EXCLUDED.saldo,
            estado_pago = EXCLUDED.estado_pago,
            fecha_limite_pago = EXCLUDED.fecha_limite_pago,
            tipo = EXCLUDED.tipo,
            id_pago_padre = EXCLUDED.id_pago_padre
        RETURNING id_pago
    """
    fila = (
        int(pago["id_socio"]),
        plan,
        monto,
        str(pago["metodo"]),
        pago["fecha_pago"],
        pago["fecha_vencimiento"],
        str(pago["estado"]),
        str(pago["hash_pago"]),
        str(pago["id_pago"]),
        pago["fecha_vencimiento"],
        int(pago.get("dias_retraso", 0)),
        int(bloque["indice"]),
        str(bloque["hash"]),
        int(bloque["nonce"]),
        datetime.fromisoformat(bloque["timestamp"]),
        monto_plan,
        saldo,
        estado_pago,
        fecha_limite_pago,
        tipo,
        cobranza.get("id_pago_padre"),
    )
    with conn.cursor() as cur:
        execute_values(cur, sql, [fila], page_size=1)
        fila_devuelta = cur.fetchone()
        return int(fila_devuelta["id_pago"]) if fila_devuelta else 0
