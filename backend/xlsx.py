# -*- coding: utf-8 -*-
"""Generador mínimo de archivos .xlsx con la biblioteca estándar.

No depende de openpyxl: arma el paquete OOXML (ZIP + XML) con celdas inline.
Se usa para exportar el historial de un socio desde la API.
"""
from __future__ import annotations

import io
import zipfile
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Iterable
from xml.sax.saxutils import escape


def _columna(indice: int) -> str:
    letras = ""
    n = indice
    while n > 0:
        n, resto = divmod(n - 1, 26)
        letras = chr(65 + resto) + letras
    return letras or "A"


def _texto(valor: Any) -> str:
    if valor is None:
        return ""
    if isinstance(valor, (datetime, date)):
        return valor.isoformat(sep=" ") if isinstance(valor, datetime) else valor.isoformat()
    if isinstance(valor, bool):
        return "Sí" if valor else "No"
    return str(valor)


def _celda(ref: str, valor: Any) -> str:
    if valor is None or valor == "":
        return ""
    if isinstance(valor, bool):
        valor = 1 if valor else 0
    if isinstance(valor, (int, float, Decimal)) and not isinstance(valor, bool):
        numero = float(valor)
        if numero.is_integer():
            numero = int(numero)
        return f'<c r="{ref}"><v>{numero}</v></c>'
    texto = escape(_texto(valor))
    return f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{texto}</t></is></c>'


def _hoja(filas: Iterable[Iterable[Any]]) -> str:
    cuerpo = []
    for r, fila in enumerate(filas, start=1):
        celdas = "".join(
            _celda(f"{_columna(c)}{r}", valor)
            for c, valor in enumerate(fila, start=1)
        )
        cuerpo.append(f'<row r="{r}">{celdas}</row>')
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        "<sheetData>" + "".join(cuerpo) + "</sheetData></worksheet>"
    )


def crear_xlsx(hojas: list[tuple[str, list[list[Any]]]]) -> bytes:
    """Devuelve los bytes de un .xlsx con una hoja por cada (nombre, filas)."""
    if not hojas:
        hojas = [("Datos", [["Sin datos"]])]

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        overrides = "".join(
            f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(hojas) + 1)
        )
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            + overrides
            + "</Types>",
        )
        z.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="xl/workbook.xml"/></Relationships>',
        )
        hojas_xml = "".join(
            f'<sheet name="{escape(nombre, {chr(34): "&quot;"})[:31]}" sheetId="{i}" r:id="rId{i}"/>'
            for i, (nombre, _) in enumerate(hojas, start=1)
        )
        z.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{hojas_xml}</sheets></workbook>",
        )
        relaciones = "".join(
            f'<Relationship Id="rId{i}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
            f'Target="worksheets/sheet{i}.xml"/>'
            for i in range(1, len(hojas) + 1)
        )
        z.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + relaciones
            + "</Relationships>",
        )
        for i, (_, filas) in enumerate(hojas, start=1):
            z.writestr(f"xl/worksheets/sheet{i}.xml", _hoja(filas))
    return buffer.getvalue()
