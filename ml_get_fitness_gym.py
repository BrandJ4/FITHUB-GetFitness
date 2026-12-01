# -*- coding: utf-8 -*-
"""
GET FITNESS GYM - Machine Learning (modo consola)

OE1: Random Forest  -> predice el riesgo de abandono de cada socio.
OE2: KNN            -> recomienda el tipo de rutina según socios parecidos
                       a los que les funcionó una rutina.

"""
import io
import os
import contextlib
import numpy as np
import pandas as pd
import joblib
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.ensemble import RandomForestClassifier
from sklearn.neighbors import KNeighborsClassifier
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import (accuracy_score, precision_score, recall_score,
                             f1_score, confusion_matrix)

SEMILLA = 42
N_SOCIOS = 600
ARCHIVO_SOCIOS = "socios.csv"
ARCHIVO_RESULTADOS = "riesgo_socio.csv"
EVAL = {}   # resultados de evaluación, usados por los gráficos

OBJETIVOS = {0: "Bajar de peso", 1: "Ganar masa muscular", 2: "Mejorar resistencia"}
NIVELES = {1: "Principiante", 2: "Intermedio", 3: "Avanzado"}
RUTINAS = {0: "Cardio + fuerza ligera", 1: "Hipertrofia (pesas)",
           2: "Resistencia y funcional", 3: "Rutina mixta guiada"}
PLANES = {1: "Mensual (1 mes)", 3: "Trimestral (3 meses)", 6: "Semestral (6 meses)"}
ACCIONES = {"Alto": "Contacto del entrenador o recepción en 24 horas",
            "Medio": "Mensaje de WhatsApp de recordatorio",
            "Bajo": "Sin acción, mantener seguimiento normal"}

VARIABLES_RF = ["edad", "meses_antiguedad", "visitas_semana", "dias_desde_ultima_visita",
                "variacion_asistencia", "plan_meses", "rutina_personalizada",
                "contactos_seguimiento", "progreso_meta", "satisfaccion"]
COLUMNAS_SOCIO = VARIABLES_RF + ["objetivo", "nivel", "tipo_rutina"]


# ---------------------------------------------------------------- 1. Datos
def generar_datos(n=N_SOCIOS, semilla=SEMILLA):
    rng = np.random.default_rng(semilla)
    objetivo = rng.integers(0, 3, n)
    nivel = rng.choice([1, 2, 3], n, p=[0.4, 0.4, 0.2])

    # Supuesto de la simulación: cada objetivo y nivel tiene una rutina ideal
    ideal = np.where(objetivo == 0, 0,
            np.where(objetivo == 2, 2,
            np.where(nivel >= 2, 1, 3)))
    rutina_actual = np.where(rng.random(n) < 0.6, ideal, rng.integers(0, 4, n))
    rutina_personalizada = (rutina_actual == ideal).astype(int)
    # La rutina adecuada funciona más seguido
    rutina_exitosa = (rng.random(n) < np.where(rutina_personalizada == 1, 0.8, 0.3)).astype(int)
    satisfaccion = np.clip(np.round(rng.normal(2.6 + 1.0 * rutina_exitosa
                                               + 0.3 * rutina_personalizada, 0.9)), 1, 5).astype(int)

    df = pd.DataFrame({
        "edad": rng.integers(16, 60, n),
        "meses_antiguedad": rng.integers(1, 36, n),
        "visitas_semana": np.round(rng.uniform(0, 6, n), 1),
        "dias_desde_ultima_visita": rng.integers(0, 30, n),
        "variacion_asistencia": np.round(rng.normal(0, 25, n), 1),
        "plan_meses": rng.choice([1, 3, 6], n, p=[0.5, 0.3, 0.2]),
        "rutina_personalizada": rutina_personalizada,
        "contactos_seguimiento": rng.integers(0, 4, n),
        "progreso_meta": np.round(rng.uniform(0, 100, n), 1),
        "satisfaccion": satisfaccion,
        "objetivo": objetivo,
        "nivel": nivel,
        "tipo_rutina": rutina_actual,
        "rutina_exitosa": rutina_exitosa,
    })

    z = (-1.0
         - 0.9 * df["visitas_semana"]
         + 0.12 * df["dias_desde_ultima_visita"]
         - 0.02 * df["variacion_asistencia"]
         - 0.02 * df["progreso_meta"]
         - 0.5 * df["satisfaccion"]
         - 0.6 * df["rutina_personalizada"]
         - 0.4 * df["contactos_seguimiento"]
         - 0.3 * df["plan_meses"]
         + 6.0)
    p = 1 / (1 + np.exp(-z))
    df["abandono"] = (rng.random(n) < p).astype(int)   # 1 = no renovó
    df.insert(0, "id_socio", df.index + 1)
    return df


def cargar_o_crear_dataset():
    """Un único archivo con todos los socios."""
    if os.path.exists(ARCHIVO_SOCIOS):
        return pd.read_csv(ARCHIVO_SOCIOS)
    df = generar_datos()
    df.to_csv(ARCHIVO_SOCIOS, index=False)
    return df


def variables_knn(df):
    """Variables que usa KNN: edad, nivel, asistencia y objetivo (codificado)."""
    X = df[["edad", "nivel", "visitas_semana"]].copy()
    for o in OBJETIVOS:
        X[f"obj_{o}"] = (df["objetivo"] == o).astype(int)
    return X


def nivel_de_riesgo(prob):
    return "Alto" if prob > 0.7 else ("Medio" if prob > 0.4 else "Bajo")


def rutina_ideal(objetivo, nivel):
    """Misma regla de la simulación: qué rutina le corresponde a cada socio."""
    if objetivo == 0:
        return 0
    if objetivo == 2:
        return 2
    return 1 if nivel >= 2 else 3


def calcular_variacion(antes, ahora):
    """Cambio porcentual de asistencia entre el mes pasado y este mes."""
    if antes == 0:
        return 0.0 if ahora == 0 else 100.0
    return round(max(-100.0, min(100.0, (ahora - antes) / antes * 100)), 1)


def metricas(y_real, y_pred, promedio="binary"):
    return {"Exactitud": accuracy_score(y_real, y_pred),
            "Precisión": precision_score(y_real, y_pred, average=promedio, zero_division=0),
            "Recall": recall_score(y_real, y_pred, average=promedio, zero_division=0),
            "F1-score": f1_score(y_real, y_pred, average=promedio, zero_division=0)}


# ------------------------------------------------- 2. Random Forest (OE1)
def entrenar_abandono(df):
    df = df[df["abandono"].notna()]          # solo socios con resultado conocido
    X, y = df[VARIABLES_RF], df["abandono"].astype(int)
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.25,
                                              random_state=SEMILLA, stratify=y)
    rf = RandomForestClassifier(n_estimators=200, max_depth=6,
                                class_weight="balanced", random_state=SEMILLA)
    rf.fit(X_tr, y_tr)
    pred = rf.predict(X_te)

    print("\n" + "-" * 62)
    print("OE1 - RANDOM FOREST: RIESGO DE ABANDONO")
    print("-" * 62)
    print(f"Registros de entrenamiento: {len(X_tr)} | de prueba: {len(X_te)}")
    for nombre, valor in metricas(y_te, pred).items():
        print(f"{nombre:<10}: {valor:.2f}")
    print("Matriz de confusión [filas=real, columnas=predicho]:")
    print(confusion_matrix(y_te, pred))

    # Comparación con la regla actual del MVP
    regla = (X_te["dias_desde_ultima_visita"] > 4).astype(int)
    comp = pd.DataFrame({"Regla (>4 días)": metricas(y_te, regla),
                         "Random Forest": metricas(y_te, pred)}).round(2)
    print("\nComparación con la regla del MVP (más de 4 días sin asistir):")
    print(comp.to_string())
    print(f"Alertas generadas -> regla: {regla.sum()} | modelo: {pred.sum()} (de {len(pred)} socios)")

    imp = pd.Series(rf.feature_importances_, index=VARIABLES_RF).sort_values(ascending=False)
    print("\nImportancia de variables:")
    print(imp.round(3).to_string())
    EVAL["rf"] = {"y_te": y_te, "pred": pred, "imp": imp, "comp": comp}
    return rf


# ------------------------------------------------------- 3. KNN (OE2)
def entrenar_rutinas(df):
    exitosos = df[df["rutina_exitosa"] == 1]          # solo casos donde la rutina funcionó
    X, y = variables_knn(exitosos), exitosos["tipo_rutina"].astype(int)
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.25,
                                              random_state=SEMILLA, stratify=y)
    print("\n" + "-" * 62)
    print("OE2 - KNN: RECOMENDACIÓN DE RUTINAS")
    print("-" * 62)
    print(f"Socios con rutina exitosa usados: {len(exitosos)} "
          f"(entrenamiento: {len(X_tr)} | prueba: {len(X_te)})")

    print("Elección de K por validación cruzada (5 pliegues):")
    mejor_k, mejor_acc = 3, -1
    for k in [3, 5, 7, 9, 11, 15]:
        modelo = make_pipeline(StandardScaler(), KNeighborsClassifier(n_neighbors=k))
        acc = cross_val_score(modelo, X_tr, y_tr, cv=5, scoring="accuracy").mean()
        print(f"  K = {k:<2}: {acc:.3f}")
        if acc > mejor_acc:
            mejor_k, mejor_acc = k, acc
    print(f"Se elige K = {mejor_k}")

    knn = make_pipeline(StandardScaler(), KNeighborsClassifier(n_neighbors=mejor_k))
    knn.fit(X_tr, y_tr)
    pred = knn.predict(X_te)
    for nombre, valor in metricas(y_te, pred, promedio="macro").items():
        print(f"{nombre:<10}: {valor:.2f}  (promedio macro)")
    print("Matriz de confusión [filas=real, columnas=predicho]:")
    print(confusion_matrix(y_te, pred))
    print("Rutinas: " + " | ".join(f"{k}={v}" for k, v in RUTINAS.items()))
    EVAL["knn"] = {"y_te": y_te, "pred": pred}
    return knn


# --------------------------------------------- 4. Resultados para el sistema
def predecir_socio(datos, rf=None, knn=None):
    """
    Recibe un diccionario con los datos de UN socio y devuelve su riesgo y rutina.
    Pensada para usarse desde una ruta de FastAPI.
    Campos: los de VARIABLES_RF + objetivo (0-2) + nivel (1-3).
    """
    if rf is None:
        rf = joblib.load("modelo_abandono.joblib")
    if knn is None:
        knn = joblib.load("modelo_rutinas.joblib")
    fila = pd.DataFrame([datos])
    prob = float(rf.predict_proba(fila[VARIABLES_RF])[0, 1])
    nivel = nivel_de_riesgo(prob)
    return {"prob_abandono": round(prob, 3),
            "nivel_riesgo": nivel,
            "accion_seguimiento": ACCIONES[nivel],
            "rutina_recomendada": RUTINAS[int(knn.predict(variables_knn(fila))[0])]}


def generar_resultados(df, rf, knn):
    res = pd.DataFrame({"id_socio": df["id_socio"]})
    res["prob_abandono"] = rf.predict_proba(df[VARIABLES_RF])[:, 1].round(3)
    res["nivel_riesgo"] = res["prob_abandono"].apply(nivel_de_riesgo)
    res["accion_seguimiento"] = res["nivel_riesgo"].map(ACCIONES)
    res["rutina_recomendada"] = [RUTINAS[i] for i in knn.predict(variables_knn(df))]
    res["rutina_actual"] = df["tipo_rutina"].astype(int).map(RUTINAS)
    res["cambiar_rutina"] = (res["rutina_recomendada"] != res["rutina_actual"]).astype(int)
    return res


def fila_resultado(id_socio, d, rf, knn):
    r = predecir_socio(d, rf, knn)
    actual = RUTINAS[d["tipo_rutina"]]
    return {"id_socio": id_socio, "prob_abandono": r["prob_abandono"],
            "nivel_riesgo": r["nivel_riesgo"], "accion_seguimiento": r["accion_seguimiento"],
            "rutina_recomendada": r["rutina_recomendada"], "rutina_actual": actual,
            "cambiar_rutina": int(r["rutina_recomendada"] != actual)}


def senales_de_alerta(d):
    """Señales descriptivas del socio (umbrales simples, solo para explicar)."""
    s = []
    if d["visitas_semana"] < 2:
        s.append("Asiste menos de 2 veces por semana")
    if d["dias_desde_ultima_visita"] > 14:
        s.append("Lleva más de 14 días sin asistir")
    if d["variacion_asistencia"] < -20:
        s.append("Su asistencia cayó más de 20 % respecto al mes anterior")
    if d["satisfaccion"] <= 2:
        s.append("Satisfacción baja (2 o menos)")
    if d["contactos_seguimiento"] == 0:
        s.append("No ha recibido contactos de seguimiento")
    if d["progreso_meta"] < 30:
        s.append("Avance bajo hacia su meta (menos de 30 %)")
    return s


# ------------------------------------------------- 5. Menú (estilo interfaz)
ANCHO = 66


class Cancelar(Exception):
    """El usuario escribió 'cancelar' dentro de un formulario."""


def encabezado(ruta):
    print("\n" + "=" * ANCHO)
    print(f" GET FITNESS GYM  >  {ruta}")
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
    """Pide una opción de menú hasta que sea una de las válidas."""
    while True:
        op = input("\n  Elige una opción: ").strip().lower()
        if op in validas:
            return op
        print("  Opción no válida.")


def pedir_numero(texto, minimo, maximo, entero=True, ayuda=""):
    if ayuda:
        print(f"  ({ayuda})")
    while True:
        valor = leer(f"  {texto} [{minimo} a {maximo}]: ").replace(",", ".")
        try:
            numero = int(valor) if entero else float(valor)
        except ValueError:
            print("    Escribe un número.")
            continue
        if minimo <= numero <= maximo:
            return numero
        print(f"    Debe estar entre {minimo} y {maximo}.")


def elegir(texto, opciones, ayuda=""):
    """Muestra las opciones numeradas y devuelve la posición elegida (desde 0)."""
    print(f"  {texto}")
    if ayuda:
        print(f"  ({ayuda})")
    for i, o in enumerate(opciones, 1):
        print(f"    [{i}] {o}")
    while True:
        valor = leer("  Elige una opción: ")
        if valor.isdigit() and 1 <= int(valor) <= len(opciones):
            return int(valor) - 1
        print(f"    Elige un número del 1 al {len(opciones)}.")


# ---- Ficha de un socio (la misma pantalla para todos los socios)
def ficha_socio(id_socio, df, res):
    d = df[df["id_socio"] == id_socio].iloc[0].to_dict()
    r = res[res["id_socio"] == id_socio].iloc[0]
    encabezado(f"Socio {id_socio}")
    print("  DATOS")
    print(f"    Edad: {int(d['edad'])} años   |   Antigüedad: {int(d['meses_antiguedad'])} meses")
    print(f"    Plan: {PLANES[int(d['plan_meses'])]}")
    print(f"    Objetivo: {OBJETIVOS[int(d['objetivo'])]}   |   Nivel: {NIVELES[int(d['nivel'])]}")
    print("\n  ASISTENCIA")
    print(f"    Visitas por semana: {d['visitas_semana']}")
    print(f"    Días sin asistir: {int(d['dias_desde_ultima_visita'])}")
    print(f"    Cambio respecto al mes anterior: {d['variacion_asistencia']:+.1f} %")
    print("\n  SEGUIMIENTO")
    print(f"    Contactos del gimnasio: {int(d['contactos_seguimiento'])}")
    print(f"    Avance hacia su meta: {d['progreso_meta']} %")
    print(f"    Satisfacción: {int(d['satisfaccion'])}/5")
    if pd.isna(d["abandono"]):
        estado = "En curso"
    else:
        estado = "No renovó" if d["abandono"] == 1 else "Renovó"
    print(f"    Membresía: {estado}")
    print("\n  RESULTADO DEL MODELO")
    print(f"    Riesgo de abandono: [{barra(r['prob_abandono'], 1)}] "
          f"{r['prob_abandono'] * 100:.1f} %  ->  {r['nivel_riesgo']}")
    print(f"    Acción sugerida: {r['accion_seguimiento']}")
    print(f"    Rutina actual: {r['rutina_actual']}")
    print(f"    Rutina recomendada: {r['rutina_recomendada']}"
          + ("  (se sugiere cambiar)" if r["cambiar_rutina"] else "  (coincide con la actual)"))
    senales = senales_de_alerta(d)
    if senales:
        print("\n  SEÑALES OBSERVADAS")
        for x in senales:
            print(f"    - {x}")


# ---- Lista de socios con páginas (todos los socios juntos)
def lista_paginada(df, res, ruta, lineas_extra=()):
    por_pagina = 12
    paginas = max(1, -(-len(res) // por_pagina))
    edades = df.set_index("id_socio")["edad"]
    ids_validos = set(int(i) for i in df["id_socio"])
    pagina = 0
    while True:
        encabezado(ruta)
        for linea in lineas_extra:
            print("  " + linea)
        print(f"\n  {'Id':>5}  {'Edad':>4}  {'Riesgo':<7}{'Prob.':>7}   Rutina recomendada")
        print("  " + "-" * (ANCHO - 4))
        trozo = res.iloc[pagina * por_pagina:(pagina + 1) * por_pagina]
        if trozo.empty:
            print("  No hay socios para mostrar.")
        for _, f in trozo.iterrows():
            ident = int(f["id_socio"])
            print(f"  {ident:>5}  {int(edades[ident]):>4}  {f['nivel_riesgo']:<7}"
                  f"{f['prob_abandono'] * 100:>6.1f}%   {f['rutina_recomendada']}")
        print(f"\n  Página {pagina + 1} de {paginas}   ({len(res)} socios)")
        print("  Escribe el Id de un socio para ver su ficha")
        print("  [S] Siguiente   [A] Anterior   [0] Volver")
        op = input("\n  > ").strip().lower()
        if op == "0":
            return
        if op == "s":
            pagina = min(pagina + 1, paginas - 1)
        elif op == "a":
            pagina = max(pagina - 1, 0)
        elif op.isdigit() and int(op) in ids_validos:
            ficha_socio(int(op), df, res)
            pausa()
        else:
            print("  Opción no válida.")


# ---- Pantallas del menú
def opcion_resumen(df, res):
    encabezado("Panel resumen")
    total = len(res)
    print(f"  Socios en el sistema: {total}")
    print("\n  RIESGO DE ABANDONO")
    conteo = res["nivel_riesgo"].value_counts().reindex(["Alto", "Medio", "Bajo"]).fillna(0).astype(int)
    for nivel, cant in conteo.items():
        print(f"    {nivel:<6} {barra(cant, total)} {cant:>4} ({cant / total * 100:>3.0f} %)")
        print(f"           Acción: {ACCIONES[nivel]}")
    print("\n  RUTINA RECOMENDADA (KNN)")
    for rutina, cant in res["rutina_recomendada"].value_counts().items():
        print(f"    {rutina:<26} {barra(cant, total)} {cant:>4}")
    cambiar = int(res["cambiar_rutina"].sum())
    print(f"\n  Socios a los que se recomienda cambiar de rutina: {cambiar} ({cambiar / total * 100:.0f} %)")
    pausa()


def opcion_lista(df, res):
    lista_paginada(df, res.sort_values("id_socio"), "Lista de socios")


def opcion_riesgo(df, res):
    while True:
        encabezado("Socios por nivel de riesgo")
        conteo = res["nivel_riesgo"].value_counts()
        print(f"  [1] Riesgo alto    ({conteo.get('Alto', 0)} socios)")
        print(f"  [2] Riesgo medio   ({conteo.get('Medio', 0)} socios)")
        print(f"  [3] Riesgo bajo    ({conteo.get('Bajo', 0)} socios)")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "3", "0"])
        if op == "0":
            return
        nivel = {"1": "Alto", "2": "Medio", "3": "Bajo"}[op]
        sub = res[res["nivel_riesgo"] == nivel].sort_values("prob_abandono", ascending=False)
        lista_paginada(df, sub, f"Riesgo {nivel}",
                       [f"Socios con riesgo {nivel}: {len(sub)}",
                        f"Acción sugerida: {ACCIONES[nivel]}"])


# ---- Registrar un socio (formulario por pasos, preguntas en lenguaje simple)
def formulario_socio():
    d = {}

    encabezado("Registrar socio  |  Paso 1 de 4: Datos y plan")
    d["edad"] = pedir_numero("Edad (años)", 16, 70)
    d["meses_antiguedad"] = pedir_numero("Meses que lleva en el gimnasio", 1, 60,
                                         ayuda="Si es nuevo, escribe 1")
    d["plan_meses"] = [1, 3, 6][elegir("Plan contratado", list(PLANES.values()))]

    encabezado("Registrar socio  |  Paso 2 de 4: Asistencia")
    antes = pedir_numero("Visitas por semana el MES PASADO", 0, 7, entero=False,
                         ayuda="Promedio de veces por semana que venía el mes anterior")
    ahora = pedir_numero("Visitas por semana ESTE MES", 0, 7, entero=False,
                         ayuda="Promedio de veces por semana que viene este mes")
    d["visitas_semana"] = ahora
    d["variacion_asistencia"] = calcular_variacion(antes, ahora)   # lo calcula el sistema
    d["dias_desde_ultima_visita"] = pedir_numero("Días desde su última visita", 0, 90,
                                                 ayuda="0 = vino hoy")

    encabezado("Registrar socio  |  Paso 3 de 4: Seguimiento")
    d["contactos_seguimiento"] = pedir_numero(
        "Veces que el gimnasio lo contactó este mes", 0, 10,
        ayuda="Llamadas o mensajes de WhatsApp para saber cómo va")
    d["progreso_meta"] = pedir_numero(
        "Avance hacia su meta (%)", 0, 100, entero=False,
        ayuda="0 = no ha avanzado, 100 = ya la logró. Ej.: quería bajar 10 kg y bajó 5 -> 50")
    d["satisfaccion"] = 1 + elegir("Satisfacción con el gimnasio",
                                   ["Muy baja", "Baja", "Normal", "Alta", "Muy alta"])

    encabezado("Registrar socio  |  Paso 4 de 4: Objetivo y rutina")
    d["objetivo"] = elegir("¿Qué quiere lograr el socio?", list(OBJETIVOS.values()))
    d["nivel"] = 1 + elegir("Nivel de experiencia", list(NIVELES.values()))
    d["tipo_rutina"] = elegir("Rutina que sigue actualmente", list(RUTINAS.values()))
    # lo calcula el sistema: ¿la rutina que sigue es la que le corresponde?
    d["rutina_personalizada"] = int(d["tipo_rutina"] == rutina_ideal(d["objetivo"], d["nivel"]))
    return d


def resumen_formulario(d):
    encabezado("Registrar socio  |  Revisa los datos")
    print(f"    Edad: {d['edad']} años   |   Antigüedad: {d['meses_antiguedad']} meses")
    print(f"    Plan: {PLANES[d['plan_meses']]}")
    print(f"    Visitas por semana (este mes): {d['visitas_semana']}")
    print(f"    Cambio de asistencia vs. mes pasado: {d['variacion_asistencia']:+.1f} %  (lo calcula el sistema)")
    print(f"    Días desde su última visita: {d['dias_desde_ultima_visita']}")
    print(f"    Contactos del gimnasio: {d['contactos_seguimiento']}")
    print(f"    Avance hacia su meta: {d['progreso_meta']} %")
    print(f"    Satisfacción: {d['satisfaccion']}/5")
    print(f"    Objetivo: {OBJETIVOS[d['objetivo']]}   |   Nivel: {NIVELES[d['nivel']]}")
    print(f"    Rutina actual: {RUTINAS[d['tipo_rutina']]}")
    adecuada = "Sí" if d["rutina_personalizada"] else "No"
    print(f"    Rutina adecuada a su objetivo y nivel: {adecuada}  (lo calcula el sistema)")


def opcion_registrar(df, res, rf, knn):
    encabezado("Registrar socio")
    print("  Se te pedirán los datos en 4 pasos cortos.")
    print("  En cualquier momento escribe 'cancelar' para volver al menú.")
    print("\n  [1] Comenzar")
    print("  [0] Volver")
    if pedir_menu(["1", "0"]) == "0":
        return df, res
    try:
        d = formulario_socio()
        resumen_formulario(d)
        print("\n  [1] Registrar socio")
        print("  [0] Descartar")
        if pedir_menu(["1", "0"]) == "0":
            return df, res
    except Cancelar:
        return df, res

    id_socio = int(df["id_socio"].max()) + 1
    fila = {"id_socio": id_socio, **d, "rutina_exitosa": np.nan, "abandono": np.nan}
    df = pd.concat([df, pd.DataFrame([fila])], ignore_index=True)
    res = pd.concat([res, pd.DataFrame([fila_resultado(id_socio, d, rf, knn)])], ignore_index=True)
    df.to_csv(ARCHIVO_SOCIOS, index=False)
    res.to_csv(ARCHIVO_RESULTADOS, index=False)

    ficha_socio(id_socio, df, res)   # la misma ficha que cualquier otro socio
    pausa()
    return df, res


# ---- Resultados de los modelos
def opcion_modelos(texto_oe1, texto_oe2):
    while True:
        encabezado("Resultados de los modelos")
        print("  [1] Random Forest: riesgo de abandono (OE1)")
        print("  [2] KNN: recomendación de rutinas (OE2)")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "0"])
        if op == "0":
            return
        print(texto_oe1 if op == "1" else texto_oe2)
        pausa()


# ---- Gráficos (uno a la vez)
def matriz(ax, y_real, y_pred, etiquetas, titulo):
    m = confusion_matrix(y_real, y_pred)
    ax.imshow(m, cmap="Blues")
    ax.set_xticks(range(len(etiquetas)))
    ax.set_xticklabels(etiquetas, rotation=30, ha="right")
    ax.set_yticks(range(len(etiquetas)))
    ax.set_yticklabels(etiquetas)
    for i in range(m.shape[0]):
        for j in range(m.shape[1]):
            ax.text(j, i, m[i, j], ha="center", va="center",
                    color="white" if m[i, j] > m.max() / 2 else "black")
    ax.set_xlabel("Predicho")
    ax.set_ylabel("Real")
    ax.set_title(titulo)


def crear_grafico(plt, numero, res):
    """Devuelve (figura, nombre de archivo) del gráfico pedido."""
    rf, kn = EVAL["rf"], EVAL["knn"]
    if numero == "1":
        fig, ax = plt.subplots(figsize=(7, 4.5))
        rf["imp"].sort_values().plot(kind="barh", ax=ax, color="#2a6f97")
        ax.set_title("Variables que más influyen en el abandono")
        ax.set_xlabel("Importancia")
        return fig, "1_importancia_variables"
    if numero == "2":
        fig, ax = plt.subplots(figsize=(7, 4.5))
        rf["comp"].plot(kind="bar", ax=ax, color=["#adb5bd", "#2a6f97"], rot=0)
        ax.set_ylim(0, 1)
        ax.set_title("Regla del MVP vs Random Forest")
        ax.set_ylabel("Valor de la métrica")
        return fig, "2_regla_vs_random_forest"
    if numero == "3":
        fig, ax = plt.subplots(figsize=(6, 4.5))
        conteo = res["nivel_riesgo"].value_counts().reindex(["Alto", "Medio", "Bajo"]).fillna(0)
        ax.bar(conteo.index, conteo.values, color=["#c1121f", "#f4a261", "#2a9d8f"])
        for i, v in enumerate(conteo.values):
            ax.text(i, v, int(v), ha="center", va="bottom")
        ax.set_title("Socios por nivel de riesgo de abandono")
        ax.set_ylabel("Cantidad de socios")
        return fig, "3_socios_por_riesgo"
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12, 5))
    matriz(ax1, rf["y_te"], rf["pred"], ["Renueva", "Abandona"], "Random Forest")
    matriz(ax2, kn["y_te"], kn["pred"], ["Cardio", "Hipertrofia", "Resistencia", "Mixta"], "KNN (rutinas)")
    fig.suptitle("Matrices de confusión")
    return fig, "4_matrices_de_confusion"


def opcion_graficos(res):
    try:
        import matplotlib.pyplot as plt
    except ImportError:
        encabezado("Gráficos")
        print("  Falta instalar matplotlib: Herramientas > Gestionar paquetes > matplotlib.")
        pausa()
        return
    while True:
        encabezado("Gráficos")
        print("  [1] Variables que más influyen en el abandono")
        print("  [2] Regla del MVP vs Random Forest")
        print("  [3] Socios por nivel de riesgo")
        print("  [4] Matrices de confusión (Random Forest y KNN)")
        print("  [0] Volver")
        op = pedir_menu(["1", "2", "3", "4", "0"])
        if op == "0":
            return
        fig, nombre = crear_grafico(plt, op, res)
        fig.tight_layout()
        os.makedirs("graficos", exist_ok=True)
        fig.savefig(f"graficos/{nombre}.png", dpi=150)
        print("  El gráfico se abre en una ventana; ciérrala para volver al menú.")
        plt.show()


# ---- Menú principal
def menu(df, res, rf, knn, texto_oe1, texto_oe2):
    while True:
        encabezado("Menú principal")
        conteo = res["nivel_riesgo"].value_counts()
        print(f"  Socios: {len(res)}  |  Riesgo alto: {conteo.get('Alto', 0)}"
              f"  |  medio: {conteo.get('Medio', 0)}  |  bajo: {conteo.get('Bajo', 0)}")
        print("  " + "-" * (ANCHO - 4))
        print("  [1] Panel resumen")
        print("  [2] Lista de socios")
        print("  [3] Socios por nivel de riesgo")
        print("  [4] Registrar socio")
        print("  [5] Resultados de los modelos")
        print("  [6] Gráficos")
        print("  [0] Salir")
        op = pedir_menu(["1", "2", "3", "4", "5", "6", "0"])
        if op == "1":
            opcion_resumen(df, res)
        elif op == "2":
            opcion_lista(df, res)
        elif op == "3":
            opcion_riesgo(df, res)
        elif op == "4":
            df, res = opcion_registrar(df, res, rf, knn)
        elif op == "5":
            opcion_modelos(texto_oe1, texto_oe2)
        elif op == "6":
            opcion_graficos(res)
        else:
            print("\n  Fin del programa.")
            break


def ejecutar_y_guardar(funcion, *args):
    """Ejecuta la función y guarda lo que imprime para mostrarlo desde el menú."""
    buffer = io.StringIO()
    with contextlib.redirect_stdout(buffer):
        resultado = funcion(*args)
    return resultado, buffer.getvalue()


def resumen_datos(df):
    conocidos = df[df["abandono"].notna()]
    print(f"Registros: {len(df)} | Variables del modelo de abandono: {len(VARIABLES_RF)}")
    print("\nDistribución de abandono:")
    print(conocidos["abandono"].astype(int).value_counts()
          .rename({0: "Renueva", 1: "Abandona"}).to_string())


# ------------------------------------------------------------------- main
if __name__ == "__main__":
    print("Cargando datos y entrenando modelos...")
    df = cargar_o_crear_dataset()

    _, texto_datos = ejecutar_y_guardar(resumen_datos, df)
    rf, texto_oe1 = ejecutar_y_guardar(entrenar_abandono, df)
    knn, texto_oe2 = ejecutar_y_guardar(entrenar_rutinas, df)
    resultados = generar_resultados(df, rf, knn)

    # Salidas para el backend
    resultados.to_csv(ARCHIVO_RESULTADOS, index=False)
    joblib.dump(rf, "modelo_abandono.joblib")
    joblib.dump(knn, "modelo_rutinas.joblib")

    menu(df, resultados, rf, knn, texto_datos + texto_oe1, texto_oe2)
