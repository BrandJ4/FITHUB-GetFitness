# -*- coding: utf-8 -*-
"""
Identidad sintética de los socios + usuarios de la PWA.

Genera (si no existe) data/socios_identidad.csv de forma determinista y luego
lo importa a Supabase de forma idempotente:

  * socios.nombre, dni, telefono, email, fecha_nacimiento, activo
  * usuarios: admin, recepción, entrenador y una cuenta por cada socio.

No toca data/socios.csv ni cloud.COLUMNAS_SOCIO, así que los modelos y el
entrenamiento siguen funcionando con las mismas columnas de siempre.

Uso:
    py seed_identidad.py            # genera CSV si falta e importa todo
    py seed_identidad.py --solo-csv # solo regenera el CSV
    py seed_identidad.py --reset    # vuelve a hashear contraseñas de staff
"""
from __future__ import annotations

import argparse
import csv
import random
import sys
import unicodedata
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
for _ruta in (str(ROOT), str(ROOT / "backend")):
    if _ruta not in sys.path:
        sys.path.insert(0, _ruta)

import auth as authlib  # noqa: E402
import database as db  # noqa: E402

RUTA_CSV = ROOT / "data" / "socios_identidad.csv"
PASSWORD_SOCIO = "123456"
PASSWORD_STAFF = "123456"

NOMBRES_M = [
    "Carlos", "Jorge", "Luis", "Miguel", "José", "Juan", "Pedro", "Diego",
    "Andrés", "Fernando", "Ricardo", "Alberto", "Marco", "Raúl", "Sergio",
    "Pablo", "Javier", "Eduardo", "Víctor", "Hugo", "Renzo", "Gonzalo",
    "Álvaro", "Bruno", "César", "Iván", "Kevin", "Renato", "Sebastián", "Wilmer",
]
NOMBRES_F = [
    "María", "Ana", "Lucía", "Rosa", "Carmen", "Sofía", "Valeria", "Daniela",
    "Paola", "Gabriela", "Camila", "Andrea", "Fernanda", "Alejandra", "Milagros",
    "Ruth", "Patricia", "Silvia", "Elena", "Claudia", "Katherine", "Fiorella",
    "Yesenia", "Natalia", "Vanessa", "Cinthia", "Rocío", "Yuliana", "Mónica", "Tatiana",
]
APELLIDOS = [
    "Quispe", "Flores", "Sánchez", "Huamán", "García", "Rodríguez", "Torres",
    "Mamani", "Vargas", "Castillo", "Rojas", "Condori", "Chávez", "Ramos",
    "Cruz", "Gutiérrez", "Salazar", "Paredes", "Cárdenas", "Vega", "Ríos",
    "Ortiz", "Medina", "Herrera", "Espinoza", "Campos", "Aguilar", "Palacios",
    "Castro", "Rivera", "Zavaleta", "Bautista", "Pérez", "Soto", "Valdivia",
    "Tello", "Núñez", "Ponce", "Yupanqui", "Cabrera",
]
DOMINIOS = ["fithub.pe"]


def sin_tildes(texto: str) -> str:
    normal = unicodedata.normalize("NFKD", texto)
    return "".join(c for c in normal if not unicodedata.combining(c))


def slug(texto: str) -> str:
    return "".join(c if c.isalnum() else "." for c in sin_tildes(texto).lower()).strip(".")


def dni_sintetico(id_socio: int) -> str:
    """Genera un DNI ficticio de ocho dígitos que comienza en 7."""
    return f"{70_000_000 + (id_socio * 7_919) % 10_000_000:08d}"


def _dni_unico(id_socio: int, usados: set[str]) -> str:
    inicio = (id_socio * 7_919) % 10_000_000
    for desplazamiento in range(10_000_000):
        sufijo = (inicio + desplazamiento) % 10_000_000
        dni = f"{70_000_000 + sufijo:08d}"
        if dni not in usados:
            return dni
    raise RuntimeError("No quedan DNI sintéticos disponibles que empiecen en 7.")


def generar_identidad(id_socio: int) -> dict:
    """Datos deterministas: el mismo id_socio produce siempre la misma persona."""
    rnd = random.Random(1000 + id_socio)
    if rnd.random() < 0.5:
        nombres, genero = NOMBRES_M, "M"
    else:
        nombres, genero = NOMBRES_F, "F"
    nombre = rnd.choice(nombres)
    apellido1 = rnd.choice(APELLIDOS)
    apellido2 = rnd.choice(APELLIDOS)
    while apellido2 == apellido1:
        apellido2 = rnd.choice(APELLIDOS)

    telefono = f"9{rnd.randint(10_000_000, 99_999_999)}"
    email = f"{slug(nombre)}.{slug(apellido1)}.{id_socio}@{DOMINIOS[0]}"
    nacimiento = date(1965, 1, 1) + timedelta(days=rnd.randint(0, 12_000))
    return {
        "id_socio": id_socio,
        "nombre": f"{nombre} {apellido1} {apellido2}",
        "dni": dni_sintetico(id_socio),
        "telefono": telefono,
        "email": email,
        "fecha_nacimiento": nacimiento.isoformat(),
        "genero": genero,
    }


def _guardar_csv(filas: list[dict]) -> None:
    RUTA_CSV.parent.mkdir(parents=True, exist_ok=True)
    with RUTA_CSV.open("w", encoding="utf-8", newline="") as f:
        escritor = csv.DictWriter(
            f,
            fieldnames=[
                "id_socio", "nombre", "dni", "telefono", "email",
                "fecha_nacimiento", "genero",
            ],
        )
        escritor.writeheader()
        escritor.writerows(filas)
    print(f"CSV actualizado: {RUTA_CSV} ({len(filas)} socios)")


def escribir_csv(ids: list[int]) -> list[dict]:
    filas = [generar_identidad(i) for i in ids]

    # DNIs y correos únicos incluso si el cálculo determinista coincidiera.
    usados_dni: set[str] = set()
    usados_email: set[str] = set()
    for fila in filas:
        fila["dni"] = _dni_unico(int(fila["id_socio"]), usados_dni)
        usados_dni.add(fila["dni"])
        base, _, dominio = fila["email"].partition("@")
        correo, n = fila["email"], 2
        while correo in usados_email:
            correo = f"{base}{n}@{dominio}"
            n += 1
        fila["email"] = correo
        usados_email.add(correo)

    _guardar_csv(filas)
    return filas


def actualizar_dnis_existentes(filas: list[dict]) -> int:
    ids_objetivo = [int(fila["id_socio"]) for fila in filas]
    if len(ids_objetivo) != len(set(ids_objetivo)):
        raise ValueError("El CSV contiene id_socio duplicados; no se actualizaron DNI.")
    ids_set = set(ids_objetivo)

    with db.get_connection() as conn:
        actuales = db.fetch_all(conn, "SELECT id_socio, dni FROM socios FOR UPDATE")
        por_id = {int(fila["id_socio"]): fila for fila in actuales}
        faltantes = ids_set - por_id.keys()
        if faltantes:
            raise ValueError(
                f"El CSV contiene {len(faltantes)} socios que no existen en la base de datos."
            )

        reservados = {
            str(fila["dni"])
            for fila in actuales
            if fila["dni"] and int(fila["id_socio"]) not in ids_set
        }
        usados = set(reservados)
        dnis_nuevos: dict[int, str] = {}
        for id_socio in sorted(ids_objetivo):
            dni = _dni_unico(id_socio, usados)
            dnis_nuevos[id_socio] = dni
            usados.add(dni)

        duenos_actuales = {
            str(fila["dni"]): int(fila["id_socio"])
            for fila in actuales
            if fila["dni"]
        }
        for id_socio, dni in dnis_nuevos.items():
            id_actual = duenos_actuales.get(dni)
            if id_actual is not None and id_actual != id_socio:
                raise ValueError(
                    "Un DNI nuevo coincide con el DNI actual de otro socio; "
                    "no se modificó la base de datos."
                )

        for id_socio, dni in dnis_nuevos.items():
            actualizadas = db.execute(
                conn, "UPDATE socios SET dni = %s WHERE id_socio = %s",
                (dni, id_socio),
            )
            if actualizadas != 1:
                raise RuntimeError(
                    "No se pudo actualizar exactamente un socio; "
                    "la transacción completa se revertirá."
                )

    for fila in filas:
        fila["dni"] = dnis_nuevos[int(fila["id_socio"])]
    return len(dnis_nuevos)


def leer_csv() -> list[dict]:
    with RUTA_CSV.open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def importar(filas: list[dict], reset_staff: bool = False) -> None:
    staff = [
        ("admin@fithub.pe", "admin", "Administrador General"),
        ("recepcion@fithub.pe", "recepcion", "María Recepción"),
        ("entrenador@fithub.pe", "entrenador", "Carlos Entrenador"),
    ]

    with db.get_connection() as conn:
        existentes = {
            int(r["id_socio"])
            for r in db.fetch_all(conn, "SELECT id_socio FROM socios")
        }

        actualizados = 0
        for fila in filas:
            id_socio = int(fila["id_socio"])
            if id_socio not in existentes:
                continue
            db.execute(
                conn,
                """
                UPDATE socios
                SET nombre = %s, dni = %s, telefono = %s, email = %s,
                    fecha_nacimiento = %s, activo = 1
                WHERE id_socio = %s
                """,
                (
                    fila["nombre"], fila["dni"], fila["telefono"],
                    fila["email"], fila["fecha_nacimiento"], id_socio,
                ),
            )
            actualizados += 1

        for email, rol, nombre in staff:
            existente = db.fetch_one(
                conn, "SELECT id_usuario FROM usuarios WHERE lower(email) = lower(%s)", (email,)
            )
            if existente is None:
                db.execute(
                    conn,
                    """
                    INSERT INTO usuarios (email, password_hash, rol, nombre, id_socio, activo)
                    VALUES (%s, %s, %s, %s, NULL, 1)
                    """,
                    (email, authlib.hash_password(PASSWORD_STAFF), rol, nombre),
                )
            elif reset_staff:
                db.execute(
                    conn,
                    "UPDATE usuarios SET password_hash = %s, rol = %s, nombre = %s, activo = 1 WHERE id_usuario = %s",
                    (authlib.hash_password(PASSWORD_STAFF), rol, nombre, existente["id_usuario"]),
                )

        # Una cuenta por socio. Si ya existe, se mantiene la contraseña.
        creados = 0
        for fila in filas:
            id_socio = int(fila["id_socio"])
            if id_socio not in existentes:
                continue
            ya = db.fetch_one(
                conn,
                "SELECT id_usuario FROM usuarios WHERE id_socio = %s AND rol = 'socio' LIMIT 1",
                (id_socio,),
            )
            if ya is not None:
                db.execute(
                    conn,
                    "UPDATE usuarios SET nombre = %s, activo = 1 WHERE id_usuario = %s",
                    (fila["nombre"], ya["id_usuario"]),
                )
                continue
            ocupado = db.fetch_one(
                conn,
                "SELECT id_usuario FROM usuarios WHERE lower(email) = lower(%s)",
                (fila["email"],),
            )
            if ocupado is not None:
                continue
            db.execute(
                conn,
                """
                INSERT INTO usuarios (email, password_hash, rol, nombre, id_socio, activo)
                VALUES (%s, %s, 'socio', %s, %s, 1)
                """,
                (
                    fila["email"],
                    authlib.hash_password(PASSWORD_SOCIO),
                    fila["nombre"],
                    id_socio,
                ),
            )
            creados += 1

        total_socios = int(db.fetch_one(conn, "SELECT COUNT(*) AS n FROM socios")["n"])
        con_nombre = int(db.fetch_one(
            conn, "SELECT COUNT(*) AS n FROM socios WHERE nombre IS NOT NULL"
        )["n"])
        total_usuarios = int(db.fetch_one(conn, "SELECT COUNT(*) AS n FROM usuarios")["n"])
        socios_con_cuenta = int(db.fetch_one(
            conn, "SELECT COUNT(DISTINCT id_socio) AS n FROM usuarios WHERE rol = 'socio'"
        )["n"])

    print(f"socios actualizados: {actualizados} / {total_socios} (con nombre: {con_nombre})")
    print(f"cuentas de socio creadas: {creados} (socios con cuenta: {socios_con_cuenta})")
    print(f"usuarios totales: {total_usuarios}")
    print("Credenciales de prueba: admin@fithub.pe / recepcion@fithub.pe / "
          f"entrenador@fithub.pe, contraseña {PASSWORD_STAFF}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Identidad de socios y usuarios de FitHub")
    parser.add_argument("--solo-csv", action="store_true", help="Solo genera el CSV")
    parser.add_argument(
        "--actualizar-dni",
        action="store_true",
        help="Asigna DNI sintéticos iniciados en 7 a los socios del CSV y actualiza Supabase",
    )
    parser.add_argument("--reset", action="store_true", help="Restablece contraseñas de staff")
    args = parser.parse_args()

    if args.actualizar_dni:
        if args.solo_csv:
            parser.error("--actualizar-dni no se puede combinar con --solo-csv.")
        if not RUTA_CSV.exists():
            raise FileNotFoundError(
                f"No se encontró {RUTA_CSV}; genera primero el CSV de identidades."
            )
        filas = leer_csv()
        actualizados = actualizar_dnis_existentes(filas)
        _guardar_csv(filas)
        print(f"DNIs actualizados en Supabase: {actualizados}")
        return

    if RUTA_CSV.exists():
        filas = leer_csv()
        print(f"CSV existente: {RUTA_CSV} ({len(filas)} filas)")
    else:
        with db.get_connection() as conn:
            ids = [int(r["id_socio"]) for r in db.fetch_all(
                conn, "SELECT id_socio FROM socios ORDER BY id_socio"
            )]
        filas = escribir_csv(ids)

    if args.solo_csv:
        return

    with db.get_connection() as conn:
        db.crear_esquema(conn)
    importar(filas, reset_staff=args.reset)


if __name__ == "__main__":
    main()
