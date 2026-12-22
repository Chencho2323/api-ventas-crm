import { test } from 'node:test';
import assert from 'node:assert/strict';

import { abrirBaseDatos, ETAPAS } from '../src/nucleo/esquema.js';
import { ErrorDeNegocio } from '../src/nucleo/errores.js';
import {
  TRANSICIONES,
  PROBABILIDAD_POR_ETAPA,
  cambiarEtapa,
  esEtapaFinal,
  puedeTransicionar,
  transicionesDesde,
  valorEsperado,
} from '../src/nucleo/embudo.js';

function crearOportunidad(conexion, etapa = 'prospecto', valor = 2000) {
  const empresa = conexion.prepare("INSERT INTO empresa (nombre) VALUES ('Textiles del Valle') RETURNING id").get().id;
  return conexion
    .prepare('INSERT INTO oportunidad (empresa_id, titulo, valor, etapa) VALUES (?, ?, ?, ?) RETURNING id')
    .get(empresa, 'Implementacion ERP', valor, etapa).id;
}

test('toda etapa del esquema tiene transiciones y probabilidad definidas', () => {
  for (const etapa of ETAPAS) {
    assert.ok(Array.isArray(TRANSICIONES[etapa]), `faltan transiciones de ${etapa}`);
    assert.equal(typeof PROBABILIDAD_POR_ETAPA[etapa], 'number', `falta probabilidad de ${etapa}`);
  }
});

test('las transiciones solo apuntan a etapas existentes', () => {
  for (const destinos of Object.values(TRANSICIONES)) {
    for (const destino of destinos) assert.ok(ETAPAS.includes(destino));
  }
});

test('una oportunidad avanza etapa por etapa hasta ganarse', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);
  for (const etapa of ['calificado', 'propuesta', 'negociacion', 'ganada']) {
    assert.equal(cambiarEtapa(conexion, id, etapa).etapa, etapa);
  }
});

test('no se puede saltar etapas', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);
  assert.throws(
    () => cambiarEtapa(conexion, id, 'negociacion'),
    (error) => error instanceof ErrorDeNegocio && error.codigo === 'transicion_no_permitida' && error.estado === 409,
  );
  assert.equal(conexion.prepare('SELECT etapa FROM oportunidad WHERE id = ?').get(id).etapa, 'prospecto');
});

test('se puede retroceder una etapa y perder desde cualquier etapa abierta', () => {
  assert.ok(puedeTransicionar('negociacion', 'propuesta'));
  for (const etapa of ['prospecto', 'calificado', 'propuesta', 'negociacion']) {
    assert.ok(puedeTransicionar(etapa, 'perdida'), `${etapa} deberia poder perderse`);
  }
  assert.equal(puedeTransicionar('prospecto', 'ganada'), false);
});

test('ganada y perdida son finales', () => {
  assert.ok(esEtapaFinal('ganada'));
  assert.ok(esEtapaFinal('perdida'));
  assert.equal(esEtapaFinal('propuesta'), false);
  assert.deepEqual(transicionesDesde('ganada'), []);

  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion, 'perdida');
  assert.throws(() => cambiarEtapa(conexion, id, 'prospecto'), /no admite mas cambios/);
});

test('cambiar de etapa ajusta la probabilidad y el valor esperado', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion, 'propuesta', 2000);
  const oportunidad = cambiarEtapa(conexion, id, 'negociacion');
  assert.equal(oportunidad.probabilidad, PROBABILIDAD_POR_ETAPA.negociacion);
  assert.equal(valorEsperado(oportunidad), 1500);
  assert.equal(valorEsperado(cambiarEtapa(conexion, id, 'perdida')), 0);
});

test('una etapa o una oportunidad inexistente da un error de negocio claro', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);
  assert.throws(
    () => cambiarEtapa(conexion, id, 'cerrada'),
    (error) => error.codigo === 'etapa_invalida' && error.estado === 400,
  );
  assert.throws(
    () => cambiarEtapa(conexion, 999, 'calificado'),
    (error) => error.codigo === 'oportunidad_no_encontrada' && error.estado === 404,
  );
  assert.throws(() => transicionesDesde('cerrada'), /no existe/);
});
