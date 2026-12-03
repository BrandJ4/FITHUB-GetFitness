# -*- coding: utf-8 -*-
"""
GET FITNESS GYM - Backend FastAPI.

Expone REST:
  - consulta/carga de datos (socios, riesgo_socio, vistas y KPIs);
  - inferencia ML reutilizando modelo_abandono.joblib y modelo_rutinas.joblib;
  - registro/verificación/auditoría de pagos con FitChain Ledger.

No incluye frontend. La cadena y los modelos se leen desde data/.
"""
from __future__ import annotations

import calendar
import io
import json
import logging
import os
import re
import sys
import threading
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, List, Literal, Optional

import joblib
import pandas as pd
import psycopg2
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

# --------------------------------------------------------------------------- #
# Rutas y configuración
# --------------------------------------------------------------------------- #
BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent

load_dotenv(BACKEND_DIR / ".env", override=False)
load_dotenv(ROOT_DIR / ".env", override=False)

for _ruta in (str(ROOT_DIR), str(BACKEND_DIR)):
    if _ruta not in sys.path:
        sys.path.insert(0, _ruta)

import cloud_get_fitness_gym as cloud  # noqa: E402
import ml_get_fitness_gym as ml  # noqa: E402
import GETFITNESS_blockchain as fitchain  # noqa: E402
import database as db  # noqa: E402
import auth as authlib  # noqa: E402
import rutinas as catalogo_rutinas  # noqa: E402
from xlsx import crear_xlsx  # noqa: E402


def _ruta_config(nombre: str, defecto: str) -> Path:
    valor = os.getenv(nombre, defecto).strip()
    ruta = Path(valor).expanduser()
    if not ruta.is_absolute():
        ruta = ROOT_DIR / ruta
    return ruta.resolve()


DATA_DIR = _ruta_config("DATA_DIR", "data")
RUTA_SOCIOS_CSV = _ruta_config("RUTA_SOCIOS_CSV", str(DATA_DIR / "socios.csv"))
RUTA_RIESGO_CSV = _ruta_config("RUTA_RIESGO_CSV", str(DATA_DIR / "riesgo_socio.csv"))
RUTA_MODELO_ABANDONO = _ruta_config(
    "RUTA_MODELO_ABANDONO", str(DATA_DIR / "modelo_abandono.joblib")
)
RUTA_MODELO_RUTINAS = _ruta_config(
    "RUTA_MODELO_RUTINAS", str(DATA_DIR / "modelo_rutinas.joblib")
)
RUTA_CADENA = _ruta_config("RUTA_CADENA", str(DATA_DIR / "blockchain_pagos.json"))
RUTA_ANCLA = _ruta_config("RUTA_ANCLA", str(DATA_DIR / "ancla_admin.json"))
RUTA_HISTORICO = _ruta_config(
    "RUTA_HISTORICO", str(DATA_DIR / "historico_cobranza.json")
)
RUTA_REPORTE_ML = _ruta_config(
    "RUTA_REPORTE_ML", str(DATA_DIR / "historial_pagos.csv")
)

# Redirección obligatoria: los módulos originales usan rutas relativas al CWD.
ml.ARCHIVO_SOCIOS = str(RUTA_SOCIOS_CSV)
ml.ARCHIVO_RESULTADOS = str(RUTA_RIESGO_CSV)
cloud.ARCHIVO_SOCIOS = str(RUTA_SOCIOS_CSV)
cloud.ARCHIVO_RESULTADOS = str(RUTA_RIESGO_CSV)
fitchain.ARCHIVO_SOCIOS = str(RUTA_SOCIOS_CSV)
fitchain.ARCHIVO_RIESGO = str(RUTA_RIESGO_CSV)
fitchain.ARCHIVO_CADENA = str(RUTA_CADENA)
fitchain.ARCHIVO_ANCLA = str(RUTA_ANCLA)
fitchain.ARCHIVO_HISTORICO = str(RUTA_HISTORICO)
fitchain.ARCHIVO_REPORTE_ML = str(RUTA_REPORTE_ML)

logging.basicConfig(level=os.getenv("LOG_LEVEL", "info").upper())
logger = logging.getLogger("getfitness")

# --------------------------------------------------------------------------- #
# Estado global
# --------------------------------------------------------------------------- #
rf_model: Any = None
knn_model: Any = None
cadena: Any = None
ancla: Optional[dict] = None
CHAIN_LOCK = threading.Lock()


def cargar_modelos():
    for ruta in (RUTA_MODELO_ABANDONO, RUTA_MODELO_RUTINAS):
        if not ruta.exists():
            raise RuntimeError(f"No se encontró el modelo entrenado: {ruta}")
    rf = joblib.load(RUTA_MODELO_ABANDONO)
    knn = joblib.load(RUTA_MODELO_RUTINAS)
    if not hasattr(rf, "predict_proba"):
        raise RuntimeError("modelo_abandono.joblib no expone predict_proba")
    if not hasattr(knn, "predict"):
        raise RuntimeError("modelo_rutinas.joblib no expone predict")
    return rf, knn


def cargar_ancla() -> Optional[dict]:
    try:
        return json.loads(RUTA_ANCLA.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def cargar_cadena():
    """Carga la cadena real; si no existe y tampoco hay ancla, crea el genesis."""
    if RUTA_CADENA.exists():
        return fitchain.FitChain.cargar(str(RUTA_CADENA))
    if RUTA_ANCLA.exists():
        raise RuntimeError(
            f"Existe {RUTA_ANCLA} pero no {RUTA_CADENA}. Restaura blockchain_pagos.json."
        )
    nueva = fitchain.FitChain()
    nueva.guardar(str(RUTA_CADENA))
    fitchain.sellar_ancla(nueva)
    return nueva


def persistir_cadena() -> Optional[dict]:
    """Guarda cadena y ancla con la lógica original de FitChain."""
    cadena.guardar(str(RUTA_CADENA))
    fitchain.sellar_ancla(cadena)
    return cargar_ancla()


def startup() -> None:
    global rf_model, knn_model, cadena, ancla
    rf_model, knn_model = cargar_modelos()
    cadena = cargar_cadena()
    ancla = cargar_ancla()
    valido, errores = cadena.validar(ancla)
    if not valido:
        logger.warning("FitChain iniciada con alertas de integridad: %s", errores)
    logger.info(
        "FitChain cargada: %s bloques, %s operaciones, dificultad=%s",
        len(cadena.cadena),
        cadena.total_pagos(),
        cadena.dificultad,
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    startup()
    yield


# --------------------------------------------------------------------------- #
# Aplicación y CORS
# --------------------------------------------------------------------------- #
app = FastAPI(
    title="GET FITNESS GYM API",
    description="Backend REST para Supabase + ML + FitChain Ledger",
    version="1.0.0",
    lifespan=lifespan,
)

_origenes = [o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origenes or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PAGO_GRACE_DIAS = int(os.getenv("PAGO_GRACE_DIAS", "7"))
RUTAS_PUBLICAS = {
    "/health",
    "/auth/login",
    "/docs",
    "/redoc",
    "/openapi.json",
    "/docs/oauth2-redirect",
}


def _respuesta_401(request: Request, detalle: str) -> JSONResponse:
    respuesta = JSONResponse(status_code=401, content={"detail": detalle})
    origen = request.headers.get("origin")
    if origen:
        respuesta.headers["Access-Control-Allow-Origin"] = origen
        respuesta.headers["Access-Control-Allow-Credentials"] = "true"
        respuesta.headers["Vary"] = "Origin"
    return respuesta


@app.middleware("http")
async def exigir_sesion(request: Request, call_next):
    """Toda la API salvo /health y /auth/login exige un token de sesión válido."""
    ruta = request.url.path
    if (
        request.method == "OPTIONS"
        or ruta in RUTAS_PUBLICAS
        or ruta.startswith("/docs/")
    ):
        return await call_next(request)

    cabecera = request.headers.get("authorization", "")
    if not cabecera.lower().startswith("bearer "):
        return _respuesta_401(request, "Inicia sesión para usar la API.")
    datos = authlib.leer_token(cabecera.split(" ", 1)[1].strip())
    if not datos:
        return _respuesta_401(request, "La sesión expiró o el token no es válido.")
    request.state.usuario = datos
    return await call_next(request)


def usuario_actual(request: Request) -> dict[str, Any]:
    datos = getattr(request.state, "usuario", None)
    if not datos:
        raise HTTPException(status_code=401, detail="Sesión requerida.")
    return datos


def roles(*permitidos: str):
    """Dependencia de autorización por rol."""

    def verificar(usuario: dict[str, Any] = Depends(usuario_actual)) -> dict[str, Any]:
        if str(usuario.get("rol")) not in permitidos:
            raise HTTPException(
                status_code=403,
                detail=f"Tu rol no tiene permiso. Roles permitidos: {', '.join(permitidos)}.",
            )
        return usuario

    return verificar


# --------------------------------------------------------------------------- #
# Serialización y helpers
# --------------------------------------------------------------------------- #
def _normalizar(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return float(obj)
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    if hasattr(obj, "items") and not isinstance(obj, (str, bytes)):
        return {str(k): _normalizar(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_normalizar(v) for v in obj]
    if hasattr(obj, "item") and not isinstance(obj, (str, bytes, dict)):
        try:
            return obj.item()
        except (ValueError, TypeError):
            return obj
    return obj


def _modelos():
    if rf_model is None or knn_model is None:
        raise HTTPException(status_code=503, detail="Los modelos ML no están cargados.")
    return rf_model, knn_model


def _completar_socio(datos: dict) -> dict:
    """Aplica la misma regla de ml.formulario_socio para rutina_personalizada."""
    datos = dict(datos)
    if datos.get("rutina_personalizada") is None:
        datos["rutina_personalizada"] = int(
            int(datos["tipo_rutina"])
            == ml.rutina_ideal(int(datos["objetivo"]), int(datos["nivel"]))
        )
    return datos


def _predecir(datos: dict) -> dict:
    rf, knn = _modelos()
    datos = _completar_socio(datos)
    resultado = ml.predecir_socio(datos, rf, knn)
    actual = ml.RUTINAS[int(datos["tipo_rutina"])]
    resultado["rutina_actual"] = actual
    resultado["cambiar_rutina"] = int(resultado["rutina_recomendada"] != actual)
    return resultado


def _bloque_resumen(bloque: dict) -> dict:
    return {
        "indice": bloque["indice"],
        "timestamp": bloque["timestamp"],
        "nonce": bloque["nonce"],
        "hash": bloque["hash"],
        "hash_previo": bloque["hash_previo"],
        "operaciones": len(bloque["pagos"]),
    }


def _sumar_meses(fecha: date, meses: int) -> date:
    """Suma meses respetando el último día del mes."""
    total = fecha.month - 1 + int(meses)
    anio = fecha.year + total // 12
    mes = total % 12 + 1
    dia = min(fecha.day, calendar.monthrange(anio, mes)[1])
    return date(anio, mes, dia)


def _precio_plan(plan_meses: int) -> float:
    return float(cloud.PRECIOS[int(plan_meses)])


def _anular_vencidos(conn) -> int:
    """Anula planes parciales cuyo plazo de pago ya venció."""
    return db.execute(
        conn,
        """
        UPDATE pagos
        SET estado_pago = 'anulado'
        WHERE estado_pago = 'pendiente'
          AND COALESCE(tipo, 'membresia') = 'membresia'
          AND fecha_limite_pago IS NOT NULL
          AND fecha_limite_pago < CURRENT_DATE
        """,
    )


def _email_valido(email: str) -> bool:
    return bool(re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip()))


def _slug_email(nombre: str, id_socio: int) -> str:
    base = re.sub(r"[^a-z0-9]+", ".", nombre.lower()).strip(".")
    return f"{base or 'socio'}.{id_socio}@fithub.pe"


# --------------------------------------------------------------------------- #
# Esquemas de petición
# --------------------------------------------------------------------------- #
class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=1, max_length=200)


class SocioBase(BaseModel):
    edad: int = Field(ge=16, le=100)
    meses_antiguedad: int = Field(ge=1, le=120)
    visitas_semana: float = Field(ge=0, le=7)
    dias_desde_ultima_visita: int = Field(ge=0, le=365)
    variacion_asistencia: float = Field(ge=-100, le=100)
    plan_meses: Literal[1, 3, 6]
    rutina_personalizada: Optional[int] = Field(default=None, ge=0, le=1)
    contactos_seguimiento: int = Field(ge=0, le=50)
    progreso_meta: float = Field(ge=0, le=100)
    satisfaccion: int = Field(ge=1, le=5)
    objetivo: Literal[0, 1, 2]
    nivel: Literal[1, 2, 3]
    tipo_rutina: Literal[0, 1, 2, 3]
    rutina_exitosa: Optional[int] = Field(default=None, ge=0, le=1)
    abandono: Optional[int] = Field(default=None, ge=0, le=1)


class SocioCreate(BaseModel):
    """Alta de socio con identidad y solo las variables que la recepción conoce.

    Los campos que alimentan RF/KNN tienen valores por defecto razonables para no
    inventar métricas en el formulario: se ajustan después con el entrenador.
    """

    id_socio: Optional[int] = Field(default=None, ge=1)
    nombre: str = Field(min_length=3, max_length=120)
    dni: str = Field(min_length=8, max_length=8, pattern=r"^\d{8}$")
    telefono: Optional[str] = Field(default=None, max_length=15)
    email: Optional[str] = Field(default=None, max_length=160)
    fecha_nacimiento: Optional[date] = None
    activo: Optional[int] = Field(default=1, ge=0, le=1)

    plan_meses: Literal[1, 3, 6] = 3
    objetivo: Literal[0, 1, 2] = 0
    nivel: Literal[1, 2, 3] = 1
    tipo_rutina: Literal[0, 1, 2, 3] = 3
    edad: Optional[int] = Field(default=None, ge=16, le=100)
    meses_antiguedad: int = Field(default=1, ge=1, le=120)
    visitas_semana: float = Field(default=3, ge=0, le=7)
    dias_desde_ultima_visita: int = Field(default=0, ge=0, le=365)
    variacion_asistencia: float = Field(default=0, ge=-100, le=100)
    rutina_personalizada: Optional[int] = Field(default=None, ge=0, le=1)
    contactos_seguimiento: int = Field(default=0, ge=0, le=50)
    progreso_meta: float = Field(default=0, ge=0, le=100)
    satisfaccion: int = Field(default=4, ge=1, le=5)


class LoteRequest(BaseModel):
    socios: List[SocioBase]


class PagoCreate(BaseModel):
    id_socio: int = Field(ge=1)
    plan_meses: Literal[1, 3, 6]
    metodo: str
    fecha_vencimiento: Optional[date] = None
    fecha_pago: Optional[date] = None
    monto: Optional[float] = Field(default=None, gt=0)
    fecha_limite_pago: Optional[date] = None
    id_pago_padre: Optional[int] = Field(default=None, ge=1)


class SocioUpdate(BaseModel):
    """Actualización parcial de identidad y variables que alimentan RF/KNN."""

    nombre: Optional[str] = Field(default=None, min_length=3, max_length=120)
    dni: Optional[str] = Field(default=None, min_length=8, max_length=8, pattern=r"^\d{8}$")
    telefono: Optional[str] = Field(default=None, max_length=15)
    email: Optional[str] = Field(default=None, max_length=160)
    fecha_nacimiento: Optional[date] = None
    activo: Optional[int] = Field(default=None, ge=0, le=1)

    edad: Optional[int] = Field(default=None, ge=16, le=100)
    meses_antiguedad: Optional[int] = Field(default=None, ge=1, le=120)
    visitas_semana: Optional[float] = Field(default=None, ge=0, le=7)
    dias_desde_ultima_visita: Optional[int] = Field(default=None, ge=0, le=365)
    variacion_asistencia: Optional[float] = Field(default=None, ge=-100, le=100)
    plan_meses: Optional[Literal[1, 3, 6]] = None
    contactos_seguimiento: Optional[int] = Field(default=None, ge=0, le=50)
    progreso_meta: Optional[float] = Field(default=None, ge=0, le=100)
    satisfaccion: Optional[int] = Field(default=None, ge=1, le=5)
    objetivo: Optional[Literal[0, 1, 2]] = None
    nivel: Optional[Literal[1, 2, 3]] = None
    tipo_rutina: Optional[Literal[0, 1, 2, 3]] = None
    rutina_personalizada: Optional[int] = Field(default=None, ge=0, le=1)


class AsistenciaCreate(BaseModel):
    id_socio: int = Field(ge=1)
    fecha: Optional[date] = None
    metodo: Literal["qr", "manual", "busqueda", "recepcion"] = "manual"
    forzar: bool = False


class CheckRutina(BaseModel):
    fecha: Optional[date] = None
    dia: int = Field(ge=1, le=7)
    ejercicio: str = Field(min_length=2, max_length=120)
    completado: bool = True


class ObservacionCreate(BaseModel):
    texto: str = Field(min_length=3, max_length=2000)


# --------------------------------------------------------------------------- #
# Salud y administración
# --------------------------------------------------------------------------- #
@app.get("/health")
def health():
    db_estado: dict[str, Any] = {"ok": False}
    try:
        with db.get_connection() as conn:
            fila = db.fetch_one(
                conn,
                """
                SELECT (SELECT COUNT(*) FROM socios) AS socios,
                       (SELECT COUNT(*) FROM riesgo_socio) AS riesgo,
                       (SELECT COUNT(*) FROM pagos) AS pagos,
                       (SELECT COUNT(*) FROM usuarios) AS usuarios,
                       (SELECT COUNT(*) FROM asistencias) AS asistencias,
                       (SELECT COUNT(*) FROM pagos WHERE estado_pago = 'pendiente') AS pagos_pendientes,
                       (SELECT COALESCE(SUM(saldo), 0) FROM pagos
                        WHERE estado_pago = 'pendiente') AS saldo_pendiente
                """,
            )
        db_estado = {"ok": True, "conteos": _normalizar(fila)}
    except (psycopg2.Error, RuntimeError) as exc:
        db_estado = {"ok": False, "error": str(exc).strip()}

    fit_valido, errores = (False, ["FitChain no cargada"])
    if cadena is not None:
        fit_valido, errores = cadena.validar(ancla)

    modelos_ok = rf_model is not None and knn_model is not None
    estado = "ok" if db_estado["ok"] and modelos_ok and fit_valido else "degradado"
    return {
        "estado": estado,
        "base_de_datos": db_estado,
        "modelos": {
            "cargados": modelos_ok,
            "abandono": str(RUTA_MODELO_ABANDONO),
            "rutinas": str(RUTA_MODELO_RUTINAS),
        },
        "fitchain": {
            "valido": fit_valido,
            "errores": errores,
            "bloques": len(cadena.cadena) if cadena else 0,
            "operaciones": cadena.total_pagos() if cadena else 0,
            "dificultad": cadena.dificultad if cadena else None,
            "ancla": ancla,
        },
    }


# --------------------------------------------------------------------------- #
# Autenticación real: correo o DNI + contraseña
# --------------------------------------------------------------------------- #
@app.post("/auth/login")
def iniciar_sesion(payload: LoginRequest):
    identificador = payload.email.strip()
    try:
        with db.get_connection() as conn:
            fila = db.fetch_one(
                conn,
                """
                SELECT u.id_usuario, u.email, u.password_hash, u.rol,
                       u.nombre AS usuario_nombre, u.id_socio, u.activo,
                       s.nombre AS socio_nombre, s.dni, s.telefono
                FROM usuarios u
                LEFT JOIN socios s ON s.id_socio = u.id_socio
                WHERE lower(u.email) = lower(%s)
                   OR (%s ~ '^[0-9]{8}$' AND s.dni = %s)
                ORDER BY (lower(u.email) = lower(%s)) DESC
                LIMIT 1
                """,
                (identificador, identificador, identificador, identificador),
            )
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(
            status_code=503,
            detail={"mensaje": "No se pudo consultar usuarios.", "error": str(exc).strip()},
        )

    if fila is None or not authlib.verificar_password(payload.password, fila["password_hash"]):
        raise HTTPException(status_code=401, detail="Correo/DNI o contraseña incorrectos.")
    if int(fila.get("activo") or 0) != 1:
        raise HTTPException(status_code=403, detail="La cuenta está desactivada.")

    nombre = fila.get("socio_nombre") or fila.get("usuario_nombre")
    usuario = {
        "id_usuario": int(fila["id_usuario"]),
        "email": fila["email"],
        "rol": fila["rol"],
        "nombre": nombre,
        "id_socio": int(fila["id_socio"]) if fila.get("id_socio") is not None else None,
        "dni": fila.get("dni"),
        "telefono": fila.get("telefono"),
    }
    token = authlib.crear_token(
        {
            "sub": usuario["id_usuario"],
            "email": usuario["email"],
            "rol": usuario["rol"],
            "nombre": usuario["nombre"],
            "id_socio": usuario["id_socio"],
        }
    )
    return {
        "token": token,
        "usuario": usuario,
        "expira_en_horas": authlib.HORAS_TOKEN,
    }


@app.get("/auth/me")
def sesion_actual(usuario: dict[str, Any] = Depends(usuario_actual)):
    with db.get_connection() as conn:
        fila = db.fetch_one(
            conn,
            """
            SELECT u.id_usuario, u.email, u.rol, u.activo,
                   COALESCE(s.nombre, u.nombre) AS nombre,
                   u.id_socio, s.dni, s.telefono
            FROM usuarios u
            LEFT JOIN socios s ON s.id_socio = u.id_socio
            WHERE u.id_usuario = %s
            """,
            (usuario.get("sub"),),
        )
    if fila is None or int(fila.get("activo") or 0) != 1:
        raise HTTPException(status_code=401, detail="La cuenta ya no está disponible.")
    return _normalizar(fila)


@app.post("/admin/esquema")
def aplicar_esquema(usuario: dict[str, Any] = Depends(roles("admin"))):
    try:
        with db.get_connection() as conn:
            db.crear_esquema(conn)
    except (psycopg2.Error, OSError, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())
    return {"ok": True, "archivo": "schema.sql", "aplicado_por": usuario.get("email")}


# --------------------------------------------------------------------------- #
# Datos: socios, riesgo y vistas
# --------------------------------------------------------------------------- #
@app.get("/socios")
def listar_socios(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=2000),
    nivel_riesgo: Optional[str] = Query(None),
    q: Optional[str] = Query(None, min_length=1, max_length=120),
):
    if nivel_riesgo is not None and nivel_riesgo not in fitchain.NIVELES:
        raise HTTPException(
            status_code=400,
            detail=f"nivel_riesgo debe ser uno de {fitchain.NIVELES}",
        )
    condiciones: list[str] = []
    params: list[Any] = []
    if nivel_riesgo is not None:
        condiciones.append("r.nivel_riesgo = %s")
        params.append(nivel_riesgo)
    if q is not None:
        patron = f"%{q.strip()}%"
        condiciones.append(
            "(s.nombre ILIKE %s OR s.dni ILIKE %s OR CAST(s.id_socio AS TEXT) LIKE %s)"
        )
        params.extend([patron, patron, patron])
    where = "WHERE " + " AND ".join(condiciones) if condiciones else ""
    sql = f"""
        SELECT s.*, r.prob_abandono, r.nivel_riesgo, r.accion_seguimiento,
               r.rutina_recomendada, r.rutina_actual, r.cambiar_rutina
        FROM socios s
        LEFT JOIN riesgo_socio r ON r.id_socio = s.id_socio
        {where}
        ORDER BY s.id_socio
        LIMIT %s OFFSET %s
    """
    params.extend([limit, skip])
    with db.get_connection() as conn:
        return [_normalizar(fila) for fila in db.fetch_all(conn, sql, params)]


@app.get("/socios/{id_socio}")
def detalle_socio(id_socio: int):
    sql = """
        SELECT s.*,
               r.prob_abandono, r.nivel_riesgo, r.accion_seguimiento,
               r.rutina_recomendada, r.rutina_actual, r.cambiar_rutina,
               u.id_pago AS ultimo_pago_id, u.plan_meses AS plan_pago, u.monto,
               u.monto_plan, u.saldo, u.estado, u.estado_pago, u.estado_efectivo,
               u.metodo, u.fecha_pago, u.fecha_vencimiento, u.fecha_limite_pago,
               u.hash_transaccion, u.id_pago_blockchain, u.bloque_indice, u.bloque_hash
        FROM socios s
        LEFT JOIN riesgo_socio r ON r.id_socio = s.id_socio
        LEFT JOIN v_ultimo_pago u ON u.id_socio = s.id_socio
        WHERE s.id_socio = %s
    """
    with db.get_connection() as conn:
        fila = db.fetch_one(conn, sql, (id_socio,))
    if fila is None:
        raise HTTPException(status_code=404, detail=f"No existe el socio {id_socio}")
    return _normalizar(fila)


# --------------------------------------------------------------------------- #
# Ficha ampliada: edición, borrado, historial exportable y operaciones
# --------------------------------------------------------------------------- #
VARIABLES_MODELO = {
    "edad", "meses_antiguedad", "visitas_semana", "dias_desde_ultima_visita",
    "variacion_asistencia", "plan_meses", "rutina_personalizada",
    "contactos_seguimiento", "progreso_meta", "satisfaccion", "objetivo",
    "nivel", "tipo_rutina",
}
IDENTIDAD = {"nombre", "dni", "telefono", "email", "fecha_nacimiento", "activo"}


def _socio_o_404(conn, id_socio: int) -> dict:
    fila = db.fetch_one(conn, "SELECT * FROM socios WHERE id_socio = %s", (id_socio,))
    if fila is None:
        raise HTTPException(status_code=404, detail=f"No existe el socio {id_socio}")
    return dict(fila)


def _puede_ver(id_socio: int, usuario: dict[str, Any]) -> bool:
    return str(usuario.get("rol")) != "socio" or int(usuario.get("id_socio") or 0) == id_socio


def _rango_periodo(periodo: str) -> tuple[date, date, str]:
    """Devuelve desde, hasta y unidad (día o mes) para los filtros de la UI."""
    hoy = date.today()
    valor = (periodo or "mes").strip().lower()
    if valor in {"dia", "día", "1d"}:
        return hoy, hoy, "dia"
    if valor in {"semana", "7d"}:
        return hoy - timedelta(days=6), hoy, "dia"
    if valor in {"anio", "año", "12m"}:
        total_meses = hoy.year * 12 + hoy.month - 1 - 11
        return date(total_meses // 12, total_meses % 12 + 1, 1), hoy, "mes"
    return hoy - timedelta(days=29), hoy, "dia"


def _serie_asistencias(conn, id_socio: int | None, periodo: str) -> dict[str, Any]:
    desde, hasta, unidad = _rango_periodo(periodo)
    parametros: list[Any] = [desde, hasta]
    filtro = ""
    if id_socio is not None:
        filtro = " AND id_socio = %s"
        parametros.append(id_socio)
    filas = db.fetch_all(
        conn,
        f"""
        SELECT fecha, COUNT(*) AS n
        FROM asistencias
        WHERE fecha BETWEEN %s AND %s{filtro}
        GROUP BY fecha
        ORDER BY fecha
        """,
        parametros,
    )
    mapa: dict[str, int] = {str(f["fecha"]): int(f["n"]) for f in filas}

    etiquetas: list[str] = []
    valores: list[int] = []
    if unidad == "mes":
        total = hasta.year * 12 + hasta.month - 1
        inicio = desde.year * 12 + desde.month - 1
        for indice in range(inicio, total + 1):
            anio, mes = indice // 12, indice % 12 + 1
            clave = f"{anio:04d}-{mes:02d}"
            etiquetas.append(f"{mes:02d}/{anio}")
            valores.append(
                sum(v for f, v in mapa.items() if f.startswith(clave))
            )
    else:
        for i in range((hasta - desde).days + 1):
            dia = desde + timedelta(days=i)
            etiquetas.append(dia.strftime("%d/%m"))
            valores.append(mapa.get(dia.isoformat(), 0))
    return {
        "periodo": periodo,
        "desde": desde.isoformat(),
        "hasta": hasta.isoformat(),
        "total": sum(valores),
        "promedio": round(sum(valores) / max(1, len(valores)), 2),
        "etiquetas": etiquetas,
        "valores": valores,
    }


@app.get("/asistencias")
def listar_asistencias(
    id_socio: Optional[int] = Query(None, ge=1),
    desde: Optional[date] = Query(None),
    hasta: Optional[date] = Query(None),
    limit: int = Query(300, ge=1, le=2000),
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    if id_socio is not None and not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="Solo puedes consultar tu propia asistencia.")
    condiciones = []
    parametros: list[Any] = []
    if id_socio is not None:
        condiciones.append("a.id_socio = %s")
        parametros.append(id_socio)
    if desde is not None:
        condiciones.append("a.fecha >= %s")
        parametros.append(desde)
    if hasta is not None:
        condiciones.append("a.fecha <= %s")
        parametros.append(hasta)
    where = "WHERE " + " AND ".join(condiciones) if condiciones else ""
    parametros.append(limit)
    with db.get_connection() as conn:
        filas = db.fetch_all(
            conn,
            f"""
            SELECT a.*, s.nombre, s.dni
            FROM asistencias a
            JOIN socios s ON s.id_socio = a.id_socio
            {where}
            ORDER BY a.fecha DESC, a.id_asistencia DESC
            LIMIT %s
            """,
            parametros,
        )
    return [_normalizar(f) for f in filas]


@app.get("/asistencias/resumen")
def resumen_asistencias(
    periodo: str = Query("semana"),
    id_socio: Optional[int] = Query(None, ge=1),
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    if id_socio is not None and not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="Solo puedes consultar tu propia asistencia.")
    with db.get_connection() as conn:
        serie = _serie_asistencias(conn, id_socio, periodo)
        filtro = "WHERE id_socio = %s" if id_socio is not None else ""
        params = (id_socio,) if id_socio is not None else ()
        por_metodo = db.fetch_all(
            conn,
            f"""
            SELECT metodo, COUNT(*) AS n
            FROM asistencias
            {filtro}
            GROUP BY metodo
            ORDER BY n DESC
            """,
            params,
        )
    serie["por_metodo"] = {str(f["metodo"]): int(f["n"]) for f in por_metodo}
    return serie


DIAS_SEMANA = ["L", "M", "X", "J", "V", "S", "D"]


def _matriz_asistencias(
    conn, periodo: str, id_socio: int | None = None
) -> dict[str, Any]:
    """Matriz socio x día para las vistas de asistencia del entrenador/socio."""
    hoy = date.today()
    valor = (periodo or "semana").strip().lower()
    if valor in {"mes", "month", "30d"}:
        desde = hoy.replace(day=1)
        unidad = "mes"
    elif valor in {"anio", "año", "year"}:
        desde = date(hoy.year, 1, 1)
        unidad = "anio"
    else:
        desde, unidad = hoy - timedelta(days=6), "semana"
    hasta = hoy

    filtro = " AND a.id_socio = %s" if id_socio is not None else ""
    parametros: list[Any] = [desde, hasta]
    if id_socio is not None:
        parametros.append(id_socio)
    marcas = db.fetch_all(
        conn,
        f"""
        SELECT a.id_socio, a.fecha
        FROM asistencias a
        WHERE a.fecha BETWEEN %s AND %s{filtro}
        """,
        parametros,
    )
    asistio: set[tuple[int, str]] = {
        (int(m["id_socio"]), str(m["fecha"])) for m in marcas
    }

    condicion_socio = "WHERE id_socio = %s" if id_socio is not None else ""
    params_socios = (id_socio,) if id_socio is not None else ()
    socios = db.fetch_all(
        conn,
        f"""
        SELECT id_socio, nombre, dni
        FROM socios
        {condicion_socio}
        ORDER BY nombre NULLS LAST, id_socio
        """,
        params_socios,
    )

    dias = [desde + timedelta(days=i) for i in range((hasta - desde).days + 1)]
    etiquetas = [d.strftime("%d") for d in dias]
    dias_semana = [DIAS_SEMANA[d.weekday()] for d in dias]

    filas = []
    for socio in socios:
        id_actual = int(socio["id_socio"])
        marcas_socio = [
            1 if (id_actual, d.isoformat()) in asistio else 0 for d in dias
        ]
        filas.append(
            {
                "id_socio": id_actual,
                "nombre": socio.get("nombre"),
                "dni": socio.get("dni"),
                "dias": marcas_socio,
                "total": sum(marcas_socio),
            }
        )

    return {
        "periodo": unidad,
        "desde": desde.isoformat(),
        "hasta": hasta.isoformat(),
        "dias": [
            {
                "fecha": d.isoformat(),
                "etiqueta": etiquetas[i],
                "semana": dias_semana[i],
            }
            for i, d in enumerate(dias)
        ],
        "socios": filas,
        "total_registros": len(marcas),
    }


@app.get("/asistencias/matriz")
def matriz_asistencias(
    periodo: str = Query("semana"),
    id_socio: Optional[int] = Query(None, ge=1),
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    if id_socio is not None and not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="Solo puedes consultar tu propia asistencia.")
    with db.get_connection() as conn:
        return _matriz_asistencias(conn, periodo, id_socio)


@app.get("/asistencias/matriz.xlsx")
def exportar_matriz_asistencias(
    periodo: str = Query("semana"),
    id_socio: Optional[int] = Query(None, ge=1),
    usuario: dict[str, Any] = Depends(roles("admin", "recepcion", "entrenador", "socio")),
):
    if id_socio is not None and not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="Solo puedes consultar tu propia asistencia.")
    with db.get_connection() as conn:
        matriz = _matriz_asistencias(conn, periodo, id_socio)
    cabecera = ["ID", "Socio", "DNI"] + [
        f"{d['semana']} {d['etiqueta']}" for d in matriz["dias"]
    ] + ["Total"]
    filas = [cabecera]
    for socio in matriz["socios"]:
        filas.append(
            [socio["id_socio"], socio["nombre"], socio["dni"]]
            + ["Sí" if valor else "" for valor in socio["dias"]]
            + [socio["total"]]
        )
    contenido = crear_xlsx([
        (
            f"Asistencia {matriz['periodo']}",
            [["Desde", matriz["desde"]], ["Hasta", matriz["hasta"]], []] + filas,
        )
    ])
    nombre = f"asistencia_{matriz['periodo']}_{matriz['desde']}.xlsx"
    return Response(
        content=contenido,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )


@app.post("/asistencias", status_code=201)
def registrar_asistencia(
    payload: AsistenciaCreate,
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    if not _puede_ver(payload.id_socio, usuario):
        raise HTTPException(status_code=403, detail="Solo puedes registrar tu propia asistencia.")
    fecha = payload.fecha or date.today()
    if fecha > date.today():
        raise HTTPException(status_code=422, detail="No se puede registrar una visita futura.")
    try:
        with db.get_connection() as conn:
            socio = _socio_o_404(conn, payload.id_socio)
            membresia = db.fetch_one(
                conn,
                "SELECT * FROM v_ultimo_pago WHERE id_socio = %s",
                (payload.id_socio,),
            )
            if membresia is None:
                raise HTTPException(
                    status_code=403,
                    detail={
                        "mensaje": "El socio no tiene una membresía registrada.",
                        "autorizado": False,
                        "id_socio": payload.id_socio,
                    },
                )
            vencimiento = membresia.get("fecha_vencimiento")
            dias = (vencimiento - fecha).days if vencimiento is not None else None
            autorizado = dias is not None and dias >= 0
            if not autorizado and not payload.forzar:
                raise HTTPException(
                    status_code=403,
                    detail={
                        "mensaje": (
                            "Membresía vencida: renueva el plan antes de registrar el ingreso."
                            if dias is not None
                            else "La membresía no tiene fecha de vencimiento."
                        ),
                        "autorizado": False,
                        "id_socio": payload.id_socio,
                        "dias_restantes": dias,
                        "membresia": _normalizar(membresia),
                    },
                )
            if not autorizado and str(usuario.get("rol")) not in ("admin", "recepcion"):
                raise HTTPException(status_code=403, detail="Solo recepción o administración puede forzar el ingreso.")

            existente = db.fetch_one(
                conn,
                "SELECT * FROM asistencias WHERE id_socio = %s AND fecha = %s",
                (payload.id_socio, fecha),
            )
            if existente is not None:
                return {
                    "registrada": False,
                    "ya_registrada": True,
                    "autorizado": autorizado,
                    "asistencia": _normalizar(existente),
                    "socio": _normalizar(socio),
                    "dias_restantes": dias,
                    "membresia": _normalizar(membresia),
                }

            fila = db.fetch_one(
                conn,
                """
                INSERT INTO asistencias (id_socio, fecha, metodo, registrado_por)
                VALUES (%s, %s, %s, %s)
                RETURNING *
                """,
                (payload.id_socio, fecha, payload.metodo, usuario.get("email")),
            )
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())

    return {
        "registrada": True,
        "ya_registrada": False,
        "autorizado": autorizado,
        "asistencia": _normalizar(fila),
        "socio": _normalizar(socio),
        "dias_restantes": dias,
        "membresia": _normalizar(membresia),
    }


@app.patch("/socios/{id_socio}")
def actualizar_socio(
    id_socio: int,
    payload: SocioUpdate,
    usuario: dict[str, Any] = Depends(roles("admin", "entrenador", "recepcion")),
):
    """Edita identidad y variables RF/KNN y, si corresponde, recalcula el riesgo."""
    cambios = payload.model_dump(exclude_unset=True, exclude_none=True)
    if not cambios:
        raise HTTPException(status_code=422, detail="No enviaste cambios para el socio.")
    if not set(cambios) & (IDENTIDAD | VARIABLES_MODELO):
        raise HTTPException(status_code=422, detail="No hay campos editables en la petición.")

    try:
        with db.get_connection() as conn:
            actual = _socio_o_404(conn, id_socio)
            if "email" in cambios:
                email = str(cambios["email"] or "").strip().lower()
                if not email or not _email_valido(email):
                    raise HTTPException(status_code=422, detail="El correo no tiene un formato válido.")
                cambios["email"] = email
                ocupado = db.fetch_one(
                    conn,
                    "SELECT id_socio FROM socios WHERE lower(email) = lower(%s) AND id_socio <> %s",
                    (email, id_socio),
                )
                if ocupado is not None:
                    raise HTTPException(status_code=409, detail="Ese correo ya pertenece a otro socio.")
            if "dni" in cambios:
                repetido = db.fetch_one(
                    conn,
                    "SELECT id_socio FROM socios WHERE dni = %s AND id_socio <> %s",
                    (cambios["dni"], id_socio),
                )
                if repetido is not None:
                    raise HTTPException(status_code=409, detail="Ese DNI ya pertenece a otro socio.")

            fusionado = {**actual, **cambios}
            if "rutina_personalizada" not in cambios and ({"objetivo", "nivel", "tipo_rutina"} & set(cambios)):
                fusionado["rutina_personalizada"] = int(
                    int(fusionado["tipo_rutina"]) == ml.rutina_ideal(int(fusionado["objetivo"]), int(fusionado["nivel"]))
                )
                cambios["rutina_personalizada"] = fusionado["rutina_personalizada"]

            columnas = list(cambios)
            db.execute(
                conn,
                f"UPDATE socios SET {', '.join(f'{c} = %s' for c in columnas)} WHERE id_socio = %s",
                [cambios[c] for c in columnas] + [id_socio],
            )
            if "nombre" in cambios or "email" in cambios or "activo" in cambios:
                db.execute(
                    conn,
                    """
                    UPDATE usuarios
                    SET nombre = COALESCE(%s, nombre),
                        email = COALESCE(%s, email),
                        activo = COALESCE(%s, activo)
                    WHERE id_socio = %s AND rol = 'socio'
                    """,
                    (
                        cambios.get("nombre"),
                        cambios.get("email"),
                        cambios.get("activo"),
                        id_socio,
                    ),
                )

            nuevo = _socio_o_404(conn, id_socio)
            prediccion = None
            if set(cambios) & VARIABLES_MODELO:
                prediccion = _predecir(nuevo)
                fila_riesgo = pd.DataFrame(
                    [
                        {
                            "id_socio": id_socio,
                            "prob_abandono": prediccion["prob_abandono"],
                            "nivel_riesgo": prediccion["nivel_riesgo"],
                            "accion_seguimiento": prediccion["accion_seguimiento"],
                            "rutina_recomendada": prediccion["rutina_recomendada"],
                            "rutina_actual": prediccion["rutina_actual"],
                            "cambiar_rutina": prediccion["cambiar_rutina"],
                        }
                    ]
                )
                db.upsert_riesgo(conn, fila_riesgo, {id_socio})
                db.execute(
                    conn,
                    """
                    INSERT INTO seguimiento_socio
                        (id_socio, fecha, visitas_semana, progreso_meta, satisfaccion, registrado_por)
                    VALUES (%s, CURRENT_DATE, %s, %s, %s, %s)
                    ON CONFLICT (id_socio, fecha) DO UPDATE SET
                        visitas_semana = EXCLUDED.visitas_semana,
                        progreso_meta = EXCLUDED.progreso_meta,
                        satisfaccion = EXCLUDED.satisfaccion,
                        registrado_por = EXCLUDED.registrado_por
                    """,
                    (
                        id_socio,
                        float(nuevo.get("visitas_semana") or 0),
                        float(nuevo.get("progreso_meta") or 0),
                        int(nuevo.get("satisfaccion") or 3),
                        usuario.get("email"),
                    ),
                )
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())

    return {
        "id_socio": id_socio,
        "socio": _normalizar(nuevo),
        "prediccion": prediccion,
        "actualizado_por": usuario.get("email"),
    }


@app.delete("/socios/{id_socio}")
def eliminar_socio(
    id_socio: int,
    usuario: dict[str, Any] = Depends(roles("admin")),
):
    try:
        with db.get_connection() as conn:
            socio = _socio_o_404(conn, id_socio)
            db.execute(conn, "DELETE FROM usuarios WHERE id_socio = %s", (id_socio,))
            db.execute(conn, "DELETE FROM socios WHERE id_socio = %s", (id_socio,))
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())
    return {
        "eliminado": True,
        "id_socio": id_socio,
        "nombre": socio.get("nombre"),
        "nota": (
            "Se eliminaron la ficha, sus pagos, asistencias, riesgo y cuenta de acceso. "
            "Los comprobantes ya sellados permanecen en FitChain como historial inmutable."
        ),
        "eliminado_por": usuario.get("email"),
    }


@app.get("/socios/{id_socio}/progreso")
def progreso_socio(
    id_socio: int,
    periodo: str = Query("mes"),
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    if not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="Solo puedes consultar tu propio progreso.")
    with db.get_connection() as conn:
        _socio_o_404(conn, id_socio)
        serie = _serie_asistencias(conn, id_socio, periodo)
        filas = db.fetch_all(
            conn,
            """
            SELECT fecha, visitas_semana, progreso_meta, satisfaccion
            FROM seguimiento_socio
            WHERE id_socio = %s AND fecha >= CURRENT_DATE - INTERVAL '365 days'
            ORDER BY fecha
            """,
            (id_socio,),
        )
    datos = [_normalizar(f) for f in filas]
    ultimo = datos[-1] if datos else {}
    satisfacciones = [float(f["satisfaccion"]) for f in datos if f.get("satisfaccion") is not None]
    return {
        "id_socio": id_socio,
        "periodo": periodo,
        "asistencias": serie,
        "seguimiento": datos,
        "actual": {
            "progreso_meta": ultimo.get("progreso_meta", 0),
            "satisfaccion": ultimo.get("satisfaccion", 0),
            "visitas_semana": ultimo.get("visitas_semana", 0),
        },
        "satisfaccion_promedio": round(sum(satisfacciones) / len(satisfacciones), 2) if satisfacciones else 0,
    }


@app.get("/socios/{id_socio}/observaciones")
def listar_observaciones(
    id_socio: int,
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    if not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="No tienes acceso a esta ficha.")
    with db.get_connection() as conn:
        _socio_o_404(conn, id_socio)
        filas = db.fetch_all(
            conn,
            """
            SELECT id_observacion, id_socio, autor, texto, creado_en
            FROM observaciones
            WHERE id_socio = %s
            ORDER BY creado_en DESC
            LIMIT 100
            """,
            (id_socio,),
        )
    return [_normalizar(f) for f in filas]


@app.post("/socios/{id_socio}/observaciones", status_code=201)
def crear_observacion(
    id_socio: int,
    payload: ObservacionCreate,
    usuario: dict[str, Any] = Depends(roles("admin", "entrenador")),
):
    try:
        with db.get_connection() as conn:
            _socio_o_404(conn, id_socio)
            fila = db.fetch_one(
                conn,
                """
                INSERT INTO observaciones (id_socio, autor, texto)
                VALUES (%s, %s, %s)
                RETURNING *
                """,
                (id_socio, usuario.get("nombre") or usuario.get("email"), payload.texto.strip()),
            )
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())
    return _normalizar(fila)


@app.get("/socios/{id_socio}/export.xlsx")
def exportar_historial(
    id_socio: int,
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    """Descarga real de .xlsx (OOXML generado con la librería estándar)."""
    if not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="No tienes acceso a este historial.")
    try:
        with db.get_connection() as conn:
            socio = _socio_o_404(conn, id_socio)
            riesgo = db.fetch_one(conn, "SELECT * FROM riesgo_socio WHERE id_socio = %s", (id_socio,))
            ultimo = db.fetch_one(conn, "SELECT * FROM v_ultimo_pago WHERE id_socio = %s", (id_socio,))
            pagos = db.fetch_all(
                conn,
                """
                SELECT * FROM pagos WHERE id_socio = %s
                ORDER BY fecha_pago, id_pago
                """,
                (id_socio,),
            )
            asistencias = db.fetch_all(
                conn,
                """
                SELECT fecha, hora, metodo, registrado_por
                FROM asistencias
                WHERE id_socio = %s
                ORDER BY fecha DESC, id_asistencia DESC
                """,
                (id_socio,),
            )
            checks = db.fetch_all(
                conn,
                """
                SELECT fecha, dia, ejercicio, completado
                FROM rutina_checks
                WHERE id_socio = %s
                ORDER BY fecha DESC, dia, ejercicio
                """,
                (id_socio,),
            )
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())

    socio = _normalizar(socio)
    tipo = int(socio.get("tipo_rutina") or 3)
    sesiones = catalogo_rutinas.sesiones(tipo, socio.get("visitas_semana") or 3)
    rutina = catalogo_rutinas.catalogo(tipo)

    resumen = [
        ["GET FITNESS GYM · Ficha del socio"],
        ["ID", socio.get("id_socio")],
        ["Nombre", socio.get("nombre")],
        ["DNI", socio.get("dni")],
        ["Email", socio.get("email")],
        ["Teléfono", socio.get("telefono")],
        ["Estado", "Activo" if int(socio.get("activo") or 1) == 1 else "Inactivo"],
        ["Objetivo", ml.OBJETIVOS.get(int(socio.get("objetivo") or 0), "—")],
        ["Nivel", ml.NIVELES.get(int(socio.get("nivel") or 1), "—")],
        ["Rutina", rutina["nombre"]],
        ["Visitas/semana", socio.get("visitas_semana")],
        ["Progreso de meta", socio.get("progreso_meta")],
        ["Satisfacción", socio.get("satisfaccion")],
        ["Riesgo", (riesgo or {}).get("nivel_riesgo")],
        ["Probabilidad de abandono", (riesgo or {}).get("prob_abandono")],
        ["Acción sugerida", (riesgo or {}).get("accion_seguimiento")],
        ["Último pago", (ultimo or {}).get("fecha_pago")],
        ["Vencimiento", (ultimo or {}).get("fecha_vencimiento")],
        ["Estado de pago", (ultimo or {}).get("estado_efectivo")],
        ["Hash FitChain", (ultimo or {}).get("hash_transaccion")],
        ["Bloque", (ultimo or {}).get("bloque_indice")],
        ["Generado", datetime.now().isoformat(timespec="seconds")],
    ]
    filas_pagos = [["ID pago", "ID blockchain", "Plan", "Monto", "Método", "Fecha de pago", "Vencimiento", "Estado", "Saldo", "Hash", "Bloque"]]
    for p in pagos:
        p = _normalizar(p)
        filas_pagos.append([
            p.get("id_pago"), p.get("id_pago_blockchain"), p.get("plan_meses"),
            p.get("monto"), p.get("metodo"), p.get("fecha_pago"), p.get("fecha_limite"),
            p.get("estado_pago"), p.get("saldo"), p.get("hash_transaccion"), p.get("bloque_indice"),
        ])
    filas_asistencias = [["Fecha", "Hora", "Método", "Registrado por"]]
    for a in asistencias:
        a = _normalizar(a)
        filas_asistencias.append([a.get("fecha"), a.get("hora"), a.get("metodo"), a.get("registrado_por")])
    filas_rutina = [["Día", "Ejercicio", "Series", "Repeticiones", "Descanso"]]
    for sesion in sesiones:
        for ejercicio in sesion["ejercicios"]:
            filas_rutina.append([
                sesion["nombre"], ejercicio["nombre"], ejercicio["series"],
                ejercicio["reps"], ejercicio["descanso"],
            ])
    filas_checks = [["Fecha", "Día", "Ejercicio", "Completado"]]
    for c in checks:
        c = _normalizar(c)
        filas_checks.append([c.get("fecha"), c.get("dia"), c.get("ejercicio"), "Sí" if c.get("completado") else "No"])

    contenido = crear_xlsx([
        ("Resumen", resumen),
        ("Pagos", filas_pagos),
        ("Asistencias", filas_asistencias),
        ("Rutina", filas_rutina),
        ("Checks", filas_checks),
        ("Riesgo", [["Campo", "Valor"]] + [
            [clave, valor] for clave, valor in _normalizar(riesgo or {}).items()
        ]),
    ])
    nombre = f"historial_{id_socio}.xlsx"
    return Response(
        content=contenido,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )


@app.get("/rutinas/{id_socio}")
def rutina_socio(
    id_socio: int,
    fecha: Optional[date] = Query(None),
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    if not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="No tienes acceso a esta rutina.")
    dia = fecha or date.today()
    try:
        with db.get_connection() as conn:
            socio = _socio_o_404(conn, id_socio)
            riesgo = db.fetch_one(conn, "SELECT * FROM riesgo_socio WHERE id_socio = %s", (id_socio,))
            checks = db.fetch_all(
                conn,
                "SELECT dia, ejercicio, completado FROM rutina_checks WHERE id_socio = %s AND fecha = %s",
                (id_socio, dia),
            )
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())

    tipo = int(socio.get("tipo_rutina") or 3)
    sesiones = catalogo_rutinas.sesiones(tipo, socio.get("visitas_semana") or 3)
    return {
        "id_socio": id_socio,
        "nombre": socio.get("nombre"),
        "dni": socio.get("dni"),
        "fecha": dia.isoformat(),
        "tipo_rutina": tipo,
        "rutina": catalogo_rutinas.catalogo(tipo),
        "objetivo": socio.get("objetivo"),
        "nivel": socio.get("nivel"),
        "plan_meses": socio.get("plan_meses"),
        "visitas_semana": socio.get("visitas_semana"),
        "sesiones": sesiones,
        "recomendada": {
            "rutina": (riesgo or {}).get("rutina_recomendada"),
            "cambiar": (riesgo or {}).get("cambiar_rutina"),
        },
        "checks": [_normalizar(c) for c in checks],
    }


@app.post("/rutinas/{id_socio}/check")
def marcar_ejercicio(
    id_socio: int,
    payload: CheckRutina,
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    if not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="Solo puedes marcar tu propia rutina.")
    fecha = payload.fecha or date.today()
    try:
        with db.get_connection() as conn:
            _socio_o_404(conn, id_socio)
            fila = db.fetch_one(
                conn,
                """
                INSERT INTO rutina_checks (id_socio, fecha, dia, ejercicio, completado)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (id_socio, fecha, dia, ejercicio) DO UPDATE SET
                    completado = EXCLUDED.completado,
                    creado_en = NOW()
                RETURNING *
                """,
                (id_socio, fecha, payload.dia, payload.ejercicio.strip(), int(payload.completado)),
            )
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())
    return _normalizar(fila)


@app.get("/reportes")
def reportes(usuario: dict[str, Any] = Depends(roles("admin", "recepcion", "entrenador"))):
    with db.get_connection() as conn:
        pagos = db.fetch_one(
            conn,
            """
            SELECT COUNT(*) AS total,
                   COUNT(*) FILTER (WHERE estado_pago = 'pagado') AS pagados,
                   COUNT(*) FILTER (WHERE estado_pago = 'pendiente') AS pendientes,
                   COUNT(*) FILTER (WHERE estado_pago = 'anulado') AS anulados,
                   COUNT(*) FILTER (WHERE dias_retraso > 0) AS tardios,
                   COUNT(*) FILTER (WHERE dias_retraso <= 0) AS a_tiempo,
                   COALESCE(SUM(monto), 0) AS ingresos,
                   COALESCE(SUM(saldo), 0) AS saldo_pendiente
            FROM pagos
            """,
        )
        morosidad = db.fetch_one(
            conn,
            """
            SELECT COUNT(*) FILTER (WHERE dias_restantes < 0) AS vencidas,
                   COUNT(*) FILTER (WHERE dias_restantes BETWEEN 0 AND 7) AS por_vencer,
                   COUNT(*) FILTER (WHERE dias_restantes > 7) AS activas,
                   COALESCE(SUM(CASE WHEN dias_restantes < 0 THEN monto ELSE 0 END), 0) AS monto_vencido
            FROM v_vencimientos
            """,
        )
        metodos = db.fetch_all(
            conn,
            """
            SELECT metodo, COUNT(*) AS n, COALESCE(SUM(monto), 0) AS monto
            FROM pagos
            GROUP BY metodo
            ORDER BY n DESC
            """,
        )
        tardios_riesgo = db.fetch_all(
            conn,
            """
            SELECT COALESCE(r.nivel_riesgo, 'Sin evaluar') AS nivel,
                   COUNT(*) AS pagos,
                   COUNT(*) FILTER (WHERE p.dias_retraso > 0) AS tardios,
                   COALESCE(SUM(p.monto), 0) AS monto
            FROM pagos p
            LEFT JOIN riesgo_socio r ON r.id_socio = p.id_socio
            GROUP BY COALESCE(r.nivel_riesgo, 'Sin evaluar')
            ORDER BY pagos DESC
            """,
        )
        mensual = db.fetch_all(
            conn,
            """
            SELECT to_char(date_trunc('month', fecha_pago), 'YYYY-MM') AS mes,
                   COUNT(*) AS pagos,
                   COALESCE(SUM(monto), 0) AS monto
            FROM pagos
            WHERE fecha_pago >= CURRENT_DATE - INTERVAL '11 months'
            GROUP BY 1
            ORDER BY 1
            """,
        )
    return {
        "pagos": _normalizar(pagos),
        "morosidad": _normalizar(morosidad),
        "metodos": [_normalizar(m) for m in metodos],
        "tardios_riesgo": [_normalizar(t) for t in tardios_riesgo],
        "mensual": [_normalizar(m) for m in mensual],
    }


@app.get("/avisos")
def listar_avisos(
    id_socio: Optional[int] = Query(None, ge=1),
    usuario: dict[str, Any] = Depends(usuario_actual),
):
    """Bandeja real de avisos calculada con la ficha, pagos y asistencia.

    El socio solo ve sus propios avisos. Administración/recepción puede pedir
    los de un socio con `?id_socio=`; sin parámetro reciben un resumen global.
    """
    rol = str(usuario.get("rol"))
    if rol == "socio":
        id_socio = int(usuario.get("id_socio") or 0) or None

    if id_socio is None:
        with db.get_connection() as conn:
            resumen = db.fetch_one(
                conn,
                """
                SELECT (SELECT COUNT(*) FROM pagos WHERE estado_pago = 'pendiente') AS pendientes,
                       (SELECT COUNT(*) FROM v_vencimientos WHERE dias_restantes < 0) AS vencidas,
                       (SELECT COUNT(*) FROM riesgo_socio WHERE nivel_riesgo = 'Alto') AS riesgo_alto,
                       (SELECT COUNT(*) FROM asistencias WHERE fecha = CURRENT_DATE) AS hoy
                """,
            )
        resumen = _normalizar(resumen) or {}
        avisos = []
        if int(resumen.get("pendientes") or 0):
            avisos.append({
                "id": "global-pendientes", "tipo": "pago", "tono": "amber",
                "icono": "card", "titulo": "Pagos pendientes",
                "texto": f"{resumen['pendientes']} membresías tienen saldo por completar.",
            })
        if int(resumen.get("vencidas") or 0):
            avisos.append({
                "id": "global-vencidas", "tipo": "membresia", "tono": "red",
                "icono": "bell", "titulo": "Membresías vencidas",
                "texto": f"{resumen['vencidas']} socios necesitan renovar su plan.",
            })
        if int(resumen.get("riesgo_alto") or 0):
            avisos.append({
                "id": "global-riesgo", "tipo": "riesgo", "tono": "red",
                "icono": "spark", "titulo": "Riesgo alto de abandono",
                "texto": f"{resumen['riesgo_alto']} socios requieren contacto prioritario.",
            })
        if int(resumen.get("hoy") or 0):
            avisos.append({
                "id": "global-hoy", "tipo": "asistencia", "tono": "green",
                "icono": "activity", "titulo": "Asistencias de hoy",
                "texto": f"Se registraron {resumen['hoy']} ingresos el día de hoy.",
            })
        return avisos

    if not _puede_ver(id_socio, usuario):
        raise HTTPException(status_code=403, detail="No tienes acceso a estos avisos.")

    with db.get_connection() as conn:
        socio = _socio_o_404(conn, id_socio)
        riesgo = db.fetch_one(
            conn, "SELECT * FROM riesgo_socio WHERE id_socio = %s", (id_socio,)
        )
        venc = db.fetch_one(
            conn, "SELECT * FROM v_vencimientos WHERE id_socio = %s", (id_socio,)
        )
        pendientes = db.fetch_all(
            conn,
            """
            SELECT id_pago, plan_meses, monto_plan, saldo, fecha_limite_pago
            FROM pagos
            WHERE id_socio = %s AND estado_pago = 'pendiente'
            ORDER BY fecha_limite_pago NULLS LAST
            """,
            (id_socio,),
        )
        asistencias = db.fetch_one(
            conn,
            """
            SELECT COUNT(*) AS semana,
                   MAX(fecha) AS ultima
            FROM asistencias
            WHERE id_socio = %s AND fecha >= CURRENT_DATE - INTERVAL '6 days'
            """,
            (id_socio,),
        )
        observaciones = db.fetch_all(
            conn,
            """
            SELECT autor, texto, creado_en
            FROM observaciones
            WHERE id_socio = %s
            ORDER BY creado_en DESC
            LIMIT 5
            """,
            (id_socio,),
        )

    avisos: list[dict[str, Any]] = []
    dias = venc.get("dias_restantes") if venc else None
    if venc is not None and dias is not None:
        if int(dias) < 0:
            avisos.append({
                "id": "membresia-vencida", "tipo": "membresia", "tono": "red",
                "icono": "bell", "titulo": "Membresía vencida",
                "texto": f"Tu plan venció el {venc.get('fecha_vencimiento')}. Acércate a recepción para renovarlo.",
                "fecha": venc.get("fecha_vencimiento"),
            })
        elif int(dias) <= 7:
            avisos.append({
                "id": "membresia-por-vencer", "tipo": "membresia", "tono": "amber",
                "icono": "card", "titulo": "Membresía por vencer",
                "texto": f"Tu plan vence en {dias} días ({venc.get('fecha_vencimiento')}).",
                "fecha": venc.get("fecha_vencimiento"),
            })
    for pago in pendientes:
        avisos.append({
            "id": f"pago-{pago['id_pago']}", "tipo": "pago",
            "tono": "amber", "icono": "card", "titulo": "Saldo pendiente",
            "texto": (
                f"Debes completar S/ {float(pago.get('saldo') or 0):.2f} del plan. "
                f"Fecha límite: {pago.get('fecha_limite_pago') or 'sin plazo'}."
            ),
            "fecha": pago.get("fecha_limite_pago"),
        })
    if riesgo and riesgo.get("nivel_riesgo") == "Alto":
        avisos.append({
            "id": "riesgo-alto", "tipo": "riesgo", "tono": "red", "icono": "spark",
            "titulo": "Tu entrenador quiere verte",
            "texto": riesgo.get("accion_seguimiento") or "Contacto prioritario del equipo.",
        })
    if riesgo and int(riesgo.get("cambiar_rutina") or 0) == 1:
        avisos.append({
            "id": "rutina-sugerida", "tipo": "rutina", "tono": "blue",
            "icono": "clipboard", "titulo": "Rutina sugerida",
            "texto": f"KNN recomienda {riesgo.get('rutina_recomendada')} para tu objetivo.",
        })
    if int((asistencias or {}).get("semana") or 0) == 0:
        avisos.append({
            "id": "sin-asistencia", "tipo": "asistencia", "tono": "blue",
            "icono": "activity", "titulo": "Vuelve a entrenar",
            "texto": "No registras visitas esta semana. ¡Te esperamos en el gimnasio!",
        })
    for obs in observaciones:
        avisos.append({
            "id": f"obs-{obs.get('creado_en')}", "tipo": "observacion",
            "tono": "violet", "icono": "clipboard", "titulo": "Observación de tu entrenador",
            "texto": str(obs.get("texto") or "")[:180],
            "fecha": obs.get("creado_en"), "autor": obs.get("autor"),
        })
    return avisos


@app.post("/socios", status_code=201)
def crear_socio(
    payload: SocioCreate,
    usuario: dict[str, Any] = Depends(roles("admin", "recepcion")),
):
    crudo = payload.model_dump()
    identidad = {
        clave: crudo.pop(clave, None)
        for clave in ("nombre", "dni", "telefono", "email", "fecha_nacimiento", "activo")
    }
    id_socio = crudo.pop("id_socio", None)
    if crudo.get("edad") is None:
        nacimiento = identidad.get("fecha_nacimiento")
        if nacimiento is not None:
            hoy = date.today()
            crudo["edad"] = max(
                16,
                min(
                    100,
                    hoy.year
                    - nacimiento.year
                    - ((hoy.month, hoy.day) < (nacimiento.month, nacimiento.day)),
                ),
            )
        else:
            crudo["edad"] = 25
    datos = _completar_socio(crudo)
    nombre = str(identidad["nombre"]).strip()
    dni = str(identidad["dni"]).strip()
    email = (identidad.get("email") or "").strip().lower() or None
    if email and not _email_valido(email):
        raise HTTPException(status_code=422, detail="El correo no tiene un formato válido.")

    try:
        with db.get_connection() as conn:
            if id_socio is None:
                fila = db.fetch_one(conn, "SELECT COALESCE(MAX(id_socio), 0) + 1 AS n FROM socios")
                id_socio = int(fila["n"])

            duplicado = db.fetch_one(
                conn,
                "SELECT id_socio FROM socios WHERE dni = %s AND id_socio <> %s",
                (dni, id_socio),
            )
            if duplicado is not None:
                raise HTTPException(
                    status_code=409,
                    detail=f"El DNI {dni} ya pertenece al socio {duplicado['id_socio']}.",
                )

            email = email or _slug_email(nombre, id_socio)
            datos["id_socio"] = id_socio
            db.upsert_socios(conn, pd.DataFrame([datos]))
            db.execute(
                conn,
                """
                UPDATE socios
                SET nombre = %s, dni = %s, telefono = %s, email = %s,
                    fecha_nacimiento = %s, activo = %s
                WHERE id_socio = %s
                """,
                (
                    nombre,
                    dni,
                    identidad.get("telefono"),
                    email,
                    identidad.get("fecha_nacimiento"),
                    int(identidad.get("activo") if identidad.get("activo") is not None else 1),
                    id_socio,
                ),
            )

            usuario_socio = db.fetch_one(
                conn,
                "SELECT id_usuario, email FROM usuarios WHERE id_socio = %s AND rol = 'socio' ORDER BY id_usuario LIMIT 1",
                (id_socio,),
            )
            credenciales = None
            if usuario_socio is None:
                ocupado = db.fetch_one(
                    conn,
                    "SELECT id_usuario FROM usuarios WHERE lower(email) = lower(%s)",
                    (email,),
                )
                if ocupado is not None:
                    raise HTTPException(
                        status_code=409,
                        detail=f"El correo {email} ya está registrado por otro usuario.",
                    )
                password_inicial = "123456"
                db.execute(
                    conn,
                    """
                    INSERT INTO usuarios (email, password_hash, rol, nombre, id_socio, activo)
                    VALUES (%s, %s, 'socio', %s, %s, 1)
                    """,
                    (
                        email,
                        authlib.hash_password(password_inicial),
                        nombre,
                        id_socio,
                    ),
                )
                credenciales = {"email": email, "password": password_inicial}
            else:
                db.execute(
                    conn,
                    "UPDATE usuarios SET nombre = %s WHERE id_usuario = %s",
                    (nombre, usuario_socio["id_usuario"]),
                )

            db.execute(
                conn,
                """
                INSERT INTO seguimiento_socio
                    (id_socio, fecha, visitas_semana, progreso_meta, satisfaccion, registrado_por)
                VALUES (%s, CURRENT_DATE, %s, %s, %s, %s)
                ON CONFLICT (id_socio, fecha) DO UPDATE SET
                    visitas_semana = EXCLUDED.visitas_semana,
                    progreso_meta = EXCLUDED.progreso_meta,
                    satisfaccion = EXCLUDED.satisfaccion,
                    registrado_por = EXCLUDED.registrado_por
                """,
                (
                    id_socio,
                    float(datos.get("visitas_semana") or 0),
                    float(datos.get("progreso_meta") or 0),
                    int(datos.get("satisfaccion") or 3),
                    usuario.get("email"),
                ),
            )
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc).strip())

    return {
        "id_socio": id_socio,
        "socio": _normalizar({**datos, **identidad, "email": email}),
        "credenciales": credenciales,
        "prediccion": _predecir(datos),
        "registrado_por": usuario.get("email"),
    }


@app.post("/socios/cargar-csv")
async def cargar_csv(
    archivo_socios: Optional[UploadFile] = File(None),
    archivo_riesgo: Optional[UploadFile] = File(None),
    usuario: dict[str, Any] = Depends(roles("admin")),
):
    def leer(ruta: Path, archivo: Optional[UploadFile]) -> pd.DataFrame:
        if archivo is not None:
            return pd.read_csv(io.BytesIO(archivo.file.read()))
        if not ruta.exists():
            raise HTTPException(status_code=404, detail=f"No se encontró {ruta}")
        return pd.read_csv(ruta)

    socios = leer(RUTA_SOCIOS_CSV, archivo_socios)
    for columna in cloud.OPCIONALES:
        if columna not in socios.columns:
            socios[columna] = float("nan")
    faltan = [c for c in cloud.COLUMNAS_SOCIO if c not in socios.columns]
    if faltan:
        raise HTTPException(
            status_code=422, detail=f"Faltan columnas en socios CSV: {faltan}"
        )

    ids = set(int(i) for i in socios["id_socio"])
    estado_riesgo = "No se encontró riesgo_socio.csv"
    riesgo = None
    try:
        riesgo = leer(RUTA_RIESGO_CSV, archivo_riesgo)
        if [c for c in cloud.COLUMNAS_RIESGO if c not in riesgo.columns]:
            estado_riesgo = "Formato inválido; no se cargó riesgo_socio"
            riesgo = None
        else:
            estado_riesgo = "cargado"
    except HTTPException:
        estado_riesgo = "No se encontró riesgo_socio.csv"

    with db.get_connection() as conn:
        n_socios = db.upsert_socios(conn, socios)
        n_riesgo = db.upsert_riesgo(conn, riesgo, ids) if riesgo is not None else 0

    return {
        "socios_cargados": n_socios,
        "riesgo_cargado": n_riesgo,
        "riesgo": estado_riesgo,
        "origen_socios": archivo_socios.filename if archivo_socios else str(RUTA_SOCIOS_CSV),
    }


@app.get("/riesgo")
def listar_riesgo(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=2000),
    nivel: Optional[str] = Query(None),
):
    if nivel is not None and nivel not in fitchain.NIVELES:
        raise HTTPException(status_code=400, detail=f"nivel debe ser uno de {fitchain.NIVELES}")
    where = ""
    params: list[Any] = []
    if nivel is not None:
        where = "WHERE r.nivel_riesgo = %s"
        params.append(nivel)
    sql = f"""
        SELECT r.*, s.nombre, s.dni
        FROM riesgo_socio r
        JOIN socios s ON s.id_socio = r.id_socio
        {where}
        ORDER BY r.prob_abandono DESC, r.id_socio
        LIMIT %s OFFSET %s
    """
    params.extend([limit, skip])
    with db.get_connection() as conn:
        return [_normalizar(fila) for fila in db.fetch_all(conn, sql, params)]


@app.get("/vistas/ultimo-pago")
def vista_ultimo_pago(limit: int = Query(100, ge=1, le=500)):
    with db.get_connection() as conn:
        filas = db.fetch_all(
            conn, "SELECT * FROM v_ultimo_pago ORDER BY id_socio LIMIT %s", (limit,)
        )
    return [_normalizar(fila) for fila in filas]


@app.get("/vistas/vencimientos")
def vista_vencimientos(
    dias: Optional[int] = Query(None, ge=0),
    solo_vencidas: bool = Query(False),
    limit: int = Query(100, ge=1, le=500),
):
    where = ""
    params: list[Any] = []
    if solo_vencidas:
        where = "WHERE dias_restantes < 0"
    elif dias is not None:
        where = "WHERE dias_restantes BETWEEN 0 AND %s"
        params.append(dias)
    sql = f"""
        SELECT * FROM v_vencimientos
        {where}
        ORDER BY CASE nivel_riesgo WHEN 'Alto' THEN 0 WHEN 'Medio' THEN 1 ELSE 2 END,
                 dias_restantes, id_socio
        LIMIT %s
    """
    params.append(limit)
    with db.get_connection() as conn:
        return [_normalizar(fila) for fila in db.fetch_all(conn, sql, params)]


@app.get("/vistas/integracion")
def vista_integracion(limit: int = Query(500, ge=1, le=2000)):
    with db.get_connection() as conn:
        filas = db.fetch_all(
            conn, "SELECT * FROM v_integracion ORDER BY id_socio LIMIT %s", (limit,)
        )
    return [_normalizar(fila) for fila in filas]


@app.get("/kpis")
def kpis():
    sql = """
        SELECT COUNT(*) AS total,
               COUNT(*) FILTER (WHERE tiene_seguimiento) AS seguimiento,
               COUNT(*) FILTER (WHERE tiene_rutina) AS rutina,
               COUNT(*) FILTER (WHERE tiene_riesgo) AS riesgo,
               COUNT(*) FILTER (WHERE tiene_pago) AS pago,
               COUNT(*) FILTER (WHERE tiene_hash_fitchain) AS hash_fitchain,
               COUNT(*) FILTER (WHERE tiene_saldo_pendiente) AS con_saldo_pendiente,
               COUNT(*) FILTER (WHERE tiene_seguimiento AND tiene_rutina
                                      AND tiene_riesgo AND tiene_pago) AS completos,
               (SELECT COUNT(*) FROM socios) AS socios_total,
               (SELECT COUNT(*) FROM usuarios) AS usuarios_total,
               (SELECT COUNT(*) FROM pagos) AS pagos_total,
               (SELECT COUNT(*) FROM asistencias) AS asistencias_total,
               (SELECT COUNT(*) FROM asistencias WHERE fecha = CURRENT_DATE) AS asistencias_hoy,
               (SELECT COUNT(*) FROM pagos WHERE estado_pago = 'pendiente') AS pagos_pendientes,
               (SELECT COALESCE(SUM(saldo), 0) FROM pagos
                WHERE estado_pago = 'pendiente') AS saldo_pendiente,
               (SELECT COALESCE(SUM(monto), 0) FROM pagos
                WHERE estado_pago = 'pagado') AS ingresos_total,
               (SELECT COUNT(*) FROM pagos
                WHERE estado_pago = 'pagado'
                  AND date_trunc('month', fecha_pago) = date_trunc('month', CURRENT_DATE)) AS pagos_mes,
               (SELECT COALESCE(SUM(monto), 0) FROM pagos
                WHERE estado_pago = 'pagado'
                  AND date_trunc('month', fecha_pago) = date_trunc('month', CURRENT_DATE)) AS ingresos_mes,
               (SELECT COUNT(*) FROM v_vencimientos WHERE dias_restantes < 0) AS membresias_vencidas,
               (SELECT COUNT(*) FROM v_vencimientos WHERE dias_restantes BETWEEN 0 AND 7) AS por_vencer,
               (SELECT COUNT(*) FROM v_vencimientos WHERE dias_restantes >= 0) AS membresias_activas
        FROM v_integracion
    """
    with db.get_connection() as conn:
        fila = db.fetch_one(conn, sql)
    datos = _normalizar(fila) or {}
    total = int(datos.get("total", 0))
    datos["porcentaje_integracion"] = (
        round(datos["completos"] / total * 100, 1) if total else 0.0
    )
    return datos


# --------------------------------------------------------------------------- #
# Inferencia con los modelos entrenados
# --------------------------------------------------------------------------- #
@app.post("/ml/predecir")
def predecir_socio(payload: SocioBase):
    return _predecir(payload.model_dump())


@app.post("/ml/predecir/lote")
def predecir_lote(payload: LoteRequest):
    return [_predecir(socio.model_dump()) for socio in payload.socios]


@app.post("/ml/riesgo/{id_socio}")
def inferir_y_guardar_riesgo(
    id_socio: int,
    usuario: dict[str, Any] = Depends(roles("admin", "entrenador")),
):
    with db.get_connection() as conn:
        fila = db.fetch_one(conn, "SELECT * FROM socios WHERE id_socio = %s", (id_socio,))
    if fila is None:
        raise HTTPException(status_code=404, detail=f"No existe el socio {id_socio}")

    datos = _normalizar(fila)
    prediccion = _predecir(datos)
    fila_riesgo = pd.DataFrame(
        [
            {
                "id_socio": id_socio,
                "prob_abandono": prediccion["prob_abandono"],
                "nivel_riesgo": prediccion["nivel_riesgo"],
                "accion_seguimiento": prediccion["accion_seguimiento"],
                "rutina_recomendada": prediccion["rutina_recomendada"],
                "rutina_actual": prediccion["rutina_actual"],
                "cambiar_rutina": prediccion["cambiar_rutina"],
            }
        ]
    )
    with db.get_connection() as conn:
        db.upsert_riesgo(conn, fila_riesgo, {id_socio})
    return {"id_socio": id_socio, "guardado": True, "prediccion": prediccion}


@app.post("/ml/riesgo/todos")
def inferir_todos(usuario: dict[str, Any] = Depends(roles("admin", "entrenador"))):
    with db.get_connection() as conn:
        filas = db.fetch_all(conn, "SELECT * FROM socios ORDER BY id_socio")
    if not filas:
        return {"actualizados": 0, "distribucion": {}}

    rf, knn = _modelos()
    socios = pd.DataFrame([_normalizar(f) for f in filas])
    resultados = ml.generar_resultados(socios, rf, knn)
    with db.get_connection() as conn:
        n = db.upsert_riesgo(conn, resultados, set(int(i) for i in socios["id_socio"]))
    return {
        "actualizados": n,
        "distribucion": {
            str(k): int(v) for k, v in resultados["nivel_riesgo"].value_counts().items()
        },
    }


# --------------------------------------------------------------------------- #
# Pagos y FitChain Ledger
# --------------------------------------------------------------------------- #
@app.get("/pagos")
def listar_pagos(
    id_socio: Optional[int] = Query(None, ge=1),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    estado_pago: Optional[str] = Query(None),
    q: Optional[str] = Query(None, min_length=1, max_length=120),
):
    if estado_pago is not None and estado_pago not in ("pagado", "pendiente", "anulado"):
        raise HTTPException(
            status_code=400,
            detail="estado_pago debe ser pagado, pendiente o anulado.",
        )
    condiciones: list[str] = []
    params: list[Any] = []
    if id_socio is not None:
        condiciones.append("p.id_socio = %s")
        params.append(id_socio)
    if estado_pago is not None:
        condiciones.append("p.estado_pago = %s")
        params.append(estado_pago)
    if q is not None:
        patron = f"%{q.strip()}%"
        condiciones.append(
            "(s.nombre ILIKE %s OR s.dni ILIKE %s OR CAST(p.id_socio AS TEXT) LIKE %s)"
        )
        params.extend([patron, patron, patron])
    where = "WHERE " + " AND ".join(condiciones) if condiciones else ""
    sql = f"""
        SELECT p.*, s.nombre, s.dni,
               p.fecha_limite AS fecha_vencimiento,
               CASE
                   WHEN p.estado_pago = 'pendiente'
                        AND p.fecha_limite_pago IS NOT NULL
                        AND p.fecha_limite_pago < CURRENT_DATE THEN 'anulado'
                   ELSE p.estado_pago
               END AS estado_efectivo
        FROM pagos p
        JOIN socios s ON s.id_socio = p.id_socio
        {where}
        ORDER BY p.fecha_pago DESC, p.id_pago DESC
        LIMIT %s OFFSET %s
    """
    params.extend([limit, skip])
    with db.get_connection() as conn:
        _anular_vencidos(conn)
        return [_normalizar(fila) for fila in db.fetch_all(conn, sql, params)]


@app.get("/pagos/verificar/{hash_prefijo}")
def verificar_comprobante(hash_prefijo: str):
    global ancla
    if len(hash_prefijo) < 8:
        raise HTTPException(status_code=400, detail="Ingresa al menos 8 caracteres del hash.")
    if cadena is None:
        raise HTTPException(status_code=503, detail="FitChain no está cargada.")

    inicio = time.perf_counter()
    valido, errores = cadena.validar(ancla)
    hallados = cadena.buscar_pago(hash_prefijo.strip().lower())
    ms = round((time.perf_counter() - inicio) * 1000, 1)

    if not hallados:
        return {"encontrado": False, "mensaje": "No existe registro con esa firma.", "ms": ms}
    if len(hallados) > 1:
        return {
            "encontrado": True,
            "multiples_coincidencias": len(hallados),
            "mensaje": "Ingresa más caracteres del hash.",
            "ms": ms,
        }

    pago, bloque = hallados[0]
    return {
        "encontrado": True,
        "autentico": valido,
        "comprobante": _normalizar(pago),
        "bloque": _normalizar(_bloque_resumen(bloque.a_dict())),
        "cadena_valida": valido,
        "errores": errores,
        "ms": ms,
    }


@app.get("/pagos/{id_pago}")
def detalle_pago(id_pago: int):
    with db.get_connection() as conn:
        fila = db.fetch_one(conn, "SELECT * FROM pagos WHERE id_pago = %s", (id_pago,))
    if fila is None:
        raise HTTPException(status_code=404, detail=f"No existe el pago {id_pago}")
    return _normalizar(fila)


@app.post("/pagos", status_code=201)
def registrar_pago(
    payload: PagoCreate,
    usuario: dict[str, Any] = Depends(roles("admin", "recepcion")),
):
    """
    Registra una membresía (pago total o parcial) o un abono de saldo.

    Orden estricto: validar en Supabase -> sellar/minar -> persistir cadena y
    ancla -> escribir en `pagos`. Si falla la DB tras persistir la cadena, se
    devuelve un 500 con todos los datos del comprobante para recuperarlo.
    """
    global ancla

    if payload.metodo not in fitchain.METODOS:
        raise HTTPException(
            status_code=422, detail=f"metodo debe ser uno de {fitchain.METODOS}"
        )

    fecha_pago = payload.fecha_pago or date.today()
    padre: Optional[dict[str, Any]] = None

    # ------------------------------------------------------------------ #
    # 1) Validaciones en Supabase antes de tocar la cadena.
    # ------------------------------------------------------------------ #
    try:
        with db.get_connection() as conn:
            socio = db.fetch_one(
                conn, "SELECT id_socio FROM socios WHERE id_socio = %s", (payload.id_socio,)
            )
            if socio is None:
                raise HTTPException(
                    status_code=404, detail=f"No existe el socio {payload.id_socio}"
                )
            _anular_vencidos(conn)

            if payload.id_pago_padre is not None:
                padre = db.fetch_one(
                    conn, "SELECT * FROM pagos WHERE id_pago = %s", (payload.id_pago_padre,)
                )
                if padre is None:
                    raise HTTPException(
                        status_code=404,
                        detail=f"No existe el pago {payload.id_pago_padre}",
                    )
                if int(padre["id_socio"]) != payload.id_socio:
                    raise HTTPException(
                        status_code=422,
                        detail="El pago padre pertenece a otro socio.",
                    )
                if str(padre.get("tipo") or "membresia") != "membresia":
                    raise HTTPException(
                        status_code=422, detail="Solo se puede abonar a una membresía."
                    )
                if str(padre.get("estado_pago")) != "pendiente" or float(padre.get("saldo") or 0) <= 0:
                    raise HTTPException(
                        status_code=409,
                        detail={
                            "mensaje": "La membresía ya no tiene saldo pendiente.",
                            "estado_pago": padre.get("estado_pago"),
                            "saldo": float(padre.get("saldo") or 0),
                        },
                    )
                limite = padre.get("fecha_limite_pago")
                if limite is not None and limite < date.today():
                    raise HTTPException(
                        status_code=409,
                        detail={
                            "mensaje": "El plazo para completar el pago ya venció; el plan fue anulado.",
                            "fecha_limite_pago": limite,
                        },
                    )
            else:
                pendiente = db.fetch_one(
                    conn,
                    """
                    SELECT id_pago, saldo, fecha_limite_pago
                    FROM pagos
                    WHERE id_socio = %s
                      AND COALESCE(tipo, 'membresia') = 'membresia'
                      AND estado_pago = 'pendiente'
                      AND (fecha_limite_pago IS NULL OR fecha_limite_pago >= CURRENT_DATE)
                    ORDER BY id_pago DESC
                    LIMIT 1
                    """,
                    (payload.id_socio,),
                )
                if pendiente is not None:
                    raise HTTPException(
                        status_code=409,
                        detail={
                            "mensaje": (
                                "El socio tiene una membresía con saldo pendiente. "
                                "Cobra el saldo o anula el plan antes de registrar otro."
                            ),
                            "id_pago_padre": int(pendiente["id_pago"]),
                            "saldo": float(pendiente["saldo"] or 0),
                            "fecha_limite_pago": pendiente["fecha_limite_pago"],
                        },
                    )
    except HTTPException:
        raise
    except (psycopg2.Error, RuntimeError) as exc:
        raise HTTPException(
            status_code=500,
            detail={
                "mensaje": "No se pudo consultar Supabase antes de registrar el pago.",
                "error": str(exc).strip(),
            },
        )

    # ------------------------------------------------------------------ #
    # 2) Calcular el cobro y validar montos.
    # ------------------------------------------------------------------ #
    if padre is not None:
        plan_meses = int(padre["plan_meses"])
        monto_plan = float(padre.get("monto_plan") or _precio_plan(plan_meses))
        saldo_padre = round(float(padre.get("saldo") or 0), 2)
        monto = float(payload.monto) if payload.monto is not None else saldo_padre
        if monto > saldo_padre + 0.009:
            raise HTTPException(
                status_code=422,
                detail={
                    "mensaje": "El abono supera el saldo pendiente.",
                    "saldo_pendiente": saldo_padre,
                    "monto": monto,
                },
            )
        saldo = round(max(0.0, saldo_padre - monto), 2)
        estado_pago = "pagado" if saldo <= 0.009 else "pendiente"
        fecha_vencimiento = padre.get("fecha_limite") or _sumar_meses(
            padre["fecha_pago"], plan_meses
        )
        fecha_limite_pago = padre.get("fecha_limite_pago")
        tipo = "abono"
    else:
        plan_meses = int(payload.plan_meses)
        monto_plan = _precio_plan(plan_meses)
        monto = float(payload.monto) if payload.monto is not None else monto_plan
        if monto > monto_plan + 0.009:
            raise HTTPException(
                status_code=422,
                detail={
                    "mensaje": f"El monto no puede superar el precio del plan ({monto_plan:.2f}).",
                    "precio_plan": monto_plan,
                    "monto": monto,
                },
            )
        saldo = round(max(0.0, monto_plan - monto), 2)
        estado_pago = "pendiente" if saldo > 0.009 else "pagado"
        fecha_vencimiento = payload.fecha_vencimiento or _sumar_meses(fecha_pago, plan_meses)
        if fecha_vencimiento <= fecha_pago:
            raise HTTPException(
                status_code=422,
                detail="La fecha de vencimiento debe ser posterior a la fecha de pago.",
            )
        if estado_pago == "pendiente":
            fecha_limite_pago = payload.fecha_limite_pago or (
                fecha_pago + timedelta(days=PAGO_GRACE_DIAS)
            )
            if fecha_limite_pago < fecha_pago:
                raise HTTPException(
                    status_code=422,
                    detail="La fecha límite de pago no puede ser anterior a la fecha de pago.",
                )
        else:
            fecha_limite_pago = None
        tipo = "membresia"

    # ------------------------------------------------------------------ #
    # 3) Sellar en FitChain y persistir.
    # ------------------------------------------------------------------ #
    with CHAIN_LOCK:
        if cadena is None:
            raise HTTPException(status_code=503, detail="FitChain no está cargada.")
        if cadena.dificultad != fitchain.DIFICULTAD:
            raise HTTPException(
                status_code=409,
                detail=f"La cadena tiene dificultad {cadena.dificultad}; se espera {fitchain.DIFICULTAD}.",
            )

        valido, errores = cadena.validar(ancla)
        if not valido:
            raise HTTPException(
                status_code=409,
                detail={"mensaje": "Registro bloqueado: cadena no íntegra.", "errores": errores},
            )

        pago = fitchain.crear_pago(
            cadena.siguiente_id_pago(),
            payload.id_socio,
            plan_meses,
            payload.metodo,
            fecha_vencimiento,
            fecha_pago,
            monto,
        )
        # Los campos de cobranza NO se agregan al comprobante: el hash se calcula
        # sobre el diccionario canónico y cualquier cambio posterior lo invalida.
        cobranza = {
            "monto_plan": monto_plan,
            "saldo": saldo,
            "estado_pago": estado_pago,
            "fecha_limite_pago": fecha_limite_pago,
            "tipo": tipo,
            "id_pago_padre": int(padre["id_pago"]) if padre is not None else None,
        }

        cadena.agregar_pago(pago)
        nuevos_bloques = cadena.minar_pendientes()
        bloque = nuevos_bloques[-1] if nuevos_bloques else cadena.ultimo

        # 1) Persistir FitChain (sha256 + PoW d=3 + lote de 10 + ancla administrativa).
        try:
            ancla = persistir_cadena()
        except OSError as exc:
            raise HTTPException(
                status_code=500,
                detail={
                    "mensaje": "No se pudo persistir FitChain; no se escribió en pagos.",
                    "error": str(exc).strip(),
                },
            )

        # 2) Recién ahora escribir en Supabase. Si falla, la cadena ya está confirmada.
        try:
            with db.get_connection() as conn:
                id_pago_db = db.upsert_pago(
                    conn, pago=pago, bloque=bloque.a_dict(), cobranza=cobranza
                )
                if padre is not None:
                    db.execute(
                        conn,
                        """
                        UPDATE pagos
                        SET monto = monto + %s, saldo = %s, estado_pago = %s
                        WHERE id_pago = %s
                        """,
                        (monto, saldo, estado_pago, int(padre["id_pago"])),
                    )
        except (psycopg2.Error, RuntimeError) as exc:
            raise HTTPException(
                status_code=500,
                detail={
                    "mensaje": (
                        "Pago sellado y persistido en FitChain, pero falló la escritura en Supabase."
                    ),
                    "cadena_persistida": True,
                    "base_de_datos_guardada": False,
                    "id_pago_blockchain": pago["id_pago"],
                    "hash_transaccion": pago["hash_pago"],
                    "bloque": _normalizar(_bloque_resumen(bloque.a_dict())),
                    "error_db": str(exc).strip(),
                    "accion": (
                        "No reenvíes el formulario sin revisar duplicados; recupera el pago "
                        "en la tabla pagos con los datos de este comprobante."
                    ),
                },
            )

        mensaje = (
            "Pago parcial registrado: la membresía queda pendiente hasta la fecha límite."
            if estado_pago == "pendiente"
            else "Pago completo registrado en FitChain y en Supabase."
        )
        return {
            "mensaje": mensaje,
            "id_pago": id_pago_db,
            "id_pago_padre": int(padre["id_pago"]) if padre is not None else None,
            "id_pago_blockchain": pago["id_pago"],
            "hash_transaccion": pago["hash_pago"],
            "comprobante": _normalizar(pago),
            "bloque": _normalizar(_bloque_resumen(bloque.a_dict())),
            "ancla": ancla,
            "cadena_valida": cadena.validar(ancla)[0],
            "tipo": tipo,
            "monto_pagado": monto,
            "monto_plan": monto_plan,
            "saldo": saldo,
            "estado_pago": estado_pago,
            "fecha_limite_pago": fecha_limite_pago,
            "fecha_vencimiento": fecha_vencimiento,
            "registrado_por": usuario.get("email"),
        }


@app.get("/fitchain/auditoria")
def auditoria():
    global ancla
    if cadena is None:
        raise HTTPException(status_code=503, detail="FitChain no está cargada.")
    ancla = cargar_ancla() or ancla
    inicio = time.perf_counter()
    valido, errores = cadena.validar(ancla)
    return {
        "valido": valido,
        "errores": errores,
        "bloques": len(cadena.cadena),
        "operaciones": cadena.total_pagos(),
        "dificultad": cadena.dificultad,
        "ancla": ancla,
        "ms": round((time.perf_counter() - inicio) * 1000, 1),
    }


@app.get("/fitchain/bloques")
def listar_bloques(skip: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100)):
    if cadena is None:
        raise HTTPException(status_code=503, detail="FitChain no está cargada.")
    trozo = cadena.cadena[skip : skip + limit]
    return [_normalizar(_bloque_resumen(b.a_dict())) for b in trozo]


@app.get("/fitchain/bloques/{indice}")
def detalle_bloque(indice: int):
    if cadena is None:
        raise HTTPException(status_code=503, detail="FitChain no está cargada.")
    if indice < 0 or indice >= len(cadena.cadena):
        raise HTTPException(status_code=404, detail=f"No existe el bloque {indice}")
    return _normalizar(cadena.cadena[indice].a_dict())


@app.get("/fitchain/ancla")
def ver_ancla():
    return cargar_ancla()
