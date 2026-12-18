/**
 * Pruebas del esqueleto HTTP.
 *
 * Se levanta el servidor en un puerto efimero y se le habla con http.request,
 * que es lo mismo que hace un cliente real. Se cierra al terminar cada caso.
 */

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { crearApp } from '../src/app.js';
import { ErrorDeNegocio } from '../src/nucleo/errores.js';
import { cerrar, escuchar, peticion } from './ayuda.js';

describe('aplicacion HTTP', () => {
  let servidor;
  let puerto;

  before(async () => {
    servidor = crearApp().servidor();
    puerto = await escuchar(servidor);
  });

  after(async () => {
    await cerrar(servidor);
  });

  it('responde el estado de salud', async () => {
    const respuesta = await peticion(puerto, '/salud');
    assert.equal(respuesta.estado, 200);

    assert.equal(respuesta.datos.estado, 'ok');
    assert.equal(respuesta.datos.servicio, 'api-ventas-crm');
    assert.match(respuesta.datos.version, /^\d+\.\d+\.\d+$/);
  });

  it('declara el tipo de contenido en JSON', async () => {
    const respuesta = await peticion(puerto, '/salud');
    assert.match(respuesta.cabeceras['content-type'], /application\/json/);
  });

  it('devuelve 404 con un mensaje entendible en una ruta que no existe', async () => {
    const respuesta = await peticion(puerto, '/no-existe');
    assert.equal(respuesta.estado, 404);

    assert.equal(respuesta.datos.error, 'ruta_no_encontrada');
    assert.match(respuesta.datos.mensaje, /No existe la ruta/);
  });

  it('devuelve 405 cuando la ruta existe pero el verbo no', async () => {
    const respuesta = await peticion(puerto, '/salud', {
      metodo: 'POST',
      cuerpo: { intento: true },
    });

    assert.equal(respuesta.estado, 405);
    assert.equal(respuesta.cabeceras.allow, 'GET');
    assert.equal(respuesta.datos.error, 'metodo_no_permitido');
  });

  it('rechaza un cuerpo que no es JSON valido', async () => {
    const app = crearApp();
    app.registrar('POST', '/eco', async ({ cuerpo }) => ({ recibido: cuerpo }));

    const otro = app.servidor();
    const otroPuerto = await escuchar(otro);

    try {
      const respuesta = await peticion(otroPuerto, '/eco', {
        metodo: 'POST',
        cuerpo: '{ esto no es json',
      });

      assert.equal(respuesta.estado, 400);
      assert.equal(respuesta.datos.error, 'json_invalido');
    } finally {
      await cerrar(otro);
    }
  });

  it('entrega el cuerpo interpretado al manejador', async () => {
    const app = crearApp();
    app.registrar('POST', '/eco', async ({ cuerpo }) => ({ recibido: cuerpo }));

    const otro = app.servidor();
    const otroPuerto = await escuchar(otro);

    try {
      const respuesta = await peticion(otroPuerto, '/eco', {
        metodo: 'POST',
        cuerpo: { nombre: 'Prueba', valor: 1500 },
      });

      assert.equal(respuesta.estado, 200);
      assert.deepEqual(respuesta.datos, { recibido: { nombre: 'Prueba', valor: 1500 } });
    } finally {
      await cerrar(otro);
    }
  });

  it('traduce un error de negocio a su estado y su codigo', async () => {
    const app = crearApp();
    app.registrar('GET', '/roto', async () => {
      throw new ErrorDeNegocio('La oportunidad no existe.', {
        codigo: 'no_encontrado',
        estado: 404,
      });
    });

    const otro = app.servidor();
    const otroPuerto = await escuchar(otro);

    try {
      const respuesta = await peticion(otroPuerto, '/roto');
      assert.equal(respuesta.estado, 404);
      assert.deepEqual(respuesta.datos, {
        error: 'no_encontrado',
        mensaje: 'La oportunidad no existe.',
      });
    } finally {
      await cerrar(otro);
    }
  });

  it('no filtra el stack en un error inesperado', async () => {
    const app = crearApp();
    app.registrar('GET', '/falla', async () => {
      throw new Error('detalle interno que no debe salir');
    });

    const otro = app.servidor();
    const otroPuerto = await escuchar(otro);

    try {
      const respuesta = await peticion(otroPuerto, '/falla');
      assert.equal(respuesta.estado, 500);
      assert.equal(respuesta.datos.error, 'error_interno');
      assert.equal(respuesta.crudo.includes('detalle interno'), false);
    } finally {
      await cerrar(otro);
    }
  });
});
