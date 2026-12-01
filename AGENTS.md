# FitHub PWA - GET FITNESS GYM

## Arquitectura y Stack
- **Frontend:** PWA responsiva (React + Vite + Tailwind CSS o HTML/CSS/JS limpio). Estética: sidebar oscuro (`#111916`), fondo claro (`#F8FAFC`), acentos verde esmeralda (`#10B981`) y tarjetas blancas redondeadas.
- **Backend:** Python + FastAPI (`uvicorn`), conectado a PostgreSQL en Supabase (`psycopg2` / SQLAlchemy) mediante variable `DATABASE_URL` en `.env`.
- **Motores existentes en el repo:**
  - `ml_get_fitness_gym.py`: Random Forest (abandono: Alto >70%, Medio 40-70%, Bajo <40%) y KNN (rutinas recomendadas).
  - `cloud_get_fitness_gym.py`: Esquema y conexión a Supabase (`socios`, `riesgo_socio`, `pagos` y vistas `v_ultimo_pago`, `v_vencimientos`, `v_integracion`).
  - `GETFITNESS_blockchain.py`: Libro mayor `FitChain Ledger` (SHA-256, PoW d=3, lotes de 10 ops/bloque y `ancla_admin.json`).

## Vistas y Roles (UI)
- **Login:** Pantalla dividida (izquierda oscura con marca GET FITNESS GYM; derecha formulario + selector rápido de rol: Administrador, Recepción, Entrenador, Socio).
- **Administrador:** Sidebar (`Resumen`, `Socios`, `Membresías y pagos`, `Seguimiento inteligente`, `Reportes` + badge `Sincronizado en la nube`). Dashboard con `+ Registrar socio`, 4 KPIs, gráfico de barras `Asistencia semanal` y donut `Actividad de hoy`.
- **Recepción:** Sidebar (`Control de acceso`, `Consulta rápida`, `Alertas`). Escáner/simulador QR con validación de membresía, registro de asistencia y cobros con comprobante SHA-256.
- **Entrenador:** Sidebar (`Mis socios`, `Seguimiento`, `Rutinas`, `Progreso físico`). Ficha del socio con tabs (`Resumen`, `Rutina`, `Progreso`, `Asistencia`), `Ver historial`, `Editar rutina` (con sugerencia KNN), rutina por días y formulario lateral `Nueva observación`.
- **Socio:** Sidebar (`Inicio`, `Mi rutina`, `Mi progreso`, `Membresía`, `Asistencia`, `Avisos`). Tarjeta oscura de membresía con barra de progreso, días restantes y código QR personal; 4 accesos rápidos, `Próximo entrenamiento` y `Avisos para ti`.

## Reglas de trabajo
- Reutiliza la lógica y nombres de columnas/tablas de los scripts `.py` existentes sin romper su compatibilidad.
- Trabaja por etapas concretas: 1) Base de datos y Backend FastAPI, 2) Frontend base y Login/Admin, 3) Módulos Recepción, Entrenador y Socio.