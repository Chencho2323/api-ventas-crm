import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  abrirBaseDatos,
  aplicarEsquema,
  columnasDe,
  listarTablas,
  versionEsquema,
  TABLAS,
  VERSION_ESQUEMA,
} from '../src/nucleo/esquema.js';

function crearEmpresa(conexion, nombre = 'Textiles del Valle') {
  return conexion.prepare('INSERT INTO empresa (nombre) VALUES (?) RETURNING id').get(nombre).id;
}

function crearOportunidad(conexion, empresaId, extra = {}) {
  return conexion
    .prepare('INSERT INTO oportunidad (empresa_id, titulo, valor, etapa) VALUES (?, ?, ?, ?) RETURNING id')
    .get(empresaId, extra.titulo ?? 'Implementacion ERP', extra.valor ?? 1000, extra.etapa ?? 'prospecto').id;
}

test('el esquema crea las cuatro tablas del modelo', () => {
  const conexion = abrirBaseDatos();
  assert.deepEqual(listarTablas(conexion), [...TABLAS].sort());
  assert.equal(versionEsquema(conexion), VERSION_ESQUEMA);
});

test('aplicar el esquema dos veces no falla ni borra datos', () => {
  const conexion = abrirBaseDatos();
  crearEmpresa(conexion);
  aplicarEsquema(conexion);
  assert.equal(conexion.prepare('SELECT count(*) AS n FROM empresa').get().n, 1);
});

test('la oportunidad nace en prospecto con probabilidad cero', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion, crearEmpresa(conexion));
  const fila = conexion.prepare('SELECT etapa, probabilidad FROM oportunidad WHERE id = ?').get(id);
  assert.equal(fila.etapa, 'prospecto');
  assert.equal(fila.probabilidad, 0);
});

test('rechaza etapas, tipos de actividad y valores invalidos', () => {
  const conexion = abrirBaseDatos();
  const empresaId = crearEmpresa(conexion);
  assert.throws(() => crearOportunidad(conexion, empresaId, { etapa: 'inventada' }));
  assert.throws(() => crearOportunidad(conexion, empresaId, { valor: -5 }));
  const oportunidadId = crearOportunidad(conexion, empresaId);
  assert.throws(() =>
    conexion.prepare('INSERT INTO actividad (oportunidad_id, tipo, resumen) VALUES (?, ?, ?)').run(oportunidadId, 'baile', 'x'),
  );
});

test('exige empresa existente y nombre no vacio', () => {
  const conexion = abrirBaseDatos();
  assert.throws(() => conexion.prepare('INSERT INTO contacto (empresa_id, nombre) VALUES (999, ?)').run('Ana'));
  assert.throws(() => conexion.prepare('INSERT INTO empresa (nombre) VALUES (?)').run('   '));
});

test('el NIT no se repite', () => {
  const conexion = abrirBaseDatos();
  conexion.prepare('INSERT INTO empresa (nombre, nit) VALUES (?, ?)').run('A', '900123456-1');
  assert.throws(() => conexion.prepare('INSERT INTO empresa (nombre, nit) VALUES (?, ?)').run('B', '900123456-1'));
});

test('borrar la empresa elimina sus contactos, oportunidades y actividades', () => {
  const conexion = abrirBaseDatos();
  const empresaId = crearEmpresa(conexion);
  conexion.prepare('INSERT INTO contacto (empresa_id, nombre) VALUES (?, ?)').run(empresaId, 'Ana');
  const oportunidadId = crearOportunidad(conexion, empresaId);
  conexion
    .prepare('INSERT INTO actividad (oportunidad_id, tipo, resumen, proximo_paso) VALUES (?, ?, ?, ?)')
    .run(oportunidadId, 'llamada', 'Primer contacto', 'Enviar propuesta');
  conexion.prepare('DELETE FROM empresa WHERE id = ?').run(empresaId);
  for (const tabla of ['contacto', 'oportunidad', 'actividad']) {
    assert.equal(conexion.prepare(`SELECT count(*) AS n FROM ${tabla}`).get().n, 0, tabla);
  }
});

test('la actividad guarda el proximo paso', () => {
  const conexion = abrirBaseDatos();
  assert.ok(columnasDe(conexion, 'actividad').includes('proximo_paso'));
  assert.ok(columnasDe(conexion, 'actividad').includes('fecha_proximo_paso'));
});
