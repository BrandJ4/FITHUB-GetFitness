# -*- coding: utf-8 -*-
"""Catálogo de ejercicios de GET FITNESS GYM.

El catálogo es determinista y se apoya en los cuatro tipos de rutina que ya
maneja `ml_get_fitness_gym.py` (0 a 3). Cada día incluye ejercicios con series,
repeticiones y una imagen opcional (si el gimnasio carga una, se muestra).
"""
from __future__ import annotations


def _e(nombre: str, series: str, reps: str, descanso: str = "60 s", imagen: str | None = None) -> dict:
    return {
        "nombre": nombre,
        "series": series,
        "reps": reps,
        "descanso": descanso,
        "imagen": imagen,
    }


CATALOGO: dict[int, dict] = {
    0: {
        "nombre": "Cardio + fuerza ligera",
        "enfoque": "Quema de grasa con trabajo muscular de bajo impacto",
        "dias": [
            {
                "nombre": "Día 1 · Cardio base",
                "ejercicios": [
                    _e("Caminata inclinada", "1", "20 min", "—"),
                    _e("Sentadilla al banco", "3", "12", "45 s"),
                    _e("Remo con banda", "3", "15", "45 s"),
                    _e("Plancha frontal", "3", "20 s", "30 s"),
                ],
            },
            {
                "nombre": "Día 2 · Fuerza ligera",
                "ejercicios": [
                    _e("Bicicleta estática", "1", "15 min", "—"),
                    _e("Press de pecho con mancuernas", "3", "12", "60 s"),
                    _e("Peso muerto rumano ligero", "3", "10", "60 s"),
                    _e("Elevación de talones", "3", "15", "45 s"),
                ],
            },
            {
                "nombre": "Día 3 · Mixto",
                "ejercicios": [
                    _e("Elíptica", "1", "12 min", "—"),
                    _e("Zancadas alternas", "3", "10 por pierna", "45 s"),
                    _e("Jalón al pecho", "3", "12", "60 s"),
                    _e("Puente de glúteo", "3", "15", "45 s"),
                ],
            },
        ],
    },
    1: {
        "nombre": "Hipertrofia (pesas)",
        "enfoque": "Volumen y fuerza con cargas progresivas",
        "dias": [
            {
                "nombre": "Día 1 · Empuje",
                "ejercicios": [
                    _e("Press banca", "4", "8-10", "90 s"),
                    _e("Press hombro mancuernas", "3", "10", "75 s"),
                    _e("Aperturas en polea", "3", "12", "60 s"),
                    _e("Fondos en banco", "3", "10", "60 s"),
                ],
            },
            {
                "nombre": "Día 2 · Tirón",
                "ejercicios": [
                    _e("Jalón al pecho", "4", "10", "90 s"),
                    _e("Remo con barra", "4", "8-10", "90 s"),
                    _e("Curl bíceps", "3", "12", "60 s"),
                    _e("Face pull", "3", "15", "45 s"),
                ],
            },
            {
                "nombre": "Día 3 · Piernas",
                "ejercicios": [
                    _e("Sentadilla libre", "4", "8", "120 s"),
                    _e("Prensa de piernas", "3", "12", "90 s"),
                    _e("Peso muerto rumano", "3", "10", "90 s"),
                    _e("Gemelos de pie", "4", "15", "45 s"),
                ],
            },
            {
                "nombre": "Día 4 · Full body",
                "ejercicios": [
                    _e("Peso muerto convencional", "3", "6-8", "120 s"),
                    _e("Press militar", "3", "10", "75 s"),
                    _e("Remo en polea baja", "3", "12", "60 s"),
                    _e("Plancha con peso", "3", "30 s", "45 s"),
                ],
            },
        ],
    },
    2: {
        "nombre": "Resistencia y funcional",
        "enfoque": "Capacidad aeróbica, core y movimientos funcionales",
        "dias": [
            {
                "nombre": "Día 1 · Circuito metabólico",
                "ejercicios": [
                    _e("Trote continuo", "1", "15 min", "—"),
                    _e("Burpees", "3", "10", "30 s"),
                    _e("Sentadilla con salto", "3", "12", "30 s"),
                    _e("Mountain climbers", "3", "30 s", "30 s"),
                ],
            },
            {
                "nombre": "Día 2 · Core y estabilidad",
                "ejercicios": [
                    _e("Plancha lateral", "3", "30 s por lado", "30 s"),
                    _e("Dead bug", "3", "12 por lado", "30 s"),
                    _e("Puente de glúteo", "3", "15", "30 s"),
                    _e("Bird dog", "3", "10 por lado", "30 s"),
                ],
            },
            {
                "nombre": "Día 3 · Fuerza funcional",
                "ejercicios": [
                    _e("Remo con kettlebell", "3", "12", "45 s"),
                    _e("Zancada caminando", "3", "12 por pierna", "45 s"),
                    _e("Press con banda", "3", "15", "45 s"),
                    _e("Caminata rápida", "1", "10 min", "—"),
                ],
            },
        ],
    },
    3: {
        "nombre": "Rutina mixta guiada",
        "enfoque": "Transición progresiva entre fuerza y cardio",
        "dias": [
            {
                "nombre": "Día 1 · Base",
                "ejercicios": [
                    _e("Bicicleta estática", "1", "10 min", "—"),
                    _e("Sentadilla a cajón", "3", "12", "45 s"),
                    _e("Press pecho con banda", "3", "12", "45 s"),
                    _e("Plancha frontal", "3", "20 s", "30 s"),
                ],
            },
            {
                "nombre": "Día 2 · Progresión",
                "ejercicios": [
                    _e("Elíptica", "1", "12 min", "—"),
                    _e("Remo en polea", "3", "12", "60 s"),
                    _e("Peso muerto ligero", "3", "10", "60 s"),
                    _e("Elevación de talones", "3", "15", "45 s"),
                ],
            },
            {
                "nombre": "Día 3 · Integración",
                "ejercicios": [
                    _e("Caminata inclinada", "1", "10 min", "—"),
                    _e("Zancadas alternas", "3", "10 por pierna", "45 s"),
                    _e("Jalón al pecho", "3", "12", "60 s"),
                    _e("Puente de glúteo", "3", "15", "45 s"),
                ],
            },
        ],
    },
}


def catalogo(tipo: int | str | None) -> dict:
    """Devuelve el catálogo del tipo de rutina, con respaldo en mixta."""
    try:
        clave = int(tipo)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        clave = 3
    return CATALOGO.get(clave, CATALOGO[3])


def sesiones(tipo: int | str | None, dias: int) -> list[dict]:
    """Repite/recorta el catálogo para la cantidad de sesiones semanales."""
    base = catalogo(tipo)["dias"]
    total = max(1, min(7, int(dias or 1)))
    return [dict(base[i % len(base)], numero=i + 1) for i in range(total)]
