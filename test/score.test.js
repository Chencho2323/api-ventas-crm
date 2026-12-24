/**
 * Pruebas del score de prioridad.
 *
 * Todo se prueba contra una base en memoria y con un momento de referencia
 * fijo: si el score dependiera del reloj de la maquina, la prueba cambiaria de
 * resultado segun el dia en que se corra.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { abrirBaseDatos } from '../src/nucleo/esquema.js';
import { ErrorDeNegocio } from '../src/nucleo/errores.js';
import { cambiarEtapa } from '../src/nucleo/embudo.js';
import { registrarActividad } from '../src/nucleo/actividades.js';
import {
  APORTE_PROXIMO_PASO,
  DIAS_ANTIGUEDAD_TOPE,
  PESOS,
  priorizar,
  scoreOportunidad,
} from '../src/nucleo/score.js';

const AHORA = '2026-12-24T15:00:00.000Z';

/** Crea una oportunidad con la fecha de creacion que haga falta. */
function crearOportunidad(conexion, { titulo = 'Implementacion ERP', valor = 1000, etapa = 'prospecto', creada = AHORA } = {}) {
  const empresaId = conexion
    .prepare('INSERT INTO empresa (nombre) VALUES (?) RETURNING id')
    .get(`Empresa de ${titulo}`).id;
  const id = conexion
    .prepare('INSERT INTO oportunidad (empresa_id, titulo, valor, etapa) VALUES (?, ?, ?, ?) RETURNING id')
    .get(empresaId, titulo, valor, etapa).id;
  conexion.prepare('UPDATE oportunidad SET fecha_creacion = ? WHERE id = ?').run(creada, id);
  return id;
}

test('los pesos del score suman el total de la escala', () => {
  const total = PESOS.valor + PESOS.antiguedad + PESOS.interaccion;
  assert.equal(total, 100);
});

test('el valor del score es relativo al portafolio, no absoluto', () => {
  const conexion = abrirBaseDatos();
  const grande = crearOportunidad(conexion, { titulo: 'ERP completo', valor: 80000, creada: '2026-09-01T12:00:00.000Z' });
  const pequena = crearOportunidad(conexion, { titulo: 'Sitio web', valor: 100 });

  const deGrande = scoreOportunidad(conexion, grande, { ahora: AHORA });
  const dePequena = scoreOportunidad(conexion, pequena, { ahora: AHORA });

  assert.equal(deGrande.desglose.valor, PESOS.valor);
  assert.equal(dePequena.desglose.valor, 0);
  assert.equal(dePequena.detalle.diasAbierta, 0);
  assert.equal(dePequena.detalle.proximoPaso, null);
  assert.ok(dePequena.puntaje < deGrande.puntaje);
});

test('si todo el portafolio tiene probabilidad cero, el valor se escala por el valor bruto', () => {
  const conexion = abrirBaseDatos();
  // Las dos nacen en prospecto con probabilidad cero: sin la escala por valor
  // bruto, el valor esperado seria cero en ambas y no habria como ordenarlas.
  const pequena = crearOportunidad(conexion, { titulo: 'Sitio web', valor: 1000 });
  const grande = crearOportunidad(conexion, { titulo: 'ERP completo', valor: 50000 });

  const dePequena = scoreOportunidad(conexion, pequena, { ahora: AHORA });
  const deGrande = scoreOportunidad(conexion, grande, { ahora: AHORA });

  assert.equal(deGrande.valorEsperado, 0);
  assert.equal(dePequena.valorEsperado, 0);
  assert.equal(deGrande.desglose.valor, PESOS.valor);
  assert.ok(dePequena.desglose.valor < deGrande.desglose.valor);
  assert.ok(dePequena.puntaje >= 0 && dePequena.puntaje <= 100);
});

test('el valor pesa: con lo demas igual, la oportunidad mas grande va primero', () => {
  const conexion = abrirBaseDatos();
  const pequena = crearOportunidad(conexion, { titulo: 'Sitio web', valor: 500 });
  const grande = crearOportunidad(conexion, { titulo: 'ERP completo', valor: 80000 });

  const orden = priorizar(conexion, { ahora: AHORA }).map((fila) => fila.oportunidadId);

  assert.deepEqual(orden, [grande, pequena]);
});

test('la antiguedad sube el puntaje hasta el tope', () => {
  const conexion = abrirBaseDatos();
  const nueva = crearOportunidad(conexion, { titulo: 'Nueva', valor: 1000, creada: AHORA });
  const vieja = crearOportunidad(conexion, {
    titulo: 'Vieja',
    valor: 1000,
    creada: '2026-06-01T12:00:00.000Z',
  });
  const muyVieja = crearOportunidad(conexion, {
    titulo: 'Muy vieja',
    valor: 1000,
    creada: '2025-01-01T12:00:00.000Z',
  });

  const deNueva = scoreOportunidad(conexion, nueva, { ahora: AHORA });
  const deVieja = scoreOportunidad(conexion, vieja, { ahora: AHORA });
  const deMuyVieja = scoreOportunidad(conexion, muyVieja, { ahora: AHORA });

  assert.ok(deVieja.desglose.antiguedad > deNueva.desglose.antiguedad);
  assert.equal(deMuyVieja.desglose.antiguedad, PESOS.antiguedad);
  assert.ok(deMuyVieja.detalle.diasAbierta >= DIAS_ANTIGUEDAD_TOPE);
});

test('una actividad reciente suma mas interaccion que el silencio', () => {
  const conexion = abrirBaseDatos();
  const callada = crearOportunidad(conexion, { titulo: 'Callada', creada: '2026-11-01T12:00:00.000Z' });
  const movida = crearOportunidad(conexion, { titulo: 'Movida', creada: '2026-11-01T12:00:00.000Z' });

  registrarActividad(conexion, movida, {
    tipo: 'llamada',
    resumen: 'Hablaron del alcance',
    proximoPaso: 'Enviar propuesta',
    fechaProximoPaso: '2026-12-30',
    fecha: '2026-12-23T10:00:00.000Z',
  });

  const deCallada = scoreOportunidad(conexion, callada, { ahora: AHORA });
  const deMovida = scoreOportunidad(conexion, movida, { ahora: AHORA });

  assert.ok(deMovida.desglose.interaccion > deCallada.desglose.interaccion);
  assert.equal(deMovida.detalle.proximoPaso, 'Enviar propuesta');
  assert.equal(deMovida.detalle.vencido, false);
});

test('un proximo paso vencido resta frente a uno agendado', () => {
  const conexion = abrirBaseDatos();
  const alDia = crearOportunidad(conexion, { titulo: 'Al dia', creada: '2026-11-01T12:00:00.000Z' });
  const atrasada = crearOportunidad(conexion, { titulo: 'Atrasada', creada: '2026-11-01T12:00:00.000Z' });

  registrarActividad(conexion, alDia, {
    tipo: 'correo',
    resumen: 'Envio de propuesta',
    proximoPaso: 'Llamar para cerrar',
    fechaProximoPaso: '2026-12-26',
    fecha: '2026-12-23T10:00:00.000Z',
  });
  registrarActividad(conexion, atrasada, {
    tipo: 'correo',
    resumen: 'Envio de propuesta',
    proximoPaso: 'Llamar para cerrar',
    fechaProximoPaso: '2026-12-10',
    fecha: '2026-12-23T10:00:00.000Z',
  });

  const deAlDia = scoreOportunidad(conexion, alDia, { ahora: AHORA });
  const deAtrasada = scoreOportunidad(conexion, atrasada, { ahora: AHORA });

  assert.equal(deAtrasada.detalle.vencido, true);
  assert.ok(deAlDia.desglose.interaccion > deAtrasada.desglose.interaccion);
  assert.ok(APORTE_PROXIMO_PASO.agendado > APORTE_PROXIMO_PASO.vencido);
});

test('el puntaje nunca sale de la escala de 0 a 100', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion, {
    valor: 5_000_000,
    creada: '2020-01-01T12:00:00.000Z',
  });
  registrarActividad(conexion, id, {
    tipo: 'reunion',
    resumen: 'Reunion de cierre',
    proximoPaso: 'Firmar contrato',
    fechaProximoPaso: '2026-12-25',
    fecha: '2026-12-24T09:00:00.000Z',
  });

  const score = scoreOportunidad(conexion, id, { ahora: AHORA });

  assert.ok(score.puntaje >= 0 && score.puntaje <= 100);
  assert.equal(score.puntaje, Math.round(PESOS.valor + PESOS.antiguedad + score.desglose.interaccion));
  assert.equal(score.desglose.valor, PESOS.valor);
  assert.equal(score.desglose.antiguedad, PESOS.antiguedad);
});

test('el score no depende del reloj: el mismo caso da lo mismo dos veces', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion, { valor: 3000, creada: '2026-12-01T12:00:00.000Z' });

  const primera = scoreOportunidad(conexion, id, { ahora: AHORA });
  const segunda = scoreOportunidad(conexion, id, { ahora: new Date(AHORA) });

  assert.deepEqual(primera, segunda);
});

test('por defecto la prioridad deja fuera las oportunidades cerradas', () => {
  const conexion = abrirBaseDatos();
  const abierta = crearOportunidad(conexion, { titulo: 'Abierta', valor: 1000 });
  const ganada = crearOportunidad(conexion, { titulo: 'Ganada', valor: 90000, etapa: 'negociacion' });
  cambiarEtapa(conexion, ganada, 'ganada');

  const soloAbiertas = priorizar(conexion, { ahora: AHORA }).map((fila) => fila.oportunidadId);
  assert.deepEqual(soloAbiertas, [abierta]);

  const todas = priorizar(conexion, { ahora: AHORA, incluirCerradas: true }).map((fila) => fila.oportunidadId);
  assert.equal(todas.length, 2);
  assert.ok(todas.includes(ganada));
});

test('la prioridad se puede recortar y respeta el orden del score', () => {
  const conexion = abrirBaseDatos();
  crearOportunidad(conexion, { titulo: 'Uno', valor: 100 });
  crearOportunidad(conexion, { titulo: 'Dos', valor: 5000 });
  crearOportunidad(conexion, { titulo: 'Tres', valor: 500 });

  const tres = priorizar(conexion, { ahora: AHORA });

  assert.equal(tres.length, 3);
  for (let i = 1; i < tres.length; i += 1) {
    assert.ok(tres[i - 1].puntaje >= tres[i].puntaje);
  }
  assert.deepEqual(priorizar(conexion, { ahora: AHORA, limite: 1 }), [tres[0]]);
});

test('un limite invalido o una oportunidad inexistente son errores de negocio', () => {
  const conexion = abrirBaseDatos();
  crearOportunidad(conexion, {});

  assert.throws(
    () => priorizar(conexion, { ahora: AHORA, limite: 0 }),
    (error) => error instanceof ErrorDeNegocio && error.codigo === 'limite_invalido',
  );

  assert.throws(
    () => scoreOportunidad(conexion, 9999, { ahora: AHORA }),
    (error) => error instanceof ErrorDeNegocio && error.codigo === 'oportunidad_no_encontrada' && error.estado === 404,
  );
});
