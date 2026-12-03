-- -*- coding: utf-8 -*-
-- GET FITNESS GYM - Esquema Supabase (PostgreSQL)
-- Idempotente: se pueden volver a ejecutar las vistas y las columnas nuevas.
-- Compatible con cloud_get_fitness_gym.py, ml_get_fitness_gym.py y
-- GETFITNESS_blockchain.py.

-- -----------------------------------------------------------------------------
-- 0) Vistas dependientes: se eliminan primero para poder reconstruirlas.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS v_vencimientos CASCADE;
DROP VIEW IF EXISTS v_integracion CASCADE;
DROP VIEW IF EXISTS v_ultimo_pago CASCADE;

-- -----------------------------------------------------------------------------
-- 1) Tablas base (mismos nombres y columnas que los scripts originales).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS socios (
    id_socio INT PRIMARY KEY,
    edad SMALLINT,
    meses_antiguedad SMALLINT,
    visitas_semana NUMERIC(3,1),
    dias_desde_ultima_visita SMALLINT,
    variacion_asistencia NUMERIC(6,1),
    plan_meses SMALLINT,
    rutina_personalizada SMALLINT,
    contactos_seguimiento SMALLINT,
    progreso_meta NUMERIC(5,1),
    satisfaccion SMALLINT,
    objetivo SMALLINT,
    nivel SMALLINT,
    tipo_rutina SMALLINT,
    rutina_exitosa SMALLINT,
    abandono SMALLINT,

    -- Identidad real del socio (se completa con seed_identidad.py).
    nombre VARCHAR(120),
    dni VARCHAR(8),
    telefono VARCHAR(15),
    email VARCHAR(160),
    fecha_nacimiento DATE,
    activo SMALLINT DEFAULT 1
);

-- Migración suave para bases que ya tenían socios sin identidad.
ALTER TABLE socios ADD COLUMN IF NOT EXISTS nombre VARCHAR(120);
ALTER TABLE socios ADD COLUMN IF NOT EXISTS dni VARCHAR(8);
ALTER TABLE socios ADD COLUMN IF NOT EXISTS telefono VARCHAR(15);
ALTER TABLE socios ADD COLUMN IF NOT EXISTS email VARCHAR(160);
ALTER TABLE socios ADD COLUMN IF NOT EXISTS fecha_nacimiento DATE;
ALTER TABLE socios ADD COLUMN IF NOT EXISTS activo SMALLINT DEFAULT 1;

CREATE TABLE IF NOT EXISTS riesgo_socio (
    id_socio INT PRIMARY KEY REFERENCES socios(id_socio) ON DELETE CASCADE,
    prob_abandono NUMERIC(4,3),
    nivel_riesgo VARCHAR(5),
    accion_seguimiento TEXT,
    rutina_recomendada VARCHAR(40),
    rutina_actual VARCHAR(40),
    cambiar_rutina SMALLINT
);

CREATE TABLE IF NOT EXISTS pagos (
    id_pago SERIAL PRIMARY KEY,
    id_socio INT NOT NULL REFERENCES socios(id_socio) ON DELETE CASCADE,
    plan_meses SMALLINT NOT NULL,
    monto NUMERIC(8,2) NOT NULL,
    metodo VARCHAR(15) NOT NULL,
    fecha_pago DATE NOT NULL,
    fecha_limite DATE NOT NULL,
    estado VARCHAR(10) NOT NULL,

    -- Campos FitChain (hash_transaccion == hash_pago del comprobante).
    hash_transaccion VARCHAR(64),
    id_pago_blockchain VARCHAR(20),
    fecha_vencimiento_fitchain DATE,
    dias_retraso SMALLINT DEFAULT 0,
    bloque_indice INTEGER,
    bloque_hash VARCHAR(64),
    bloque_nonce INTEGER,
    bloque_timestamp TIMESTAMPTZ,

    -- Cobranza: plan, saldo y plazo para completar un pago parcial.
    monto_plan NUMERIC(8,2) DEFAULT 0,
    saldo NUMERIC(8,2) DEFAULT 0,
    estado_pago VARCHAR(12) DEFAULT 'pagado',
    fecha_limite_pago DATE,
    tipo VARCHAR(12) DEFAULT 'membresia',
    id_pago_padre INT REFERENCES pagos(id_pago) ON DELETE SET NULL
);

-- Migración suave para bases que ya tenían la tabla pagos sin los campos FitChain.
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS hash_transaccion VARCHAR(64);
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS id_pago_blockchain VARCHAR(20);
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS fecha_vencimiento_fitchain DATE;
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS dias_retraso SMALLINT DEFAULT 0;
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS bloque_indice INTEGER;
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS bloque_hash VARCHAR(64);
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS bloque_nonce INTEGER;
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS bloque_timestamp TIMESTAMPTZ;

-- Migración suave del modelo de cobranza.
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS monto_plan NUMERIC(8,2);
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS saldo NUMERIC(8,2);
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS estado_pago VARCHAR(12);
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS fecha_limite_pago DATE;
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS tipo VARCHAR(12);
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS id_pago_padre INT REFERENCES pagos(id_pago) ON DELETE SET NULL;

-- Backfill idempotente de los pagos históricos (todos fueron cobros de membresía).
UPDATE pagos
SET monto_plan = CASE plan_meses
        WHEN 1 THEN 80.00
        WHEN 3 THEN 210.00
        WHEN 6 THEN 380.00
        ELSE monto
    END
WHERE monto_plan IS NULL;

UPDATE pagos
SET saldo = GREATEST(COALESCE(monto_plan, monto) - monto, 0)
WHERE saldo IS NULL;

UPDATE pagos
SET estado_pago = CASE
        WHEN monto + 0.009 < COALESCE(monto_plan, monto) THEN 'pendiente'
        ELSE 'pagado'
    END
WHERE estado_pago IS NULL OR estado_pago NOT IN ('pendiente', 'pagado', 'anulado');

UPDATE pagos
SET fecha_limite_pago = fecha_pago + INTERVAL '7 days'
WHERE estado_pago = 'pendiente' AND fecha_limite_pago IS NULL;

UPDATE pagos
SET tipo = 'membresia'
WHERE tipo IS NULL;

ALTER TABLE pagos ALTER COLUMN monto_plan SET DEFAULT 0;
ALTER TABLE pagos ALTER COLUMN saldo SET DEFAULT 0;
ALTER TABLE pagos ALTER COLUMN estado_pago SET DEFAULT 'pagado';
ALTER TABLE pagos ALTER COLUMN tipo SET DEFAULT 'membresia';

-- Usuarios de la PWA: staff y socios. La contraseña se guarda con PBKDF2.
CREATE TABLE IF NOT EXISTS usuarios (
    id_usuario SERIAL PRIMARY KEY,
    email VARCHAR(160) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    rol VARCHAR(12) NOT NULL,
    nombre VARCHAR(120) NOT NULL,
    id_socio INT REFERENCES socios(id_socio) ON DELETE CASCADE,
    activo SMALLINT NOT NULL DEFAULT 1,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Asistencias reales: una visita por socio y día. Alimenta los gráficos y las
-- matrices semanales/mensuales de administración, recepción, entrenador y socio.
CREATE TABLE IF NOT EXISTS asistencias (
    id_asistencia SERIAL PRIMARY KEY,
    id_socio INT NOT NULL REFERENCES socios(id_socio) ON DELETE CASCADE,
    fecha DATE NOT NULL DEFAULT CURRENT_DATE,
    hora TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    metodo VARCHAR(20) NOT NULL DEFAULT 'manual',
    registrado_por VARCHAR(160)
);

-- Series históricas de progreso: una foto de las variables de seguimiento por
-- fecha. Permite filtrar progreso, visitas y satisfacción por día/semana/mes.
CREATE TABLE IF NOT EXISTS seguimiento_socio (
    id_seguimiento SERIAL PRIMARY KEY,
    id_socio INT NOT NULL REFERENCES socios(id_socio) ON DELETE CASCADE,
    fecha DATE NOT NULL DEFAULT CURRENT_DATE,
    visitas_semana NUMERIC(3,1),
    progreso_meta NUMERIC(5,1),
    satisfaccion SMALLINT,
    registrado_por VARCHAR(160),
    UNIQUE (id_socio, fecha)
);

-- Check de ejercicios completados por el socio (rutina real, no estado local).
CREATE TABLE IF NOT EXISTS rutina_checks (
    id_check SERIAL PRIMARY KEY,
    id_socio INT NOT NULL REFERENCES socios(id_socio) ON DELETE CASCADE,
    fecha DATE NOT NULL DEFAULT CURRENT_DATE,
    dia SMALLINT NOT NULL,
    ejercicio VARCHAR(120) NOT NULL,
    completado SMALLINT NOT NULL DEFAULT 1,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id_socio, fecha, dia, ejercicio)
);

-- Observaciones del entrenador, persistidas y visibles en la ficha del socio.
CREATE TABLE IF NOT EXISTS observaciones (
    id_observacion SERIAL PRIMARY KEY,
    id_socio INT NOT NULL REFERENCES socios(id_socio) ON DELETE CASCADE,
    autor VARCHAR(160),
    texto TEXT NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 2) Índices.
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_pagos_socio ON pagos(id_socio, fecha_pago);
CREATE INDEX IF NOT EXISTS idx_riesgo_nivel ON riesgo_socio(nivel_riesgo);
CREATE INDEX IF NOT EXISTS idx_pagos_hash ON pagos(hash_transaccion);
CREATE INDEX IF NOT EXISTS idx_pagos_bloque ON pagos(bloque_indice);
CREATE INDEX IF NOT EXISTS idx_pagos_estado_pago ON pagos(estado_pago);
CREATE INDEX IF NOT EXISTS idx_pagos_padre ON pagos(id_pago_padre);
CREATE INDEX IF NOT EXISTS idx_socios_nombre ON socios(nombre);
CREATE INDEX IF NOT EXISTS idx_socios_dni ON socios(dni);
CREATE UNIQUE INDEX IF NOT EXISTS uq_socios_dni ON socios(dni) WHERE dni IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_socios_email ON socios(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_usuarios_rol ON usuarios(rol);
CREATE INDEX IF NOT EXISTS idx_usuarios_socio ON usuarios(id_socio);
CREATE INDEX IF NOT EXISTS idx_asistencias_socio ON asistencias(id_socio, fecha);
CREATE INDEX IF NOT EXISTS idx_asistencias_fecha ON asistencias(fecha);
CREATE UNIQUE INDEX IF NOT EXISTS uq_asistencias_socio_fecha
    ON asistencias(id_socio, fecha);
CREATE INDEX IF NOT EXISTS idx_seguimiento_socio ON seguimiento_socio(id_socio, fecha);
CREATE INDEX IF NOT EXISTS idx_rutina_checks_socio ON rutina_checks(id_socio, fecha);
CREATE INDEX IF NOT EXISTS idx_observaciones_socio ON observaciones(id_socio, creado_en DESC);

-- Unicidad para que una reintentada de POST /pagos no duplique la operación.
-- Índices completos (en PostgreSQL los NULL no colisionan) para que
-- ON CONFLICT (id_pago_blockchain) pueda inferir el índice único.
CREATE UNIQUE INDEX IF NOT EXISTS uq_pagos_hash_transaccion
    ON pagos(hash_transaccion);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pagos_id_pago_blockchain
    ON pagos(id_pago_blockchain);

-- -----------------------------------------------------------------------------
-- 3) Vistas (identidad visible + estado de cobranza).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_ultimo_pago AS
SELECT DISTINCT ON (p.id_socio)
       p.id_socio,
       s.dni,
       s.nombre,
       p.id_pago,
       p.plan_meses,
       p.monto,
       p.metodo,
       p.fecha_pago,
       p.fecha_limite,
       p.estado,
       (p.fecha_pago + (p.plan_meses * INTERVAL '1 month'))::date AS fecha_vencimiento,
       p.hash_transaccion,
       p.id_pago_blockchain,
       p.fecha_vencimiento_fitchain,
       p.dias_retraso,
       p.bloque_indice,
       p.bloque_hash,
       p.bloque_nonce,
       p.bloque_timestamp,
       p.monto_plan,
       p.saldo,
       p.estado_pago,
       CASE
           WHEN p.estado_pago = 'pendiente'
                AND p.fecha_limite_pago IS NOT NULL
                AND p.fecha_limite_pago < CURRENT_DATE THEN 'anulado'
           ELSE p.estado_pago
       END AS estado_efectivo,
       p.fecha_limite_pago,
       p.tipo,
       p.id_pago_padre
FROM pagos p
JOIN socios s ON s.id_socio = p.id_socio
WHERE COALESCE(p.tipo, 'membresia') = 'membresia'
ORDER BY p.id_socio, p.fecha_pago DESC, p.id_pago DESC;

CREATE OR REPLACE VIEW v_vencimientos AS
SELECT s.id_socio,
       s.dni,
       s.nombre,
       s.edad,
       s.plan_meses,
       r.nivel_riesgo,
       r.prob_abandono,
       u.fecha_vencimiento,
       (u.fecha_vencimiento - CURRENT_DATE) AS dias_restantes,
       u.estado,
       u.estado_pago,
       u.estado_efectivo,
       u.monto,
       u.monto_plan,
       u.saldo,
       u.fecha_limite_pago,
       (u.fecha_limite_pago - CURRENT_DATE) AS dias_para_pagar,
       u.hash_transaccion,
       u.bloque_hash
FROM v_ultimo_pago u
JOIN socios s ON s.id_socio = u.id_socio
LEFT JOIN riesgo_socio r ON r.id_socio = s.id_socio;

CREATE OR REPLACE VIEW v_integracion AS
SELECT s.id_socio,
       s.dni,
       s.nombre,
       (s.visitas_semana IS NOT NULL AND s.dias_desde_ultima_visita IS NOT NULL
        AND s.satisfaccion IS NOT NULL AND s.progreso_meta IS NOT NULL) AS tiene_seguimiento,
       (s.tipo_rutina IS NOT NULL) AS tiene_rutina,
       EXISTS (SELECT 1 FROM riesgo_socio r WHERE r.id_socio = s.id_socio) AS tiene_riesgo,
       EXISTS (SELECT 1 FROM pagos p WHERE p.id_socio = s.id_socio) AS tiene_pago,
       EXISTS (SELECT 1 FROM pagos p
               WHERE p.id_socio = s.id_socio AND p.hash_transaccion IS NOT NULL) AS tiene_hash_fitchain,
       EXISTS (SELECT 1 FROM pagos p
               WHERE p.id_socio = s.id_socio
                 AND p.estado_pago = 'pendiente'
                 AND (p.fecha_limite_pago IS NULL OR p.fecha_limite_pago >= CURRENT_DATE)) AS tiene_saldo_pendiente
FROM socios s;
