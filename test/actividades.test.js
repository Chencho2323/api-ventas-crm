/**
 * Pruebas de las actividades y el proximo paso.
 *
 * Se trabaja contra una base en memoria: el modulo es de dominio y no necesita
 * HTTP para probarse.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { abrirBaseDatos } from '../src/nucleo/esquema.js';
import { ErrorDeNegocio } from '../src/nucleo/errores.js';
import {
  agenda,
  listarActividades,
  proximoPaso,
  registrarActividad,
  ultimaActividad,
} from '../src/nucleo/actividades.js';

function crearOportunidad(conexion, { empresa = 'Textiles del Valle', titulo = 'Implementacion ERP' } = {}) {
  const empresaId = conexion.prepare('INSERT INTO empresa (nombre) VALUES (?) RETURNING id').get(empresa).id;
  return conexion
    .prepare('INSERT INTO oportunidad (empresa_id, titulo) VALUES (?, ?) RETURNING id')
    .get(empresaId, titulo).id;
}

test('registra una actividad con su proximo paso', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);

  const actividad = registrarActividad(conexion, id, {
    tipo: 'llamada',
    resumen: 'Se confirmo el presupuesto del area',
    proximoPaso: 'Enviar propuesta economica',
    fechaProximoPaso: '2026-12-28',
  });

  assert.equal(actividad.tipo, 'llamada');
  assert.equal(actividad.resumen, 'Se confirmo el presupuesto del area');
  assert.equal(actividad.proximo_paso, 'Enviar propuesta economica');
  assert.equal(actividad.fecha_proximo_paso, '2026-12-28');
  assert.match(actividad.fecha, /^\d{4}-\d{2}-\d{2}T/);
});

test('una actividad sin proximo paso tambien es valida', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);
  const actividad = registrarActividad(conexion, id, { tipo: 'nota', resumen: 'Pidio llamar en enero' });
  assert.equal(actividad.proximo_paso, null);
  assert.equal(actividad.fecha_proximo_paso, null);
});

test('rechaza tipo inexistente, resumen vacio y proximo paso incompleto', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);

  assert.throws(
    () => registrarActividad(conexion, id, { tipo: 'baile', resumen: 'x' }),
    (error) => error.codigo === 'tipo_invalido' && error.estado === 400,
  );
  assert.throws(
    () => registrarActividad(conexion, id, { tipo: 'llamada', resumen: '   ' }),
    (error) => error.codigo === 'resumen_requerido' && error.estado === 400,
  );
  assert.throws(
    () => registrarActividad(conexion, id, { tipo: 'llamada', resumen: 42 }),
    (error) => error.codigo === 'resumen_requerido',
  );
  assert.throws(
    () => registrarActividad(conexion, id, { tipo: 'tarea', resumen: 'Cobrar', proximoPaso: 'Llamar' }),
    (error) => error.codigo === 'proximo_paso_incompleto' && error.estado === 400,
  );
  assert.throws(
    () => registrarActividad(conexion, id, { tipo: 'tarea', resumen: 'Cobrar', fechaProximoPaso: '2026-12-28' }),
    (error) => error.codigo === 'proximo_paso_incompleto',
  );

  assert.equal(conexion.prepare('SELECT count(*) AS n FROM actividad').get().n, 0);
});

test('rechaza una fecha que no existe y acepta fecha con hora', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);

  assert.throws(
    () =>
      registrarActividad(conexion, id, {
        tipo: 'reunion',
        resumen: 'Kickoff',
        proximoPaso: 'Confirmar sala',
        fechaProximoPaso: '2026-02-30',
      }),
    (error) => error.codigo === 'fecha_invalida' && error.estado === 400,
  );

  const actividad = registrarActividad(conexion, id, {
    tipo: 'reunion',
    resumen: 'Kickoff',
    proximoPaso: 'Confirmar sala',
    fechaProximoPaso: '2026-12-28T14:30:00Z',
  });
  assert.equal(actividad.fecha_proximo_paso, '2026-12-28T14:30:00.000Z');
});

test('una oportunidad inexistente da error de negocio, no de programa', () => {
  const conexion = abrirBaseDatos();
  assert.throws(
    () => registrarActividad(conexion, 999, { tipo: 'nota', resumen: 'x' }),
    (error) => error instanceof ErrorDeNegocio && error.codigo === 'oportunidad_no_encontrada' && error.estado === 404,
  );
});

test('registrar una actividad renueva la fecha de actualizacion de la oportunidad', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);
  conexion.prepare("UPDATE oportunidad SET fecha_actualizada = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(id);

  const actividad = registrarActividad(conexion, id, { tipo: 'correo', resumen: 'Se envio la cotizacion' });
  const fila = conexion.prepare('SELECT fecha_actualizada FROM oportunidad WHERE id = ?').get(id);
  assert.equal(fila.fecha_actualizada, actividad.fecha);
});

test('lista las actividades de la mas reciente a la mas vieja y filtra por tipo', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);

  registrarActividad(conexion, id, { tipo: 'llamada', resumen: 'Primera llamada', fecha: '2026-12-20T10:00:00Z' });
  registrarActividad(conexion, id, { tipo: 'correo', resumen: 'Envio de propuesta', fecha: '2026-12-22T10:00:00Z' });
  registrarActividad(conexion, id, { tipo: 'llamada', resumen: 'Seguimiento', fecha: '2026-12-21T10:00:00Z' });

  const todas = listarActividades(conexion, id);
  assert.deepEqual(
    todas.map((a) => a.resumen),
    ['Envio de propuesta', 'Seguimiento', 'Primera llamada'],
  );

  const llamadas = listarActividades(conexion, id, { tipo: 'llamada' });
  assert.equal(llamadas.length, 2);

  const una = listarActividades(conexion, id, { limite: 1 });
  assert.equal(una.length, 1);
  assert.equal(una[0].resumen, 'Envio de propuesta');

  assert.equal(ultimaActividad(conexion, id).resumen, 'Envio de propuesta');
  assert.throws(() => listarActividades(conexion, id, { limite: 0 }), /entero mayor que cero/);
});

test('el proximo paso vigente es el de la ultima actividad que lo traiga', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);

  assert.equal(proximoPaso(conexion, id), undefined);

  registrarActividad(conexion, id, {
    tipo: 'llamada',
    resumen: 'Se acordo enviar propuesta',
    proximoPaso: 'Enviar propuesta',
    fechaProximoPaso: '2026-12-26',
    fecha: '2026-12-20T10:00:00Z',
  });
  registrarActividad(conexion, id, {
    tipo: 'nota',
    resumen: 'Se recibio el visto bueno',
    fecha: '2026-12-21T10:00:00Z',
  });

  const paso = proximoPaso(conexion, id, { ahora: '2026-12-24T12:00:00Z' });
  assert.equal(paso.proximoPaso, 'Enviar propuesta');
  assert.equal(paso.fechaProximoPaso, '2026-12-26');
  assert.equal(paso.vencido, false);
});

test('una fecha sin hora vence al final del dia, no a su medianoche', () => {
  const conexion = abrirBaseDatos();
  const id = crearOportunidad(conexion);
  registrarActividad(conexion, id, {
    tipo: 'tarea',
    resumen: 'Cerrar la negociacion',
    proximoPaso: 'Firmar contrato',
    fechaProximoPaso: '2026-12-26',
  });

  assert.equal(proximoPaso(conexion, id, { ahora: '2026-12-26T18:00:00Z' }).vencido, false);
  assert.equal(proximoPaso(conexion, id, { ahora: '2026-12-27T00:00:01Z' }).vencido, true);
});

test('la agenda ordena los proximos pasos por fecha y respeta el rango', () => {
  const conexion = abrirBaseDatos();
  const primero = crearOportunidad(conexion, { empresa: 'Textiles del Valle', titulo: 'ERP' });
  const segundo = crearOportunidad(conexion, { empresa: 'Cafe Sur', titulo: 'Tienda en linea' });

  registrarActividad(conexion, primero, {
    tipo: 'llamada',
    resumen: 'Interes confirmado',
    proximoPaso: 'Enviar propuesta',
    fechaProximoPaso: '2027-01-15',
  });
  registrarActividad(conexion, segundo, {
    tipo: 'reunion',
    resumen: 'Demo hecha',
    proximoPaso: 'Presentar alcance',
    fechaProximoPaso: '2026-12-29',
  });
  registrarActividad(conexion, segundo, { tipo: 'nota', resumen: 'Sin proximo paso' });

  const todas = agenda(conexion);
  assert.equal(todas.length, 2);
  assert.deepEqual(
    todas.map((fila) => fila.proximoPaso),
    ['Presentar alcance', 'Enviar propuesta'],
  );
  assert.equal(todas[1].oportunidad, 'ERP');

  const diciembre = agenda(conexion, { desde: '2026-12-01', hasta: '2026-12-31' });
  assert.equal(diciembre.length, 1);
  assert.equal(diciembre[0].proximoPaso, 'Presentar alcance');

  assert.throws(() => agenda(conexion, { desde: 'diciembre' }), /no es una fecha valida/);
});
