# -*- coding: utf-8 -*-
"""
Autenticación de GET FITNESS GYM.

Sin dependencias externas: PBKDF2-HMAC-SHA256 para contraseñas y un token
firmado con HMAC-SHA256 para la sesión de la PWA. El token incluye rol,
id_socio y caducidad; el backend lo valida en cada petición protegida.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env", override=False)

ITERACIONES = int(os.getenv("AUTH_PBKDF2_ITERACIONES", "120000"))
HORAS_TOKEN = int(os.getenv("AUTH_TTL_HOURS", "24"))
SECRETO = os.getenv("AUTH_SECRET", "fithub-dev-secret-cambiar-en-produccion").strip()


def _b64e(datos: bytes) -> str:
    return base64.urlsafe_b64encode(datos).rstrip(b"=").decode("ascii")


def _b64d(texto: str) -> bytes:
    relleno = "=" * (-len(texto) % 4)
    return base64.urlsafe_b64decode(texto + relleno)


def hash_password(password: str, salt: Optional[bytes] = None) -> str:
    """Devuelve pbkdf2_sha256$iteraciones$salt$hash (salt y hash en base64url)."""
    if not password:
        raise ValueError("La contraseña no puede estar vacía.")
    sal = salt or os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), sal, ITERACIONES)
    return f"pbkdf2_sha256${ITERACIONES}${_b64e(sal)}${_b64e(digest)}"


def verificar_password(password: str, almacenado: str) -> bool:
    try:
        algoritmo, iteraciones, sal_b64, hash_b64 = str(almacenado).split("$")
        if algoritmo != "pbkdf2_sha256":
            return False
        sal = _b64d(sal_b64)
        esperado = _b64d(hash_b64)
        calculado = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), sal, int(iteraciones)
        )
        return hmac.compare_digest(calculado, esperado)
    except (ValueError, TypeError):
        return False


def crear_token(payload: dict[str, Any]) -> str:
    datos = dict(payload)
    datos["exp"] = int(time.time()) + HORAS_TOKEN * 3600
    cuerpo = _b64e(json.dumps(datos, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    firma = hmac.new(SECRETO.encode("utf-8"), cuerpo.encode("ascii"), hashlib.sha256).digest()
    return f"{cuerpo}.{_b64e(firma)}"


def leer_token(token: str) -> Optional[dict[str, Any]]:
    try:
        cuerpo, firma_b64 = str(token).split(".", 1)
        esperado = hmac.new(
            SECRETO.encode("utf-8"), cuerpo.encode("ascii"), hashlib.sha256
        ).digest()
        if not hmac.compare_digest(esperado, _b64d(firma_b64)):
            return None
        datos = json.loads(_b64d(cuerpo).decode("utf-8"))
        if int(datos.get("exp", 0)) < int(time.time()):
            return None
        return datos
    except (ValueError, TypeError, json.JSONDecodeError):
        return None
