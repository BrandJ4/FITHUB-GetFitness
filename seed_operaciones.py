# -*- coding: utf-8 -*-
"""Operaciones reales de demostración: asistencias, progreso y observaciones.

El dataset de `socios` es sintético, pero el sistema necesita historial para que
los gráficos, la matriz de asistencia y los filtros por día/semana/mes tengan
sentido. Este script genera una historia determinista y consistente con las
variables de cada socio:

  * asistencias de los últimos N días (según visitas_semana y días sin visita)
  * una foto semanal de seguimiento (progreso_meta y satisfaccion)

Es idempotente: usa INSERT ... ON CONFLICT DO NOTHING, por lo que puede correrse
varias veces sin duplicar filas. Usa `--reset` para reconstruir el historial.

Uso:
    py seed_operaciones.py
    py seed_operaciones.py --reset --dias 120
"""
from __future__ import annotations

import argparse
import random
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
for _ruta in (str(ROOT), str(ROOT / "backend")):
    if _ruta not in sys.path:
        sys.path.insert(0, _ruta)

import database as db  # noqa: E402


def _clamp(valor: float, minimo: float, maximo: float) -> float:
    return max(minimo, min(maximo, valor))


def generar(dias: int) -> tuple[int, int]:
    hoy = date.today()
    inicio = hoy - timedelta(days=max(7, dias))
    with db.get_connection() as conn:
        socios = db.fetch_all(
            conn,
            """
            SELECT id_socio, visitas_semana, dias_desde_ultima_visita,
                   progreso_meta, satisfaccion
            FROM socios
            ORDER BY id_socio
            """,
        )
        if not socios:
            print("No hay socios: carga data/socios.csv primero.")
            return 0, 0

        filas_asistencia: list[tuple] = []
        filas_seguimiento: list[tuple] = []

        for socio in socios:
            id_socio = int(socio["id_socio"])
            rnd = random.Random(7000 + id_socio)
            visitas = _clamp(float(socio["visitas_semana"] or 2), 0, 7)
            sin_visita = int(socio["dias_desde_ultima_visita"] or 0)
            probabilidad = visitas / 7.0

            # La última visita declarada se respeta para que coincida con la ficha.
            ultima = hoy - timedelta(days=_clamp(sin_visita, 0, dias))
            for desplazamiento in range((hoy - inicio).days + 1):
                fecha = inicio + timedelta(days=desplazamiento)
                if fecha == ultima:
                    filas_asistencia.append(
                        (id_socio, fecha, "qr", "seed_operaciones")
                    )
                    continue
                if fecha > hoy:
                    continue
                if rnd.random() < probabilidad * 0.92:
                    metodo = "qr" if rnd.random() < 0.72 else "manual"
                    filas_asistencia.append((id_socio, fecha, metodo, "seed_operaciones"))

            # 10 fotos semanales: el valor actual es el más reciente.
            actual_progreso = _clamp(float(socio["progreso_meta"] or 0), 0, 100)
            actual_satisfaccion = int(_clamp(float(socio["satisfaccion"] or 3), 1, 5))
            for semana in range(9, -1, -1):
                fecha = hoy - timedelta(days=semana * 7)
                if fecha < inicio:
                    continue
                progreso = _clamp(actual_progreso - semana * 2.2 + rnd.uniform(-2, 2), 0, 100)
                satisfaccion = int(_clamp(actual_satisfaccion + rnd.choice([-1, 0, 0, 0, 1]), 1, 5))
                filas_seguimiento.append(
                    (
                        id_socio,
                        fecha,
                        round(visitas, 1),
                        round(progreso, 1),
                        satisfaccion,
                        "seed_operaciones",
                    )
                )

        db.execute_many(
            conn,
            """
            INSERT INTO asistencias (id_socio, fecha, metodo, registrado_por)
            VALUES %s
            ON CONFLICT (id_socio, fecha) DO NOTHING
            """,
            filas_asistencia,
        )
        db.execute_many(
            conn,
            """
            INSERT INTO seguimiento_socio
                (id_socio, fecha, visitas_semana, progreso_meta, satisfaccion, registrado_por)
            VALUES %s
            ON CONFLICT (id_socio, fecha) DO NOTHING
            """,
            filas_seguimiento,
        )
    return len(filas_asistencia), len(filas_seguimiento)


def reset() -> None:
    with db.get_connection() as conn:
        db.execute(conn, "DELETE FROM rutina_checks")
        db.execute(conn, "DELETE FROM observaciones")
        db.execute(conn, "DELETE FROM seguimiento_socio")
        db.execute(conn, "DELETE FROM asistencias")


def main() -> None:
    parser = argparse.ArgumentParser(description="Historial operativo de FitHub")
    parser.add_argument("--dias", type=int, default=120, help="Días de historial a generar")
    parser.add_argument("--reset", action="store_true", help="Borra y reconstruye el historial")
    args = parser.parse_args()

    with db.get_connection() as conn:
        db.crear_esquema(conn)

    if args.reset:
        reset()
        print("Historial anterior eliminado.")

    asistencias, seguimiento = generar(max(30, args.dias))
    with db.get_connection() as conn:
        total_asistencias = int(
            db.fetch_one(conn, "SELECT COUNT(*) AS n FROM asistencias")["n"]
        )
        total_seguimiento = int(
            db.fetch_one(conn, "SELECT COUNT(*) AS n FROM seguimiento_socio")["n"]
        )

    print(f"asistencias generadas: {asistencias} (total: {total_asistencias})")
    print(f"fotos de seguimiento generadas: {seguimiento} (total: {total_seguimiento})")


if __name__ == "__main__":
    main()
