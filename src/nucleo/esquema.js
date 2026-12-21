/**
 * Esquema de la base de datos.
 *
 * Una empresa tiene contactos y oportunidades; cada oportunidad acumula
 * actividades (llamadas, reuniones, correos) con su proximo paso. El esquema
 * se declara en un solo texto para leerlo completo y aplicarlo de una vez.
 */

import { DatabaseSync } from 'node:sqlite';

/** Version del esquema. Se sube cuando cambia la estructura. */
export const VERSION_ESQUEMA = 1;

/** Tablas del modelo, en orden de dependencia. */
export const TABLAS = ['empresa', 'contacto', 'oportunidad', 'actividad'];

/** Etapas del embudo comercial, en orden de avance. */
export const ETAPAS = ['prospecto', 'calificado', 'propuesta', 'negociacion', 'ganada', 'perdida'];

/** Tipos de actividad que se pueden registrar. */
export const TIPOS_ACTIVIDAD = ['llamada', 'reunion', 'correo', 'nota', 'tarea'];

function listaPermitida(valores) {
  return valores.map((valor) => `'${valor}'`).join(', ');
}

/** Texto del esquema. Es idempotente: usa `IF NOT EXISTS` en todo. */
export const ESQUEMA = `
CREATE TABLE IF NOT EXISTS empresa (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre         TEXT NOT NULL CHECK (length(trim(nombre)) > 0),
  nit            TEXT UNIQUE,
  sector         TEXT,
  ciudad         TEXT,
  fecha_creacion TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS contacto (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id     INTEGER NOT NULL REFERENCES empresa(id) ON DELETE CASCADE,
  nombre         TEXT NOT NULL CHECK (length(trim(nombre)) > 0),
  cargo          TEXT,
  correo         TEXT,
  telefono       TEXT,
  fecha_creacion TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS oportunidad (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id        INTEGER NOT NULL REFERENCES empresa(id) ON DELETE CASCADE,
  contacto_id       INTEGER REFERENCES contacto(id) ON DELETE SET NULL,
  titulo            TEXT NOT NULL CHECK (length(trim(titulo)) > 0),
  valor             REAL NOT NULL DEFAULT 0 CHECK (valor >= 0),
  etapa             TEXT NOT NULL DEFAULT 'prospecto' CHECK (etapa IN (${listaPermitida(ETAPAS)})),
  probabilidad      REAL NOT NULL DEFAULT 0 CHECK (probabilidad >= 0 AND probabilidad <= 1),
  cierre_estimado   TEXT,
  fecha_creacion    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  fecha_actualizada TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS actividad (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  oportunidad_id     INTEGER NOT NULL REFERENCES oportunidad(id) ON DELETE CASCADE,
  tipo               TEXT NOT NULL CHECK (tipo IN (${listaPermitida(TIPOS_ACTIVIDAD)})),
  resumen            TEXT NOT NULL CHECK (length(trim(resumen)) > 0),
  proximo_paso       TEXT,
  fecha_proximo_paso TEXT,
  fecha              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_contacto_empresa ON contacto(empresa_id);
CREATE INDEX IF NOT EXISTS idx_oportunidad_empresa ON oportunidad(empresa_id);
CREATE INDEX IF NOT EXISTS idx_oportunidad_etapa ON oportunidad(etapa);
CREATE INDEX IF NOT EXISTS idx_actividad_oportunidad ON actividad(oportunidad_id);
`;

/** Aplica el esquema y deja la version registrada. Se puede repetir sin riesgo. */
export function aplicarEsquema(conexion) {
  conexion.exec('PRAGMA foreign_keys = ON');
  conexion.exec(ESQUEMA);
  conexion.exec(`PRAGMA user_version = ${VERSION_ESQUEMA}`);
  return conexion;
}

/** Abre la base (en memoria por defecto) con el esquema aplicado. */
export function abrirBaseDatos(ruta = ':memory:') {
  return aplicarEsquema(new DatabaseSync(ruta));
}

/** Version del esquema guardada en la base. */
export function versionEsquema(conexion) {
  return conexion.prepare('PRAGMA user_version').get().user_version;
}

/** Nombres de las tablas del modelo presentes en la base. */
export function listarTablas(conexion) {
  return conexion
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((fila) => fila.name);
}

/** Nombres de las columnas de una tabla. */
export function columnasDe(conexion, tabla) {
  return conexion.prepare(`PRAGMA table_info(${tabla})`).all().map((c) => c.name);
}
