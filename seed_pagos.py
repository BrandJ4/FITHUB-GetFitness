# -*- coding: utf-8 -*-
"""
Importación idempotente de los pagos reales de FitChain a PostgreSQL/Supabase.

La fuente de verdad es data/blockchain_pagos.json (no historial_pagos.csv, que
es un reporte agregado). Cada operación se inserta con db.upsert_pago, que
conserva hash SHA-256, id_pago_blockchain, bloque, nonce y timestamp.

Se puede volver a ejecutar: ON CONFLICT (id_pago_blockchain) actualiza en vez
de duplicar. No mina ni modifica la cadena, por lo que el ancla sigue válida.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
for _ruta in (str(ROOT), str(ROOT / "backend")):
    if _ruta not in sys.path:
        sys.path.insert(0, _ruta)

import GETFITNESS_blockchain as fitchain  # noqa: E402
import database as db  # noqa: E402

RUTA_CADENA = ROOT / "data" / "blockchain_pagos.json"
RUTA_ANCLA = ROOT / "data" / "ancla_admin.json"


def main() -> None:
    fitchain.ARCHIVO_CADENA = str(RUTA_CADENA)
    fitchain.ARCHIVO_ANCLA = str(RUTA_ANCLA)

    cadena = fitchain.FitChain.cargar(str(RUTA_CADENA))
    ancla = fitchain.cargar_ancla()
    valido, errores = cadena.validar(ancla)
    print(f"Cadena: {len(cadena.cadena)} bloques, {cadena.total_pagos()} operaciones, "
          f"dificultad {cadena.dificultad}, íntegra={valido}")
    if not valido:
        raise SystemExit("Cadena no íntegra; no se importa nada. " + "; ".join(errores[:3]))

    with db.get_connection() as conn:
        antes = int(db.fetch_one(conn, "SELECT COUNT(*) AS n FROM pagos")["n"])
        total = 0
        for bloque in cadena.cadena:
            datos_bloque = bloque.a_dict()
            for pago in bloque.pagos:
                db.upsert_pago(conn, pago, datos_bloque)
                total += 1
                if total % 500 == 0:
                    print(f"  ... {total} operaciones procesadas")
        despues = int(db.fetch_one(conn, "SELECT COUNT(*) AS n FROM pagos")["n"])
        con_hash = int(db.fetch_one(
            conn, "SELECT COUNT(*) AS n FROM pagos WHERE hash_transaccion IS NOT NULL"
        )["n"])

    print(f"Listo: {total} operaciones procesadas.")
    print(f"pagos en BD: {antes} -> {despues} | con hash FitChain: {con_hash}")


if __name__ == "__main__":
    main()
